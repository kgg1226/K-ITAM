import type { PanelProps } from '@/core/slots'
import { won } from '@/core/domain/money-view'
import { listOrgCosts } from '../service'
import { ko } from '../locales/ko'

const d = ko.dash

/**
 * 조직 화면에서 **고른 조직 하나**의 소프트웨어 월 환산(하위 조직 포함 · 퇴사자 제외, 05-questions U7-1 (ㄱ)).
 * 조직 화면이 좌측 조직도 + 우측 상세가 되면서(U-12e, 03-decisions ⑩ S-4) 전체 조직 표 대신 상세 안에 한 칸으로 온다.
 * 조직도 상세의 셋째 숫자 카드로 그린다 — 금액 · 회사 전체 대비 막대 · "회사의 n% · n명의 시트 몫"(리뷰 R-159).
 * 대시보드 소프트웨어 비용과 같은 공개 범위(`cost.dashSoftware`)를 따른다(07-permissions — 숨김이면 조각이 오지 않는다).
 */
export default async function OrgCosts({ ctx, subjectId }: PanelProps) {
  if (!subjectId) return null
  const rows = await listOrgCosts(ctx)
  const row = rows.find((r) => r.id === subjectId)
  if (!row) return null
  // 회사 전체 = 최상위 조직들의 합 — 조직도 상세의 셋째 숫자 카드(리뷰 R-159, 시안 OrgInfo). 전체가 ₩0 이면 막대 · 비율을 뺀다
  const all = rows.filter((r) => r.depth === 0).reduce((sum, r) => sum + BigInt(r.amountKrw), 0n)
  const amt = BigInt(row.amountKrw)
  const pct = all > 0n ? Number((amt * 1000n) / all) / 10 : null
  return (
    <section className="org-fig org-cost" aria-labelledby="org-cost-title">
      <h2 id="org-cost-title" className="org-fig__label" title={d.orgOneNote}>{d.orgTitle}</h2>
      <p className="org-fig__big"><b className="org-fig__num">{won(row.amountKrw)}</b></p>
      {pct !== null && (
        <div className="org-fig__bar" role="img" aria-label={d.orgShareLabel(won(row.amountKrw), won(all.toString()))}>
          {/* 0 이면 채움을 그리지 않는다(리뷰 R-424) */}
          {amt > 0n && <i style={{ width: `${Math.min(100, pct)}%` }} />}
        </div>
      )}
      <p className="org-fig__sub">{pct !== null ? d.orgShareLine(Math.round(pct), row.people) : d.orgPeopleLine(row.people)}</p>
    </section>
  )
}
