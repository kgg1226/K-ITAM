import Link from 'next/link'
import { requireCtx } from '@/core/auth/require-ctx'
import { shouldSuggestIpGuard } from '@/core/app/access/notice'
import { IP_GUIDE } from '@/core/app/settings/prefs'
import { tabsOf } from '@/core/slots'
import { IpNotice } from '@/core/ui/ip-notice'
import { PageHead } from '@/core/ui/page-head'
import { Panels } from '@/core/ui/panels'
import { getDashboard } from '../service'
import type { OpStatus } from '../dto'
import { ko } from '../locales/ko'
import { assetListHref } from '@/core/ui/links'

const ORDER: OpStatus[] = ['IN_USE', 'IN_STOCK', 'WIPE_REQUIRED', 'REPAIR', 'DISPOSED']

/**
 * 대시보드(screens.md "대시보드", 시안 Ex01). 오늘 할 일 카드 · 카드 줄 · 곧 만료 · 최근 변경 · 비용 카드는 그 일을 가진 모듈의 조각이다
 * (04-architecture, 단계 U-7 · U-7b) — 이 화면은 자리만 두고, 자산 상태 막대만 그린다. 등록이 없으면 그 자리를 그리지 않는다.
 * 머리 아래에 IP 제한 안내 띠(단계 U-12b) — 다른 화면에는 없다. 머리에 주 버튼은 없다 — 자산 등록은 자산 화면에서 한다(03-decisions 13-58, 리뷰 R-41).
 */
export default async function DashboardPage(props: { params: Promise<{ locale: string }> }) {
  const ctx = await requireCtx()
  const { locale } = await props.params
  // IP 제한 안내 띠는 대시보드에만(2026-11-25, 03-decisions ⑩ S-14). 설정 화면이 메뉴에 있을 때만 — 모듈을 지우면 띠도 사라진다.
  const ipHref = tabsOf(ctx, '/settings/ip').find((n) => n.href === '/settings/ip')?.href
  const [d, suggestIp] = await Promise.all([getDashboard(ctx), ipHref ? shouldSuggestIpGuard(ctx) : false])
  const assets = assetListHref(locale)

  return (
    <section className="dash">
      <PageHead title={ko.dashTitle} desc={ko.dashHelp} />

      {suggestIp && ipHref && <IpNotice href={`/${locale}${ipHref}`} guideKey={IP_GUIDE} />}

      <div className="dash__today">
        <Panels ctx={ctx} place="dashboard.today" locale={locale} />
      </div>

      {/* 카드 줄 넷 — 하드웨어 자산 · 소프트웨어 월 환산 · 소프트웨어 연 비용 · 90일 안 계약 갱신(03-decisions 13-102, 기준 그림 U3).
          볼 수 없는 카드는 조각이 그리지 않는다 */}
      <div className="dash__figures">
        <Panels ctx={ctx} place="dashboard.cards" locale={locale} />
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
                  <Link href={`${assets}?status=${s}`}>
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
