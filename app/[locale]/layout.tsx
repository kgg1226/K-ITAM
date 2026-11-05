import { optionalCtx } from '@/core/auth/require-ctx'
import { navItems } from '@/core/slots'

// <html> 과 <body> 는 app/layout.tsx 에만 있다. 여기서 또 렌더하면 중첩된다.
export default async function LocaleLayout(props: LayoutProps<'/[locale]'>) {
  const { locale } = await props.params
  // 로그인 화면도 이 레이아웃을 지난다. 세션이 없으면 메뉴를 비운다.
  const ctx = await optionalCtx()
  const items = ctx ? navItems(ctx) : []

  return (
    <div className="shell">
      <aside>
        <div className="brand">자산 원장</div>
        <nav>
          {items.length === 0 ? (
            <p className="empty">아직 등록된 모듈이 없습니다</p>
          ) : (
            items.map((i) => (
              <a key={i.href} href={`/${locale}${i.href}`}>{i.label}</a>
            ))
          )}
        </nav>
      </aside>
      <main>{props.children}</main>
    </div>
  )
}
