import type { Slot } from '@/core/slots'

// 층 0 — 다른 모듈을 참조하지 않는다. CLAUDE.md 의 층 표를 따른다.
export const slot: Slot = {
  id: 'directory',
  layer: 0,
  navs: [
    { label: '임직원', href: '/people', order: 40 },
    { label: '조직', href: '/settings/org', order: 80 },
    { label: '직무와 등급', href: '/settings/job-roles', order: 85 },
  ],
  jobs: [
    {
      // person.retainUntil 경과 — 지우지 않고 알린다(05-operations "보관 기간 정리 작업").
      name: 'person-retention-remind',
      cron: '0 2 * * *',
      run: async () => (await import('./service')).runPersonRetentionReminder(),
    },
  ],
}
