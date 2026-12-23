import type { Slot } from '@/core/slots'
import { canImportAssets } from '@/core/domain/auth/policy'

// 층 2 — 자산 원장(lifecycle, 층 1)을 reads 로 읽고, 자산은 core/app/asset 을 거쳐 바꾼다.
// 분류(0)·임직원(0)을 reads 로 읽어 칸을 맞춘다.
export const slot: Slot = {
  id: 'integrity',
  feature: 'csv-upload',
  layer: 2,
  navs: [
    // 자산 화면의 탭. 원장 전체를 고치는 일이다(rulebook 04-ui).
    { label: 'CSV 가져오기', href: '/import', order: 10.4, group: '/assets', can: canImportAssets },
  ],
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
