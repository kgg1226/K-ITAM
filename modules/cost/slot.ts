import type { Slot } from '@/core/slots'

// 층 2 — 아래 원장(lifecycle·account)을 읽어 판단한다.
// 소프트웨어 현황 화면은 좌석과 비용을 함께 보여주는 조합 화면이므로 이 모듈이 소유한다.
// 화면은 4-D 에서 붙인다.
export const slot: Slot = {
  id: 'cost',
  layer: 2,
}
