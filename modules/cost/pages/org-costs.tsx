import type { PanelProps } from '@/core/slots'
import { won } from '@/core/domain/money-view'
import { listOrgCosts } from '../service'
import { ko } from '../locales/ko'

const d = ko.dash

/**
 * 조직 화면 — 조직별 소프트웨어 월 환산(하위 조직 포함, 05-questions U7-1 (ㄱ)). 대시보드 소프트웨어 비용과 같은 공개 범위
 * (`cost.dashSoftware`)를 따른다(07-permissions).
 */
export default async function OrgCosts({ ctx }: PanelProps) {
  const rows = await listOrgCosts(ctx)
  if (rows.length === 0) return null
  return (
    <section className="card org-costs" aria-labelledby="org-costs-title">
      <h2 id="org-costs-title">{d.orgTitle}</h2>
      <p className="org-costs__help">{d.orgHelp}</p>
      <div className="org-costs__scroll">
        <table className="org-costs__table">
          <thead>
            <tr><th scope="col">{d.orgName}</th><th scope="col">{d.orgPeople}</th><th scope="col">{d.orgTitle}</th></tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td style={{ paddingLeft: `${12 + r.depth * 16}px` }}>{r.name}</td>
                <td className="num">{d.people(r.people)}</td>
                <td className="num">{won(r.amountKrw)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
