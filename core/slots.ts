// 코어가 모듈을 아는 유일한 지점. 다른 core 파일은 modules 를 import 하지 않는다.
import { slots } from '@/modules'

export type NavItem = { label: string; href: string; order: number }

export type Slot = {
  id: string
  layer: 0 | 1 | 2 | 3
  /** 화면이 여러 개인 모듈은 여기에 여러 줄을 적는다. */
  navs?: NavItem[]
}

export function navItems(): NavItem[] {
  return slots
    .flatMap((s) => s.navs ?? [])
    .sort((a, b) => a.order - b.order)
}

export function layerOf(id: string): number | null {
  return slots.find((s) => s.id === id)?.layer ?? null
}
