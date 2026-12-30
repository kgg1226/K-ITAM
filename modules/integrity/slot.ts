import type { Slot } from '@/core/slots'
import { canImportAssets, canManageCost, canManageDirectory } from '@/core/domain/auth/policy'
import { ko } from './locales/ko'

/**
 * 자산 › CSV 가져오기 탭을 볼 수 있는가(flows/integrity 14-0 "탭") — `asset` · `directory` · `cost` 가운데 하나라도 수정할 수 있으면.
 * 로그인 이력 조회만 있는 계정은 기록 › 접속 위치 ⋯ 로 연다(탭에는 넣지 않는다)
 */
const canOpenImportTab = (ctx: Parameters<typeof canImportAssets>[0]) => canImportAssets(ctx) || canManageDirectory(ctx) || canManageCost(ctx)

// 층 2 — 자산 원장(lifecycle, 층 1)을 reads 로 읽고, 자산은 core/app/asset 을 거쳐 바꾼다.
// 분류(0)·임직원(0)을 reads 로 읽어 칸을 맞춘다.
export const slot: Slot = {
  id: 'integrity',
  feature: 'csv-upload',
  layer: 2,
  navs: [
    // 자산 화면의 탭. 원장 전체를 고치는 일이다(rulebook 04-ui).
    // 가져오기 다섯 종류를 한 화면에서 선택한다(13-387 · 리뷰 R-322)
    { label: 'CSV 가져오기', href: '/import', order: 10.4, group: '/assets', can: canOpenImportTab },
  ],
  // 가져오기 종류(flows/integrity 14-0) — 이력 · 적용 취소는 자산에만 있다
  imports: [{ kind: 'asset', order: 1, label: ko.importKindAsset, can: canImportAssets, load: () => import('./pages/import-asset') }],
  // 대시보드 시작 순서의 단계(04-architecture-slots `guideSteps`, flows/core-common 49 · 리뷰 R-342)
  guideSteps: [
    { task: true, id: 'import-csv', label: ko.importTaskStep.import, href: '/import', can: canOpenImportTab },
  {
    id: 'asset', label: ko.assetStartStep.label, sub: ko.assetStartStep.sub, button: ko.assetStartStep.button, buttonName: ko.assetStartStep.name,
    href: '/import?kind=asset', can: canImportAssets,
    done: async () => { const { findStartStepState } = await import('./service'); return () => findStartStepState() },
  }],
  jobs: [
    {
      // 원본 1개월 · 묶음·충돌 적용 뒤 3개월(05-operations "보관 기간 정리").
      name: 'import-cleanup',
      purge: true,
      cron: '0 2 * * *',
      run: async () => (await import('./service')).runImportCleanup(),
    },
  ],
}
