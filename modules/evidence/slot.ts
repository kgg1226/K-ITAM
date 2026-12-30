import type { Slot } from '@/core/slots'
import { ko } from './locales/ko'
import { canReadExports } from '@/core/domain/auth/policy'

// 층 3 — 여러 원장을 모아 증적을 만든다. lifecycle(1)·classification·directory(0)·cost(2)를
// reads 로만 읽는다(절대 규칙 3). 자기 표는 export_snapshot 하나다.
export const slot: Slot = {
  id: 'evidence',
  // 내보내기 화면 · 즉시 내보내기는 기본(자산 원장의 내보내기), 월간 묶음 작업만 운영 "월간 내보내기"(03-flows 37)
  feature: 'asset',
  layer: 3,
  // 업무 안내의 단계(04-architecture-slots `guideSteps`, flows/core-common 49 "업무 안내" · 리뷰 R-343)
  guideSteps: [{ task: true, id: 'export', label: ko.evTaskStep.export, href: '/exports', can: canReadExports, feature: 'monthly-export' }],
  navs: [
    { label: '내보내기', href: '/exports', order: 97, can: canReadExports, icon: 'export' },
  ],
  jobs: [
    {
      // 매월 1일 09:00 과 10분 간격 세 번의 재시도(05-operations). 이미 있으면 건너뛴다.
      name: 'export-monthly',
      feature: 'monthly-export',
      cron: '0,10,20,30 9 1 * *',
      run: async () => (await import('./service')).runMonthlyExport(),
    },
    {
      // 놓친 실행 보정 — 전월 묶음이 없으면 만든다. 증적이 한 달 비는 것은 되돌릴 수 없다.
      name: 'export-catch-up',
      feature: 'monthly-export',
      cron: '0 10 * * *',
      run: async () => (await import('./service')).runExportCatchUp(),
    },
    {
      // 만든 뒤 5년이 지난 묶음을 지운다(03-flows 15 "보관과 파기").
      name: 'export-cleanup',
      purge: true,
      feature: 'monthly-export',
      cron: '0 2 * * *',
      run: async () => (await import('./service')).runExportCleanup(),
    },
  ],
}
