import type { Slot } from '@/core/slots'

// 층 0 — 다른 모듈을 참조하지 않는다. CLAUDE.md 의 층 표를 따른다.
// 화면이 둘이므로 navs 에 두 줄을 적는다. 하나만 적으면 나머지 화면은 진입점이 없다.
export const slot: Slot = {
  id: 'classification',
  feature: 'classification',
  layer: 0,
  navs: [
    { label: '분류', href: '/settings/classification', order: 90, icon: 'class' },
    { label: '속성 정의', href: '/settings/attributes', order: 91, icon: 'attr' },
  ],
  // 정기 점검 "보조저장매체 실태 점검" 의 대상 — 보조저장매체 표시 분류가 하나도 없으면 줄을 숨긴다(04-architecture `checkTargets`, 13-326 ① · 리뷰 R-278)
  checkTargets: { REMOVABLE_MEDIA_REVIEW: async () => (await import('./reads')).hasRemovableMediaClass },
}
