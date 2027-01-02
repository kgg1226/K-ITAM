import type { Slot } from '@/core/slots'
import { canManageCost, canSeeCost, canSeeField } from '@/core/domain/auth/policy'
import { canSeeCostCompare, canSeeFinanceHardware, canSeeFinanceSoftware, canSeeForecast, canWritePurchase, fields } from './visibility'
import { ko } from './locales/ko'

// 층 2 — 아래 원장(lifecycle·account)을 읽어 판단한다.
// 소프트웨어 현황 화면은 좌석과 비용을 함께 보여주는 조합 화면이므로 이 모듈이 소유한다.
export const slot: Slot = {
  id: 'cost',
  // 비용 · 계약 · 소프트웨어 화면이 함께 있는 모듈 — 모두 기본 묶음이라 모듈 기본값 하나로 둔다
  feature: 'cost',
  layer: 2,
  // 이 모듈이 가진 정보의 공개 범위(07-permissions, 단계 U-4)
  visibility: Object.values(fields),
  // 가져오기 종류(flows/integrity 14-0 · 리뷰 R-322) — 화면은 자산 › CSV 가져오기 한 곳. 비용·계약 ⋯ 이 이 종류로 연결한다
  imports: [{ kind: 'purchase', order: 4, label: ko.purchaseImport.kind, can: canManageCost, load: () => import('./pages/purchase-import') }],
  // 자산 상세 "라이프사이클" 축의 왼쪽 끝 = 취득일(03-decisions 13-252 · 리뷰 R-190). "구매 정보" 조각과 같은 판정 — 숨김이면 날을 돌려주지 않는다
  assetDays: async (ctx, assetId) => {
    const { assetAcquiredDays } = await import('./reads')
    return assetAcquiredDays(ctx, assetId)
  },
  // 화면을 만든 것만 켠다. 없는 화면의 메뉴를 먼저 넣으면 깨진 링크가 된다.
  // 대시보드 카드 · 자산 상세 구매 정보 · 조직 비용(04-architecture "화면 조각", 단계 U-7). 대시보드 조각은 `cost` 조회 권한도
  // 그 카드의 공개 설정도 없으면 조각을 부르지 않는다 — 요청 자체가 나가지 않는다(05-questions X-1).
  // 구매 정보는 그 자산의 관리 책임자 열을 따르므로(07-permissions) 조각 안에서 자산을 읽은 뒤 판정한다.
  // 대시보드 시작 순서의 단계(04-architecture-slots `guideSteps`, flows/core-common 49 · 리뷰 R-342)
  guideSteps: [
    { task: true, id: 'asset-purchase', label: ko.costTaskStep.assetPurchase, href: '/assets', can: canManageCost },
    { task: true, id: 'contract-register', label: ko.costTaskStep.contractRegister, href: '/contracts/new', can: canManageCost },
    { task: true, id: 'renew-list', label: ko.costTaskStep.renewList, href: '/finance/renewals', can: canSeeFinanceSoftware },
    { task: true, id: 'renew', label: ko.costTaskStep.renew, href: '/contracts', can: canManageCost },
  {
    id: 'contract', ...ko.contractStartStep, href: '/contracts/new', can: canManageCost,
    done: async () => { const { findStartStepState } = await import('./service'); return () => findStartStepState() },
  }],
  panels: [
    // 카드 줄(03-decisions 13-226 · 13-393 ①) — 월간 비용(5, 전체 너비) → 하드웨어 자산(lifecycle, 10) → 시트 사용 · 내년 예상 · 갱신 일정(20).
    // 월간 비용은 예전 월 환산 카드처럼 `cost.dashSoftware` 만, 나머지 셋은 재무 상세와 같은 판정(`cost` 조회 + `cost.dashSoftware`)
    { place: 'dashboard.cards', order: 5, can: (ctx) => canSeeField(ctx, fields.dashSoftware), load: () => import('./pages/dash-month-cost') },
    { place: 'dashboard.cards', order: 20, can: (ctx) => canSeeFinanceSoftware(ctx), load: () => import('./pages/dash-info') },
    { place: 'asset.detail', order: 10, load: () => import('./pages/asset-purchase') },
    // 자산 등록 칸의 "취득일"(03-decisions 13-198 · 리뷰 R-112) — 자산 상세 "구매 정보" 의 입력 칸과 같은 판정일 때만. 새 자산은 관리 책임자가 없다
    { place: 'asset.new', order: 10, can: (ctx) => canWritePurchase(ctx, null), load: () => import('./pages/asset-new-acquired') },
    { place: 'org.summary', order: 10, can: (ctx) => canSeeField(ctx, fields.dashSoftware), load: () => import('./pages/org-costs') },
    // 퇴사 정리 상자의 해제할 계정(03-decisions 13-179 · 리뷰 R-94) — 회수할 자산(lifecycle, 10)과 맡은 것(account, 20) 사이. 줄마다 월 비용을
    // 붙이려고 금액을 가진 이 모듈이 그린다. 줄은 누구에게나(account 의 판정 그대로), 금액만 `cost.amount` 가 보일 때 — 조각 안에서 가린다
    { place: 'person.leave', order: 15, load: () => import('./pages/leave-accounts') },
  ],
  // 소비자물가 수집(05-operations "소비자물가 수집", 03-decisions 13-189, 리뷰 R-101) — 매월 20일 11:00. 키가 없으면 아무것도 하지 않는다
  jobs: [
    { name: 'cpi-collect', cron: '0 11 20 * *', run: async () => (await import('./service')).runCpiCollect() },
    // 클라우드 사용료 수집 · 반영(03-flows 38 · 리뷰 R-288) — 매일 05:20(새벽, 03-flows 38). 연동하지 않은 설치처는 아무것도 하지 않는다
    { name: 'cloud-bill', cron: '20 5 * * *', run: async () => { await (await import('./service')).runCloudBill() } },
  ],
  // 자산을 만든 같은 트랜잭션에서 등록 칸의 취득일을 개별 취득일로 쓴다(04-architecture `onCreate`, 03-decisions 13-198). service 를 정적으로 들이지 않는다
  onCreate: { asset: async () => (await import('./hooks')).onAssetCreate },
  // 외부자 보안 이행 점검(03-flows 26 · 44, 13-323 · 리뷰 R-275) — 유효 계약의 보안 조항 결과별 수. 기능 `vendor-security`(업무 정의 `feature`)
  checkCounts: {
    VENDOR_SECURITY_REVIEW: async () => (await import('./hooks')).vendorSecurityCounts,
  },
  // 유효 계약(월 · 연 결제, 해지 · 보관 · 갱신 없음)이 한 건이라도 있는가
  checkTargets: {
    VENDOR_SECURITY_REVIEW: async () => {
      const { countLiveSecurityContracts } = await import('./service')
      return async () => (await countLiveSecurityContracts()) > 0
    },
  },
  // 업체 이름 제안(04-architecture `vendorNames`, 03-flows 45 · 리뷰 R-276) — 자산 "작업 기록" 창의 외부 업체 칸(lifecycle 은 층 1 이라 계약을 읽지 못한다)
  vendorNames: async () => (await import('./service')).listVendorNames,
  navs: [
    // 소프트웨어 현황은 전사 공개다 — 비용 열만 빠진다(07-permissions).
    { label: '소프트웨어', href: '/software', order: 20, icon: 'software' },
    // 비용·계약의 탭 한 줄(screens/cost "비용·계약의 탭", 03-decisions 13-393 ② · 리뷰 R-336) — 월별 비용 · 비교 · 계약 · 갱신 예정 · 미사용 시트 ·
    // 감가상각 · 내년 예상. 주소는 그대로다. `can` 은 그 화면 · service 의 404 와 같은 함수(visibility.ts)
    // 팀별 1인당 비용은 탭이 아니라 비교 탭의 하위 화면이다 — 사이드바는 비용·계약, 상단 경로의 끝은 그 화면 제목
    { label: '비교', href: '/costs?tab=compare', order: 30.05, can: canSeeCostCompare, group: '/costs', pages: [{ href: '/finance/team-cost', label: ko.finx.team.title }] },
    // 계약은 비용의 원천이라 비용 화면의 탭으로 둔다(rulebook 04-ui).
    { label: '계약', href: '/contracts', order: 30.1, can: canSeeCost, group: '/costs' },
    { label: '갱신 예정', href: '/finance/renewals', order: 30.2, can: canSeeFinanceSoftware, group: '/costs' },
    { label: '미사용 시트', href: '/finance/idle-seats', order: 30.3, can: canSeeFinanceSoftware, group: '/costs' },
    { label: '감가상각', href: '/finance/hardware', order: 30.4, can: canSeeFinanceHardware, group: '/costs' },
    { label: '내년 예상', href: '/finance/forecast', order: 30.5, can: canSeeForecast, group: '/costs' },
    { label: '비용·계약', href: '/costs', order: 30, can: canSeeCost, tab: '월별 비용', icon: 'cost' },
  ],
}
