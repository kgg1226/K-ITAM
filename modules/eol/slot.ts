import type { Slot } from '@/core/slots'

// 층 2 — 자산 원장(lifecycle, 층 1)을 reads 로 읽어 판단한다.
export const slot: Slot = {
  id: 'eol',
  layer: 2,
  navs: [
    // 조회는 전사 공개다 — 확인과 하드웨어 등록만 관리자다(07-permissions).
    { label: '지원 종료', href: '/eol', order: 14 },
  ],
}
