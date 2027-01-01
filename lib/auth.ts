import { betterAuth } from 'better-auth'
import { prismaAdapter } from 'better-auth/adapters/prisma'
import { APIError, createAuthMiddleware, isAPIError } from 'better-auth/api'
import { deleteSessionCookie } from 'better-auth/cookies'
import { prisma } from '@/core/infra/db'
import { CLIENT_IP_HEADER, clientIp } from '@/core/http/client-ip'
import { AUTH_DEFAULT_LIMIT, CHANGE_PASSWORD_LIMIT, COMPANY_SIGN_IN_LIMIT, SIGN_IN_LIMIT } from '@/core/domain/access/limits'
import { SESSION_IDLE_SEC, SESSION_TOUCH_SEC } from '@/core/domain/auth/session'
import { DENIED_CODE, DENIED_MESSAGE } from '@/core/app/access/guard'
import { authText } from '@/core/locales/ko'
import { DEVICE_COOKIE, onSignIn } from '@/core/app/access/sign-in'
import { rehashOnSignIn } from '@/core/app/access/rehash'
import { errFields, log } from '@/core/infra/log'
import {
  COMMON_PASSWORD_CODE, PASSWORD_MIN_FLOOR, SHORT_PASSWORD_CODE, isShortForLogin, isShortPassword, skipsLengthCheck,
} from '@/core/domain/access/password'
import { isCommonPassword } from '@/core/domain/access/password-list'
import { passwordMinLength } from '@/core/app/settings/password-length'
import { demoEmail } from '@/core/infra/demo'
import { genericOAuth } from 'better-auth/plugins'
import { COMPANY_DENIED_CODE, COMPANY_PROVIDER_ID, discoveryUrlOf } from '@/core/domain/auth/company-login'
import { activePersonOfEmail, afterCompanySignIn, checkCompanyAccount, companyLogin } from '@/core/app/access/company'
import { hashPassword, verifyPassword } from './password'
import { afterPasskey, beforePasskey, isPasskeyPath, passkeyPlugin, stepRequired, toDeviceStep } from './auth-device'
import { multiDeviceOn } from '@/core/app/access/multi-device'

// 회사 계정으로 로그인(03-flows 32, 03-decisions 13-282 — 리뷰 R-236). `.env` 의 OIDC 세 값이 모두 있을 때만 켠다 — 없으면 지금 로그인 그대로.
const company = companyLogin()

/** 로그인 화면 주소. 회사 계정 거절 · 오류는 여기로 돌아와 `?error=` 로 한 문장을 보인다 */
const LOGIN_PATH = '/ko/login'

/** 회사 계정이 돌려준 토큰은 쓰지 않는다 — 계정 연결 줄에 남기지 않는다(공급자 토큰 보관 위험만 생긴다) */
const NO_TOKENS = { accessToken: null, refreshToken: null, idToken: null, accessTokenExpiresAt: null, refreshTokenExpiresAt: null }

export const auth = betterAuth({
  database: prismaAdapter(prisma, { provider: 'postgresql' }),
  secret: process.env.BETTER_AUTH_SECRET!,
  baseURL: process.env.BETTER_AUTH_URL!,

  emailAndPassword: {
    enabled: true,
    // **가입을 끈다**(2026-11-19, 03-decisions S-1). 켜 두면 서버에 닿는 누구나 일반 임직원 계정을 만들어
    // 임직원 이름 · 이메일과 자산 목록을 읽는다. 계정은 시드(별도 인스턴스)와 나중의 SSO · 계정 만들기로만 생긴다
    // (07-permissions "계정은 어디서 생기나"). e2e/access.spec.ts 가 실제 주소로 거절되는지 본다.
    disableSignUp: true,
    // 라이브러리에는 설정 하한 8자만 준다(core/domain/access/password.ts 한 곳, 13-338). 새로 정할 때의 실제 최소 길이는 관리자 설정값이라
    // (기본 15, 8 ~ 64) 라이브러리 설정에 고정할 수 없다 — 아래 before 훅이 비밀번호 변경 때 설정값을 읽어 막는다.
    // **로그인은 이 값을 보지 않는다**(1.7.16 — 07-pitfalls 49 바로잡음) — 아래 before 훅이 로그인 값(8자)으로 막는다.
    // 시연 계정 하나의 예외(03-decisions 13-76) 때문에 이 값을 하한 밑으로 낮추지 않는다 — 낮추면 모든 계정이 풀린다.
    minPasswordLength: PASSWORD_MIN_FLOOR,
    autoSignIn: false,
    password: { hash: hashPassword, verify: verifyPassword },
  },

  // 세션 정책 — 유휴 30분(07-permissions "세션 정책", 05-questions U6-4 (가)). 만료를 30분으로 두고 쓰는 동안 5분에 한 번만
  // 민다(DB 쓰기도 5분에 한 번) — 실제로는 25 ~ 30분 사이에 끊긴다. 로그인 뒤 8시간은 여기서 지킬 수 없다(쓰는 동안 계속 밀린다).
  // proxy.ts 가 요청마다 createdAt 으로 판정한다. 값을 적지 않으면 라이브러리 기본값(7일, 하루마다 연장)이 조용히 이긴다.
  session: {
    expiresIn: SESSION_IDLE_SEC,
    updateAge: SESSION_TOUCH_SEC,
  },

  // 회사 계정 공급자 — 표준 OIDC 하나(13-281 설치처 설정값). 발견 문서에서 주소 · 서명 키를 읽고, ID 토큰 서명을 검증하지 못하면
  // 공급자를 등록하지 않는다(requireIdTokenVerification). 가입 막기(disableSignUp)는 비밀번호 쪽 설정이고, 회사 계정 첫 로그인의 계정 생성은
  // 아래 user.validateUserInfo 가 임직원 명단으로 판정한다.
  // 패스키 — 멀티 디바이스의 기기 확인에만(03-flows 1 "동시 로그인 · 멀티 디바이스", 13-348). 열고 닫는 조건은 lib/auth-device.ts
  plugins: [passkeyPlugin(), ...(company
    ? [genericOAuth({
        config: [{
          providerId: COMPANY_PROVIDER_ID,
          name: company.name,
          discoveryUrl: discoveryUrlOf(company.issuer),
          clientId: company.clientId,
          clientSecret: company.clientSecret,
          scopes: ['openid', 'email', 'profile'],
          requireIdTokenVerification: true,
          pkce: true,
          disableProviderLogout: true,
        }],
      })]
    : [])],

  // 같은 이메일의 기존 계정(권한 부여로 미리 만든 계정 · 로컬 계정)에 회사 계정을 잇는다(13-282 ②) — 새 계정을 만들지 않는다.
  // 회사 계정 공급자만 믿는다. 이 앱의 이메일 확인 기능은 없으므로(가입 없음) 로컬 계정의 확인 여부는 보지 않는다.
  account: {
    accountLinking: {
      enabled: true,
      trustedProviders: company ? [COMPANY_PROVIDER_ID] : [],
      requireLocalEmailVerified: false,
    },
  },

  databaseHooks: {
    // 회사 계정 첫 로그인으로 만드는 계정을 그 임직원과 잇는다(03-flows 22 "로그인 계정과 사람 잇기") — 역할은 일반 사용자 그대로.
    // 이름은 명단의 이름, 공급자가 전송한 이름 · 사진 주소는 저장하지 않는다(docs/flows/core-login 32 "첫 로그인", 13-438).
    user: {
      create: {
        before: async (user, ctx) => {
          if (!ctx?.path?.startsWith('/callback/')) return { data: { ...user, image: null } }
          const p = await activePersonOfEmail(String(user.email))
          return { data: { ...user, personId: p?.id ?? null, name: p?.name ?? user.name, image: null } }
        },
      },
      update: {
        // 회사 계정으로 다시 로그인 · 연결할 때 공급자의 값으로 이름 · 사진을 덮지 않는다
        before: async (user, ctx) => {
          const fromProvider = ctx?.path?.startsWith('/callback/') === true
          if (!('image' in user) && !(fromProvider && 'name' in user)) return
          const data: Record<string, unknown> = { ...user }
          if ('image' in data) data.image = null
          if (fromProvider) delete data.name
          return { data }
        },
      },
    },
    account: {
      create: {
        before: async (account) => (account.providerId === COMPANY_PROVIDER_ID ? { data: { ...account, ...NO_TOKENS } } : undefined),
      },
      update: {
        before: async (account) => (account.providerId === COMPANY_PROVIDER_ID ? { data: { ...account, ...NO_TOKENS } } : undefined),
      },
    },
  },

  user: {
    // 회사 계정 첫 로그인 · 연결 · 다시 로그인마다 임직원 명단을 본다(13-282 ②) — 재직만 들인다. 공급자가 이메일을 확인했다고
    // 하지 않거나(`email_verified`) 같은 이메일이 최고 관리자 계정이면 연결 전에 거절한다(리뷰 296). 거절 사유는 로그인 이력에만 남기고
    // 화면으로는 사유 없는 코드 하나만 보낸다. 회사 계정이 아닌 길(비밀번호)은 여기를 지나지 않는다.
    validateUserInfo: async ({ user, source }, ctx) => {
      if (source.method !== 'oauth' || source.oauth?.providerId !== COMPANY_PROVIDER_ID) return
      const email = typeof user.email === 'string' ? user.email : ''
      const headers = ctx.headers ?? new Headers()
      const emailVerified = (user as { emailVerified?: unknown }).emailVerified === true
      const reason = await checkCompanyAccount({ email, emailVerified, ip: clientIp(headers), userAgent: headers.get('user-agent') })
      if (reason) return { error: COMPANY_DENIED_CODE }
    },
    additionalFields: {
      role: { type: 'string', defaultValue: 'USER', input: false },
      mustChangePassword: { type: 'boolean', defaultValue: false, input: false },
      personId: { type: 'string', required: false, input: false },
    },
  },

  // 값의 정본은 03-flows 1절 "로그인 속도"(R-9). **경로마다 명시한다** — 최상위 값만 두면
  // 라이브러리의 경로 기본값(로그인 10초 3회)이 조용히 이겨, 코드만 읽어서는 실제 값을 알 수 없었다.
  rateLimit: {
    enabled: true,
    window: AUTH_DEFAULT_LIMIT.window,
    max: AUTH_DEFAULT_LIMIT.max,
    customRules: {
      '/sign-in/email': SIGN_IN_LIMIT,
      '/change-password': CHANGE_PASSWORD_LIMIT,
      '/sign-in/social': COMPANY_SIGN_IN_LIMIT,
    },
  },

  // 속도 제한의 열쇠와 세션에 적히는 IP. **설정하지 않으면 X-Forwarded-For 를 읽는다** —
  // 헤더 한 줄로 매번 새 버킷을 받아 속도 제한을 피할 수 있었다(07-pitfalls 53, 절대 규칙 8).
  advanced: {
    ipAddress: { ipAddressHeaders: [CLIENT_IP_HEADER] },
  },

  // 로그인 한 번의 뒤처리 — 로그인 이력·시스템 운영자 IP 거부·기기 등록(03-flows 1·2).
  // after 훅은 비밀번호가 틀려 엔드포인트가 오류를 던져도 불린다. 그 오류가 context.returned 에 있다.
  hooks: {
    // 로그인 길이 검사(03-flows 1 "비밀번호 길이", 8자 — 설정 하한, 13-338 ④). 라이브러리의 로그인은 최소 길이를 보지 않으므로 여기서 본다 — 비밀번호를
    // 맞춰 보기 전에, 세션을 만들기 전에 막는다. 답은 틀린 비밀번호와 같다(401 INVALID_EMAIL_OR_PASSWORD) — 길이 규칙에 걸렸다는 것을
    // 밝히지 않는다. 예외는 검증 환경의 시연 계정 하나(DEMO_MODE 이고 이메일이 DEMO_ADMIN_EMAIL 과 같을 때, core/infra/demo.ts).
    // 흔한 · 유출된 비밀번호 거절(13-305) — 비밀번호 변경을 저장할 때 내장 목록과 맞댄다. 현재 비밀번호를 맞춰 보기 전에 막는다 —
    // 이 답은 새 비밀번호에 대한 것이라 현재 비밀번호를 몰라도 알 수 있는 사실만 밝힌다. 길이도 같은 자리에서 관리자 설정값(13-338)으로 본다 —
    // 화면을 거치지 않은 요청도 막는다. 하한 8자 미만은 라이브러리(minPasswordLength)도 거절한다.
    before: createAuthMiddleware(async (ctx) => {
      if (isPasskeyPath(ctx.path)) return beforePasskey(ctx)
      if (ctx.path === '/change-password') {
        const next = (ctx.body as { newPassword?: unknown } | undefined)?.newPassword
        if (typeof next !== 'string') return
        const min = await passwordMinLength()
        if (isShortPassword(next, min)) {
          throw new APIError('BAD_REQUEST', { message: authText.shortPassword(min), code: SHORT_PASSWORD_CODE })
        }
        if (isCommonPassword(next)) {
          throw new APIError('BAD_REQUEST', { message: authText.commonPassword, code: COMMON_PASSWORD_CODE })
        }
        return
      }
      if (ctx.path !== '/sign-in/email') return
      const body = ctx.body as { email?: unknown; password?: unknown } | undefined
      const password = typeof body?.password === 'string' ? body.password : ''
      const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : null
      if (!isShortForLogin(password) || skipsLengthCheck(email, demoEmail())) return
      const headers = ctx.headers ?? new Headers()
      await onSignIn({ ip: clientIp(headers), userAgent: headers.get('user-agent'), email, ok: false, reason: 'INVALID_EMAIL_OR_PASSWORD' })
      throw new APIError('UNAUTHORIZED', { message: 'Invalid email or password', code: 'INVALID_EMAIL_OR_PASSWORD' })
    }),

    after: createAuthMiddleware(async (ctx) => {
      if (ctx.path.startsWith('/callback/')) return afterCompanyCallback(ctx)
      if (isPasskeyPath(ctx.path)) return afterPasskey(ctx)
      if (ctx.path !== '/sign-in/email') return
      const headers = ctx.headers ?? new Headers()
      const ip = clientIp(headers)
      const userAgent = headers.get('user-agent')
      const raw = (ctx.body as { email?: unknown } | undefined)?.email
      const email = typeof raw === 'string' ? raw.trim().toLowerCase() : null
      const returned = (ctx.context as { returned?: unknown }).returned
      const fresh = ctx.context.newSession

      if (isAPIError(returned) || !fresh) {
        const code = isAPIError(returned) ? (returned.body as { code?: string } | undefined)?.code : undefined
        const reason = code ?? (isAPIError(returned) ? String(returned.statusCode) : 'NO_SESSION')
        await onSignIn({ ip, userAgent, email, ok: false, reason })
        return
      }

      const verdict = await onSignIn({
        ip, userAgent, email, ok: true,
        userId: fresh.user.id,
        role: (fresh.user as { role?: string }).role,
        sessionToken: fresh.session.token,
        deviceToken: ctx.getCookie(DEVICE_COOKIE),
        method: 'password',
        deferToDevice: await multiDeviceOn(),
      })

      if (verdict.deny) {
        // 비밀번호는 맞았지만 들이지 않는다 — 목록 밖의 시스템 운영자, 또는 퇴사로 막힌 계정(03-flows 18).
        // 방금 만든 세션을 지우고 쿠키도 거둔다.
        await ctx.context.internalAdapter.deleteSession(fresh.session.token)
        deleteSessionCookie(ctx)
        // 코드를 단다 — 로그인 화면은 IP_NOT_ALLOWED 일 때만 "허용되지 않은 네트워크" 로 보이고,
        // 그 밖의 403 은 "로그인할 수 없습니다." 다(R-21). 막힌 계정이라는 사실은 밝히지 않는다.
        if (verdict.code === DENIED_CODE) throw new APIError('FORBIDDEN', { message: DENIED_MESSAGE, code: DENIED_CODE })
        throw new APIError('FORBIDDEN', { message: authText.cannotSignIn, code: verdict.code })
      }
      // 해시를 목표 매개변수로 다시 저장한다(13-271, R-221) — 맞춰 본 비밀번호는 이 요청의 본문에만 있다. 들이기로 한 뒤에만,
      // 실패해도 로그인은 그대로 둔다(다음 로그인 때 다시 한다). 로그에는 오류 종류만 남긴다(절대 규칙 9)
      const pw = (ctx.body as { password?: unknown } | undefined)?.password
      if (typeof pw === 'string') {
        await rehashOnSignIn(fresh.user.id, pw).catch((e: unknown) => log.warn({ ...errFields(e) }, '로그인 뒤 해시 재저장 실패'))
      }

      // 멀티 디바이스(13-348 ②) — 비밀번호는 맞고 막히지도 않았다. 세션을 지우고 기기 확인으로 보낸다(화면이 패스키 창을 띄운다)
      if (verdict.step) {
        await toDeviceStep(ctx, fresh.session.token, fresh.user.id, 'password')
        throw stepRequired()
      }
      if (verdict.setDeviceToken) setDeviceCookie(ctx, verdict.setDeviceToken)
    }),
  },
})

type HookCtx = Parameters<Parameters<typeof createAuthMiddleware>[0]>[0]

function setDeviceCookie(ctx: HookCtx, token: string) {
  ctx.setCookie(DEVICE_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 60 * 60 * 24 * 400, // 브라우저가 허용하는 최대(400일)
  })
}

/**
 * 회사 계정에서 돌아온 뒤(`/callback/company`). 세션이 생겼으면 비밀번호 로그인과 같은 뒤처리(로그인 이력 · 퇴사 잠금 · IP 제한 · 기기)를 한다.
 * 들이지 않으면 세션을 지우고 로그인 화면으로 돌려보낸다. 명단 판정으로 거절한 경우는 검사(validateUserInfo)가 이미 이력을 남겼다.
 */
async function afterCompanyCallback(ctx: HookCtx) {
  const fresh = ctx.context.newSession
  if (!fresh) return
  const headers = ctx.headers ?? new Headers()
  const verdict = await onSignIn({
    ip: clientIp(headers), userAgent: headers.get('user-agent'), email: null, ok: true,
    userId: fresh.user.id,
    role: (fresh.user as { role?: string }).role,
    sessionToken: fresh.session.token,
    deviceToken: ctx.getCookie(DEVICE_COOKIE),
    method: 'company',
    deferToDevice: await multiDeviceOn(),
  })
  if (verdict.deny) {
    await ctx.context.internalAdapter.deleteSession(fresh.session.token)
    deleteSessionCookie(ctx)
    const code = verdict.code === DENIED_CODE ? DENIED_CODE : COMPANY_DENIED_CODE
    throw ctx.redirect(`${LOGIN_PATH}?error=${encodeURIComponent(code)}`)
  }
  if (verdict.step) {
    await toDeviceStep(ctx, fresh.session.token, fresh.user.id, 'company')
    throw ctx.redirect(`${LOGIN_PATH}?step=device`)
  }
  await afterCompanySignIn(fresh.user.id)
  if (verdict.setDeviceToken) setDeviceCookie(ctx, verdict.setDeviceToken)
}

export type Session = typeof auth.$Infer.Session
