import { canSeeCost } from '@/core/domain/auth/policy'
import { RENEW_SOON_DAYS } from '@/core/domain/day'
import { won } from '@/core/domain/money-view'
import type { PanelProps } from '@/core/slots'
import { showDate } from '@/core/ui/date'
import { FigureCard } from '@/core/ui/figure-card'
import { contractListHref } from '@/core/ui/links'
import { getSoftwareFigures, listRenewals } from '../service'
import { ko } from '../locales/ko'

const d = ko.dash

/**
 * 대시보드 카드 줄의 비용 카드 셋(03-decisions 13-102, screens.md "대시보드" 카드 줄, 기준 그림 U3) — 소프트웨어 월 환산 ·
 * 소프트웨어 연 비용 · 계약 갱신(13-193 ④ — 예전 "90일 안 계약 갱신"). slot 이 `cost.dashSoftware` 를 보고 부른다. **갱신 카드는 계약을 읽으므로 `cost` 조회까지** —
 * 공개 설정으로 비용 카드만 연 사람에게는 0 이 아니라 그리지 않는다(13-102 "볼 수 없는 카드는 그리지 않는다").
 * 그림의 "지난달 대비" 줄은 넣지 않는다.
 */
export default async function DashCards({ ctx, locale }: PanelProps) {
  const seeContracts = canSeeCost(ctx)
  const [f, renewals] = await Promise.all([
    getSoftwareFigures(ctx),
    seeContracts ? listRenewals(ctx, RENEW_SOON_DAYS) : Promise.resolve(null),
  ])
  const costs = `/${locale}/costs`
  // 갱신일이 지난 계약 — 갱신 목록은 지난 것과 창 안의 것을 함께 준다(03-flows 13 "갱신 임박의 창")
  const past = renewals ? renewals.filter((r) => r.days < 0).length : 0
  return (
    <>
      <FigureCard label={d.cardMonth} value={won(f.monthKrw)} href={costs} lines={[d.basis(showDate(f.period))]} />
      <FigureCard label={d.cardYear} value={won(f.yearKrw)} href={costs} lines={[d.cardYearSub(f.yearLabel, f.yearContracts)]} />
      {renewals && (
        <FigureCard
          label={d.cardRenew}
          value={d.cardRenewValue(renewals.length)}
          href={`${contractListHref(locale)}?state=renew`}
          // 아래 한 줄 "90일 안 n건 · 지난 갱신 n건"(13-193 ④) — 지난 갱신은 위험색, 0 이면 그 말을 뺀다. 줄마다의 계약 이름 · "갱신" 링크는
          // 두지 않는다(적게 적는다) — 큰 숫자가 계약 목록 "90일 안 갱신" 으로 간다
          lines={[
            <>
              {d.cardRenewSoon(RENEW_SOON_DAYS, renewals.length - past)}
              {past > 0 && <> · <span className="figure-card__danger">{d.cardRenewPast(past)}</span></>}
            </>,
          ]}
        />
      )}
    </>
  )
}
