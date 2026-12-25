// 로그인 한 번의 뒤처리 — 로그인 이력, 시스템 운영자 IP 거부, 기기 등록(03-flows 1·2).
// lib/auth.ts 의 훅이 부른다. Better Auth 를 모르게 두고 훅이 값만 넘긴다.
// 자동 차단은 여기서 하지 않는다 — 라이브러리 제한에 걸린 시도는 훅까지 오지 않는다(burst.ts).

import { createHash, randomBytes } from 'node:crypto'
import { prisma } from '@/core/infra/db'
import { deviceLabel } from '@/core/domain/access/device-label'
import { notify } from '@/core/app/notify'
import { checkLoginSpray } from '@/core/app/notify/anomaly'
import { notifiesNewDevice } from '@/core/domain/auth/policy'
import { roleCtx } from '@/core/domain/auth/ctx'
import { isOutsideAllowlist } from './guard'
import { isLoginLocked } from '@/core/app/account/lock'
import { COMPANY_LOGIN_REQUIRED } from '@/core/domain/auth/company-login'
import { isSuperadmin } from '@/core/domain/auth/policy'
import { isCompanyLoginOn } from './company'
import { endOtherSessions, touchDevice } from './multi-device'

/** 기기 쿠키 이름. 원문 토큰은 쿠키에만 있고 표에는 SHA-256 만 남는다(02-data-model). */
export const DEVICE_COOKIE = 'ledger_device'

/** X-Real-IP 가 없을 때(검증 환경의 직접 접속) 로그인 이력에 적는 값. 칸이 비어 있을 수 없다. */
const UNKNOWN_IP = 'unknown'

const sha256 = (v: string) => createHash('sha256').update(v).digest('hex')

export type SignInInput = {
  ip: string | null
  userAgent: string | null
  /** 입력한 이메일. 실패·거부 기록의 `attemptedId` 다 — 침해 조사용 예외(절대 규칙 9). */
  email: string | null
} & (
  | { ok: false; reason: string }
  | {
      ok: true; userId: string; role: string | undefined; sessionToken: string; deviceToken: string | null
      /** 들어온 길 — 비밀번호(기본) · 회사 계정(03-flows 32). 회사 계정이 켜진 설치처의 비밀번호 로그인은 최고 관리자만 */
      method?: 'password' | 'company'
      /**
       * 멀티 디바이스가 켜져 있어 이 로그인은 **비밀번호 단계**다(03-flows 1 "동시 로그인 · 멀티 디바이스" 순서 1, 13-348 ②).
       * 막는 검사만 하고 성공 줄은 남기지 않는다 — 훅이 방금 만든 세션을 지우고 기기 확인으로 보낸다.
       */
      deferToDevice?: boolean
      /** 패스키 + 기기 등록 키로 마친 로그인의 기기(순서 4). 같은 기기의 이전 세션만 끝낸다. 없으면 그 사람의 다른 세션을 모두 끝낸다 */
      deviceKeyId?: string | null
    }
)

export type SignInVerdict =
  /**
   * 비밀번호는 맞았지만 들이지 않는다. 훅이 만든 세션을 지우고 403 을 낸다.
   * `code` 는 응답 본문에 실려 로그인 화면이 문구를 고른다(R-21) — `IP_NOT_ALLOWED` 만 네트워크 문구다.
   */
  | { deny: true; code: 'IP_NOT_ALLOWED' | 'ACCOUNT_LOCKED' | typeof COMPANY_LOGIN_REQUIRED }
  /** 들인다. `setDeviceToken` 이 있으면 새 기기이므로 쿠키를 심는다. */
  | { deny: false; setDeviceToken: string | null; step?: false }
  /** 막지는 않지만 아직 들이지 않는다 — 기기 확인(패스키 + 기기 등록 키)으로 보낸다(멀티 디바이스) */
  | { deny: false; step: true }

export async function onSignIn(input: SignInInput): Promise<SignInVerdict> {
  const ip = input.ip ?? UNKNOWN_IP
  const userAgent = input.userAgent?.slice(0, 400) ?? null

  if (!input.ok) {
    await prisma.loginLog.create({
      data: { ip, userAgent, attemptedId: input.email, result: 'FAIL', failReason: input.reason },
    })
    // 분산 대입 의심(13-311) — IP 를 바꿔 가며 한 계정을 노리는 시도는 IP 차단에 걸리지 않는다. 막지 않고 알리기만 한다
    await checkLoginSpray(input.email)
    return { deny: false, setDeviceToken: null }
  }

  const sessionHash = sha256(input.sessionToken)

  // 퇴사로 막힌 계정 — 비밀번호가 맞아도 들이지 않는다(03-flows 18, F-1). 화면은 "로그인할 수 없습니다." 만
  // 보인다 — 막혔다는 사실을 밝히지 않는다. 비밀번호가 맞은 **뒤**에 묻는다(아래 IP 와 같은 까닭).
  if (await isLoginLocked(input.userId)) {
    await prisma.loginLog.create({
      data: { ip, userAgent, userId: input.userId, sessionHash, result: 'BLOCKED', failReason: 'ACCOUNT_LOCKED' },
    })
    return { deny: true, code: 'ACCOUNT_LOCKED' }
  }

  // 회사 계정이 켜진 설치처 — 아이디 · 비밀번호는 비상용 최고 관리자만(03-flows 32, 13-282 ①). 일반 사용자는 회사 계정으로 들어온다.
  // 비밀번호가 맞은 **뒤**에 묻는다 — 앞에서 막으면 어느 이메일이 최고 관리자인지 드러난다.
  if (input.method !== 'company' && isCompanyLoginOn() && !isSuperadmin(roleCtx(input.userId, input.role))) {
    await prisma.loginLog.create({
      data: { ip, userAgent, userId: input.userId, sessionHash, result: 'BLOCKED', failReason: COMPANY_LOGIN_REQUIRED },
    })
    return { deny: true, code: COMPANY_LOGIN_REQUIRED }
  }

  // 목록 밖의 IP 제한 대상(최고 관리자 · 지정한 사람) — 비밀번호가 맞은 **뒤**에 거부한다. 앞에서 거부하면
  // 이메일만 넣어 봐도 그 계정이 대상인지 드러난다(03-flows 2).
  if (await isOutsideAllowlist({ userId: input.userId, role: input.role }, input.ip)) {
    await prisma.loginLog.create({
      data: { ip, userAgent, userId: input.userId, sessionHash, result: 'BLOCKED', failReason: 'IP_NOT_ALLOWED' },
    })
    return { deny: true, code: 'IP_NOT_ALLOWED' }
  }

  if (input.deferToDevice) return { deny: false, step: true }

  const device = await resolveDevice(input.userId, input.deviceToken, userAgent)
  await prisma.loginLog.create({
    data: {
      ip, userAgent, userId: input.userId, sessionHash, result: 'SUCCESS',
      deviceId: device.id, newDevice: device.token !== null, deviceKeyId: input.deviceKeyId ?? null,
    },
  })
  // 한 사람 한 세션(13-348 ①) — 성공 줄을 남긴 **뒤**에 끝낸다(같은 기기의 이전 세션은 성공 줄의 deviceKeyId 로 찾는다)
  await endOtherSessions({ userId: input.userId, keepToken: input.sessionToken, deviceKeyId: input.deviceKeyId ?? null, ip: input.ip })
  if (input.deviceKeyId) await touchDevice(input.deviceKeyId)

  // 추가 확인은 하지 않는다 — 수단이 붙을 때 정한다(03-flows 1, 2026-11-07). 대신 알린다.
  if (device.token !== null && notifiesNewDevice(roleCtx(input.userId, input.role))) {
    await notify({
      kind: 'NEW_DEVICE',
      href: '/settings/login-log',
      title: `최고 관리자 계정이 새 기기에서 로그인했습니다 — ${device.label}`,
      body: `IP ${ip} 에서 처음 보는 기기(${device.label})로 로그인했습니다. 본인이 아니면 비밀번호를 변경하고 로그인 이력을 확인하십시오.`,
      targetId: device.id,
      dedupeKey: `new-device:${device.id}`,
    })
  }

  return { deny: false, setDeviceToken: device.token }
}

/**
 * 쿠키의 토큰이 이 사용자의 기기면 마지막 접속만 고치고, 아니면 새로 등록한다.
 * **남의 기기 토큰은 내 기기로 치지 않는다** — 같은 브라우저를 두 사람이 쓰면 각자 등록된다.
 */
async function resolveDevice(userId: string, token: string | null, userAgent: string | null) {
  if (token) {
    const found = await prisma.deviceCookie.findUnique({ where: { tokenHash: sha256(token) } })
    if (found && found.userId === userId) {
      await prisma.deviceCookie.update({ where: { id: found.id }, data: { lastSeenAt: new Date() } })
      return { id: found.id, label: found.label, token: null }
    }
  }
  const fresh = randomBytes(32).toString('base64url')
  const label = deviceLabel(userAgent)
  const row = await prisma.deviceCookie.create({
    data: { userId, tokenHash: sha256(fresh), label },
    select: { id: true },
  })
  return { id: row.id, label, token: fresh }
}
