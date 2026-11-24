import type { Slot } from '@/core/slots'

// 층 3 — 여러 원장을 모아 본다(자산 지도). 지금은 대시보드 "최근 변경" 조각 하나다(04-architecture, 단계 U-7b).
// 흐름도 · 네트워크 구성도는 로드맵 뒤 단계의 일이다.
export const slot: Slot = {
  id: 'asset-map',
  layer: 3,
  panels: [
    { place: 'dashboard.soon', order: 20, load: () => import('./pages/recent-changes') },
  ],
}
