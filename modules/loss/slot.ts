import type { Slot } from '@/core/slots'
import { canJudgeLoss, canReadLoss, canReportLost } from '@/core/domain/auth/policy'
import { ko } from './locales/ko'

// 층 2 — 자산 원장(lifecycle, 층 1)을 reads 로 읽고, 사고 상태는 core/app/asset 을 거쳐 바꾼다.
export const slot: Slot = {
  id: 'loss',
  feature: 'incident',
  layer: 2,
  // 업무 안내의 단계(04-architecture-slots `guideSteps`, flows/core-common 49 "업무 안내" · 리뷰 R-343)
  guideSteps: [
    // 대상 자산을 골라야 하므로 자산 목록으로(자산 상세 ⋯ "사고 신고")
    { task: true, id: 'loss-report', label: ko.lossTaskStep.report, href: '/assets', can: (ctx) => canReportLost(ctx, { holderId: null }) },
    { task: true, id: 'loss-judge', label: ko.lossTaskStep.judge, href: '/incidents', can: canJudgeLoss },
    // 본인 업무 — 본인 상세의 보유 자산 줄에서 신고한다
    { task: true, id: 'my-loss-report', label: ko.lossTaskStep.report, href: (ctx) => (ctx.personId ? `/people/${ctx.personId}` : null), can: (ctx) => ctx.personId !== null },
  ],
  // 오늘 할 일(조치 필요 구역, 13-376 ②) — 판정 대기(13-286 ②, 0건도 보인다). 신고 목록을 볼 수 있는 사람에게만
  today: [
    { zone: 'action', order: 10, can: canReadLoss, load: () => import('./pages/today-loss') },
    // 분실 조치 n건(03-flows 46 "오늘 할 일", 13-325 ② · 13-376 ③) — 무채색, 0 이면 보이지 않는다. 기능 `violation-action`
    { zone: 'action', order: 10.5, can: canReadLoss, feature: 'violation-action', load: () => import('./pages/today-violations') },
  ],
  navs: [
    // 자산 화면의 탭. 같은 asset 표의 사고 상태 축이다(rulebook 04-ui).
    // 신고 화면은 목록을 못 보는 사람(자기 자산 신고)도 들어오므로 경로 끝을 화면 제목으로(R-215).
    {
      label: '보안 사고',
      href: '/incidents',
      order: 10.2,
      group: '/assets',
      can: canReadLoss,
      pages: [{ href: '/incidents/report', label: '보안 사고 신고' }],
    },
    // 조치 필요(03-flows 46, 13-325 ① · 리뷰 R-277) — 보안 사고 다음 탭. 보기는 보안 사고 목록과 같은 사람. 기능 `violation-action`
    { label: '조치 필요', href: '/violations', order: 10.25, group: '/assets', can: canReadLoss, feature: 'violation-action' },
  ],
  jobs: [
    {
      // 30분마다 — 지금 위반인 대상의 열린 줄을 만들고 풀린 줄을 닫는다(03-flows 46 "수집", 05-operations). 기능 `violation-action` 이 꺼지면 돌지 않는다
      name: 'violation-sync',
      feature: 'violation-action',
      cron: '*/30 * * * *',
      run: async () => (await import('./service')).runViolationSync(),
    },
  ],
  // 정기 점검 "보안 위반 조치 검토" 완료 때 남길 건수(04-architecture `checkCounts`, 03-flows 26 · 13-325 ② · 리뷰 R-277). 기능 `violation-action`
  checkCounts: {
    VIOLATION_REVIEW: async () => (await import('./hooks')).violationCounts,
    // 사고 대응 모의훈련(03-flows 26 · 13-343 ④ · 리뷰 R-289). 기능 `incident-drill`
    INCIDENT_DRILL_REVIEW: async () => (await import('./hooks')).drillCounts,
  },
  assetActions: [
    {
      // 종류는 신고 화면에서 고른다(13-286 ①)
      label: '사고 신고',
      href: (id) => `/incidents/report?asset=${id}`,
      order: 10,
      // 자기 자산(관리자는 아무 자산)이고, 판정 중이 아니고, 폐기되지 않았을 때만(03-flows 8).
      can: (ctx, a) => canReportLost(ctx, a) && a.incidentStatus === 'NONE' && a.opStatus !== 'DISPOSED',
      // 본인 임직원 상세의 보유 자산 줄에도(13-408 · 리뷰 R-361)
      onPerson: true,
    },
  ],
}
