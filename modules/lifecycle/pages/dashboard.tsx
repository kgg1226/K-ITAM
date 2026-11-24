import Link from 'next/link'
import { requireCtx } from '@/core/auth/require-ctx'
import { Panels } from '@/core/ui/panels'
import { getDashboard } from '../service'
import type { OpStatus } from '../dto'
import { ko } from '../locales/ko'

const ORDER: OpStatus[] = ['IN_USE', 'WIPE_REQUIRED', 'IN_STOCK', 'REPAIR', 'DISPOSED']

export default async function DashboardPage(props: { params: Promise<{ locale: string }> }) {
  const ctx = await requireCtx()
  const { locale } = await props.params
  const d = await getDashboard(ctx)
  const assets = `/${locale}/assets`

  return (
    <section className="dash">
      <header className="dash__head">
        <h1>{ko.dashTitle}</h1>
        <p>{ko.dashHelp}</p>
      </header>

      {/* 오늘 할 일 · 비용 카드는 그 일을 가진 모듈의 조각이다(04-architecture). 등록이 없으면 그리지 않는다. */}
      <Panels ctx={ctx} place="dashboard.today" />

      {d.total === 0 ? (
        <p className="dash__empty">{ko.dashEmpty}</p>
      ) : (
        <>
          <div className="dash__cards">
            <Link className="dash__card" href={assets}>
              <span className="dash__label">{ko.dashTotal}</span>
              <strong className="dash__num">{d.total}</strong>
            </Link>
            <Link className="dash__card" href={`${assets}?opStatus=WIPE_REQUIRED`}>
              <span className="dash__label">{ko.dashWipe}</span>
              <strong className="dash__num">{d.wipeRequired}</strong>
            </Link>
            <Link className="dash__card" href={`${assets}?auditUnchecked=1`}>
              <span className="dash__label">{ko.dashAudit}</span>
              <strong className="dash__num">{d.auditUncheckedCount}</strong>
            </Link>
            <Link className="dash__card" href={`${assets}?warranty=month`}>
              <span className="dash__label">{ko.dashWarranty}</span>
              <strong className="dash__num">{d.warrantyThisMonth}</strong>
            </Link>
          </div>

          <h2 className="dash__sub">{ko.dashByStatus}</h2>
          <div className="dash__scroll">
            <table className="dash__table">
              <tbody>
                {ORDER.map((s) => {
                  const n = d.byStatus.find((x) => x.status === s)?.count ?? 0
                  return (
                    <tr key={s}>
                      <td>
                        <span className={`chip chip--${s.toLowerCase()}`}>{ko.opStatus[s]}</span>
                      </td>
                      <td className="dash__bar">
                        <span style={{ width: `${d.total ? (n / d.total) * 100 : 0}%` }} />
                      </td>
                      <td className="dash__num">
                        <Link href={`${assets}?opStatus=${s}`}>{n}</Link>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      <Panels ctx={ctx} place="dashboard.main" />
    </section>
  )
}
