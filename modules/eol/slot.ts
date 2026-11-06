import type { Slot } from '@/core/slots'

// 층 2 — 자산 원장(lifecycle, 층 1)을 reads 로 읽어 판단한다.
export const slot: Slot = {
  id: 'eol',
  layer: 2,
  navs: [
    // **자산 화면의 탭으로 들어간다.** 사이드바에 따로 올리면 하드웨어 관심사가
    // 소프트웨어·계정 사이에 끼고, 자산 목록 필터에 이미 지원 종료 축이 있다.
    //
    // 배지로 건수를 보여주려면 lifecycle(층 1)이 이 모듈(층 2)을 읽어야 해서
    // 층 규칙에 걸린다. 탭은 core 가 그리므로 lifecycle 이 eol 을 모른다.
    { label: '지원 종료', href: '/eol', order: 10.1, group: '/assets' },
  ],
}
