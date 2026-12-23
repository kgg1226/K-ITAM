import { canManageDirectory, canReadDirectory, canReadJobGrade } from '@/core/domain/auth/policy'
import type { Slot } from '@/core/slots'
import { fields } from './visibility'

// 층 0 — 다른 모듈을 참조하지 않는다. CLAUDE.md 의 층 표를 따른다.
export const slot: Slot = {
  id: 'directory',
  feature: 'people',
  layer: 0,
  // 이 모듈이 가진 정보의 공개 범위(07-permissions, 단계 U-4)
  visibility: Object.values(fields),
  // 전체 검색의 묶음(04-architecture `search`, 단계 U-10). 목록 화면과 같은 조회 권한 — 지연 로더로 service 를 부른다
  search: [{ kind: 'person', order: 20, can: canReadDirectory, load: async (ctx, q, limit) => (await import('./service')).listPersonHits(ctx, q, limit) }],
  navs: [
    { label: '임직원', href: '/people', order: 40, icon: 'person' },
    { label: '조직도', href: '/settings/org', order: 80, icon: 'org' },
    // `job_grade` 조회가 있어야 그린다 — 화면 · api 가 같은 판정으로 404 다(03-decisions 13-171 ①)
    { label: '직무 및 보안 등급', href: '/settings/job-roles', order: 85, icon: 'job', can: canReadJobGrade },
  ],
  // 오늘 할 일 "외부 인력 종료 n명"(03-flows 39 · 리뷰 R-254) — 퇴사 처리를 할 사람에게만
  panels: [{ place: 'dashboard.today', order: 35, can: canManageDirectory, load: () => import('./pages/today-external') }],
  // 정기 점검 "교육 이수 확인" 완료 때 함께 남길 건수(04-architecture `checkCounts`, 03-flows 34 · 리뷰 R-238)
  checkCounts: { TRAINING_REVIEW: async () => (await import('./hooks')).trainingReviewCounts },
  jobs: [
    {
      // person.retainUntil 경과 — 지우지 않고 알린다(05-operations "보관 기간 정리 작업").
      name: 'person-retention-remind',
      purge: true,
      cron: '0 2 * * *',
      run: async () => (await import('./service')).runPersonRetentionReminder(),
    },
  ],
}
