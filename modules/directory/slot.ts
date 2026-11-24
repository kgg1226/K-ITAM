import type { Slot } from '@/core/slots'
import { fields } from './visibility'

// 층 0 — 다른 모듈을 참조하지 않는다. CLAUDE.md 의 층 표를 따른다.
export const slot: Slot = {
  id: 'directory',
  layer: 0,
  // 이 모듈이 가진 정보의 공개 범위(07-permissions, 단계 U-4)
  visibility: Object.values(fields),
  navs: [
    { label: '임직원', href: '/people', order: 40, icon: 'person' },
    { label: '조직', href: '/settings/org', order: 80, icon: 'org' },
    { label: '직무 및 보안 등급', href: '/settings/job-roles', order: 85, icon: 'job' },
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
