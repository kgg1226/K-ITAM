import type { PanelProps } from '@/core/slots'
import { TodayCard } from '@/core/ui/today-card'
import { assetListHref } from '@/core/ui/links'
import { canSeeEndpointIntegration, countNoncompliant, endpointConfigured, endpointIntegration } from '@/core/app/endpoint/read'
import { endpointText as t } from '@/core/locales/ko'

/**
 * 오늘 할 일 "보안 미준수 n대"(→ 자산 목록 `?security=fail`) · "PC 보안 상태 수집 실패"(03-decisions 13-278 ④ · 리뷰 R-231).
 * 연동하지 않은 설치처는 둘 다 없다. 미준수는 0 이면 그리지 않는다(무채색, 숫자만 주황). 수집 실패는 2일 넘게 이어질 때만,
 * 연동 설정 권한자(최고 관리자)에게만 무채색 원으로 — 누르면 일반 설정 › 외부 연동 줄.
 */
export default async function TodayEndpoint({ ctx, locale }: PanelProps) {
  if (!endpointConfigured()) return null
  const [n, integ] = await Promise.all([
    countNoncompliant(),
    canSeeEndpointIntegration(ctx) ? endpointIntegration() : Promise.resolve(null),
  ])
  return (
    <>
      {n > 0 && (
        <TodayCard tone={null} numWarn label={t.todayLabel} count={n} sub={t.todaySub} href={assetListHref(locale, { security: 'fail' })} />
      )}
      {integ?.state === 'FAILING' && integ.warn && (
        <TodayCard tone={null} label={t.failTodayLabel} count={integ.days} sub={t.failTodaySub(integ.days)} href={`/${locale}/settings#integrations`} />
      )}
    </>
  )
}
