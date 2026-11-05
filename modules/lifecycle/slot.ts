import type { Slot } from '@/core/slots'

// 층 1 — 층 0 (classification · directory) 만 참조한다.
export const slot: Slot = {
  id: 'lifecycle',
  layer: 1,
  navs: [
    { label: '대시보드', href: '/', order: 1 },
    { label: '자산', href: '/assets', order: 10 },
  ],
}
