// 회사 계정으로 로그인(03-flows 32, 03-decisions 13-282 — 리뷰 R-236). 설치처가 `.env` 에 OIDC 공급자를 넣으면 켜진다.
// 공급자는 설치처 설정값이다(13-281) — 표준 OIDC 하나로 구글 · 마이크로소프트 · 그 밖의 공급자를 받는다. 화면에서 고치지 않는다.
// 이 파일은 값과 판정만 둔다(외부 라이브러리 없음, 절대 규칙 5). 연결은 lib/auth.ts, 기록은 core/app/access/company.ts.

/** Better Auth 의 공급자 id. 되돌림 주소가 `{BETTER_AUTH_URL}/api/auth/callback/company` 가 된다(05-operations "외부 연동"). */
export const COMPANY_PROVIDER_ID = 'company'

export type CompanyLoginConfig = {
  /** 공급자 주소(issuer). 끝의 `/` 는 뗀다 — 발견 문서는 `{issuer}/.well-known/openid-configuration` */
  issuer: string
  clientId: string
  clientSecret: string
  /** 접속 보안 상태 줄의 공급자 이름. `OIDC_PROVIDER_NAME` 이 없으면 공급자 주소의 호스트 */
  name: string
}

type Env = Record<string, string | undefined>

/**
 * `.env` 의 세 값(`OIDC_ISSUER` · `OIDC_CLIENT_ID` · `OIDC_CLIENT_SECRET`)이 모두 있을 때만 켠다. 하나라도 비면 꺼짐 —
 * 지금 로그인 화면 그대로다. 공급자 주소는 https 만 받는다 — 같은 서버 안(127.0.0.1 · localhost)만 http 를 받는다(테스트용 가짜 공급자).
 * 주소가 이 규칙에 맞지 않으면 꺼짐으로 본다.
 */
export function companyLoginConfig(env: Env): CompanyLoginConfig | null {
  const issuer = env.OIDC_ISSUER?.trim().replace(/\/+$/, '')
  const clientId = env.OIDC_CLIENT_ID?.trim()
  const clientSecret = env.OIDC_CLIENT_SECRET?.trim()
  if (!issuer || !clientId || !clientSecret) return null
  let url: URL
  try {
    url = new URL(issuer)
  } catch {
    return null
  }
  const loopback = url.hostname === '127.0.0.1' || url.hostname === 'localhost' || url.hostname === '[::1]'
  if (url.protocol !== 'https:' && !(loopback && url.protocol === 'http:')) return null
  const name = env.OIDC_PROVIDER_NAME?.trim() || url.host
  return { issuer, clientId, clientSecret, name }
}

/** 발견 문서 주소 */
export const discoveryUrlOf = (issuer: string) => `${issuer}/.well-known/openid-configuration`

/** 임직원 상태(02-data-model `person.status`) — 이 판정에 필요한 값만 */
export type CompanyPersonStatus = 'ACTIVE' | 'ON_LEAVE' | 'LEFT'

/**
 * 회사 계정 로그인을 거절한 사유. 로그인 이력 `failReason` 에만 남고 화면은 사유를 가리지 않는 한 문장이다(13-282 ②).
 * - `COMPANY_EMAIL_UNVERIFIED` 공급자가 이메일을 확인했다고 하지 않음(`email_verified` 가 참이 아니거나 없음 — 리뷰 296)
 * - `COMPANY_SUPERADMIN` 같은 이메일이 최고 관리자 계정 — 비상용 계정은 공급자에 잇지 않는다(리뷰 296)
 * - `COMPANY_NOT_LISTED` 명단 밖 · `COMPANY_ON_LEAVE` 휴직 · `COMPANY_LEFT` 퇴사
 */
export type CompanyDenyReason =
  | 'COMPANY_EMAIL_UNVERIFIED' | 'COMPANY_SUPERADMIN' | 'COMPANY_NOT_LISTED' | 'COMPANY_ON_LEAVE' | 'COMPANY_LEFT'
export const COMPANY_DENY_REASONS: readonly CompanyDenyReason[] = [
  'COMPANY_EMAIL_UNVERIFIED', 'COMPANY_SUPERADMIN', 'COMPANY_NOT_LISTED', 'COMPANY_ON_LEAVE', 'COMPANY_LEFT',
]

/**
 * 회사 계정으로 들일지 정한다. 순서: 이메일 확인 → 최고 관리자 계정 → 명단.
 * - 공급자가 `email_verified` 를 참으로 주지 않으면 이메일을 믿지 않는다 — 클레임이 없는 공급자도 거절(안전한 쪽).
 *   공급자는 설치처가 고르므로(13-281) 이메일을 사용자가 바꿀 수 있는 공급자에서 남의 계정에 이어지는 것을 막는다.
 * - 같은 이메일의 계정이 최고 관리자면 잇지 않는다 — 비상용 계정은 공급자 장애 · 공급자 쪽 탈취와 떼어 둔다.
 * - 같은 이메일(대소문자 무시)의 임직원 중 재직이 한 명이라도 있으면 들인다 — 같은 이메일로 다시 입사한 경우.
 *   재직이 없으면 휴직 → 퇴사 → 명단 밖 순으로 사유를 고른다.
 */
export function companyVerdict(input: {
  emailVerified: boolean
  superadmin: boolean
  statuses: readonly CompanyPersonStatus[]
}): CompanyDenyReason | null {
  if (!input.emailVerified) return 'COMPANY_EMAIL_UNVERIFIED'
  if (input.superadmin) return 'COMPANY_SUPERADMIN'
  const { statuses } = input
  if (statuses.includes('ACTIVE')) return null
  if (statuses.includes('ON_LEAVE')) return 'COMPANY_ON_LEAVE'
  if (statuses.includes('LEFT')) return 'COMPANY_LEFT'
  return 'COMPANY_NOT_LISTED'
}

/** 회사 계정 로그인 거절을 화면으로 넘기는 코드(로그인 화면 주소 `?error=`). 사유는 싣지 않는다 */
export const COMPANY_DENIED_CODE = 'company_account_denied'

/** 회사 계정이 켜진 설치처에서 비밀번호 로그인을 막은 사유 — 비밀번호 로그인은 비상용 최고 관리자만(13-282 ①) */
export const COMPANY_LOGIN_REQUIRED = 'COMPANY_LOGIN_REQUIRED'
