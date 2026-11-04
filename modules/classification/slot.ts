import type { Slot } from '@/core/slots'

// 층 0 — 다른 모듈을 참조하지 않는다. CLAUDE.md 의 층 표를 따른다.
export const slot: Slot = {
  id: 'classification',
  layer: 0,
  nav: { label: '분류', href: '/settings/classification', order: 90 },
}
