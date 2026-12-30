import { canManageDirectory, canManageJobGrade, canMarkPersonLeft, canReadDirectory, canReadJobGrade } from '@/core/domain/auth/policy'
import type { Slot } from '@/core/slots'
import { fields } from './visibility'
import { ko } from './locales/ko'

// 층 0 — 다른 모듈을 참조하지 않는다. CLAUDE.md 의 층 표를 따른다.
export const slot: Slot = {
  id: 'directory',
  feature: 'people',
  layer: 0,
  // 이 모듈이 가진 정보의 공개 범위(07-permissions, 단계 U-4)
  visibility: Object.values(fields),
  // 전체 검색의 묶음(04-architecture `search`, 단계 U-10). 목록 화면과 같은 조회 권한 — 지연 로더로 service 를 부른다
  search: [{ kind: 'person', order: 20, can: canReadDirectory, load: async (ctx, q, limit) => (await import('./service')).listPersonHits(ctx, q, limit) }],
  // 가져오기 종류(flows/integrity 14-0 · 리뷰 R-322) — 화면은 자산 › CSV 가져오기 한 곳. 임직원 목록 ⋯ 이 이 종류로 연결한다
  // 대시보드 시작 순서의 단계(04-architecture-slots `guideSteps`, flows/core-common 49 · 리뷰 R-342). 조직은 있고 직무가 없으면 판정이 버튼을 "직무 추가" 로 바꾼다
  guideSteps: [
    { task: true, id: 'person-add', label: ko.dirTaskStep.personAdd, href: '/people?new=1', can: canManageDirectory },
    { task: true, id: 'person-leave', label: ko.dirTaskStep.personLeave, href: '/people', can: canMarkPersonLeft },
    { task: true, id: 'person-leave-confirm', label: ko.dirTaskStep.personLeaveConfirm, href: '/people', can: canMarkPersonLeft },
    // 본인 업무 — 로그인 계정에 연결된 임직원의 상세(보유 자산 탭이 처음 탭)
    { task: true, id: 'my-assets', label: ko.dirTaskStep.myAssets, href: (ctx) => (ctx.personId ? `/people/${ctx.personId}` : null), can: (ctx) => ctx.personId !== null },
    {
      id: 'org-role', label: ko.startStep.orgLabel, sub: ko.startStep.orgSub, button: ko.startStep.orgAdd, href: '/settings/org?new=1',
      can: (ctx) => canManageDirectory(ctx) && canManageJobGrade(ctx),
      done: async () => { const { findStartStepState } = await import('./service'); return () => findStartStepState('org-role') },
    },
    {
      id: 'people', label: ko.startStep.peopleLabel, sub: ko.startStep.peopleSub, button: ko.startStep.peopleButton, buttonName: ko.startStep.peopleName,
      href: '/import?kind=people', can: canManageDirectory,
      done: async () => { const { findStartStepState } = await import('./service'); return () => findStartStepState('people') },
    },
  ],
  imports: [
    { kind: 'people', order: 2, label: ko.importKindPeople, can: canManageDirectory, load: () => import('./pages/people-import') },
    { kind: 'training', order: 3, label: ko.importKindTraining, can: canManageDirectory, load: () => import('./pages/training-import') },
  ],
  navs: [
    { label: '임직원', href: '/people', order: 40, icon: 'person' },
    { label: '조직도', href: '/settings/org', order: 80, icon: 'org' },
    // `job_grade` 조회가 있어야 그린다 — 화면 · api 가 같은 판정으로 404 다(03-decisions 13-171 ①)
    { label: '직무 및 보안 등급', href: '/settings/job-roles', order: 85, icon: 'job', can: canReadJobGrade },
  ],
  // 오늘 할 일(13-376 · 리뷰 R-308) — "외부 인력 종료 n명"(조치 필요, 03-flows 39 · R-254) · "임직원 변경 확인"(확인 필요, 13-376 ④) —
  // 퇴사 처리를 할 사람에게만
  today: [
    { zone: 'action', order: 35, can: canManageDirectory, load: () => import('./pages/today-external') },
    { zone: 'check', order: 63, can: canManageDirectory, feature: 'people-sync', load: () => import('./pages/today-people-check') },
  ],
  // 외부 연동 상태 한 틀(13-383 ⑤ · 리뷰 R-314) — 교육 · 서약 · 임직원 자동 수집. 최고 관리자만(service 가 본다)
  integrations: [
    { key: 'training', order: 60, name: ko.todaySyncError.TRAINING, feature: 'training-sync', load: async () => async (ctx) => (await import('./service')).getTrainingIntegration(ctx, 'TRAINING') },
    { key: 'pledge', order: 61, name: ko.todaySyncError.PLEDGE, feature: 'training-sync', load: async () => async (ctx) => (await import('./service')).getTrainingIntegration(ctx, 'PLEDGE') },
    { key: 'people', order: 62, name: ko.todaySyncError.PEOPLE, feature: 'people-sync', load: async () => (await import('./service')).getPeopleIntegration },
  ],
  // 정기 점검 "교육 이수 확인" 완료 때 함께 남길 건수(04-architecture `checkCounts`, 03-flows 34 · 리뷰 R-238)
  // "주요 직무자 재검토" 완료 때 주요 직무자 · 1등급 직무 수(03-flows 26 · 13-301 · 리뷰 R-255)
  checkCounts: {
    TRAINING_REVIEW: async () => (await import('./hooks')).trainingReviewCounts,
    KEY_ROLE_REVIEW: async () => (await import('./hooks')).keyRoleReviewCounts,
  },
  // 정기 점검 "주요 직무자 재검토" 의 대상 — 주요 직무자가 없으면 줄을 숨긴다(04-architecture `checkTargets`, 13-326 ① · 리뷰 R-255)
  checkTargets: {
    KEY_ROLE_REVIEW: async () => {
      const { countKeyRolePeople } = await import('./service')
      return async () => (await countKeyRolePeople()) > 0
    },
  },
  // 정기 점검 "로그 점검" 줄 덧붙임 — 30일 넘은 원장에 없는 이메일(04-architecture `checkNotes`, 13-290 ④ · 리뷰 R-244). 기능 "보안 교육 · 서약 자동 수집"
  checkNotes: { LOG_REVIEW: async () => (await import('./service')).countStaleUnknownEmails },
  jobs: [
    {
      // 매일 05:40 — 교육 플랫폼 · 전자서명 서비스에서 이수 · 서약 기록을 받는다(03-flows 34 · 13-290 · R-244). 공급자가 없으면 아무것도 하지 않는다
      name: 'training-sync',
      feature: 'training-sync',
      cron: '40 5 * * *',
      run: async () => (await import('./service')).runTrainingSync(),
    },
    {
      // 매일 02:00 — 자동 수집 실행 기록 1년(05-operations "보관 기간 정리 작업"). 기능이 꺼져 있어도 돈다(13-345)
      name: 'training-sync-run-cleanup',
      feature: 'training-sync',
      purge: true,
      cron: '0 2 * * *',
      run: async () => (await import('./service')).runTrainingSyncCleanup(),
    },
    {
      // 매일 05:45 — 회사 계정 사용자 목록으로 입사자 등록 · 확인 필요(03-flows 14-3 · 13-357 · 리뷰 R-300). 시트 자동 반영(05:50)보다 먼저.
      // 연결 정보가 없거나 처음 켤 때의 확인을 하지 않았으면 아무것도 하지 않는다
      name: 'people-sync',
      feature: 'people-sync',
      cron: '45 5 * * *',
      run: async () => { await (await import('./service')).runPeopleSync() },
    },
    {
      // 매일 02:00 — 임직원 자동 반영 실행 기록 1년(05-operations "보관 기간 정리 작업"). 기능이 꺼져 있어도 돈다(13-345)
      name: 'people-sync-run-cleanup',
      feature: 'people-sync',
      purge: true,
      cron: '0 2 * * *',
      run: async () => { await (await import('./service')).runPeopleSyncCleanup() },
    },
    {
      // person.retainUntil 경과 — 지우지 않고 알린다(05-operations "보관 기간 정리 작업").
      name: 'person-retention-remind',
      purge: true,
      cron: '0 2 * * *',
      run: async () => (await import('./service')).runPersonRetentionReminder(),
    },
  ],
}
