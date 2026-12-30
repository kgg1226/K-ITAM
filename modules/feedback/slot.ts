import { canManageFeedback, canSendFeedback } from '@/core/domain/auth/policy'
import type { Slot } from '@/core/slots'
import { ko } from './locales/ko'

// 층 1 — directory(층 0)의 reads 로 적은 사람의 직무만 읽는다. 거를 낱말(이름 · 자산번호 · 시리얼)은 core/app 이 읽는다
// (core 는 어느 표든 읽는다 — 같은 층의 lifecycle 을 부르지 않으려는 것).
// 이 모듈을 부르는 모듈은 없다(CLAUDE.md 모듈 층, 리뷰 R-46).
export const slot: Slot = {
  id: 'feedback',
  feature: 'feedback',
  layer: 1,
  // 업무 안내의 단계(04-architecture-slots `guideSteps`, flows/core-common 49 "업무 안내" · 리뷰 R-343)
  // 화면을 옮기지 않고 의견 보내기 창을 연다(`open` — 머리의 FeedbackDialog 가 GUIDE_OPEN_EVENT 를 듣는다)
  guideSteps: [{ task: true, id: 'feedback', label: ko.fbTaskStep.feedback, open: 'feedback', can: canSendFeedback }],
  navs: [
    // 프로필 메뉴(100 이상) — 관리자 설정(110) 옆(03-decisions 13-71). 최고 관리자만
    { label: '의견함', href: '/feedback', order: 115, can: canManageFeedback, icon: 'feedback' },
  ],
  jobs: [
    {
      // 닫힌 의견(완료 · 반려) 3년 경과 — 지운 건수와 기준일만 change_log 에(03-decisions 13-116, 05-operations "보관 기간 정리 작업")
      name: 'feedback-cleanup',
      purge: true,
      cron: '0 2 * * *',
      run: async () => (await import('./service')).runFeedbackCleanup(),
    },
  ],
  panels: [
    // 머리 오른쪽 위, 프로필 바로 왼쪽(13-71) — 로그인한 누구나
    { place: 'top.actions', order: 10, can: canSendFeedback, load: () => import('./pages/feedback-button') },
  ],
}
