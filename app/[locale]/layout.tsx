import { optionalCtx } from '@/core/auth/require-ctx'
import { navMatches, navSections, tabsOf } from '@/core/slots'
import { shouldSuggestIpGuard } from '@/core/app/access/notice'
import { IpNotice } from '@/core/ui/ip-notice'
import { SidebarNav } from '@/core/ui/sidebar-nav'

// <html> 과 <body> 는 app/layout.tsx 에만 있다. 여기서 또 렌더하면 중첩된다.
export default async function LocaleLayout(props: LayoutProps<'/[locale]'>) {
  const { locale } = await props.params
  // 로그인 화면도 이 레이아웃을 지난다. 세션이 없으면 메뉴를 비운다.
  const ctx = await optionalCtx()
  // 묶음과 권한은 서버가 정한다. 지금 위치 표시만 클라이언트 조각이 한다(rulebook 04-ui).
  const sections = ctx ? navSections(ctx) : []
  const matches = ctx ? navMatches(ctx) : []
  // IP 제한 설정 권유(03-flows 2). 설정 화면이 메뉴에 있을 때만 — 모듈을 지우면 띠도 사라진다.
  const ipHref = ctx ? tabsOf(ctx, '/settings/ip').find((n) => n.href === '/settings/ip')?.href : undefined
  const suggestIp = ipHref ? await shouldSuggestIpGuard(ctx) : false

  return (
    <div className="shell">
      <aside>
        <div className="brand">자산 원장</div>
        {sections.length === 0 ? (
          <nav aria-label="메뉴">
            <p className="empty">아직 등록된 모듈이 없습니다</p>
          </nav>
        ) : (
          <SidebarNav sections={sections} matches={matches} locale={locale} />
        )}
      </aside>
      <main>
        {suggestIp && ipHref && <IpNotice href={`/${locale}${ipHref}`} />}
        {props.children}
      </main>
    </div>
  )
}
