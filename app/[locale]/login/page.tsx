// 로그인(screens.md "로그인"). 제목 아래에 회사명(app_setting.companyName)을 보인다(2026-11-24, 05-questions U6-3).
// 로그인 전 화면이라 세션을 읽지 않는다 — 회사명 한 줄과 회사 계정이 켜졌는지만 읽어 입력 조각에 넘긴다.
// 회사 계정에서 거절 · 오류로 돌아오면 주소에 `?error=` 가 붙는다 — 사유를 가리지 않는 한 문장으로만 보인다(03-flows 32, 13-282 ②).
// 만료로 보내진 요청에는 `?next=` 가 붙는다 — 로그인한 뒤 그 화면을 연다(07-permissions-session "로그인한 뒤 표시할 화면", 13-403).
import { connection } from 'next/server'
import { readCompanyName } from '@/core/app/settings/company'
import { isCompanyLoginOn } from '@/core/app/access/company'
import { COMPANY_PROVIDER_ID } from '@/core/domain/auth/company-login'
import { IP_DENIED_CODE } from '@/core/domain/access/sign-in-error'
import { authText } from '@/core/locales/ko'
import { LoginForm } from '@/core/ui/login-form'
import { kstStamp } from '@/core/domain/day'
import { safeNextPath } from '@/core/domain/auth/next-path'
import { loginText } from '@/core/locales/ko'

/** 브라우저 탭 제목 — 화면 머리와 같은 상수(rulebook 04-ui "브라우저 탭 제목", 13-404 · 리뷰 R-357) */
export const metadata = { title: loginText.tabTitle }

export default async function LoginPage(props: { searchParams: Promise<{ error?: string; ended?: string; at?: string; step?: string; next?: string | string[] }> }) {
  // 요청 때 읽는다 — 빌드 때 미리 그리면 DB 가 없는 빌드에서 깨지고, 바꾼 회사명이 보이지 않는다.
  await connection()
  const { error, ended, at, step, next } = await props.searchParams
  const company = isCompanyLoginOn() ? { providerId: COMPANY_PROVIDER_ID } : null
  const initialError = typeof error === 'string' && error ? (error === IP_DENIED_CODE ? authText.denied : authText.companyDenied) : ''
  // 앱이 끝낸 세션(13-348) — proxy 가 `?ended=` 와 끝난 시각 `?at=` 을 붙여 보낸다. 시각은 band 의 title
  const endedAt = typeof at === 'string' && !Number.isNaN(Date.parse(at)) ? kstStamp(new Date(at)) : undefined
  const initialBand = ended === 'elsewhere' ? { text: authText.endedElsewhere, title: endedAt }
    : ended === 'revoked' ? { text: authText.endedRevoked, title: endedAt } : null
  // 로그인한 뒤 열 화면(13-403) — proxy 가 붙인 `?next=` 를 여기서 다시 허용 판정한다. 허용하지 않으면 없는 것으로(대시보드)
  return (
    <LoginForm companyName={await readCompanyName()} company={company} initialError={initialError}
      initialBand={initialBand} deviceStep={step === 'device'} next={safeNextPath(next)} />
  )
}
