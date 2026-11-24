import Link from 'next/link'
import { requireCtx } from '@/core/auth/require-ctx'
import { Panels } from '@/core/ui/panels'
import { getDashboard } from '../service'
import type { OpStatus } from '../dto'
import { ko } from '../locales/ko'

const ORDER: OpStatus[] = ['IN_USE', 'IN_STOCK', 'WIPE_REQUIRED', 'REPAIR', 'DISPOSED']

/**
 * 대시보드(screens.md "대시보드", 시안 `Main.png`). 오늘 할 일 카드 · 곧 만료 · 최근 변경 · 비용 카드는 그 일을 가진 모듈의 조각이다
 * (04-architecture, 단계 U-7 · U-7b) — 이 화면은 자리만 두고, 자산 상태 막대만 그린다. 등록이 없으면 그 자리를 그리지 않는다.
 */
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

      <div className="dash__today">
        <Panels ctx={ctx} place="dashboard.today" locale={locale} />
      </div>

      <div className="dash__soon">
        <Panels ctx={ctx} place="dashboard.soon" locale={locale} />
      </div>

      <div className="dash__main">
        <Panels ctx={ctx} place="dashboard.main" locale={locale} />
      </div>

      <section className="dash__status" aria-labelledby="dash-status">
        <h2 id="dash-status" className="dash__sub">{ko.dashByStatus}</h2>
        {d.total === 0 ? (
          <p className="dash__empty">{ko.dashEmpty}</p>
        ) : (
          <>
            <div className="dash__stack" role="img" aria-label={ORDER.map((s) => `${ko.opStatus[s]} ${d.byStatus.find((x) => x.status === s)?.count ?? 0}`).join(', ')}>
              {ORDER.map((s) => {
                const n = d.byStatus.find((x) => x.status === s)?.count ?? 0
                return n > 0 ? <span key={s} className={`dash__seg dash__seg--${s.toLowerCase()}`} style={{ flexGrow: n }} /> : null
              })}
            </div>
            <ul className="dash__legend">
              {ORDER.map((s) => (
                <li key={s}>
                  <i className={`dash__dot dash__seg--${s.toLowerCase()}`} aria-hidden />
                  <Link href={`${assets}?opStatus=${s}`}>
                    {ko.opStatus[s]} <b>{d.byStatus.find((x) => x.status === s)?.count ?? 0}</b>
                  </Link>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
    </section>
  )
}
