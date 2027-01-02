import { notFound } from 'next/navigation'
import { optionalCtx } from '@/core/auth/require-ctx'
import { isLocale } from '@/core/domain/auth/locale-path'
import { navMatches, navSections, profileMenuOf, taskGuideOf } from '@/core/slots'
import { canReadInbox, isSuperadmin } from '@/core/domain/auth/policy'
import { groupNamesOf } from '@/core/app/access/perms'
import { bellOf } from '@/core/app/notify/inbox'
import { myAccount } from '@/core/app/account/names'
import { frameText, ROLE_LABEL } from '@/core/locales/ko'
import { SidebarNav } from '@/core/ui/sidebar-nav'
import { TopBar } from '@/core/ui/top-bar'
import { Panels } from '@/core/ui/panels'
import { ScrollReturn } from '@/core/ui/scroll-return'

/** 화면 왼쪽 위의 이름 — 제품 이름 K-ITAM(03-decisions 13-132 — U-4 를 바꿈). */
const SERVICE_NAME = 'K-ITAM'

// <html> 과 <body> 는 app/layout.tsx 에만 있다. 여기서 또 렌더하면 중첩된다.
export default async function LocaleLayout(props: LayoutProps<'/[locale]'>) {
  const { locale } = await props.params
  // 지원하지 않는 언어면 404 — proxy.ts 의 같은 확인에 더한 두 번째 확인이다(07-permissions-session "요청 입구 검사의 적용 범위", 13-420)
  if (!isLocale(locale)) notFound()
  // 로그인 화면도 이 레이아웃을 지난다. 세션이 없으면 메뉴 · 상단을 그리지 않는다.
  const ctx = await optionalCtx()
  if (!ctx) {
    return <div className="shell shell--bare">{props.children}</div>
  }

  // 묶음 · 권한 · 경로는 서버가 정한다. 지금 위치 표시만 클라이언트 조각이 한다(rulebook 04-ui).
  const sections = navSections(ctx)
  const matches = navMatches(ctx)
  // IP 제한 설정 권유 띠는 대시보드에만 그린다(2026-11-25, 03-decisions ⑩ S-14 — 03-flows 2 "설정 권유")
  const [bell, me, groups] = await Promise.all([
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
          <span className="side__logo" aria-hidden="true">K</span>
          <strong>{SERVICE_NAME}</strong>
        </div>
        {sections.length === 0 ? (
          <nav aria-label={frameText.mainNav}>
            <p className="empty">{frameText.noModules}</p>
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
          // 업무 안내(리뷰 R-343) — DB 를 읽지 않고 권한 · 기능 · 연결된 임직원으로 판정한다. 화면에는 이름 · 갈 곳만 간다
          tasks={taskGuideOf(ctx)}
          // 머리 자리의 조각(04-architecture `top.actions`) — 의견 보내기(리뷰 R-46). 서버에서 그려 넘긴다
          actions={<Panels ctx={ctx} place="top.actions" locale={locale} />}
        />
        <ScrollReturn />
        <main>
          {props.children}
        </main>
      </div>
    </div>
  )
}
