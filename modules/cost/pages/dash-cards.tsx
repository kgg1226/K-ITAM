import { canManageCost, canSeeCost } from '@/core/domain/auth/policy'
import { RENEW_SOON_DAYS, daysLeftText } from '@/core/domain/day'
import { won } from '@/core/domain/money-view'
import type { PanelProps } from '@/core/slots'
import { showDate } from '@/core/ui/date'
import { FigureCard } from '@/core/ui/figure-card'
import { contractListHref } from '@/core/ui/links'
import { getSoftwareFigures, listRenewals } from '../service'
import { ko } from '../locales/ko'
import { RenewLink } from './renew-link'

const d = ko.dash

/**
 * 대시보드 카드 줄의 비용 카드 셋(03-decisions 13-102, screens.md "대시보드" 카드 줄, 기준 그림 U3) — 소프트웨어 월 환산 ·
 * 소프트웨어 연 비용 · 90일 안 계약 갱신. slot 이 `cost.dashSoftware` 를 보고 부른다. **갱신 카드는 계약을 읽으므로 `cost` 조회까지** —
 * 공개 설정으로 비용 카드만 연 사람에게는 0 이 아니라 그리지 않는다(13-102 "볼 수 없는 카드는 그리지 않는다").
 * 그림의 "지난달 대비" 줄은 넣지 않는다.
 */
export default async function DashCards({ ctx, locale }: PanelProps) {
  const seeContracts = canSeeCost(ctx)
  const canWrite = canManageCost(ctx)
  const [f, renewals] = await Promise.all([
    getSoftwareFigures(ctx),
    seeContracts ? listRenewals(ctx, RENEW_SOON_DAYS) : Promise.resolve(null),
  ])
  const costs = `/${locale}/costs`
  return (
    <>
      <FigureCard label={d.cardMonth} value={won(f.monthKrw)} href={costs} lines={[d.basis(showDate(f.period))]} />
      <FigureCard label={d.cardYear} value={won(f.yearKrw)} href={costs} lines={[d.cardYearSub(f.yearLabel, f.yearContracts)]} />
      {renewals && (
        <FigureCard
          label={d.cardRenew(RENEW_SOON_DAYS)}
          value={d.cardRenewValue(renewals.length)}
          href={`${contractListHref(locale)}?state=renew`}
          // 가까운 순 두 줄(지난 것이 맨 위) — "이름 · 갱신 31일 전"(13-104). 비용 수정 권한이면 줄 끝에 "갱신"(13-166)
          lines={renewals.length > 0
            ? renewals.slice(0, 2).map((r) => (
                <>
                  <span id={`card-${r.contractId}-name`}>{r.name}</span>
                  {d.cardRenewWhen(daysLeftText(ko.dayEvent.renew, r.days))}
                  {canWrite && <RenewLink locale={locale} contractId={r.contractId} id={`card-${r.contractId}-renew`} nameId={`card-${r.contractId}-name`} />}
                </>
              ))
            : [ko.cardRenewNone]}
        />
      )}
    </>
  )
}
