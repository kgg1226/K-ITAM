// 멀티 디바이스의 Better Auth 쪽 — 패스키 플러그인 설정 · 훅(03-flows 1 "동시 로그인 · 멀티 디바이스", 13-348 · 리뷰 R-292).
// 판정은 core/app/access/multi-device.ts 가 하고, 여기는 요청에서 값을 꺼내 넘기고 쿠키 · 오류를 다룬다.

import { passkey } from '@better-auth/passkey'
import { APIError, createAuthMiddleware, getSessionFromCtx, isAPIError } from 'better-auth/api'
import { deleteSessionCookie } from 'better-auth/cookies'
import { prisma } from '@/core/infra/db'
import { clientIp } from '@/core/http/client-ip'
import { deviceLabel } from '@/core/domain/access/device-label'
import { attestationDecision } from '@/core/domain/access/attestation'
import { roleCtx } from '@/core/domain/auth/ctx'
import { isSuperadmin } from '@/core/domain/auth/policy'
import {
  DEVICE_CHECK_REQUIRED, DEVICE_CODE_HEADER, DEVICE_CODE_INVALID, DEVICE_KEY_HEADER, DEVICE_NOT_REGISTERED, DEVICE_PUB_HEADER,
  STEP_COOKIE, STEP_TTL_MS, parseDeviceKeyHeader,
} from '@/core/domain/access/multi-device'
import {
  challengeOfClientData, deviceKeyIdOf, makeStepToken, parsePublicJwkHeader, readStepToken, type StepMethod,
} from '@/core/app/access/device-key'
import { checkDeviceLogin, isUsableCode, linkPasskey, multiDeviceOn, registerDevice } from '@/core/app/access/multi-device'
import { DEVICE_COOKIE, onSignIn } from '@/core/app/access/sign-in'
import { afterCompanySignIn } from '@/core/app/access/company'
import { DENIED_CODE, DENIED_MESSAGE } from '@/core/app/access/guard'
import { authText } from '@/core/locales/ko'

type HookCtx = Parameters<Parameters<typeof createAuthMiddleware>[0]>[0]

/** 패스키 플러그인이 쓰는 경로 — 이 밖의 플러그인 경로(삭제 · 이름 바꾸기)는 열지 않는다 */
const AUTH_OPTIONS = '/passkey/generate-authenticate-options'
const AUTH_VERIFY = '/passkey/verify-authentication'
const REG_OPTIONS = '/passkey/generate-register-options'
const REG_VERIFY = '/passkey/verify-registration'
/** 플러그인에는 있지만 쓰지 않는 길 — 등록 기기 해제는 앱의 api 로만(패스키만 지우면 기기 등록 키가 남는다) */
const CLOSED = new Set(['/passkey/delete-passkey', '/passkey/update-passkey'])

export const isPasskeyPath = (path: string) => path.startsWith('/passkey/')

const notRegistered = () => new APIError('FORBIDDEN', { message: authText.deviceNotRegistered, code: DEVICE_NOT_REGISTERED })
const codeInvalid = () => new APIError('BAD_REQUEST', { message: authText.deviceCodeInvalid, code: DEVICE_CODE_INVALID })

function stepOf(ctx: HookCtx | { getCookie: (n: string) => string | null | undefined }) {
  return readStepToken(ctx.getCookie(STEP_COOKIE) ?? null)
}

const cookieBase = () => ({ httpOnly: true, sameSite: 'lax' as const, secure: process.env.NODE_ENV === 'production', path: '/' })

/** 비밀번호 단계를 지났다는 쿠키를 심는다 — 10분 */
export function setStepCookie(ctx: HookCtx, userId: string, method: StepMethod) {
  ctx.setCookie(STEP_COOKIE, makeStepToken(userId, method), { ...cookieBase(), maxAge: STEP_TTL_MS / 1000 })
}

export function clearStepCookie(ctx: HookCtx) {
  ctx.setCookie(STEP_COOKIE, '', { ...cookieBase(), maxAge: 0 })
}

/** 비밀번호 로그인이 막는 검사를 지났고 멀티 디바이스가 켜져 있다 — 세션을 지우고 기기 확인으로 보낸다(03-flows 1 순서 1) */
export async function toDeviceStep(ctx: HookCtx, sessionToken: string, userId: string, method: StepMethod) {
  await ctx.context.internalAdapter.deleteSession(sessionToken)
  deleteSessionCookie(ctx)
  setStepCookie(ctx, userId, method)
}

export const stepRequired = () => new APIError('FORBIDDEN', { message: authText.deviceCheckRequired, code: DEVICE_CHECK_REQUIRED })

function setDeviceCookie(ctx: HookCtx, token: string) {
  ctx.setCookie(DEVICE_COOKIE, token, { ...cookieBase(), maxAge: 60 * 60 * 24 * 400 })
}

/** 요청 머리의 기기 등록 키 서명 — 일회용 값과 함께 쓴다 */
function deviceHeader(ctx: HookCtx) {
  return parseDeviceKeyHeader(ctx.headers?.get(DEVICE_KEY_HEADER) ?? null)
}

/**
 * 패스키 플러그인 — 이 앱의 패스키는 멀티 디바이스의 기기 확인에만 쓴다(13-348 ②). 혼자서 로그인 수단이 되지 않는다:
 * 인증 · 등록 모두 아래 before 훅이 막는 조건(비밀번호 단계 쿠키 · 멀티 디바이스 켜짐 · 최고 관리자의 이 기기 등록)을 먼저 본다.
 */
export function passkeyPlugin() {
  // 이 앱의 주소(BETTER_AUTH_URL)의 호스트 — 패스키는 이 이름에 묶인다. 값이 없는 환경(구조 테스트)은 플러그인 기본값
  const url = process.env.BETTER_AUTH_URL
  return passkey({
    rpID: url ? new URL(url).hostname : undefined,
    rpName: 'K-ITAM',
    // 인증은 계정 이름 없이(allowCredentials 빈 목록) 하므로 기기에 계정이 남는 패스키여야 한다(Modern Web Guidance passkey-registration)
    authenticatorSelection: { residentKey: 'required', requireResidentKey: true, userVerification: 'preferred' },
    registration: {
      requireSession: false,
      // 세션 없이 등록하는 사람 = 비밀번호 단계를 지난 그 계정(쿠키). 아니면 거절
      resolveUser: async ({ ctx }) => {
        const step = readStepToken(ctx.getCookie(STEP_COOKIE) ?? null)
        if (!step) throw notRegistered()
        const user = await prisma.user.findUnique({ where: { id: step.userId }, select: { id: true, email: true } })
        if (!user) throw notRegistered()
        return { id: user.id, name: user.email, displayName: user.email }
      },
      // 패스키 서명이 맞은 뒤, 패스키를 저장하기 전 — 코드 · 기기 서명을 보고 기기를 만든다. 틀리면 던져 패스키도 남지 않는다
      afterVerification: async ({ ctx, user, clientData }) => {
        const jwk = parsePublicJwkHeader(ctx.headers?.get(DEVICE_PUB_HEADER) ?? null)
        const sig = parseDeviceKeyHeader(ctx.headers?.get(DEVICE_KEY_HEADER) ?? null)
        const challenge = challengeOfClientData((clientData.response as { clientDataJSON?: unknown } | undefined)?.clientDataJSON)
        if (!jwk || !sig || !challenge || sig.keyId !== deviceKeyIdOf(jwk)) throw codeInvalid()
        const session = await getSessionFromCtx(ctx)
        const row = await prisma.user.findUnique({ where: { id: user.id }, select: { role: true } })
        const result = await registerDevice({
          userId: user.id, role: row?.role, code: session ? null : ctx.headers?.get(DEVICE_CODE_HEADER) ?? null,
          jwk, signature: sig.sig, challenge, label: deviceLabel(ctx.headers?.get('user-agent') ?? null),
        })
        if (!result.ok) throw codeInvalid()
        return { userId: user.id, name: deviceLabel(ctx.headers?.get('user-agent') ?? null) }
      },
    },
    authentication: {
      // 패스키 서명이 맞은 뒤, 세션을 만들기 전(03-flows 1 순서 3). 하나라도 틀리면 거절 — 어느 것이 틀렸는지 밝히지 않는다
      afterVerification: async ({ ctx, clientData }) => {
        const step = readStepToken(ctx.getCookie(STEP_COOKIE) ?? null)
        const sig = parseDeviceKeyHeader(ctx.headers?.get(DEVICE_KEY_HEADER) ?? null)
        const challenge = challengeOfClientData((clientData.response as { clientDataJSON?: unknown } | undefined)?.clientDataJSON)
        if (!step || !sig || !challenge || !(await multiDeviceOn())) throw notRegistered()
        const ok = await checkDeviceLogin({ stepUserId: step.userId, credentialId: String(clientData.id), keyId: sig.keyId, signature: sig.sig, challenge })
        if (!ok) throw notRegistered()
      },
    },
  })
}

/** before 훅 — 패스키 경로를 연다 · 닫는다 */
export async function beforePasskey(ctx: HookCtx): Promise<{ context: { body: Record<string, unknown> } } | undefined> {
  if (CLOSED.has(ctx.path)) throw new APIError('NOT_FOUND')
  if (ctx.path === AUTH_OPTIONS || ctx.path === AUTH_VERIFY) {
    if (!stepOf(ctx) || !(await multiDeviceOn())) throw notRegistered()
    return
  }
  if (ctx.path === REG_OPTIONS || ctx.path === REG_VERIFY) {
    const session = await getSessionFromCtx(ctx)
    const createSession = (ctx.body as { createSession?: unknown } | undefined)?.createSession === true
    if (session) {
      // 이 기기 등록 — 코드를 발급할 수 있는 사람(최고 관리자)만, 멀티 디바이스가 꺼져 있어도(켜기 전에 등록해야 하므로)
      if (!isSuperadmin(roleCtx(session.user.id, (session.user as { role?: string }).role))) throw new APIError('NOT_FOUND')
      if (ctx.path === REG_VERIFY && createSession) throw codeInvalid()
      return ctx.path === REG_VERIFY ? attestationGuard(ctx) : undefined
    }
    const step = stepOf(ctx)
    if (!step || !(await multiDeviceOn())) throw notRegistered()
    if (ctx.path === REG_VERIFY && !createSession) throw codeInvalid()
    // 패스키 창을 띄우기 전에 코드를 먼저 본다 — 틀린 코드로 창을 띄우지 않는다. 쓰기는 등록 검증에서 한다
    if (!(await isUsableCode(step.userId, ctx.headers?.get(DEVICE_CODE_HEADER) ?? null))) throw codeInvalid()
    if (ctx.path === REG_VERIFY) return attestationGuard(ctx)
  }
}

/**
 * 등록 검증 전에 증명을 본다(03-decisions 13-386 · 리뷰 R-320). 인증서가 있거나 다른 형식이면 증명문을 지운 `none` 응답으로 바꿔
 * 라이브러리에 넘긴다 — `@simplewebauthn/server` 13.3.3 이 인증서의 폐기 목록 주소로 요청하지 않게(GHSA-2g3p-m8c9-hhwh),
 * 그리고 "none" 요청에도 증명을 돌려주는 인증기의 등록이 실패하지 않게. 해석할 수 없는 값만 등록 실패. 14 전환 뒤에도 둔다.
 * 바꾼 본문은 before 훅의 `context` 반환으로 끝점에 전달된다(Better Auth 가 본문에 합친다).
 */
function attestationGuard(ctx: HookCtx): { context: { body: Record<string, unknown> } } | undefined {
  const body = (ctx.body ?? {}) as Record<string, unknown>
  const d = attestationDecision(body.response)
  if (d.kind === 'reject') throw codeInvalid()
  if (d.kind === 'keep') return undefined
  return { context: { body: { ...body, response: d.response } } }
}

/** 기기 확인으로 세션이 생긴 뒤 — 비밀번호 로그인과 같은 뒤처리(막는 검사 · 이력 · 다른 세션 끝내기) */
async function finishDeviceLogin(ctx: HookCtx, keyId: string) {
  const fresh = ctx.context.newSession
  const step = stepOf(ctx)
  if (!fresh) return
  const headers = ctx.headers ?? new Headers()
  const verdict = await onSignIn({
    ip: clientIp(headers), userAgent: headers.get('user-agent'), email: null, ok: true,
    userId: fresh.user.id, role: (fresh.user as { role?: string }).role, sessionToken: fresh.session.token,
    deviceToken: ctx.getCookie(DEVICE_COOKIE), method: step?.method ?? 'password', deviceKeyId: keyId,
  })
  clearStepCookie(ctx)
  if (verdict.deny) {
    await ctx.context.internalAdapter.deleteSession(fresh.session.token)
    deleteSessionCookie(ctx)
    if (verdict.code === DENIED_CODE) throw new APIError('FORBIDDEN', { message: DENIED_MESSAGE, code: DENIED_CODE })
    throw new APIError('FORBIDDEN', { message: authText.cannotSignIn, code: verdict.code })
  }
  if (step?.method === 'company') await afterCompanySignIn(fresh.user.id)
  if (!verdict.step && verdict.setDeviceToken) setDeviceCookie(ctx, verdict.setDeviceToken)
}

/** after 훅 — 기기 확인 · 등록의 뒤처리 */
export async function afterPasskey(ctx: HookCtx): Promise<void> {
  const returned = (ctx.context as { returned?: unknown }).returned
  if (ctx.path === AUTH_VERIFY) {
    if (isAPIError(returned)) {
      const code = (returned.body as { code?: string } | undefined)?.code
      const step = stepOf(ctx)
      if (step) {
        const headers = ctx.headers ?? new Headers()
        const u = await prisma.user.findUnique({ where: { id: step.userId }, select: { email: true } })
        await onSignIn({ ip: clientIp(headers), userAgent: headers.get('user-agent'), email: u?.email ?? null, ok: false, reason: code === DEVICE_NOT_REGISTERED ? DEVICE_NOT_REGISTERED : code ?? 'PASSKEY_FAILED' })
      }
      return
    }
    const sig = deviceHeader(ctx)
    if (sig) await finishDeviceLogin(ctx, sig.keyId)
    return
  }
  if (ctx.path === REG_VERIFY) {
    if (isAPIError(returned)) return
    const jwk = parsePublicJwkHeader(ctx.headers?.get(DEVICE_PUB_HEADER) ?? null)
    const passkeyId = (returned as { id?: unknown } | null)?.id
    if (!jwk || typeof passkeyId !== 'string') return
    const keyId = deviceKeyIdOf(jwk)
    await linkPasskey(keyId, passkeyId)
    if (ctx.context.newSession) await finishDeviceLogin(ctx, keyId)
  }
}
