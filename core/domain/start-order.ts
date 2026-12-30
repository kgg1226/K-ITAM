/**
 * 대시보드 "시작 순서"(flows/core-common 49, 03-decisions 13-396 ① · 리뷰 R-342). 단계의 순서는 이 목록 하나가 정한다 —
 * 단계의 이름 · 주소 · 권한 · 완료 판정은 그 화면을 가진 모듈이 `Slot.guideSteps` 로 등록한다(04-architecture-slots `guideSteps`).
 * 목록의 단계마다 등록이 정확히 하나여야 한다(`tests/arch/guide-steps.test.ts`).
 */
export const START_ORDER = ['classification', 'org-role', 'people', 'asset', 'software', 'contract'] as const

export type StartStepId = (typeof START_ORDER)[number]

/** "숨기기" 가 닫아 둔 목록(`user_pref.dismissedGuides`)에 넣는 열쇠 — 일반 설정 "닫아 둔 안내 n개" 에 들고 "모두 다시 보기" 로 돌아온다 */
export const START_ORDER_GUIDE = 'start-order'

export function isStartStepId(id: string): id is StartStepId {
  return (START_ORDER as readonly string[]).includes(id)
}

/** 완료하지 않은 첫 단계의 자리 — 그 단계만 주 버튼이다. 모두 완료했으면 -1 */
export function nextStartStep(done: readonly boolean[]): number {
  return done.indexOf(false)
}
