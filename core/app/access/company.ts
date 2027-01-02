// 회사 계정으로 로그인의 기록 · 판정(03-flows 32, 03-decisions 13-282 — 리뷰 R-236). lib/auth.ts 의 검사 · 훅이 부른다.
// Better Auth 를 모르게 두고 값만 받는다(sign-in.ts 와 같은 방식).

import { prisma } from '@/core/infra/db'
import {
  COMPANY_PROVIDER_ID, companyLoginConfig, companyVerdict, discoveryUrlOf,
  type CompanyDenyReason, type CompanyLoginConfig, type CompanyPersonStatus,
} from '@/core/domain/auth/company-login'
import { sameText } from '@/core/infra/text-match'

/** 이 설치처의 회사 계정 설정. `.env` 는 서버가 뜰 때 정해지므로 한 번 읽는다. 꺼져 있으면 null */
let cached: CompanyLoginConfig | null | undefined
export function companyLogin(): CompanyLoginConfig | null {
  if (cached === undefined) cached = companyLoginConfig(process.env)
  return cached
}

/** 회사 계정이 켜져 있는가 — 로그인 화면 · 권한 부여 · 비밀번호 로그인 판정이 같은 값을 본다 */
export const isCompanyLoginOn = () => companyLogin() !== null

/** 같은 이메일(대소문자 무시)의 임직원 */
async function peopleOfEmail(email: string) {
  return prisma.person.findMany({
    where: { email: sameText(email.trim()) },
    select: { id: true, status: true, name: true },
  })
}

/**
 * 회사 계정 첫 로그인 · 연결 · 다시 로그인마다 임직원 명단으로 판정한다. 거절이면 로그인 이력에 `BLOCKED` 와 사유를 남긴다 —
 * 입력한 아이디 칸(`attemptedId`)은 공급자가 알려 준 이메일이다(침해 조사용 예외, 절대 규칙 9). 화면에는 사유를 보이지 않는다.
 */
export async function checkCompanyAccount(input: {
  email: string
  /** 공급자가 준 `email_verified`(ID 토큰 · 사용자 정보). 참이 아니면 거절 */
  emailVerified: boolean
  ip: string | null
  userAgent: string | null
}): Promise<CompanyDenyReason | null> {
  const email = input.email.trim().toLowerCase()
  const [people, superadmin] = await Promise.all([
    peopleOfEmail(email),
    prisma.user.count({ where: { email: sameText(email), role: 'SUPERADMIN' } }),
  ])
  const reason = companyVerdict({
    emailVerified: input.emailVerified,
    superadmin: superadmin > 0,
    statuses: people.map((p) => p.status as CompanyPersonStatus),
  })
  if (reason) {
    await prisma.loginLog.create({
      data: {
        ip: input.ip ?? 'unknown', userAgent: input.userAgent?.slice(0, 400) ?? null,
        attemptedId: email, result: 'BLOCKED', failReason: reason,
      },
    })
  }
  return reason
}

/**
 * 회사 계정 첫 로그인으로 만드는 계정의 `personId` 와 이름 — 같은 이메일의 재직자. 없으면 null(검사가 먼저 막으므로 생기지 않는다).
 * 계정의 이름은 명단의 이름이다 — 공급자가 전송한 이름은 쓰지 않는다(docs/flows/core-login 32 "첫 로그인", 13-438).
 */
export async function activePersonOfEmail(email: string): Promise<{ id: string; name: string } | null> {
  const people = await peopleOfEmail(email)
  const p = people.find((x) => x.status === 'ACTIVE')
  return p ? { id: p.id, name: p.name } : null
}

/**
 * 회사 계정으로 들어온 뒤 — 임시 비밀번호로 만든 계정을 회사 계정에 이은 경우 "비밀번호 변경" 으로 보내지 않는다.
 * 회사 계정의 비밀번호 정책을 따르므로 이 앱의 임시 비밀번호는 쓸 일이 없다.
 */
export async function afterCompanySignIn(userId: string): Promise<void> {
  await prisma.user.updateMany({ where: { id: userId, mustChangePassword: true }, data: { mustChangePassword: false } })
}

export type CompanyLoginStateDto = {
  /** 공급자 이름(`OIDC_PROVIDER_NAME`, 없으면 공급자 주소의 호스트) */
  provider: string
  /**
   * 공급자의 발견 문서를 지금 읽을 수 있는가 — 읽지 못하면 로그인 연결도 공급자를 등록하지 못한다. 거짓이면 상태 줄이 "오류" 다
   * (로그인 연결은 다음 로그인 요청 때 다시 시도한다)
   */
  ready: boolean
  /** 회사 계정으로 마지막 로그인한 때(ISO). 아직 없으면 null */
  lastLoginAt: string | null
}

/**
 * 접속 보안 상태 줄의 값(13-282 ④). 꺼져 있으면 null — 줄을 그리지 않는다. 마지막 로그인은 회사 계정 연결의 갱신 시각이다
 * (로그인마다 공급자의 새 토큰으로 고쳐 쓴다).
 */
export async function findCompanyLoginState(): Promise<CompanyLoginStateDto | null> {
  const cfg = companyLogin()
  if (!cfg) return null
  const last = await prisma.account.findFirst({
    where: { providerId: COMPANY_PROVIDER_ID },
    orderBy: { updatedAt: 'desc' },
    select: { updatedAt: true },
  })
  return { provider: cfg.name, ready: await discoveryReady(cfg.issuer), lastLoginAt: last?.updatedAt.toISOString() ?? null }
}

/**
 * 공급자의 발견 문서를 지금 읽을 수 있는가 — 로그인 연결이 등록에 쓰는 것과 같은 문서다. 공급자 주소가 같고 서명 키 주소가 있어야 한다.
 * 3초를 넘기면 기다리지 않는다. 접속 보안 탭을 열 때만 부른다(06-tech-choices "바깥 주소 허용 목록").
 */
async function discoveryReady(issuer: string): Promise<boolean> {
  try {
    const res = await fetch(discoveryUrlOf(issuer), { signal: AbortSignal.timeout(3000), cache: 'no-store' })
    if (!res.ok) return false
    const doc = (await res.json()) as { issuer?: unknown; jwks_uri?: unknown }
    return typeof doc.jwks_uri === 'string' && typeof doc.issuer === 'string' && doc.issuer.replace(/\/+$/, '') === issuer
  } catch {
    return false
  }
}
