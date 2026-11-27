// 순수 함수만 둔다. 상태 전이 자체는 core/domain/asset/rules.ts 가 정본이다.
import { ACTION_FROM, type OpAction } from '@/core/domain/asset/rules'
import { DAY_RE, daysBetween, kstToday } from '@/core/domain/day'
import type { AssetDetailDto, IncidentStatus, OpStatus } from './dto'
import { ko } from './locales/ko'

// D-day 는 core/domain/day.ts 가 정본이다. 이 모듈의 화면이 쓰던 이름을 그대로 둔다.
export { dayClass, dayText } from '@/core/domain/day'

/** 오늘 기준 남은 날. 지난 건은 음수. 오늘은 한국 시각으로 센다. */
export function daysUntil(dateText: string | null, now: Date = new Date()): number | null {
  if (!dateText || !DAY_RE.test(dateText)) return null
  return daysBetween(kstToday(now), dateText)
}

/** 폐기된 자산은 보유로 세지 않는다. 사람의 보유 자산 수와 같은 기준이다. */
export function isHeld(status: OpStatus): boolean {
  return status !== 'DISPOSED'
}

export type AssetAction = OpAction

/** 단추를 늘어놓는 차례 — 상태를 앞으로 보내는 동작을 먼저, 수리 입고 · 폐기는 뒤에 */
const BUTTON_ORDER: readonly AssetAction[] = ['ASSIGN', 'RETURN', 'WIPE_DONE', 'REPAIR_OUT', 'REPAIR_IN', 'DISPOSE']

/**
 * 화면 버튼으로 쓸 동작만 뽑는다 — 동작마다 시작할 수 있는 상태(core/domain/asset/rules.ts `ACTION_FROM`)가 정본이다.
 * 표를 여기 다시 적지 않는다 — 두 곳에 적으면 단추가 보이는데 api 가 막거나, 그 반대가 된다(리뷰 50).
 *
 * `REPAIR` 에서는 사용자가 없어도 버튼을 준다. 사용자 없는 수리 건에서 빈 배열을 돌려주면
 * 재고 자산을 수리 입고한 뒤 화면에서 꺼낼 길이 없어진다 — 전이표에는 `REPAIR → WIPE_REQUIRED`
 * 이 있으므로 막다른 길이 아니다. 어디로 보낼지는 화면이 고른다.
 *
 * 사고 상태는 운영 상태와 독립이지만 할당만은 막는다 — 분실 신고된 자산을 새로 할당하지 않는다(`canAssign` 과 같은 기준).
 */
export function actionsFor(
  status: OpStatus,
  _hasHolder: boolean,
  incidentStatus: IncidentStatus = 'NONE',
): readonly AssetAction[] {
  return BUTTON_ORDER.filter((a) =>
    ACTION_FROM[a].includes(status) && (a !== 'ASSIGN' || incidentStatus === 'NONE'))
}

/**
 * 자산 목록 일괄 처리의 "상태 변경" 에 둘 동작(03-decisions 13-10) — 회수 접수 · 초기화 완료 · 수리 입고 · 수리 완료.
 * **폐기는 넣지 않는다** — 되돌릴 수 없어 자산 상세에서 한 대씩, 자산번호 · 시리얼을 다시 적어 확인한다(13-10, R-35).
 * 할당은 막대의 "사용자 지정" 이 따로 맡는다(사람을 골라야 하므로).
 */
export const BULK_STATUS_ACTIONS = ['RETURN', 'WIPE_DONE', 'REPAIR_IN', 'REPAIR_OUT'] as const satisfies readonly AssetAction[]
export type BulkStatusAction = (typeof BULK_STATUS_ACTIONS)[number]

/**
 * 자산 상세의 등급 출처 문구(리뷰 R-33). `ciaSource` 만 보면 등록 때 기본값(`INHERITED`)인 재고 자산도 "직무에서 물려받음" 이 된다.
 *
 * | 출처 | 물려준 직무 | 문구 |
 * |---|---|---|
 * | `MANUAL` | — | 직접 지정 |
 * | `INHERITED` | 있음 · 이름 보임 | 직무 {이름}에서 물려받음 |
 * | `INHERITED` | 있음 · 이름 숨김(`person.job`) | 직무에서 물려받음 |
 * | `INHERITED` | 없음 | 재고 — 기본 등급 |
 */
export function ciaSourceText(a: Pick<AssetDetailDto, 'ciaSource' | 'ciaFrom'>): string {
  if (a.ciaSource === 'MANUAL') return ko.ciaSource.MANUAL!
  if (!a.ciaFrom) return ko.ciaStock
  return a.ciaFrom.jobName ? ko.ciaFromJob(a.ciaFrom.jobName) : ko.ciaSource.INHERITED!
}
