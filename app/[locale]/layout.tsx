import { optionalCtx } from '@/core/auth/require-ctx'
import { navItems, tabsOf } from '@/core/slots'
import { shouldSuggestIpGuard } from '@/core/app/access/notice'
import { IpNotice } from '@/core/ui/ip-notice'

// <html> 과 <body> 는 app/layout.tsx 에만 있다. 여기서 또 렌더하면 중첩된다.
export default async function LocaleLayout(props: LayoutProps<'/[locale]'>) {
  const { locale } = await props.params
  // 로그인 화면도 이 레이아웃을 지난다. 세션이 없으면 메뉴를 비운다.
  const ctx = await optionalCtx()
  const items = ctx ? navItems(ctx) : []
  // IP 제한 설정 권유(03-flows 2). 설정 화면이 메뉴에 있을 때만 — 모듈을 지우면 띠도 사라진다.
  const ipHref = ctx ? tabsOf(ctx, '/settings/ip').find((n) => n.href === '/settings/ip')?.href : undefined
  const suggestIp = ipHref ? await shouldSuggestIpGuard(ctx) : false

  return (
    <div className="shell">
      <aside>
        <div className="brand">자산 원장</div>
        <nav>
          {items.length === 0 ? (
            <p className="empty">아직 등록된 모듈이 없습니다</p>
          ) : (
            items.map((i, idx) => (
              <div key={i.href}>
                {/* 업무와 설정은 쓰는 빈도가 다르다. 80 위에서 한 번 끊는다(rulebook 04-ui). */}
                {i.order >= 80 && (items[idx - 1]?.order ?? 0) < 80 && <hr className="nav__split" />}
                <a href={`/${locale}${i.href}`}>{i.label}</a>
              </div>
            ))
          )}
        </nav>
      </aside>
      <main>
        {suggestIp && ipHref && <IpNotice href={`/${locale}${ipHref}`} />}
        {props.children}
      </main>
    </div>
  )
}
