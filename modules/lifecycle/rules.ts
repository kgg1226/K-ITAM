// 순수 함수만 둔다. 상태 전이 자체는 core/domain/asset/rules.ts 가 정본이다.
import { ACTION_FROM, blocksLeave, type OpAction } from '@/core/domain/asset/rules'
import { DAY_RE, daysBetween, kstToday } from '@/core/domain/day'
import type { AssetDetailDto, IncidentStatus, OpStatus } from './dto'
import { ko } from './locales/ko'

// D-day 는 core/domain/day.ts 가 정본이다. 이 모듈의 화면이 쓰던 이름을 그대로 둔다.
export { dayClass, daysLeftText } from '@/core/domain/day'

/** 오늘 기준 남은 날. 지난 건은 음수. 오늘은 한국 시각으로 센다. */
export function daysUntil(dateText: string | null, now: Date = new Date()): number | null {
  if (!dateText || !DAY_RE.test(dateText)) return null
  return daysBetween(kstToday(now), dateText)
}

/** 폐기된 자산은 보유로 세지 않는다. 사람의 보유 자산 수와 같은 기준이다. */
export function isHeld(status: OpStatus): boolean {
  return status !== 'DISPOSED'
}

/**
 * 묶음별 대수 → 많은 순 앞 `n` 개와 나머지 합(대시보드 "하드웨어 자산" 의 "노트북 72 · 모니터 38 · 기타 18", 03-decisions 13-102).
 * 같은 이름은 합치고, 대수가 같으면 이름 순이다. 0 대인 묶음은 뺀다.
 */
export function topGroups(rows: readonly { name: string; count: number }[], n = 3): { top: { name: string; count: number }[]; rest: number } {
  const merged = new Map<string, number>()
  for (const r of rows) if (r.count > 0) merged.set(r.name, (merged.get(r.name) ?? 0) + r.count)
  const sorted = [...merged].map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'ko'))
  return { top: sorted.slice(0, n), rest: sorted.slice(n).reduce((s, r) => s + r.count, 0) }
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

/** 폐기 사유 길이 상한(03-flows "폐기 확인과 폐기 목록"). 화면 · api · service 가 같은 값을 쓴다 */
export const DISPOSE_REASON_MAX = 200

/** 다시 적은 값을 맞댈 때 — 대소문자 · 앞뒤 빈칸은 따지지 않는다(R-35) */
const same = (typed: string | null | undefined, actual: string) => (typed ?? '').trim().toLowerCase() === actual.trim().toLowerCase()

/**
 * 폐기 확인(03-decisions 13-10 · R-35) — 사람이 다시 적은 자산번호 · 시리얼과 사유를 본다. 맞으면 null, 아니면 막는 까닭.
 * 화면은 이 판정으로 "폐기" 단추를 켜고, **service 도 같은 판정을 다시 한다** — 화면을 건너 api 를 불러도 막힌다.
 * 시리얼이 없는 자산은 자산번호만 본다.
 */
export function disposeMismatch(
  asset: { assetNo: string; serial: string | null },
  typed: { assetNo?: string | null; serial?: string | null; reason?: string | null },
): string | null {
  if (!same(typed.assetNo, asset.assetNo)) return ko.disposeNoMismatch
  if (asset.serial && !same(typed.serial, asset.serial)) return ko.disposeSerialMismatch
  const reason = (typed.reason ?? '').trim()
  if (!reason) return ko.disposeReasonMissing
  if (reason.length > DISPOSE_REASON_MAX) return ko.disposeReasonTooLong(DISPOSE_REASON_MAX)
  return null
}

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

/**
 * 퇴사 정리 상자의 "회수 접수" 한 줄이 보낼 동작(03-decisions 13-161 · 리뷰 R-68). 자산 상세 · 목록과 같은 요청이다(`action-send.ts`).
 * 사용 중이면 회수 접수(`RETURN`), 수리 중이면 수리 완료 · 회수(`REPAIR_OUT` → 초기화 필요) — 수리 중인 자산은 회수 접수(`RETURN`)를
 * 받지 않으므로(core `ACTION_FROM`) 전이표의 "수리 완료 · 회수" 칸을 탄다(03-flows "운영 상태 전이표"). 둘 다 퇴사를 막지 않는 상태가 된다.
 */
export type LeaveAssetSend = { action: 'RETURN' } | { action: 'REPAIR_OUT'; repairTo: 'WIPE_REQUIRED' }

/**
 * 사용자의 자산 가운데 **퇴사를 막는 것**과 그 줄의 동작(13-155 · 13-161). 회수 접수한 자산(초기화 필요) · 재고 · 폐기는 빠진다.
 * 막는 상태는 core 의 목록 하나(`LEAVE_BLOCKING_STATUSES`)다 — 퇴사 처리(directory)가 세는 것과 같다.
 */
export function leaveAssetsOf<T extends { opStatus: OpStatus }>(rows: readonly T[]): (T & { send: LeaveAssetSend })[] {
  return rows.flatMap((r) => {
    if (!blocksLeave(r.opStatus)) return []
    const send: LeaveAssetSend = r.opStatus === 'REPAIR' ? { action: 'REPAIR_OUT', repairTo: 'WIPE_REQUIRED' } : { action: 'RETURN' }
    return [{ ...r, send }]
  })
}

/**
 * 자산 목록이 비었을 때의 말(03-decisions 13-174 ⑥ · 리뷰 R-89 가) — **읽는 사람이 할 수 있는 일만** 말한다.
 * 거르기 · 검색이 걸려 0건이면 "조건에 맞는 자산이 없습니다."(계정 관리 `accountFilterEmpty` 와 같은 꼴, 거르기 풀기 링크는 `ListEmpty`).
 * 자산이 정말 없을 때 "[자산 등록] 으로 시작하십시오." 는 등록할 수 있는 사람(`canRegisterAsset`)에게만 붙인다.
 */
export function assetListEmptyText(p: { filtered: boolean; canRegister: boolean }): string {
  if (p.filtered) return ko.listEmptyFiltered
  return p.canRegister ? ko.listEmpty : ko.listEmptyReadOnly
}
