import Link from 'next/link'
import type { PanelProps } from '@/core/slots'
import { daysRemainText, daysRemainTone } from '@/core/domain/day'
import { showDate } from '@/core/ui/date'
import { listDueSoon } from '../service'
import { ko } from '../locales/ko'
import { assetHref, contractHref, contractRenewHref, personHref } from '@/core/ui/links'
import { canManageCost } from '@/core/domain/auth/policy'

/**
 * 대시보드 — 곧 만료(screens.md "대시보드", 단계 U-7b). 30일 안에 끝나는 보증 · 계약, 가까운 순 5건. 계약 줄은 `cost`
 * 조회 권한이 있을 때만 있다. 줄을 누르면 자산 상세 · 계약으로 간다. 계약 줄은 비용 수정 권한이면 꼬리표 "계약 갱신" 이 갱신 링크다
 * (03-decisions 13-166 · 13-247, 리뷰 R-72 · R-182) — 앞 계약 값을 채운 등록 화면으로. 이 창의 계약은 갱신 목록(`cost` reads)에서 오므로 일회성 · 해지는 이미 빠졌다.
 *
 * 칸 넷(03-decisions 13-193 ③, screens "표기 다듬기") — **종류 꼬리표**("계약 갱신" · "무상 수리") · 대상 · 날짜 · 남은 날.
 * 남은 날은 "n일 남음" / "n일 지남" 한 꼴(0 은 "오늘") — 지남은 위험색, 7일 안은 경고색. 색만으로 뜻을 전하지 않는다 — 글이 말한다.
 */
export default async function SoonExpiry({ ctx, locale, starting }: PanelProps) {
  const rows = await listDueSoon(ctx)
  const canRenew = canManageCost(ctx)
  // 시작 순서가 보이는 동안 빈 카드는 그리지 않는다(리뷰 R-342)
  if (starting && rows.length === 0) return null
  return (
    <section className="soon-card" aria-labelledby="soon-expiry-title">
      <h2 id="soon-expiry-title">{ko.soonTitle}</h2>
      {rows.length === 0 ? (
        <p className="soon-card__empty">{ko.soonEmpty}</p>
      ) : (
        <table className="soon-card__table">
          <thead>
            <tr>
              <th scope="col">{ko.soonCols.kind}</th><th scope="col">{ko.soonCols.target}</th>
              <th scope="col">{ko.soonCols.on}</th><th scope="col">{ko.soonCols.days}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={`${r.kind}-${r.id}`}>
                <td>
                  {/* 계약 줄은 꼬리표 "계약 갱신" 이 곧 갱신 링크다 — 대상 끝 "갱신" 과 같은 말을 두 번 적지 않는다(03-decisions 13-247, R-182).
                      갱신할 수 없는 사람에게는 꼬리표만 */}
                  {r.kind === 'CONTRACT' && canRenew ? (
                    <Link
                      id={`due-${r.id}-renew`} className="tag tag--info soon-card__kind soon-card__kind--link" href={contractRenewHref(locale, r.id)}
                      aria-labelledby={`due-${r.id}-renew due-${r.kind}-${r.id}-name`}
                    >
                      {ko.soonKind[r.kind]}
                    </Link>
                  ) : (
                    <span className={`tag soon-card__kind${r.kind === 'CONTRACT' ? ' tag--info' : ' tag--quiet'}`}>{ko.soonKind[r.kind]}</span>
                  )}
                </td>
                {/* 이름만 말줄임하고 갱신 링크는 그 밖 — 좁으면 다음 줄로(리뷰 R-63 라). 이름의 전체 글은 title */}
                <td>
                  <div className="soon-card__what">
                    <Link id={`due-${r.kind}-${r.id}-name`} className="soon-card__name" href={r.kind === 'CONTRACT' ? contractHref(locale, r.id) : r.kind === 'EXTERNAL' ? personHref(locale, r.id) : assetHref(locale, r.id)} title={r.label}>
                      {r.label}
                    </Link>
                    {r.autoRenew && <span className="tag tag--quiet">{ko.soonAutoRenew}</span>}
                  </div>
                </td>
                <td className="tnum">{showDate(r.on)}</td>
                <td className={`tnum soon-card__days${daysRemainTone(r.days) ? ` is-${daysRemainTone(r.days)}` : ''}`}>{daysRemainText(r.days)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  )
}
