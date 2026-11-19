// 코어가 모듈을 아는 유일한 지점. 다른 core 파일은 modules 를 import 하지 않는다.
import { slots } from '@/modules'
import type { Ctx } from '@/core/domain/auth/ctx'
import { canReadChangeLog, canReadInbox } from '@/core/domain/auth/policy'

export type NavItem = {
  label: string
  href: string
  order: number
  /**
   * 이 메뉴를 볼 수 있는지. 비우면 전사 공개다.
   * **`policy.ts` 의 `can*` 함수를 그대로 꽂는다** — 역할을 여기서 읽지 않는다.
   * 나중에 커스텀 권한으로 가도 이 줄은 그대로다(07-permissions "앞으로").
   */
  can?: (ctx: Ctx) => boolean
  /**
   * 상위 메뉴의 `href`. 적으면 **사이드바에 올라가지 않고 그 화면의 탭이 된다.**
   * 같은 테이블을 보거나 한 흐름에서 이어지는 화면을 묶는다(rulebook 04-ui).
   * URL 은 그대로 둔다 — 북마크·공유·알림 본문의 링크가 살아 있어야 한다.
   */
  group?: string
}

/**
 * 스케줄 작업. **모듈이 자기 작업을 선언한다** — core 가 모듈을 import 할 수는
 * 없으므로(규칙 4) navs 와 같은 방식으로 여기 모은다.
 */
export type Job = {
  /** 잠금 열쇠이자 로그에 남는 이름. */
  name: string
  /** 5칸 cron. 한국 시각으로 읽는다. */
  cron: string
  run: () => Promise<unknown>
}

export type Slot = {
  id: string
  layer: 0 | 1 | 2 | 3
  /** 화면이 여러 개인 모듈은 여기에 여러 줄을 적는다. */
  navs?: NavItem[]
  /** 날마다 도는 일이 있는 모듈은 여기에 적는다. */
  jobs?: Job[]
  /**
   * 자산 상세에 둘 동작. 위 층 모듈의 동작(분실 신고 등)을 자산 화면(lifecycle, 층 1)에 두려면
   * 자산 화면이 그 모듈을 알아야 해서 규칙 3 에 걸린다. 탭처럼 core 가 모아 준다(rulebook 04-ui).
   */
  assetActions?: AssetAction[]
}

/** 자산 상세가 동작을 가릴 때 보는 최소한의 자산 모양. 모듈이 lifecycle 의 dto 를 모르게. */
export type AssetBrief = {
  id: string
  holderId: string | null
  opStatus: string
  incidentStatus: string
}

export type AssetAction = {
  label: string
  /** 그 모듈의 화면으로 가는 링크. 동작은 링크다 — 확인은 그 화면이 한다. */
  href: (assetId: string) => string
  order: number
  /** `policy.ts` 의 함수와 자산 상태로 보일지를 가린다. */
  can: (ctx: Ctx, asset: AssetBrief) => boolean
}

/**
 * 모듈에 속하지 않는 코어 화면. 로그인·비밀번호 변경처럼 모듈이 아닌 화면이 여기 온다.
 * 모듈 화면과 같은 목록에 섞여 order 로 정렬된다.
 */
const coreNavs: NavItem[] = [
  // 알림함 — 받는 계정마다 한 건씩 들어온다(03-flows 17). 일반 임직원은 알림을 받지 않으므로 메뉴가 없다.
  { label: '알림함', href: '/notifications', order: 2, can: canReadInbox },
  { label: '변경 이력', href: '/settings/changes', order: 95, can: canReadChangeLog },
  // 화면 테마는 개인 설정이라 누구나 연다. 관리자 항목(회사명·권한)이 들어오면 그 칸만 가린다.
  { label: '일반 설정', href: '/settings', order: 99 },
]

/**
 * 사이드바에 올릴 메뉴. **열 수 없는 화면은 올리지 않는다** —
 * 누르면 404 가 나는 줄을 보여 주면 쓸 수 없는 메뉴를 찾아다니게 된다.
 */
export function allNavs(): NavItem[] {
  return [...coreNavs, ...slots.flatMap((s) => s.navs ?? [])]
}

export function navItems(ctx: Ctx): NavItem[] {
  return allNavs()
    // `group` 이 있는 것은 탭이다. 사이드바에 올리면 같은 줄이 두 번 보인다.
    .filter((n) => !n.group)
    .filter((n) => !n.can || n.can(ctx))
    .sort((a, b) => a.order - b.order)
}

/**
 * 사이드바 묶음. **번호대로 정한다** — `rulebook/04-ui.md` 번호대 표의 "사이드바 묶음" 칸이 정본이고
 * `tests/arch/layer.test.ts` 가 맞댄다. 모듈의 `slot.ts` 는 묶음을 고르지 않는다(`NavItem` 에 칸이 없다) —
 * 모듈이 고르면 모듈 하나를 뺄 때 묶음이 비거나 남의 묶음에 끼어든다(04-usage-feedback 3 · 5).
 *
 * `from` 이상 `to` 미만. 어느 묶음에도 들지 않는 번호(99 일반 설정)는 머리 없이 맨 아래에 놓는다.
 */
export const NAV_SECTIONS = [
  { label: '업무', from: 0, to: 80 },
  { label: '기준 정보', from: 80, to: 95 },
  { label: '기록', from: 95, to: 99 },
] as const

export type NavSection = {
  /** 묶음 머리. 어느 묶음에도 들지 않는 꼬리는 null — 머리 없이 구분선만 둔다. */
  label: string | null
  items: { label: string; href: string }[]
}

/** 그 번호가 드는 묶음의 머리. 들지 않으면 null. */
export function sectionOf(order: number): string | null {
  return NAV_SECTIONS.find((s) => order >= s.from && order < s.to)?.label ?? null
}

/** 사이드바에 그릴 묶음. 빈 묶음은 그리지 않는다 — 권한 없는 사람에게 머리만 남지 않게. */
export function navSections(ctx: Ctx): NavSection[] {
  const items = navItems(ctx)
  const out: NavSection[] = NAV_SECTIONS.map((s) => ({
    label: s.label,
    items: items.filter((n) => sectionOf(n.order) === s.label).map(({ label, href }) => ({ label, href })),
  }))
  out.push({ label: null, items: items.filter((n) => sectionOf(n.order) === null).map(({ label, href }) => ({ label, href })) })
  return out.filter((s) => s.items.length > 0)
}

/**
 * 지금 위치를 고르는 표 — 볼 수 있는 화면마다 "이 경로면 어느 사이드바 항목을 표시하나".
 * 탭으로 든 화면은 묶음의 상위 항목을 표시한다(`/contracts` → `/costs`). 경로를 고르는 것은
 * 클라이언트(`core/ui/sidebar-nav.tsx`)지만 **무엇을 볼 수 있는지는 여기서 정한다.**
 */
export function navMatches(ctx: Ctx): { href: string; root: string }[] {
  return allNavs()
    .filter((n) => !n.can || n.can(ctx))
    .map((n) => ({ href: n.href, root: n.group ?? n.href }))
}

/**
 * 그 화면이 속한 묶음의 탭. 묶음의 **상위 화면 자신도 첫 탭으로** 들어간다 —
 * 탭에서 돌아올 길이 없으면 막다른 길이 된다.
 *
 * `href` 는 묶음의 상위 href(`/costs`) 또는 그 묶음에 속한 href(`/contracts`)
 * 둘 다 받는다. 화면이 자기 경로만 알고 부를 수 있어야 한다.
 */
export function tabsOf(ctx: Ctx, href: string): NavItem[] {
  const all = allNavs()
  const self = all.find((n) => n.href === href)
  const root = self?.group ?? href
  const members = all.filter((n) => n.group === root)
  if (members.length === 0) return []
  const head = all.find((n) => n.href === root && !n.group)
  return [...(head ? [head] : []), ...members]
    .filter((n) => !n.can || n.can(ctx))
    .sort((a, b) => a.order - b.order)
}

/**
 * 모듈에 속하지 않는 작업. 환율 수집과 알림 발송·알림 기록 정리는 어느 모듈의 것도 아니다.
 * 함수는 호출 시점에 가져온다 — 여기서 미리 import 하면 스케줄러를 쓰지 않는
 * 요청 경로까지 그 코드를 끌고 간다.
 */
const coreJobs: Job[] = [
  {
    name: 'fx-collect',
    // 매일 11:00 — 고시가 오전에 갱신되므로 그 뒤에 긁는다(05-operations)
    cron: '0 11 * * *',
    run: async () => (await import('@/core/app/fx/koreaexim')).collectFxRates(),
  },
  {
    name: 'os-eol-collect',
    // 매월 1일 03:00 — 종료일은 몇 년 단위라 자주 긁을 이유가 없다(05-operations)
    cron: '0 3 1 * *',
    run: async () => (await import('@/core/app/eol')).collectOsEol(),
  },
  {
    name: 'notify-flush',
    // 1분마다 보낼 것을 집는다
    cron: '* * * * *',
    run: async () => (await import('@/core/app/notify')).flushNotifications(),
  },
  {
    name: 'notification-cleanup',
    // 매일 02:00 — notification_log 1년(05-operations "보관 기간 정리 작업"). 이 표는 core 의 것이라
    // 모듈이 지울 수 없다. 다른 표의 정리는 각자 주인 모듈의 slot.ts 에 있다.
    cron: '0 2 * * *',
    run: async () => (await import('@/core/app/notify')).purgeNotifications(),
  },
  {
    name: 'change-log-cleanup',
    // 매일 02:00 — change_log 3년, 정리 기록(*_PURGE)은 남긴다(05-operations "보관 기간 정리 작업",
    // 03-decisions 5-4 (다)). 이 표도 core 의 것이다.
    cron: '0 2 * * *',
    run: async () => (await import('@/core/app/record/change-log')).purgeChangeLog(),
  },
]

/**
 * 도는 작업 전부. 이름과 시각은 05-operations 의 "스케줄 작업"·"보관 기간 정리 작업" 표를 따른다 —
 * `tests/arch/jobs.test.ts` 가 그 표와 이 목록을 맞댄다(리뷰 01 R-14).
 */
export function allJobs(): Job[] {
  return [...coreJobs, ...slots.flatMap((s) => s.jobs ?? [])]
}

export function layerOf(id: string): number | null {
  return slots.find((s) => s.id === id)?.layer ?? null
}

/** 이 자산 상세에 보일 동작. 화면은 core 만 부르고 상대 모듈을 모른다. */
export function assetActionsOf(ctx: Ctx, asset: AssetBrief): { label: string; href: string }[] {
  return slots
    .flatMap((s) => s.assetActions ?? [])
    .filter((a) => a.can(ctx, asset))
    .sort((a, b) => a.order - b.order)
    .map((a) => ({ label: a.label, href: a.href(asset.id) }))
}
