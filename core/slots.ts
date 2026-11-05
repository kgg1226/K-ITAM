// 코어가 모듈을 아는 유일한 지점. 다른 core 파일은 modules 를 import 하지 않는다.
import { slots } from '@/modules'
import type { Ctx } from '@/core/domain/auth/ctx'
import { canReadChangeLog } from '@/core/domain/auth/policy'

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
}

export type Slot = {
  id: string
  layer: 0 | 1 | 2 | 3
  /** 화면이 여러 개인 모듈은 여기에 여러 줄을 적는다. */
  navs?: NavItem[]
}

/**
 * 모듈에 속하지 않는 코어 화면. 로그인·비밀번호 변경처럼 모듈이 아닌 화면이 여기 온다.
 * 모듈 화면과 같은 목록에 섞여 order 로 정렬된다.
 */
const coreNavs: NavItem[] = [
  { label: '변경 이력', href: '/settings/changes', order: 95, can: canReadChangeLog },
]

/**
 * 사이드바에 올릴 메뉴. **열 수 없는 화면은 올리지 않는다** —
 * 누르면 404 가 나는 줄을 보여 주면 쓸 수 없는 메뉴를 찾아다니게 된다.
 */
export function navItems(ctx: Ctx): NavItem[] {
  return [...coreNavs, ...slots.flatMap((s) => s.navs ?? [])]
    .filter((n) => !n.can || n.can(ctx))
    .sort((a, b) => a.order - b.order)
}

export function layerOf(id: string): number | null {
  return slots.find((s) => s.id === id)?.layer ?? null
}
