import { optionalCtx } from '@/core/auth/require-ctx'
import { navMatches, navSections, profileMenuOf, tabsOf } from '@/core/slots'
import { canReadInbox, isSuperadmin } from '@/core/domain/auth/policy'
import { groupNamesOf } from '@/core/app/access/perms'
import { shouldSuggestIpGuard } from '@/core/app/access/notice'
import { bellOf } from '@/core/app/notify/inbox'
import { myAccount } from '@/core/app/account/names'
import { ROLE_LABEL } from '@/core/locales/ko'
import { IpNotice } from '@/core/ui/ip-notice'
import { SidebarNav } from '@/core/ui/sidebar-nav'
import { TopBar } from '@/core/ui/top-bar'

/** 화면 왼쪽 위의 이름. 저장소 · 코드의 이름(asset-ledger, 자산 원장)은 그대로 둔다(03-decisions U-4). */
const SERVICE_NAME = '자산관리 시스템'

// <html> 과 <body> 는 app/layout.tsx 에만 있다. 여기서 또 렌더하면 중첩된다.
export default async function LocaleLayout(props: LayoutProps<'/[locale]'>) {
  const { locale } = await props.params
  // 로그인 화면도 이 레이아웃을 지난다. 세션이 없으면 메뉴 · 상단을 그리지 않는다.
  const ctx = await optionalCtx()
  if (!ctx) {
    return <div className="shell shell--bare">{props.children}</div>
  }

  // 묶음 · 권한 · 경로는 서버가 정한다. 지금 위치 표시만 클라이언트 조각이 한다(rulebook 04-ui).
  const sections = navSections(ctx)
  const matches = navMatches(ctx)
  // IP 제한 설정 권유(03-flows 2). 설정 화면이 메뉴에 있을 때만 — 모듈을 지우면 띠도 사라진다.
  const ipHref = tabsOf(ctx, '/settings/ip').find((n) => n.href === '/settings/ip')?.href
  const [suggestIp, bell, me, groups] = await Promise.all([
    ipHref ? shouldSuggestIpGuard(ctx) : false,
    canReadInbox(ctx) ? bellOf(ctx) : null,
    myAccount(ctx.userId),
    isSuperadmin(ctx) ? Promise.resolve([]) : groupNamesOf(ctx.userId),
  ])
  // 역할 칸 — 최고 관리자, 아니면 든 권한 그룹 이름(시안 AdminSettings "자산 담당자"), 그룹이 없으면 일반 사용자.
  const roleLabel = isSuperadmin(ctx) ? ROLE_LABEL.SUPERADMIN : groups.join(' · ') || ROLE_LABEL.USER

  return (
    <div className="shell">
      <aside className="side">
        <div className="side__brand">
          <span className="side__logo" aria-hidden="true">자산</span>
          <strong>{SERVICE_NAME}</strong>
        </div>
        {sections.length === 0 ? (
          <nav aria-label="주 메뉴">
            <p className="empty">아직 등록된 모듈이 없습니다.</p>
          </nav>
        ) : (
          <SidebarNav sections={sections} matches={matches} locale={locale} />
        )}
      </aside>
      <div className="shell__main">
        <TopBar
          matches={matches}
          locale={locale}
          bell={bell}
          me={{ name: me?.name || me?.email || '', email: me?.email ?? '', roleLabel }}
          profileMenu={profileMenuOf(ctx)}
        />
        <main>
          {suggestIp && ipHref && <IpNotice href={`/${locale}${ipHref}`} />}
          {props.children}
        </main>
      </div>
    </div>
  )
}
