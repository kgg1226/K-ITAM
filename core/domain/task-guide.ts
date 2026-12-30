/**
 * 상단 검색 칸 · 프로필 메뉴 · 시작 순서 카드의 "업무 안내"(flows/core-common 49 "업무 안내", 03-decisions 13-396 ② · 리뷰 R-343).
 * 업무와 단계의 순서는 이 목록 하나가 정한다 — 단계의 이름 · 주소 · 권한은 그 화면을 가진 모듈이 `Slot.guideSteps` 로 등록한다
 * (04-architecture-slots `guideSteps`). 목록의 단계마다 등록이 정확히 하나여야 한다(`tests/arch/guide-steps.test.ts`).
 *
 * `self` 업무(본인 업무)는 관리 업무 "분실" 이 보이지 않는 사람에게만 목록 끝에 붙는다(flows 49).
 */
export const TASK_GUIDE = [
  { id: 'join', steps: ['person-add', 'asset-assign', 'account-assign'] },
  { id: 'leave', steps: ['person-leave', 'asset-return', 'account-release', 'person-leave-confirm'] },
  { id: 'buy-device', steps: ['asset-register', 'asset-purchase'] },
  { id: 'buy-software', steps: ['software-register', 'contract-register', 'account-assign'] },
  { id: 'renew', steps: ['renew-list', 'renew'] },
  { id: 'loss', steps: ['loss-report', 'loss-judge'] },
  { id: 'monthly-report', steps: ['export'] },
  { id: 'bulk', steps: ['import-csv'] },
  { id: 'my-assets', self: true, steps: ['my-assets', 'feedback'] },
  { id: 'my-loss', self: true, steps: ['my-assets', 'my-loss-report'] },
] as const satisfies readonly { id: string; self?: true; steps: readonly string[] }[]

export type TaskId = (typeof TASK_GUIDE)[number]['id']

/** 본인 업무를 붙일지 정하는 관리 업무 — 이 업무가 보이면 본인 업무는 뺀다(flows 49) */
export const SELF_TASKS_UNLESS: TaskId = 'loss'

/** 목록에 든 단계 이름 전부(중복 없이) — 구조 테스트가 등록과 맞춘다 */
export const TASK_STEP_IDS: readonly string[] = [...new Set(TASK_GUIDE.flatMap((t) => [...t.steps]))]

/**
 * 화면이 받는 단계 하나 — 이름과 갈 곳뿐이다(절대 규칙 2). `href` 는 앞에 `/{locale}` 을 붙일 주소,
 * `open` 은 화면을 옮기지 않고 여는 창의 이름(의견 보내기 — 04-architecture-slots `guideSteps`). 둘 중 하나만 있다.
 */
export type TaskStepView = { id: string; label: string; href?: string; open?: string }
export type TaskView = { id: string; name: string; steps: TaskStepView[] }

/**
 * 등록과 판정을 거친 단계로 업무를 꾸린다 — `step(id)` 가 null 이면 그 단계는 이 사람에게 보이지 않는다.
 * 단계가 하나도 남지 않은 업무는 이름도 빼고, 본인 업무는 `SELF_TASKS_UNLESS` 가 보이지 않고 로그인 계정에 연결된 임직원이
 * 있을 때(`hasPerson`)만 붙인다.
 */
export function buildTasks(
  names: Readonly<Record<TaskId, string>>,
  step: (id: string) => TaskStepView | null,
  hasPerson: boolean,
): TaskView[] {
  const build = (t: (typeof TASK_GUIDE)[number]): TaskView | null => {
    const steps = t.steps.map(step).filter((s): s is TaskStepView => s !== null)
    return steps.length > 0 ? { id: t.id, name: names[t.id], steps } : null
  }
  const managed = TASK_GUIDE.filter((t) => !('self' in t)).map(build).filter((t): t is TaskView => t !== null)
  if (!hasPerson || managed.some((t) => t.id === SELF_TASKS_UNLESS)) return managed
  const self = TASK_GUIDE.filter((t) => 'self' in t).map(build).filter((t): t is TaskView => t !== null)
  return [...managed, ...self]
}

/** 비교용으로 다듬은 글 — 대소문자 · 공백을 구분하지 않는다(리뷰 R-343) */
export function foldTaskText(s: string): string {
  return s.toLowerCase().replace(/\s+/g, '')
}

/**
 * 검색어에 맞는 업무 — 두 글자부터, 업무 이름 또는 단계 이름에 검색어가 들면 그 업무 전체(screens "업무 안내").
 * 두 글자에 못 미치면 빈 목록이다(빈 칸 · 한 글자일 때의 "업무 전체" 는 부르는 쪽이 정한다).
 */
export function matchTasks(tasks: readonly TaskView[], q: string): TaskView[] {
  const term = foldTaskText(q)
  if ([...term].length < 2) return []
  return tasks.filter((t) => foldTaskText(t.name).includes(term) || t.steps.some((s) => foldTaskText(s.label).includes(term)))
}

/**
 * 화면을 옮기지 않는 단계가 보내는 `window` 이벤트 이름 — detail 은 창 이름(`TaskStep.open`). 그 창을 가진 모듈의 조각이 듣는다
 * (의견 보내기 — core 는 feedback 을 import 하지 않는다, 04-architecture-slots `guideSteps`)
 */
export const GUIDE_OPEN_EVENT = 'kitam:guide-open'

/** 프로필 메뉴 · 시작 순서 카드의 "업무 안내" 가 보내는 `window` 이벤트 이름 — 상단 검색 칸이 듣고 목록을 연다 */
export const TASK_GUIDE_EVENT = 'kitam:task-guide'
