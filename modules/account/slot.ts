import type { ManagedItem, Slot } from '@/core/slots'
import { canManageAccount, canManageJobGrade, canReadJobGrade, canReadSoftware, canSeeField } from '@/core/domain/auth/policy'
import { fields } from './visibility'
import { ko } from './locales/ko'

// 층 1 — 원장을 들고 있다. classification·directory(층 0)만 참조한다.
// 소프트웨어 현황 화면은 좌석과 비용을 함께 보여주는 조합 화면이므로 cost(층 2)가 소유한다.
// 여기에는 계정 관리와 공용계정 화면만 둔다. navs 는 화면을 만들 때 켠다.
export const slot: Slot = {
  id: 'account',
  feature: 'account',
  layer: 1,
  // 이 모듈이 가진 정보의 공개 범위(07-permissions, 단계 U-4)
  visibility: Object.values(fields),
  // 사람들이 관리 책임자로 맡은 소프트웨어(04-architecture "모듈이 core 에 맡기는 것", 단계 U-5). service 를 정적으로 들이지 않는다
  // 공용 계정의 책임자도 함께 넘긴다(단계 U-5b)
  managedBy: async (ctx, personIds) => {
    const { listManagedShared, listManagedSoftware } = await import('./reads')
    const [sw, shared] = await Promise.all([listManagedSoftware(ctx, personIds), listManagedShared(ctx, personIds)])
    const out = new Map<string, ManagedItem[]>()
    for (const [pid, list] of sw) {
      // 관리 책임자 이름(`software.manager`)이 이 사람에게 보이는 맡음만 — 임직원 상세의 "관리하는 소프트웨어 n개" 에 가려진 맡음이
      // 새지 않게(step-U U-12k). 최고 관리자 · 본인(설정 화면)은 늘 보인다
      if (!canSeeField(ctx, fields.manager, { managerId: pid })) continue
      out.set(pid, list.map((s) => ({ kind: 'software' as const, id: s.id, label: s.name, href: `/software/${s.id}` })))
    }
    for (const [pid, list] of shared) {
      out.set(pid, [...(out.get(pid) ?? []), ...list.map((a) => ({ kind: 'shared' as const, id: a.id, label: a.label, href: '/accounts/shared' }))])
    }
    return out
  },
  // 전체 검색의 묶음(04-architecture `search`, 단계 U-10). 목록 화면과 같은 조회 권한 — 지연 로더로 service 를 부른다
  search: [{ kind: 'software', order: 30, can: canReadSoftware, load: async (ctx, q, limit) => (await import('./service')).listSoftwareHits(ctx, q, limit) }],
  // 대시보드 시작 순서의 단계(04-architecture-slots `guideSteps`, flows/core-common 49 · 리뷰 R-342)
  guideSteps: [
    { task: true, id: 'account-assign', label: ko.accTaskStep.accountAssign, href: '/accounts?new=1', can: canManageAccount },
    // 퇴사 정리 상자(임직원 상세)에서 해제한다 — 사람을 골라야 하므로 목록으로
    { task: true, id: 'account-release', label: ko.accTaskStep.accountRelease, href: '/people', can: canManageAccount },
    { task: true, id: 'software-register', label: ko.accTaskStep.softwareRegister, href: '/software?new=1', can: canManageAccount },
  {
    id: 'software', ...ko.softwareStartStep, href: '/software?new=1', can: canManageAccount,
    done: async () => { const { findStartStepState } = await import('./service'); return () => findStartStepState() },
  }],
  navs: [
    // 소프트웨어의 탭이다 — 왼쪽 메뉴의 계정은 로그인 계정(core `/admin/users`)이다. 주소는 그대로 둔다(rulebook 04-ui-menu)
    { label: ko.accountListTitle, href: '/accounts', order: 20.1, group: '/software' },
    // 같은 표(software_account)를 본다. 공용이냐 개인이냐는 그 안의 구분이다. **로그인한 누구나 본다** — 맡은 공용 계정의
    // 명단을 연 1회 실사 때 다시 적어야 하는데 담당자에게만 보이면 그 밖의 책임자는 들어올 길이 없다(01-structure R-25).
    // 화면은 담당자에게 모든 계정을, 그 밖의 사람에게 자기가 맡거나 기다리는 계정만 보인다 — 새로 드러나는 정보는 없다.
    { label: '공용 계정', href: '/accounts/shared', order: 20.2, group: '/software' },
    // 관리자 설정 › 라이선스(05-questions U8-2 (나), 단계 U-8 · 01-structure R-27 — 개인 "일반 설정" 과 겹치지 않게) — 직무 기본 라이선스 자동 요청 켜기 · 끄기. `software` 수정으로 연다.
    // 시안에 없는 탭이라 맨 뒤에 둔다 — 관리자 설정의 첫 탭(회사 정보)이 바뀌지 않게
    {
      label: '라이선스', href: '/settings/admin/license', order: 110.4, group: '/settings/admin', can: canManageAccount, edit: canManageAccount,
    },
  ],
  // 직무 화면의 기본 라이선스 · 임직원 상세의 계정 · 라이선스(04-architecture, 단계 U-8)
  // 대시보드 오늘 할 일(13-376 ④ · 리뷰 R-308) — 다른 화면에만 있던 확인 표시를 모은다. 원래 화면의 표시는 그대로 둔다
  today: [
    { zone: 'action', order: 58, can: canManageAccount, load: () => import('./pages/today-reclaim') },
    { zone: 'check', order: 60, can: canReadSoftware, feature: 'unlisted-apps', load: () => import('./pages/today-unlisted') },
    { zone: 'check', order: 61, can: canManageAccount, feature: 'seat-sync', load: () => import('./pages/today-seat') },
  ],
  // 외부 연동 상태 한 틀(13-383 ⑤ · 리뷰 R-314) — 업무 도구 시트 수집. 최고 관리자만(service 가 본다)
  integrations: [
    { key: 'seat', order: 50, name: ko.todayItems.seatError, feature: 'seat-sync', load: async () => (await import('./service')).getSeatIntegration },
  ],
  panels: [
    // 직무 화면 안이라 화면과 같이 `job_grade` 조회가 있어야 그린다(03-decisions 13-171 ①)
    { place: 'job.detail', order: 10, can: canReadJobGrade, load: () => import('./pages/job-defaults') },
    // 직무 추가 칸 안의 기본 라이선스 고르기(03-decisions 13-59 · 13-93) — 고른 값은 `extra.account` 칸으로 폼에 실린다
    { place: 'job.new', order: 10, can: canManageJobGrade, load: () => import('./pages/job-new-defaults') },
    // 탭 "계정 · 라이선스 n"(03-decisions 13-22) — 건수는 보유 계정 줄 수, 조각과 같은 판정
    {
      place: 'person.detail', order: 20, load: () => import('./pages/person-licenses'),
      tab: {
        key: 'licenses', label: '계정 · 라이선스',
        count: async ({ ctx, subjectId }) => (subjectId ? (await import('./service')).countPersonLicenses(ctx, subjectId) : null),
      },
    },
    // 퇴사 정리 상자의 맡은 것과 아래 한 줄(03-decisions 13-161 · 리뷰 R-68) — 해제할 계정(cost, 15 — 줄마다 월 비용, 13-179 · 리뷰 R-94) 다음.
    // 임직원 화면(층 0)은 자리만 둔다
    { place: 'person.leave', order: 20, load: () => import('./pages/leave-accounts') },
  ],
  // 직무를 만든 같은 트랜잭션에서 기본 라이선스를 쓴다(04-architecture `onCreate`, 03-decisions 13-93). service 를 정적으로 들이지 않는다
  onCreate: { job_role: async () => (await import('./hooks')).onJobRoleCreate },
  // 정기 점검 "계정 검토" 완료 때 함께 남길 건수(04-architecture `checkCounts`, 03-decisions 13-259 · 리뷰 R-197)
  // 도입 소프트웨어 재검토(03-flows 35 · 리뷰 R-239) — 소프트웨어 · 검토 없음 · 조건부 수
  checkCounts: {
    ACCOUNT_REVIEW: async () => (await import('./hooks')).accountReviewCounts,
    SOFTWARE_REVIEW: async () => (await import('./hooks')).softwareReviewCounts,
  },
  // 정기 점검 "도입 소프트웨어 재검토" 줄 덧붙임 — 판정 안 한 원장에 없는 앱 수(04-architecture `checkNotes`, 03-flows 47 · 리뷰 R-301).
  // 기능 "원장에 없는 업무 도구 찾기" 가 꺼져 있으면 service 가 null
  checkNotes: { SOFTWARE_REVIEW: async () => (await import('./service')).countUnlistedAppsNote },
  settings: [
    {
      label: '직무 기본 라이선스 자동 요청', path: '관리자 설정 › 라이선스',
      description: '입사하거나 직무가 변경된 사람에게 기본 라이선스 할당 요청을 자동으로 만들기 — 켜기 · 끄기',
      href: '/settings/admin/license', keywords: ['직무 기본', '기본 라이선스', '자동 요청', '입사'], can: canManageAccount,
    },
  ],
  jobs: [
    {
      // 직무 기본 라이선스 요청(03-flows 21, 05-operations) — 꺼져 있으면 아무것도 하지 않는다
      name: 'account-default-requests',
      cron: '*/10 * * * *',
      run: async () => (await import('./service')).runJobDefaultRequests(),
    },
    {
      // 받는 사람이 퇴사하면 소프트웨어 · 공용 계정의 관리 책임 이관 대기를 거둔다(03-flows 21, 단계 U-8b)
      name: 'account-manager-pending',
      cron: '*/10 * * * *',
      run: async () => (await import('./service')).runAccountManagerPendingCleanup(),
    },
    {
      // 플랜의 달별 좌석 · 단가(05-operations, 03-decisions 13-121 · 13-126, 리뷰 R-38) — 이 달 줄이 없는 단가 플랜에 지난 달 줄을 옮겨 만든다.
      // 매일 00:10(한국 시각)에 돌아 놓친 날을 채운다. 이미 있으면 둔다
      name: 'plan-seat-month',
      cron: '10 0 * * *',
      run: async () => (await import('./service')).runPlanSeatMonth(),
    },
    {
      // 매일 05:50 — 업무 도구(Google Workspace · Microsoft 365) 라이선스 배정을 읽어 시트 할당에 반영(03-flows 41 · 13-349 · 리뷰 R-293).
      // 연결 정보가 없는 공급자는 아무것도 하지 않는다
      name: 'seat-sync',
      feature: 'seat-sync',
      cron: '50 5 * * *',
      run: async () => { await (await import('./service')).runSeatSync() },
    },
    {
      // 매일 02:00 — 수집 실행 기록 1년(05-operations "보관 기간 정리 작업"). 기능이 꺼져 있어도 돈다(13-345)
      name: 'seat-sync-run-cleanup',
      feature: 'seat-sync',
      purge: true,
      cron: '0 2 * * *',
      run: async () => { await (await import('./service')).runSeatSyncCleanup() },
    },
    {
      // 매일 05:55 — 회사 Microsoft 365 계정으로 승인된 외부 앱 중 원장에 없는 것(03-flows 47 · 13-359 · 리뷰 R-301). 시트 자동 반영(05:50) 뒤.
      // Microsoft 연결 정보가 없으면 아무것도 하지 않는다. 끝까지 받지 못한 날은 판정을 건너뛴다
      name: 'unlisted-apps',
      feature: 'unlisted-apps',
      cron: '55 5 * * *',
      run: async () => { await (await import('./service')).runUnlistedApps() },
    },
    {
      // 매일 02:00 — 실행 기록 1년(05-operations "보관 기간 정리 작업"). 기능이 꺼져 있어도 돈다(13-345)
      name: 'unlisted-apps-run-cleanup',
      feature: 'unlisted-apps',
      purge: true,
      cron: '0 2 * * *',
      run: async () => { await (await import('./service')).runUnlistedAppsCleanup() },
    },
  ],
}
