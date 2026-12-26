import type { Slot } from '@/core/slots'
import { canManageEol, canReadEol } from '@/core/domain/auth/policy'

// 층 2 — 자산 원장(lifecycle, 층 1)을 reads 로 읽어 판단한다.
export const slot: Slot = {
  id: 'eol',
  feature: 'eol',
  layer: 2,
  navs: [
    // **자산 화면의 탭으로 들어간다.** 사이드바에 따로 올리면 하드웨어 관심사가
    // 소프트웨어·계정 사이에 끼고, 자산 화면 안에서 OS 축으로 보는 목록이다.
    //
    // 배지로 건수를 보여주려면 lifecycle(층 1)이 이 모듈(층 2)을 읽어야 해서
    // 층 규칙에 걸린다. 탭은 core 가 그리므로 lifecycle 이 eol 을 모른다.
    // 이름은 무엇이 끝나는지 붙인다 — "보안 지원 종료"(03-decisions 13-97 · 리뷰 R-52)
    { label: '보안 지원 종료', href: '/eol', order: 10.1, group: '/assets' },
  ],
  // 대시보드 오늘 할 일 "재확인 필요"(확인 필요 구역, 13-376 ④ · 리뷰 R-308) — 확인을 할 수 있는 사람에게만
  today: [{ zone: 'check', order: 62, can: canManageEol, load: () => import('./pages/today-recheck') }],
  // 자산 상세 "라이프사이클" 축의 ◆ 보안 지원 종료(03-decisions 13-252 · 리뷰 R-190 — 예전 "끝나는 날" 가운데 줄, 13-97). 조회는 전사 공개
  // (`canReadEol`)이고 자산은 lifecycle 의 판정으로 읽는다. OS 가 없거나 종료일을 모으기 전이면 값이 없는 것 — ◆ 를 그리지 않는다
  assetDays: async (ctx, assetId) => {
    if (!canReadEol(ctx)) return []
    const { assetEosDays } = await import('./reads')
    return assetEosDays(ctx, assetId)
  },
}
