import type { Slot } from '@/core/slots'

// 층 1 — 원장을 들고 있다. classification·directory(층 0)만 참조한다.
// 소프트웨어 현황 화면은 좌석과 비용을 함께 보여주는 조합 화면이므로 cost(층 2)가 소유한다.
// 여기에는 계정 관리와 공용계정 화면만 둔다 — 4-D 에서 navs 를 채운다.
export const slot: Slot = {
  id: 'account',
  layer: 1,
}
