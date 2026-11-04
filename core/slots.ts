// 코어가 모듈을 아는 유일한 지점. 다른 core 파일은 modules 를 import 하지 않는다.
import { slots } from '@/modules'

export type Slot = {
  id: string
  layer: 0 | 1 | 2 | 3
  nav?: { label: string; href: string; order: number }
}

export function navItems() {
  return slots
    .filter((s): s is Slot & { nav: NonNullable<Slot['nav']> } => Boolean(s.nav))
    .map((s) => s.nav)
    .sort((a, b) => a.order - b.order)
}

export function layerOf(id: string): number | null {
  return slots.find((s) => s.id === id)?.layer ?? null
}
