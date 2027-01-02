// 순수 함수만 둔다. 상태 전이 자체는 core/domain/asset/rules.ts 가 정본이다.
import { CARRY_REASONS, NOT_LOST_WHERE, SHARED_HOLDER, LOAN_REASON_MAX, blocksLeave, canStartAction, heldForLeave, loanDueOk, type OpAction } from '@/core/domain/asset/rules'
import { DAY_RE, daysBetween, isRealDay, kstDayOf, kstToday } from '@/core/domain/day'
import type { AssetDetailDto, IncidentStatus, OpStatus } from './dto'
import { ko } from './locales/ko'
import { listOf, pickMany, pickOp, type FilterOp, type QueryValue, type SentenceRow } from '@/core/domain/multi-filter'
import { cloudText, domainCheckText, endpointText, managerText, publicText } from '@/core/locales/ko'
import type { AssetButton, AssetFilter, DateWindow, EolWindow } from './service'
import { lifeEndOf } from '@/core/domain/depreciation'

// D-day 는 core/domain/day.ts 가 정본이다. 이 모듈의 화면이 쓰던 이름을 그대로 둔다.
import { dayClass as dayClassOf } from '@/core/domain/day'
export { dayClass, daysLeftText } from '@/core/domain/day'

/**
 * 무상 수리 만료의 잔여일 색(03-decisions 13-409 · 리뷰 R-362) — 이미 만료된 것은 처리할 작업이 없으므로 `d0`(`--tx3`),
 * 만료 전은 공통 네 단계(`dayClass`) 그대로다. 자산 목록 열 · 목록 카드(점 · 글자) · 자산 상세 카드가 함께 쓴다.
 * 공통 `dayClass` 는 계약 갱신 · 내용연수도 쓰므로 바꾸지 않는다(지난 뒤에도 할 일이 있는 날짜는 붉은색).
 */
export function warrantyDayClass(days: number | null): '' | 'd0' | 'd1' | 'd2' | 'd3' {
  return days !== null && days < 0 ? 'd0' : dayClassOf(days)
}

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
  // 분실로 확정한 자산은 폐기만(13-461 · 리뷰 R-428) — 판정은 core 의 `canStartAction` 하나다
  return BUTTON_ORDER.filter((a) => canStartAction({ opStatus: status, incidentStatus }, a))
}

/**
 * 자산 목록 일괄 처리의 "상태 변경" 에 둘 동작(03-decisions 13-10) — 회수 접수 · 초기화 완료 · 수리 입고 · 수리 완료.
 * **폐기는 넣지 않는다** — 되돌릴 수 없어 자산 상세에서 한 대씩, 자산번호 · 시리얼을 다시 적어 확인한다(13-10, R-35).
 * 할당은 막대의 "할당" 이 따로 맡는다(사람을 골라야 하므로).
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
 * 보조저장매체 대여 칸(03-flows 28, 03-decisions 13-255, 리뷰 R-193) — 배정 창의 승인자 · 사유 · 반납 예정일, 연장 창의 새 날짜 · 사유.
 * 맞으면 null, 아니면 칸 아래 붙일 말. 화면과 service 가 같은 판정을 쓴다. 날짜는 YYYY-MM-DD(한국 날짜).
 * @param current 연장일 때 지금 반납 예정일 — 새 날짜는 이보다도 뒤여야 한다
 */
export function loanProblem(
  l: { approverId?: string | null; reason?: string | null; dueAt?: string | null },
  today: string,
  current: string | null = null,
  needApprover = current === null,
  dueMissing: string = ko.loanDueMissing,
): { field: 'approverId' | 'reason' | 'dueAt'; message: string } | null {
  if (needApprover && !l.approverId) return { field: 'approverId', message: ko.loanApproverMissing }
  const reason = (l.reason ?? '').trim()
  if (!reason) return { field: 'reason', message: ko.loanReasonMissing }
  if (reason.length > LOAN_REASON_MAX) return { field: 'reason', message: ko.loanReasonTooLong(LOAN_REASON_MAX) }
  const due = loanDueProblem(l.dueAt ?? '', today, current, dueMissing)
  return due ? { field: 'dueAt', message: due } : null
}

/** 반납 예정일 칸 하나의 판정 — 다른 칸이 비어 있어도 날짜 칸 아래 글자를 따로 보인다 */
export function loanDueProblem(
  due: string, today: string, current: string | null = null, missing: string = ko.loanDueMissing,
): string | null {
  if (!DAY_RE.test(due) || !isRealDay(due)) return missing
  if (!loanDueOk(due, today, current)) return current === null ? ko.loanDueAfterToday : ko.loanDueAfter
  return null
}

/** 반출 기록 칸(03-flows 29) — 화면과 service 가 같은 판정을 쓴다 */
export type CarryInput = {
  outAt?: string | null; reason?: string | null; memo?: string | null; approverId?: string | null; dueAt?: string | null
}

const okDay = (v: string | null | undefined): v is string => typeof v === 'string' && DAY_RE.test(v) && isRealDay(v)

/** 반출일 칸 하나 — 오늘 또는 앞 */
export function carryOutAtProblem(outAt: string, today: string): string | null {
  if (!okDay(outAt)) return ko.carryOutMissing
  return outAt <= today ? null : ko.carryNotFuture
}

/** 반입 예정일 칸 하나 — 반출일과 같거나 뒤(13-261, 반출일이 아직 맞지 않으면 날짜만 본다) */
export function carryDueProblem(dueAt: string, outAt: string): string | null {
  if (!okDay(dueAt)) return ko.carryDueMissing
  return okDay(outAt) && dueAt < outAt ? ko.carryBeforeOut : null
}

/**
 * 반출 기록 칸 판정(03-flows 29) — 반출일(오늘 또는 앞) → 사유 → 메모(기타면 필수, 200자) → 승인자 → 반입 예정일(반출일과 같거나 뒤) 순.
 * 판정은 `carryOutDatesOk`(core)와 같다. 맞으면 null.
 */
export function carryProblem(
  c: CarryInput, today: string,
): { field: 'outAt' | 'reason' | 'memo' | 'approverId' | 'dueAt'; message: string } | null {
  const out = carryOutAtProblem(c.outAt ?? '', today)
  if (out) return { field: 'outAt', message: out }
  if (!c.reason || !(CARRY_REASONS as readonly string[]).includes(c.reason)) return { field: 'reason', message: ko.carryReasonMissing }
  const memo = (c.memo ?? '').trim()
  if (c.reason === 'OTHER' && !memo) return { field: 'memo', message: ko.carryMemoMissing }
  if (memo.length > LOAN_REASON_MAX) return { field: 'memo', message: ko.carryMemoTooLong(LOAN_REASON_MAX) }
  if (!c.approverId) return { field: 'approverId', message: ko.loanApproverMissing }
  const due = carryDueProblem(c.dueAt ?? '', c.outAt!)
  return due ? { field: 'dueAt', message: due } : null
}

/** 반입일 칸(03-flows 29) — 반출일과 같거나 뒤(13-261), 오늘 또는 앞 */
export function carryInProblem(inAt: string, outAt: string, today: string): string | null {
  if (!okDay(inAt)) return ko.carryInMissing
  if (inAt < outAt) return ko.carryBeforeOut
  return inAt <= today ? null : ko.carryNotFuture
}

/** 자산 목록 행 · 상세 머리의 반출 태그(03-flows 29 "표시") — 반출 중이면 "반출 중", 반입 예정일이 지났으면 "반입 지연" */
export function carryTag(carryInDueAt: string | null, today: string): 'OUT' | 'LATE' | null {
  if (carryInDueAt === null) return null
  return carryInDueAt < today ? 'LATE' : 'OUT'
}

/**
 * 자산 상세 메타 줄(screens "자산 상세" 2026-12-17) — 반납 예정일까지 남은 날. 30일 안이면 "n일 남음", 지났으면 "n일 지남"(주황),
 * 그 밖이면 보이지 않는다. 30일 안이거나 지났을 때만 메타 줄 끝 "연장" 단추를 그린다.
 */
export const LOAN_SOON_DAYS = 30
export function loanDueState(dueAt: string, today: string): { days: number; tone: '' | 'soon' | 'past' } {
  const days = daysBetween(today, dueAt)
  return { days, tone: days < 0 ? 'past' : days <= LOAN_SOON_DAYS ? 'soon' : '' }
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
 * 막는 상태는 core 의 목록 하나(`LEAVE_BLOCKING_STATUSES`)다 — 퇴사 처리(directory)가 세는 것과 같다. 분실로 확정한 자산은 막지 않으므로
 * 동작(`send`) 없이 맨 아래에 온다(13-461 · 리뷰 R-428) — 화면은 건수에서 빼고 "분실" 태그로 그린다.
 */
export function leaveAssetsOf<T extends { opStatus: OpStatus; repairAfterReturn: boolean; incidentStatus: IncidentStatus }>(
  rows: readonly T[],
): (T & { send: LeaveAssetSend | null })[] {
  const held = rows.filter((r) => heldForLeave(r))
  const blocking = held.flatMap((r) => {
    // 회수 접수한 뒤 수리 입고한 기기는 받은 기기라 빠진다(13-435 · 리뷰 R-394)
    if (!blocksLeave(r)) return []
    const send: LeaveAssetSend = r.opStatus === 'REPAIR' ? { action: 'REPAIR_OUT', repairTo: 'WIPE_REQUIRED' } : { action: 'RETURN' }
    return [{ ...r, send }]
  })
  // 분실로 확정한 자산은 퇴사를 막지 않는다 — 목록의 맨 아래에 동작 없이 둔다(screens/directory "퇴사 정리 상자", 13-461 · 리뷰 R-428)
  const lost = held.filter((r) => !blocksLeave(r)).map((r) => ({ ...r, send: null }))
  return [...blocking, ...lost]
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

// ── 자산 목록의 주소 거르기(R-36 · 13-183) ──
// 자산 목록 화면과 내보내기 화면의 "자산 목록 — 거른 조건" 이 **같은 함수**로 주소를 읽고, service 의 같은 `visibleFilter` · `where` 로 거른다.

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * 주소가 가리키는 사람 id — 사용자 칸(`holderId`) · 관리 책임자(`managerId`). 고를 수 있는 사람 전원을 읽지 않고 이 사람들만 읽는다
 * (03-decisions 13-362 · 리뷰 R-280 — 사용자 칸이 검색형이 되어 화면에 전원을 싣지 않는다)
 */
export function queryPersonIds(q: AssetQuery): string[] {
  return [...new Set([...listOf(q.holderId), ...listOf(q.managerId)])].filter((v) => UUID_RE.test(v))
}

/** 날짜 거르기의 값(13-2) */
export const ASSET_WINDOWS: readonly DateWindow[] = ['month', 'past']
/** 내용연수 만료 거르기의 값 — 위 둘에 "올해" · "내년"(한국 시간 달력 해, 03-decisions 13-199 ①). 무상 수리 만료에는 없다 */
export const ASSET_EOL_WINDOWS: readonly EolWindow[] = ['month', 'past', 'thisYear', 'nextYear']

/**
 * "올해" · "내년" 의 날 범위(양끝 포함, 'YYYY-MM-DD') — 한국 날짜 `today` 의 해 1/1 ~ 12/31, 내년은 그다음 해(03-decisions 13-199 ①).
 * 하드웨어 상세의 분류 링크(올해) · 내년 교체 예상가 링크(내년)가 이 거르기로 온다.
 */
export function yearWindow(w: 'thisYear' | 'nextYear', today: string): { from: string; to: string } {
  const y = Number(today.slice(0, 4)) + (w === 'nextYear' ? 1 : 0)
  return { from: `${y}-01-01`, to: `${y}-12-31` }
}

/**
 * 자산 등록 칸의 내용연수 만료 미리 채움(03-decisions 13-198, screens "다른 화면에 더하는 칸") — 취득일 + 분류 연수. 취득일 · 연수가 없거나
 * **사람이 칸을 고친 뒤**(`touched`)면 null — 채우지 않는다.
 */
export function eolPrefill(p: { acquiredOn: string; years: number | null; touched: boolean }): string | null {
  if (p.touched || !p.acquiredOn) return null
  return lifeEndOf(p.acquiredOn, p.years)
}
/** 필터 버튼의 값과 순서(03-decisions 13-2) — 전체(값 없음) · 사용 중 · 재고 · 초기화 필요 · 수리 중 · 분실 · 폐기 */
export const ASSET_BUTTONS: readonly AssetButton[] = ['IN_USE', 'IN_STOCK', 'WIPE_REQUIRED', 'REPAIR', 'LOST', 'DISPOSED']

/**
 * OS 상세 버전이 없는 자산(docs/screens/lifecycle.md "OS 상세 버전" 자산 목록 줄, 13-444 · R-414) — 폐기하지 않았고 OS 가 있으며 상세 버전이
 * 없는 자산. 자산 목록 `?osDetail=none` 과 보안 지원 종료 화면의 건수가 같은 조건을 쓴다(04-ui "같은 조건")
 */
export const OS_DETAIL_NONE_WHERE = {
  opStatus: { not: 'DISPOSED' as const },
  AND: [{ osProduct: { not: null } }, { osProduct: { not: '' } }],
  osDetail: null,
}

/** 자산 목록 주소의 거르기 이름 — 쪽 번호(`page`) · 쪽 크기(`size`)는 거르기가 아니라 없다. 이 밖의 이름은 버린다 */
/**
 * **무상 수리 만료가 오늘부터 `withinDays` 안인** 자산(폐기 제외)의 조건 — 오늘 할 일 "무상 수리 만료" 의 건수(`listWarrantyDue`)와
 * 그 항목이 여는 자산 목록(`?due=warranty`), 만료 알림이 이 하나를 쓴다(03-decisions 13-401 ③ · 리뷰 R-354).
 * **이미 만료된 자산은 넣지 않는다**(13-451 · 리뷰 R-416) — 만료 뒤에는 처리할 일이 없고 목록에서 뺄 방법도 없다. 계약의 "지남" 규칙과 다르다.
 */
export function warrantyDueWhere(today: string, withinDays: number) {
  const from = new Date(`${today}T00:00:00.000Z`)
  const until = new Date(from)
  until.setUTCDate(until.getUTCDate() + withinDays)
  // 분실로 확정한 자산은 수리를 맡길 기기가 없어 제외한다(03-flows loss "분실로 확정한 자산", 13-461 · 리뷰 R-428)
  return { warrantyUntil: { not: null, gte: from, lte: until }, opStatus: { not: 'DISPOSED' as const }, ...NOT_LOST_WHERE }
}

/** `?due=` 의 값 — 오늘 할 일에서 온다. 필터 칸은 없다(screens/lifecycle "무상 수리 만료 조건") */
export const ASSET_DUE = ['warranty'] as const

export const ASSET_QUERY_KEYS = [
  'classId', 'status', 'statusOp', 'opStatus', 'holderId', 'orgId', 'warranty', 'eol', 'auditUnchecked', 'managerLeft', 'managerId',
  'attrEmpty', 'q', 'media', 'carry', 'security', 'cloud', 'domain', 'recovery', 'mark', 'location', 'due', 'osDetail', 'exceptLost',
] as const
export type AssetQuery = Partial<Record<(typeof ASSET_QUERY_KEYS)[number], QueryValue>>

/** 자산 목록 주소를 푼 것 — 버튼 밖의 거르기(`filter`, 필터 버튼 건수가 쓴다)와 필터 버튼 줄 */
export type AssetQueryFilter = { filter: AssetFilter; statuses: AssetButton[]; statusOp: FilterOp }

/** 고를 수 있는 값 — 화면이 고르기 칸에 그리는 목록. 주소의 id 는 이 안의 것만 받는다(그대로 넘기면 Prisma 까지 내려가 500) */
export type AssetQueryChoices<
  C extends { id: string; name: string } = { id: string; name: string },
  P extends { id: string; name: string } = { id: string; name: string },
  O extends { id: string; path: string } = { id: string; path: string },
> = {
  classes: C[]
  /** 주소가 가리키는 사람 중 고를 수 있는 사람(퇴사 제외) — 전원이 아니다(`queryPersonIds`, 13-362) */
  people: P[]
  orgs: O[]
  /** "관리 책임자 재지정 필요" 거르기 — `asset` 수정 권한에게만(05-questions X-2) */
  canRegister: boolean
  /** "복구 계획" 선택 칸(03-flows 40) — 기능 `recovery-plan` 이 켜졌고 핵심 자산이 1대 이상일 때만. 아니면 질의를 무시한다 */
  recovery?: boolean
  /** "표시" 선택 칸(03-flows 42 · R-271) — 기능 `public-servers` 가 켜졌고 그릴 때만(연동 있음 · 후보 · 확인 줄 있음). 아니면 질의를 무시한다 */
  mark?: boolean
  /** "표시" 칸의 값 "약한 설정"(03-flows 26 · 13-320 · R-272) — 기능 `wireless-check` 가 켜졌고 무선 AP 분류가 하나라도 있을 때만. 아니면 `mark=weak` 를 무시한다 */
  weak?: boolean
  /** "표시" 칸의 값 "인터넷 통제"(03-flows 26 · 13-322 · R-274) — 기능 `internet-control` 이 켜졌고 대상 기준이 하나라도 켜졌으며 사용자가 보일 때만. 아니면 `mark=internet` 을 무시한다 */
  internet?: boolean
  /** 사용자 칸의 값 "공용"(03-flows 6 "공용 배정" · R-273) — 사용자가 보이는 사람에게만. 아니면 `holderId=shared` 를 무시한다 */
  shared?: boolean
  /** "설치 위치" 선택 칸(03-flows 26 "설치 위치 목록" · R-268) — 목록이 하나라도 있을 때만. 비면 질의를 무시한다 */
  locations?: { id: string; name: string }[]
}

/** 설치 위치 필터의 "위치 미지정" 값(03-flows 26 · R-268) — 설치 위치 속성이 있는 분류의 자산 중 값이 빈 것 */
export const LOCATION_NONE = 'none'

/** 표시 값(03-flows 42 · 26) — 외부 공개 · 공개 후보 · 약한 설정(무선 AP, 13-320 · 리뷰 R-272) */
export const MARK_FILTERS = ['public', 'candidate', 'weak', 'internet'] as const
export type MarkFilter = (typeof MARK_FILTERS)[number]

const one = (v: QueryValue): string | undefined => listOf(v)[0]
const oneOf = <T extends string>(v: QueryValue, allowed: readonly T[]): T | undefined => pickMany(one(v), allowed)[0]

/**
 * 자산 목록 주소 → 거르기. 여럿 고르기(R-36) — 분류 · 사용자 · 조직은 값이 하나뿐인 줄(OR 잠금), 필터 버튼 줄은 겹칠 수 있다(OR · AND).
 * 대시보드 · 오늘 할 일 카드가 예전에 쓰던 `opStatus` 도 `status` 와 같은 뜻으로 받는다.
 */
export function assetFilterOf(q: AssetQuery, c: AssetQueryChoices): AssetQueryFilter {
  const managerId = one(q.managerId)
  return {
    statuses: pickMany(listOf(q.status).length > 0 ? q.status : q.opStatus, ASSET_BUTTONS),
    statusOp: pickOp(q.statusOp, true),
    filter: {
      classIds: pickMany(q.classId, c.classes.map((x) => x.id)),
      // 사용자 칸 맨 위 값 "공용"(03-flows 6 · R-273) — 사용자가 보이는 사람에게만(`shared`)
      holderIds: pickMany(q.holderId, [...(c.shared ? [SHARED_HOLDER] : []), ...c.people.map((x) => x.id)]),
      orgIds: pickMany(q.orgId, c.orgs.map((x) => x.id)),
      warranty: oneOf(q.warranty, ASSET_WINDOWS),
      eol: oneOf(q.eol, ASSET_EOL_WINDOWS),
      auditUnchecked: one(q.auditUnchecked) === '1' || undefined,
      // 관리 책임자 재지정 필요 — 맡은 사람이 퇴사한 자산만(02-data-model `asset.managerId`). 고칠 수 있는 사람에게만 보인다
      managerLeft: c.canRegister && one(q.managerLeft) === '1' ? true : undefined,
      managerId: managerId && UUID_RE.test(managerId) ? managerId : undefined,
      // 값이 빈 자산(R-43) — 다른 거르기와 달리 틀린 값도 버리지 않는다. service 가 0건과 까닭으로 받는다(13-95 조건 3)
      attrEmpty: one(q.attrEmpty)?.trim() || undefined,
      q: one(q.q)?.trim() || undefined,
      // 보조저장매체 관리대장(13-255) — 표시 분류는 service 가 푼다
      media: one(q.media) === '1' || undefined,
      // 반출 중 · 반입 지연(13-256) — 정기 점검 "반출입 이력 점검" 줄 끝 링크에서 온다
      carry: one(q.carry) === '1' || undefined,
      // 보안 미준수(13-278 ④) — 오늘 할 일 "보안 미준수 n대" 에서 온다(`security=fail`). 연동 안 한 설치처는 service 가 거르지 않는다
      security: one(q.security) === 'fail' || undefined,
      // 목록에 없음(13-280 ④) — 결과 화면 건수 · 오늘 할 일에서 온다(`cloud=missing`). 연동 안 한 설치처는 service 가 거르지 않는다
      cloudMissing: one(q.cloud) === 'missing' || undefined,
      // 도메인 · 인증서 자동 확인 사흘 이상 실패(03-flows 33 · R-237) — 오늘 할 일 "자동 확인 실패 n건" 에서 온다(`domain=fail`)
      domainFail: one(q.domain) === 'fail' || undefined,
      // 무상 수리 오늘부터 30일 안(13-401 ③ · 13-451) — 오늘 할 일 "무상 수리 만료" 에서 온다(`due=warranty`). 오늘 할 일의 건수와 같은 조건
      dueWarranty: one(q.due) === 'warranty' || undefined,
      // OS 상세 버전이 없는 자산(13-444 · R-414) — 보안 지원 종료 화면의 건수 링크에서 온다(`osDetail=none`). 필터 칸은 없다
      osDetailNone: one(q.osDetail) === 'none' || undefined,
      // 분실로 확정한 자산 제외(13-461 · 리뷰 R-428) — 오늘 할 일 "초기화 필요" · 초기화 필요 알림에서 온다(`exceptLost=1`). 필터 칸은 없다.
      // 상태 필터 · 도넛은 운영 상태 기준이라 분실 자산을 계속 포함한다
      exceptLost: one(q.exceptLost) === '1' || undefined,
      // 복구 계획(03-flows 40 · R-256) — 칸이 없으면(기능 꺼짐 · 핵심 자산 0대) 무시한다
      recovery: c.recovery ? oneOf(q.recovery, RECOVERY_FILTERS) : undefined,
      // 표시(03-flows 42 · R-271) — 칸이 없으면(기능 꺼짐 · 그릴 것 없음) 무시한다
      // 약한 설정(03-flows 26 · R-272)은 그 값의 조건만 본다 — 외부 공개 값이 없는 설치처에도 있다
      mark: oneOf(q.mark, MARK_FILTERS.filter((m) => (m === 'weak' ? c.weak : m === 'internet' ? c.internet : c.mark))),
      // 설치 위치(03-flows 26 · R-268) — 목록의 id 또는 `none`(위치 미지정). 목록이 비면 무시한다
      location: c.locations?.length
        ? (one(q.location) === LOCATION_NONE ? LOCATION_NONE : pickMany(q.location, c.locations.map((x) => x.id))[0])
        : undefined,
    },
  }
}

/**
 * 푼 거르기를 다시 주소 값으로 — 받은 값만, 아는 이름만(13-183 "주소의 알 수 없는 조건 키는 버림"). 내보내기 화면으로 넘기고, 내보낸 기록에
 * 이 값을 적는다(id · 코드 · 검색어 — 이름 · 이메일 없음).
 */
export function assetQueryOf(f: AssetQueryFilter): Record<string, string[]> {
  const x = f.filter
  const out: Record<string, string[]> = {
    classId: x.classIds ?? [], status: f.statuses, statusOp: f.statuses.length > 0 && f.statusOp === 'and' ? ['and'] : [],
    holderId: x.holderIds ?? [], orgId: x.orgIds ?? [],
    warranty: x.warranty ? [x.warranty] : [], eol: x.eol ? [x.eol] : [],
    auditUnchecked: x.auditUnchecked ? ['1'] : [], managerLeft: x.managerLeft ? ['1'] : [],
    managerId: x.managerId ? [x.managerId] : [], attrEmpty: x.attrEmpty ? [x.attrEmpty] : [], q: x.q ? [x.q] : [],
    media: x.media ? ['1'] : [],
    carry: x.carry ? ['1'] : [],
    security: x.security ? ['fail'] : [],
    cloud: x.cloudMissing ? ['missing'] : [],
    domain: x.domainFail ? ['fail'] : [],
    due: x.dueWarranty ? ['warranty'] : [],
    osDetail: x.osDetailNone ? ['none'] : [],
    exceptLost: x.exceptLost ? ['1'] : [],
    recovery: x.recovery ? [x.recovery] : [],
    mark: x.mark ? [x.mark] : [],
    location: x.location ? [x.location] : [],
  }
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v.length > 0))
}

/**
 * 자산 목록 필터 줄에 선택 칸 · 체크 · 검색 칸이 있는 조건(screens/lifecycle "필터 줄"). 필터 폼을 제출하면 이 값은 폼이 보내므로
 * 숨은 칸에 싣지 않는다 — 실으면 선택 칸에서 해제해도 숨은 칸이 다시 건다(`docs/design/mockup/filter-keep-0101` 2절, 13-439 · 리뷰 R-400).
 * 공개 후보(`mark=candidate`)는 적용된 동안만 "표시" 칸에 값이 추가되므로 이 목록에 든다(3절).
 */
export const ASSET_FORM_KEYS = [
  'classId', 'holderId', 'orgId', 'warranty', 'eol', 'recovery', 'mark', 'auditUnchecked', 'managerLeft', 'location', 'q',
] as const

/**
 * 선택 칸에 없는 조건 — 정기 점검 · 대시보드 · 임직원 상세의 링크가 주소로만 건다. 적용되면 결과 문장 끝 "필터 해제" 하나가 이 조건만
 * 모두 해제한다(filter-keep-0101 3절). 값이 빈 자산(`attrEmpty`)은 기존 태그의 × 로 해제하므로 넣지 않는다.
 */
export const ASSET_LINK_KEYS = ['media', 'carry', 'security', 'cloud', 'domain', 'due', 'osDetail', 'exceptLost', 'managerId'] as const

/** 자산 목록의 조작마다 유지할 주소 값 — `assetQueryOf` 하나에서 만든다. 조건을 화면에서 다시 나열하지 않는다(filter-keep-0101 2절) */
export type AssetListKeep = {
  /** 필터 버튼 줄(`status` · `statusOp`)을 뺀 모든 조건 — 페이지 이동 · 정보 카드 · 필터 버튼이 싣는다 */
  keep: Record<string, string[]>
  /** 필터 버튼 줄의 선택 값 — 선택 칸 · 페이지 이동이 싣는다 */
  status: Record<string, string[]>
  /** 필터 폼의 숨은 칸 — 폼에 칸이 없는 조건과 필터 버튼 줄 */
  hidden: Record<string, string[]>
  /** 선택 칸에 없는 조건(`ASSET_LINK_KEYS`)만 뺀 `keep` — 그 조건이 하나도 없으면 null("필터 해제" 를 그리지 않는다) */
  cleared: Record<string, string[]> | null
}

export function assetListKeep(f: AssetQueryFilter): AssetListKeep {
  const all = assetQueryOf(f)
  const pick = (keys: readonly string[], inside: boolean) =>
    Object.fromEntries(Object.entries(all).filter(([k]) => keys.includes(k) === inside))
  const status = pick(['status', 'statusOp'], true)
  const keep = pick(['status', 'statusOp'], false)
  const hidden = { ...pick([...ASSET_FORM_KEYS, 'status', 'statusOp'], false), ...status }
  const linked = ASSET_LINK_KEYS.some((k) => k in keep)
  const cleared = linked ? Object.fromEntries(Object.entries(keep).filter(([k]) => !(ASSET_LINK_KEYS as readonly string[]).includes(k))) : null
  return { keep, status, hidden, cleared }
}

/**
 * 결과 문장(13-7)의 줄 — 자산 목록 표 위 한 줄과 내보내기 화면의 "거른 조건(…)" 이 같은 말을 쓴다.
 * @param attrEmptyLabel "값이 빈 자산" 거르기의 속성 라벨 — 걸 수 없으면(없는 정의 · 숨김) null
 * @param statusSubject 필터 버튼 줄 앞에 붙일 말 — 표 위 문장에는 없다(버튼 바로 아래라), 내보내기 줄은 "운영 상태"
 */
export function assetSentenceRows(
  f: AssetQueryFilter, c: AssetQueryChoices, attrEmptyLabel: string | null, statusSubject?: string,
): SentenceRow[] {
  const x = f.filter
  const button = (b: AssetButton) => (b === 'LOST' ? ko.incidentStatus.LOST! : ko.opStatus[b]!)
  const names = <T extends { id: string }>(xs: T[], label: (v: T) => string, ids: string[] | undefined) =>
    (ids ?? []).map((id) => xs.find((v) => v.id === id)).filter((v): v is T => v !== undefined).map(label)
  const windowText = (w: EolWindow | undefined): string[] => (w ? [ko.window[w]] : [])
  return [
    { subject: statusSubject, labels: f.statuses.map(button), op: f.statusOp },
    { subject: ko.sentenceClass, labels: names(c.classes, (v) => v.name, x.classIds), op: 'or' },
    { subject: ko.sentenceHolder, labels: [...(x.holderIds?.includes(SHARED_HOLDER) ? [ko.sharedHolder] : []), ...names(c.people, (v) => v.name, x.holderIds)], op: 'or' },
    { subject: ko.sentenceOrg, labels: names(c.orgs, (v) => v.path, x.orgIds), op: 'or' },
    { subject: ko.sentenceWarranty, labels: windowText(x.warranty), op: 'or' },
    { subject: ko.sentenceEol, labels: windowText(x.eol), op: 'or' },
    { subject: ko.sentenceWarranty, labels: x.dueWarranty ? [ko.dueWarranty] : [], op: 'or' },
    { labels: x.recovery ? [ko.recovery.filterValue[x.recovery]!] : [], op: 'or' },
    { labels: x.mark ? [x.mark === 'public' ? publicText.filterPublic : x.mark === 'weak' ? ko.wireless.filterWeak : x.mark === 'internet' ? ko.internet.filter : publicText.candidateFilter] : [], op: 'or' },
    {
      subject: ko.location.filter,
      labels: x.location === LOCATION_NONE ? [ko.location.unassigned] : names(c.locations ?? [], (v) => v.name, x.location ? [x.location] : []),
      op: 'or',
    },
    { labels: x.auditUnchecked ? [ko.filterAudit] : [], op: 'or' },
    { labels: x.media ? [ko.filterMedia] : [], op: 'or' },
    { labels: x.carry ? [ko.filterCarry] : [], op: 'or' },
    { labels: x.security ? [endpointText.tagFail] : [], op: 'or' },
    { labels: x.osDetailNone ? [ko.filterOsDetailNone] : [], op: 'or' },
    { labels: x.exceptLost ? [ko.filterExceptLost] : [], op: 'or' },
    { labels: x.cloudMissing ? [cloudText.tagMissing] : [], op: 'or' },
    { labels: x.domainFail ? [domainCheckText.filterFail] : [], op: 'or' },
    { labels: x.managerLeft ? [managerText.left] : [], op: 'or' },
    {
      subject: managerText.sentence,
      labels: x.managerId ? [c.people.find((p) => p.id === x.managerId)?.name ?? managerText.picked] : [],
      op: 'or',
    },
    { labels: attrEmptyLabel ? [ko.attrEmptyTag(attrEmptyLabel)] : [], op: 'or' },
    { subject: ko.sentenceSearch, labels: x.q ? [`"${x.q}"`] : [], op: 'or' },
  ]
}


// ── 자산 목록 인포그래픽형 카드(03-decisions 13-234 · 리뷰 R-152, 기준 그림 `mockup/pages-info-1212/AssetsInfo.png`) ──

/** 타임라인이 그리는 범위 — 오늘 앞뒤 1년. 밖의 자산은 양 끝 "1년 넘음 n대" 로 모은다(시안 README 자산 목록) */
export const WARRANTY_SPAN_DAYS = 365

export type WarrantyPoint = { date: string; days: number; assets: { id: string; assetNo: string }[] }
export type WarrantyTimeline = { points: WarrantyPoint[]; beforeSpan: number; afterSpan: number }

/**
 * 무상 수리 만료 타임라인의 점 — 같은 날짜는 점 하나로 합치고(그 날의 대수), 오늘 앞뒤 `WARRANTY_SPAN_DAYS` 밖은 양 끝 수로 센다.
 * 날짜 순. 만료일이 없는 자산은 받지 않는다(머리의 "만료일 없는 자산 n대" 가 따로 센다).
 */
export function warrantyTimeline(rows: readonly { id: string; assetNo: string; date: string }[], now: Date = new Date()): WarrantyTimeline {
  const byDate = new Map<string, WarrantyPoint>()
  let beforeSpan = 0
  let afterSpan = 0
  for (const r of rows) {
    const days = daysUntil(r.date, now)
    if (days === null) continue
    if (days < -WARRANTY_SPAN_DAYS) { beforeSpan++; continue }
    if (days > WARRANTY_SPAN_DAYS) { afterSpan++; continue }
    const p = byDate.get(r.date) ?? { date: r.date, days, assets: [] }
    p.assets.push({ id: r.id, assetNo: r.assetNo })
    byDate.set(r.date, p)
  }
  const points = [...byDate.values()].sort((a, b) => a.days - b.days)
  for (const p of points) p.assets.sort((a, b) => a.assetNo.localeCompare(b.assetNo))
  return { points, beforeSpan, afterSpan }
}

/** 타임라인에서 글자를 붙이는 점의 수 상한 — 넘으면 오늘에 가까운 점부터 붙이고 나머지는 점과 `title` 만 */
export const WARRANTY_LABELS = 6

/** 글자 상자의 가로 범위 — 같은 단위(화면은 px)면 무엇이든 */
export type LabelSpan = { from: number; to: number }
export type LabelSide = 'up' | 'down'

/**
 * 글자를 붙일 점과 그 줄(위 · 아래) — 오늘에 가까운 순(같은 거리면 앞으로 만료될 쪽이 먼저 — 이미 만료된 무상 수리는 할 일이 없다,
 * 13-409 · 리뷰 R-362)으로 `n` 개까지 고르되,
 * 붙였을 때 같은 줄의 다른 글자와 가로로 겹치는 점은 건너뛴다(그 점은 점 · `title` 만, 리뷰 R-162).
 * 줄은 고른 점을 날짜 순으로 놓고 위 · 아래를 번갈아 쓴다. `span` 을 주지 않으면 글자 폭을 보지 않는다.
 */
export function labeledPoints(
  points: readonly WarrantyPoint[], span: (p: WarrantyPoint) => LabelSpan = () => ({ from: 0, to: 0 }), n = WARRANTY_LABELS,
): Map<string, LabelSide> {
  const byNear = [...points].sort((a, b) => Math.abs(a.days) - Math.abs(b.days) || b.days - a.days)
  let chosen: WarrantyPoint[] = []
  for (const p of byNear) {
    if (chosen.length >= n) break
    const trial = [...chosen, p].sort((a, b) => a.days - b.days)
    const rows: LabelSpan[][] = [[], []]
    trial.forEach((q, i) => rows[i % 2]!.push(span(q)))
    const clash = rows.some((row) => row.some((a, i) => row.slice(i + 1).some((b) => a.from < b.to && b.from < a.to)))
    if (!clash) chosen = trial
  }
  return new Map(chosen.map((q, i) => [q.date, i % 2 === 0 ? 'up' : 'down']))
}

/** 분류 막대 — 대수 순 앞 `n` 개는 범주색, 나머지는 "그 외 n개" 한 줄(design-system "차트" · 시안 README 공통 4) */
export function classBars(
  rows: readonly { classId: string | null; name: string; count: number }[], n = 6,
): { top: { classId: string | null; name: string; count: number }[]; rest: { kinds: number; count: number } } {
  const sorted = rows.filter((r) => r.count > 0).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'ko'))
  const tail = sorted.slice(n)
  return { top: sorted.slice(0, n), rest: { kinds: tail.length, count: tail.reduce((s, r) => s + r.count, 0) } }
}

// ── 자산 상세 "라이프사이클" 시간축 띠(03-decisions 13-252 · 리뷰 R-190, lifecycle-1217 README) ──────────────

/** 띠에 색으로 그리는 상태 — 분실 · 폐기는 띠 끝 태그 하나라 구간이 아니다 */
export type LifeStatus = 'IN_USE' | 'REPAIR' | 'WIPE_REQUIRED' | 'IN_STOCK'
/** 띠 끝 태그 — 폐기 · 분실 확정 */
export type LifeEndKind = 'DISPOSED' | 'LOST'

/**
 * 한 시점의 자산 모양 — 이력(`asset_event`)의 before · after 에서 읽은 것. `holder` 는 같은 사람인지 가르는 열쇠일 뿐이다(이름은
 * 화면이 따로 받는다 — 숨긴 사람은 열쇠만 있고 이름이 없다)
 */
export type LifeState = { status: OpStatus; lost: boolean; holder: string | null }
/** 이력 한 건 — `at` 은 ISO 시각, `seq` 는 같은 시각 안의 순서(02-data-model `asset_event.seq`) */
export type LifeChange = { at: string; seq: string; before: LifeState | null; after: LifeState }
/** 띠의 구간 하나 — `from` · `to` 는 KST 날짜. 사용 중일 때만 `holder` 가 있다 */
export type LifeSpan = { status: LifeStatus; holder: string | null; from: string; to: string }
export type LifeBand = {
  spans: LifeSpan[]
  /** 폐기 · 분실 확정이면 그 날과 종류 — 띠가 거기서 끝나고 남은 기간 · ◆ 를 그리지 않는다 */
  end: { kind: LifeEndKind; day: string } | null
  /** 상태별 머문 날수 합, 긴 순(같으면 상태 순) — 범례 */
  totals: { status: LifeStatus; days: number }[]
}

const LIFE_ORDER: readonly LifeStatus[] = ['IN_USE', 'REPAIR', 'WIPE_REQUIRED', 'IN_STOCK']
const endKindOf = (s: LifeState): LifeEndKind | null => (s.status === 'DISPOSED' ? 'DISPOSED' : s.lost ? 'LOST' : null)
/** 같은 구간인가 — 상태가 같고, 사용 중이면 사용자도 같다(사용 중이 아니면 사용자 칸이 남아 있어도 보지 않는다) */
const sameSpan = (a: LifeState, b: LifeState) =>
  a.status === b.status && endKindOf(a) === endKindOf(b) && (a.status !== 'IN_USE' || a.holder === b.holder)

/** 이력의 시각 순 — 같은 시각이면 seq 순(한 트랜잭션의 이벤트는 같은 시각이다, 02-data-model) */
function byTime(a: LifeChange, b: LifeChange): number {
  if (a.at !== b.at) return a.at < b.at ? -1 : 1
  const x = BigInt(a.seq), y = BigInt(b.seq)
  return x < y ? -1 : x > y ? 1 : 0
}

/** ISO 시각 → KST 날짜 */
const kstDayOfIso = (at: string): string => kstDayOf(new Date(at))!

/**
 * 상태 구간을 만든다(13-252 ③). 첫 구간은 `start`(취득일, 없으면 등록일)부터 남은 가장 이른 이력까지이고 그 상태는 그 이력의 `before`
 * (등록 이력처럼 before 가 없으면 after) — 보관 3년이 지나 앞 이력이 지워져도 빈 곳이 없다. 이력이 하나도 없으면 지금 모양 하나로 오늘까지.
 * 상태도 사용자도 바뀌지 않은 이력(수정 · 첨부 …)은 구간을 나누지 않는다. `start` 보다 이른 이력은 `start` 에 붙인다.
 */
export function lifeBand(start: string, current: LifeState, changes: readonly LifeChange[], now: Date = new Date()): LifeBand {
  const today = kstToday(now)
  const sorted = [...changes].sort(byTime)
  let cur: LifeState = sorted.length > 0 ? (sorted[0]!.before ?? sorted[0]!.after) : current
  let from = start
  let end: LifeBand['end'] = endKindOf(cur) ? { kind: endKindOf(cur)!, day: start } : null
  const spans: LifeSpan[] = []
  const close = (to: string) => {
    if (endKindOf(cur) || to < from) return
    spans.push({ status: cur.status as LifeStatus, holder: cur.status === 'IN_USE' ? cur.holder : null, from, to })
  }
  for (const c of sorted) {
    if (sameSpan(cur, c.after)) continue
    const early = kstDayOfIso(c.at) < start
    const day = early ? start : kstDayOfIso(c.at)
    // 시작일보다 이른 이력은 시작 모양만 바꾼다 — 길이 없는 구간을 남기지 않는다
    if (!early) close(day)
    const kind = endKindOf(c.after)
    // 끝 상태로 들어간 날이 띠의 끝이다. 분실 신고를 되돌려 끝 상태에서 나오면 끝이 아니다
    end = kind ? (end && endKindOf(cur) ? end : { kind, day }) : null
    cur = c.after
    from = day
  }
  close(today < from ? from : today)
  const sum = new Map<LifeStatus, number>()
  for (const p of spans) sum.set(p.status, (sum.get(p.status) ?? 0) + daysBetween(p.from, p.to))
  const totals = [...sum].map(([status, days]) => ({ status, days }))
    .sort((a, b) => b.days - a.days || LIFE_ORDER.indexOf(a.status) - LIFE_ORDER.indexOf(b.status))
  return { spans, end, totals }
}

/** 머문 기간 · 남은 기간 글 — "2년 7개월" · "1개월" · "10일"(lifecycle-1217 README 범례 · ◆ 아래 글). 30일 = 1개월로 센다 */
export function lifeSpanText(days: number): string {
  const d = Math.max(0, Math.round(days))
  const y = Math.floor(d / 365)
  const m = Math.floor((d % 365) / 30)
  if (y > 0) return m > 0 ? ko.lifeYearsMonths(y, m) : ko.lifeYearCount(y)
  if (m > 0) return ko.lifeMonths(m)
  return ko.lifeDays(d)
}

/**
 * ◆ 아래 남은 · 지난 기간 — **일 단위만**(03-decisions 13-263 ① · 리뷰 R-205). 위 카드의 "n일 지남" 과 같은 숫자로 맞대 볼 수 있게
 * 개월 · 년으로 바꾸지 않는다(큰 수 "912일 전" 도 그대로). 범례의 머문 기간(`lifeSpanText`)은 그대로다.
 */
export function lifeMarkText(days: number): string {
  const d = Math.round(days)
  if (d === 0) return ko.lifeOnDay
  return d > 0 ? ko.lifeBefore(ko.lifeDays(d)) : ko.lifePast(ko.lifeDays(-d))
}

/**
 * 라이프사이클 머리 오른쪽의 빠진 값(03-decisions 13-263 ② · 리뷰 R-205).
 * - 취득일: 구매 정보가 보이는 사람에게만(숨김이면 날이 오지 않는다 — `acquiredShown` false) 빠졌다고 적는다.
 * - 내용연수: 띠 끝을 정할 근거가 없을 때만 — 분류 년수도 자산의 내용연수 만료일도 없을 때. 만료일이 있으면 적지 않는다.
 */
export function lifeMissingWords(v: { acquiredShown: boolean; acquired: string | null; usefulLifeYears: number | null; eolUntil: string | null }): string[] {
  const out: string[] = []
  if (v.acquiredShown && !v.acquired) out.push(ko.lifeAcquiredWord)
  if (!v.usefulLifeYears && !v.eolUntil) out.push(ko.lifeNoYears)
  return out
}

/** 축 위의 끝나는 날 ◆ 하나 — `pos` 는 0~100(%), `row` 는 겹칠 때 아래로 내린 줄(넓은 · 좁은 화면 둘) */
export type LifeMark = { key: string; label: string; day: string; days: number; pos: number; row: { wide: number; narrow: number } }
export type LifeAxis = {
  from: string
  to: string
  today: string
  /** 오늘 세로선 위치 — 폐기 · 분실이면 null(오늘 선 · 남은 기간 선이 없다) */
  todayPos: number | null
  /** 띠 구간 — 왼쪽 · 폭(%) */
  spans: (LifeSpan & { left: number; width: number })[]
  /** 띠 끝(폐기 · 분실 태그 자리) */
  bandEnd: number
  marks: LifeMark[]
  /** 1월 1일마다 눈금 */
  ticks: { year: number; pos: number }[]
}

/** ◆ 글자 묶음이 차지하는 폭(%) — 넓은 카드(약 760px)와 좁은 카드(약 300px)에서 글 묶음 약 100px */
const MARK_GAP = { wide: 14, narrow: 34 } as const

/** 겹치는 ◆ 글자는 아래로 한 줄씩 내린다 — 왼쪽부터 놓으며 같은 줄의 앞 글자와 `gap` 보다 가까우면 다음 줄 */
function markRows(pos: readonly number[], gap: number): number[] {
  const last: number[] = []
  return pos.map((p) => {
    let r = 0
    while (last[r] !== undefined && p - last[r]! < gap) r++
    last[r] = p
    return r
  })
}

/**
 * 축을 놓는다(13-252 ②). 왼쪽 끝 = `start`(취득일 · 없으면 등록일), 오른쪽 끝 = 끝나는 날 가운데 가장 늦은 날 — 모두 오늘보다 앞이면 오늘.
 * 폐기 · 분실이면 띠 끝 날이 오른쪽 끝이고 ◆ 를 놓지 않는다. 값이 없는 끝나는 날은 놓지 않는다.
 */
export function lifeAxis(
  start: string, band: LifeBand, ends: readonly { key: string; label: string; day: string | null }[], now: Date = new Date(),
): LifeAxis {
  const today = kstToday(now)
  const dated = band.end ? [] : ends.flatMap((e) => (e.day ? [{ key: e.key, label: e.label, day: e.day }] : []))
  const from = start < today ? start : today
  const last = band.end ? band.end.day : [today, ...dated.map((d) => d.day)].sort().at(-1)!
  const to = last > from ? last : from
  const span = Math.max(1, daysBetween(from, to))
  const at = (day: string) => Math.round((Math.min(span, Math.max(0, daysBetween(from, day))) / span) * 1000) / 10
  const marks = dated.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0)).map((d) => ({ ...d, days: daysBetween(today, d.day), pos: at(d.day) }))
  const wide = markRows(marks.map((m) => m.pos), MARK_GAP.wide)
  const narrow = markRows(marks.map((m) => m.pos), MARK_GAP.narrow)
  const ticks: { year: number; pos: number }[] = []
  for (let y = Number(from.slice(0, 4)) + 1; `${y}-01-01` <= to; y++) ticks.push({ year: y, pos: at(`${y}-01-01`) })
  return {
    from, to, today,
    todayPos: band.end ? null : at(today),
    spans: band.spans.map((p) => ({ ...p, left: at(p.from), width: Math.max(0, at(p.to) - at(p.from)) })),
    bandEnd: band.end ? at(band.end.day) : at(today),
    marks: marks.map((m, i) => ({ ...m, row: { wide: wide[i]!, narrow: narrow[i]! } })),
    ticks,
  }
}

/** 경과 % = (오늘 − 취득일) ÷ 내용연수(13-252 ③). 둘 중 하나가 없으면 null */
export function lifeElapsedPct(acquired: string | null, years: number | null, now: Date = new Date()): number | null {
  if (!acquired || !years || years <= 0) return null
  const today = kstToday(now)
  // 미래 취득일(시작일이 미래인 구매 계약)은 "경과" 를 생략한다 — 음수 비율을 보이지 않는다(13-427 ③ · 리뷰 R-384)
  if (acquired > today) return null
  return Math.round((daysBetween(acquired, today) / (years * 365.25)) * 100)
}

/**
 * 라이프사이클 축의 시작 — 취득일, 없거나 오늘(KST)보다 뒤이면 등록일(screens/lifecycle 2027-01-01, 03-decisions 13-427 ③ · 리뷰 R-384).
 * 미래 취득일을 축의 시작으로 쓰면 길이 0일인 구간이 생긴다. 미래 취득일의 표시는 축에 더하지 않는다
 */
export function lifeAxisStart(acquired: string | null, registeredOn: string, now: Date = new Date()): string {
  return acquired && acquired <= kstToday(now) ? acquired : registeredOn
}

// ── 핵심 자산 복구 계획(03-flows 40, 03-decisions 13-302 · 리뷰 R-256) ──

/** 복구 목표 시간 · 데이터 손실 허용의 값(02-data-model `recovery_plan.rto` · `rpo`) */
export const RECOVERY_TIMES = ['H4', 'D1', 'D3', 'W1'] as const
export type RecoveryTime = (typeof RECOVERY_TIMES)[number]
export const RECOVERY_POINTS = ['H1', 'D1', 'W1', 'NONE'] as const
export type RecoveryPoint = (typeof RECOVERY_POINTS)[number]

/** 복구 목표 시간을 분으로 — 걸린 시간과 견줄 때 쓴다 */
export const RTO_MINUTES: Readonly<Record<RecoveryTime, number>> = { H4: 240, D1: 1440, D3: 4320, W1: 10080 }

/** 대체 수단 · 개선 사항의 최대 길이 */
export const RECOVERY_TEXT_MAX = 200
/** 걸린 시간의 상한(시간) — 테스트 기록 창의 시간 칸 0~72 */
export const RECOVERY_HOURS_MAX = 72
/** 테스트일이 이 날 수보다 오래되면 "테스트 1년 지남" */
export const RECOVERY_STALE_DAYS = 365

/** 자산 목록 "복구 계획" 선택 칸의 값(screens "자산 목록") — 모두 핵심 자산 안에서 */
export const RECOVERY_FILTERS = ['core', 'none', 'untested', 'stale'] as const
export type RecoveryFilter = (typeof RECOVERY_FILTERS)[number]

/** 핵심 자산 — 가용성 3 · 폐기 아님. 따로 지정하는 칸은 없다(03-flows 40) */
export function isCoreAsset(a: { ciaA: number; opStatus: string }): boolean {
  return a.ciaA === 3 && a.opStatus !== 'DISPOSED'
}

/** 걸린 시간이 복구 목표 시간을 넘었는가 */
export function recoveryOver(minutes: number, rto: RecoveryTime): boolean {
  return minutes > RTO_MINUTES[rto]
}

/** 테스트일이 오늘에서 365일 넘게 지났는가 */
/** 데이터 손실 허용(RPO)을 밀리초로 — 해당 없음은 null(색 없음) */
export const RPO_MS: Readonly<Record<RecoveryPoint, number | null>> = { H1: 3_600_000, D1: 86_400_000, W1: 604_800_000, NONE: null }

/**
 * 마지막 백업이 데이터 손실 허용을 넘었나(03-flows 40 "마지막 백업" · 리뷰 R-291) — 지금까지 지난 시간 > 허용. 허용이 비었거나 해당 없음이면 거짓
 */
export function recoveryBackupOver(rpo: RecoveryPoint | null, lastBackupAt: string, now: Date): boolean {
  const ms = rpo ? RPO_MS[rpo] : null
  if (ms === null) return false
  return now.getTime() - new Date(lastBackupAt).getTime() > ms
}

export function recoveryStale(testedOn: string, today: string): boolean {
  return daysBetween(testedOn, today) > RECOVERY_STALE_DAYS
}

/** "4시간 · 데이터 1일" — 데이터 값이 비었거나 해당 없음이면 시간만 */
export function recoveryGoalText(rto: RecoveryTime, rpo: RecoveryPoint | null): string {
  return ko.recovery.goalLine(ko.recoveryTime[rto]!, rpo && rpo !== 'NONE' ? ko.recoveryPoint[rpo]! : null)
}

/** "5시간 10분" · "3시간" · "40분" */
export function recoveryTookText(minutes: number): string {
  return ko.recovery.took2(Math.floor(minutes / 60), minutes % 60)
}

export type RecoveryPlanInput = { rto?: string | null; rpo?: string | null; alternative?: string | null }

/** 복구 계획 수정 창의 판정 — 화면 · service 가 같은 함수를 쓴다 */
export function recoveryPlanProblem(v: RecoveryPlanInput): { field: 'rto' | 'rpo' | 'alternative'; message: string } | null {
  if (!v.rto || !(RECOVERY_TIMES as readonly string[]).includes(v.rto)) return { field: 'rto', message: ko.recovery.rtoMissing }
  if (v.rpo && !(RECOVERY_POINTS as readonly string[]).includes(v.rpo)) return { field: 'rpo', message: ko.recovery.rtoMissing }
  if ((v.alternative ?? '').trim().length > RECOVERY_TEXT_MAX) return { field: 'alternative', message: ko.recovery.altTooLong(RECOVERY_TEXT_MAX) }
  return null
}

export type RecoveryTestInput = { testedOn: string; hours: number; minutes: number; note?: string | null }

/** 걸린 시간(분) — 시간 0~72 · 분 0~50(10분 단위). 맞지 않으면 null */
export function recoveryMinutesOf(hours: number, minutes: number): number | null {
  if (!Number.isInteger(hours) || !Number.isInteger(minutes)) return null
  if (hours < 0 || hours > RECOVERY_HOURS_MAX || minutes < 0 || minutes > 50 || minutes % 10 !== 0) return null
  if (hours === RECOVERY_HOURS_MAX && minutes > 0) return null
  return hours * 60 + minutes
}

/** 복구 테스트 기록 창의 판정 — 목표 밖이면 개선 사항 필수(서버도 같은 함수) */
export function recoveryTestProblem(
  v: RecoveryTestInput, today: string, rto: RecoveryTime,
): { field: 'testedOn' | 'took' | 'note'; message: string } | null {
  if (!DAY_RE.test(v.testedOn ?? '') || !isRealDay(v.testedOn)) return { field: 'testedOn', message: ko.recovery.testedOnMissing }
  if (v.testedOn > today) return { field: 'testedOn', message: ko.recovery.testedOnFuture }
  const m = recoveryMinutesOf(v.hours, v.minutes)
  if (m === null) return { field: 'took', message: ko.recovery.tookBad }
  const note = (v.note ?? '').trim()
  if (note.length > RECOVERY_TEXT_MAX) return { field: 'note', message: ko.recovery.noteTooLong(RECOVERY_TEXT_MAX) }
  if (recoveryOver(m, rto) && !note) return { field: 'note', message: ko.recovery.noteMissing }
  return null
}

/** 재해 복구 테스트 줄의 건수(03-flows 26) 재료 — 핵심 자산 한 대 */
export type DrRow = { rto: RecoveryTime | null; tests: readonly { testedOn: string; minutes: number }[] }

/**
 * 재해 복구 테스트 완료 때 남길 건수 — 핵심 자산 · 복구 계획 없음(목표 시간 빔) · 테스트 기록 없음 · 테스트 1년 지남(가장 늦은 테스트가 365일 넘음) ·
 * 목표 밖(가장 늦은 테스트가 목표 시간을 넘음, 계획이 있을 때만)
 */
export function drCounts(rows: readonly DrRow[], today: string): { core: number; none: number; untested: number; stale: number; over: number } {
  const out = { core: rows.length, none: 0, untested: 0, stale: 0, over: 0 }
  for (const r of rows) {
    if (r.rto === null) out.none++
    const last = latestTest(r.tests)
    if (!last) { out.untested++; continue }
    if (recoveryStale(last.testedOn, today)) out.stale++
    if (r.rto !== null && recoveryOver(last.minutes, r.rto)) out.over++
  }
  return out
}

/** 테스트일이 가장 늦은 기록 — 같은 날이면 뒤에 온 것 */
export function latestTest<T extends { testedOn: string }>(tests: readonly T[]): T | null {
  let best: T | null = null
  for (const t of tests) if (best === null || t.testedOn >= best.testedOn) best = t
  return best
}

// ── 보호설비 점검 주기(03-flows 26 "보호설비 점검 줄", 03-decisions 13-317 · 리뷰 R-269) ──

/** 속성 열쇠 — 기본 속성 템플릿 "보호설비"(03-flows 23) */
export const EQUIP_KIND_KEY = 'equip_kind'
export const INSPECT_CYCLE_KEY = 'inspect_cycle'
export const LAST_INSPECTED_KEY = 'last_inspected'

/** 점검 주기 값(템플릿 선택지) → 개월 */
const CYCLE_MONTHS: Readonly<Record<string, number>> = { '분기': 3, '반기': 6, '연 1회': 12 }

/** 점검 주기 값이 아는 것인가 */
export const inspectCycleMonths = (cycle: unknown): number | null =>
  typeof cycle === 'string' && cycle in CYCLE_MONTHS ? CYCLE_MONTHS[cycle]! : null

const ymd = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`

/** 'YYYY-MM-DD' 에서 n개월 뒤의 같은 날 — 그 달에 없는 날이면 그 달 마지막 날(1/31 + 1개월 = 2/28) */
export function shiftDayMonths(day: string, months: number): string {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number]
  const idx = y * 12 + (m - 1) + months
  const ny = Math.floor(idx / 12)
  const nm = idx % 12
  const last = new Date(Date.UTC(ny, nm + 1, 0)).getUTCDate()
  return ymd(ny, nm + 1, Math.min(d, last))
}

/** 다음 점검일 — 마지막 점검일 + 주기. 마지막 점검일이 날짜가 아니거나 주기를 모르면 null */
export function nextInspectDay(last: unknown, cycle: unknown): string | null {
  const months = inspectCycleMonths(cycle)
  if (months === null || typeof last !== 'string' || !DAY_RE.test(last) || !isRealDay(last)) return null
  return shiftDayMonths(last, months)
}

/** 오늘이 속한 분기의 마지막 날 */
export function quarterEndOf(today: string): string {
  const y = Number(today.slice(0, 4))
  const q = Math.ceil(Number(today.slice(5, 7)) / 3)
  return ymd(y, q * 3, new Date(Date.UTC(y, q * 3, 0)).getUTCDate())
}

/**
 * 이번 분기에 점검 주기가 돌아온 설비인가 — 주기를 모르면 아님, 마지막 점검일이 비었으면 돌아옴,
 * 다음 점검일이 오늘이 속한 분기의 마지막 날 이하이면 돌아옴
 */
export function isInspectDue(attrs: Record<string, unknown> | null | undefined, today: string): boolean {
  const a = attrs ?? {}
  if (inspectCycleMonths(a[INSPECT_CYCLE_KEY]) === null) return false
  const next = nextInspectDay(a[LAST_INSPECTED_KEY], a[INSPECT_CYCLE_KEY])
  return next === null || next <= quarterEndOf(today)
}

/** 자산 상세 "n일 지남"(03-flows 26) — 오늘이 다음 점검일을 넘은 날수. 넘지 않았거나 마지막 점검일 · 주기가 없으면 null */
export function inspectOverdueDays(attrs: Record<string, unknown> | null | undefined, today: string): number | null {
  const a = attrs ?? {}
  const next = nextInspectDay(a[LAST_INSPECTED_KEY], a[INSPECT_CYCLE_KEY])
  if (next === null) return null
  const n = daysBetween(next, today)
  return n > 0 ? n : null
}

// ── 무선 AP 약한 설정(03-flows 26 "무선 AP · 비인가 무선 점검 줄", 03-decisions 13-320 · 리뷰 R-272) ──

/** 속성 열쇠 — 기본 속성 템플릿 "무선 AP"(03-flows 23). `wifi_encryption` 을 가진 분류의 자산이 무선 AP 다 */
export const AP_USE_KEY = 'ap_use'
export const WIFI_ENCRYPTION_KEY = 'wifi_encryption'
export const ADMIN_PW_KEY = 'admin_pw'

/** 약한 값(13-320 ① "WPA 이하 · 기본 비밀번호", 고정값) — 열쇠마다 */
const WEAK_VALUES: Readonly<Record<string, readonly string[]>> = {
  [WIFI_ENCRYPTION_KEY]: ['WPA', 'WEP', '없음'],
  [ADMIN_PW_KEY]: ['기본값'],
}

/** 이 속성 값이 약한 값인가 — 상세 속성 구획에서 그 값만 주황 글자로 */
export const isWeakAttr = (key: string, value: unknown): boolean =>
  typeof value === 'string' && (WEAK_VALUES[key] ?? []).includes(value)

/** 약한 설정 — 약한 값을 가진 열쇠 목록(암호화 방식 · 관리자 비밀번호 순). 없으면 빈 배열. 값이 빈 칸은 약하다고 보지 않는다 */
export function weakAttrKeys(attrs: Record<string, unknown> | null | undefined): string[] {
  const a = attrs ?? {}
  return [WIFI_ENCRYPTION_KEY, ADMIN_PW_KEY].filter((k) => isWeakAttr(k, a[k]))
}

/** 목록 · 상세 태그 "약한 설정" 의 title — "암호화 WEP · 관리자 비밀번호 기본값". 약하지 않으면 null */
export function weakTitleOf(attrs: Record<string, unknown> | null | undefined): string | null {
  const keys = weakAttrKeys(attrs)
  return keys.length === 0 ? null : keys.map((k) => ko.wireless.why[k]!(String((attrs ?? {})[k]))).join(' · ')
}

/** 완료 창 · 완료 기록의 무선 AP 수(폐기 제외 AP 들의 속성) — 용도가 업무 · 외부인이 아니면 합계에만 */
export function wirelessCountsOf(aps: readonly (Record<string, unknown> | null | undefined)[]) {
  const c = { aps: 0, weak: 0, workAps: 0, workWeak: 0, guestAps: 0, guestWeak: 0 }
  for (const a of aps) {
    const weak = weakAttrKeys(a).length > 0 ? 1 : 0
    const use = (a ?? {})[AP_USE_KEY]
    c.aps++
    c.weak += weak
    if (use === '업무') { c.workAps++; c.workWeak += weak }
    if (use === '외부인') { c.guestAps++; c.guestWeak += weak }
  }
  return c
}

/**
 * 설치 위치의 같은 이름 — 앞뒤 공백을 지우고 대소문자를 무시해 같으면 같다(03-decisions 13-353 ① · 13-355 ①, 리뷰 R-297 · R-299).
 * 추가 · 이름 변경이 같은 기준이다. 서버 판정(DB 의 대소문자 무시 비교)이 정본이고, 화면은 합침 확인 창을 띄울지 미리 본다
 */
export function sameLocationName(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase()
}

// ── 서버 · 네트워크 작업 기록(03-flows 45 · 26 "보호구역 작업 기록 검토 줄", 03-decisions 13-324 · 리뷰 R-276) ──

/** 작업 종류(06-glossary `SiteWorkKind`) — 창의 선택 칸 · 점검 완료 창 표가 이 순서 */
export const SITE_WORK_KINDS = ['INSPECT', 'PART', 'CONFIG', 'INSTALL', 'OTHER'] as const
export type SiteWorkKind = (typeof SITE_WORK_KINDS)[number]
export const SITE_WORK_VENDOR_MAX = 100
export const SITE_WORK_CONTENT_MAX = 200
/** 한 번에 기록할 수 있는 자산 수 — 목록 한 쪽 최대(100)와 같다 */
export const SITE_WORK_MAX_ASSETS = 100

/** 작업 기록 창의 칸 — 화면 · api 가 같은 꼴로 넘긴다. 작업자는 임직원(`PERSON`) 또는 외부 업체(`VENDOR`) */
export type SiteWorkInput = {
  workedOn: string; kind: string; workerType: string
  workerId?: string | null; vendor?: string | null; approverId: string; content?: string | null
}

/**
 * 작업 기록 칸 판정(03-flows 45 "기록" · "작업자" · "승인자") — 화면과 service 가 같이 쓴다. `me` 는 기록하는 본인(로그인 계정의 임직원, 없으면 null).
 * 승인자는 본인 · 작업자로 고른 임직원과 다른 사람이어야 한다
 */
export function siteWorkProblem(
  v: SiteWorkInput, today: string, me: string | null,
): { field: 'workedOn' | 'kind' | 'worker' | 'approver' | 'content'; message: string } | null {
  if (!DAY_RE.test(v.workedOn ?? '') || !isRealDay(v.workedOn)) return { field: 'workedOn', message: ko.siteWork.workedOnMissing }
  if (v.workedOn > today) return { field: 'workedOn', message: ko.siteWork.notFuture }
  if (!(SITE_WORK_KINDS as readonly string[]).includes(v.kind)) return { field: 'kind', message: ko.siteWork.kindMissing }
  if (v.workerType === 'PERSON') {
    if (!v.workerId) return { field: 'worker', message: ko.siteWork.workerMissing }
  } else if (v.workerType === 'VENDOR') {
    const vendor = (v.vendor ?? '').trim()
    if (!vendor) return { field: 'worker', message: ko.siteWork.vendorMissing }
    if (vendor.length > SITE_WORK_VENDOR_MAX) return { field: 'worker', message: ko.siteWork.vendorTooLong(SITE_WORK_VENDOR_MAX) }
  } else {
    return { field: 'worker', message: ko.siteWork.workerMissing }
  }
  if (!v.approverId) return { field: 'approver', message: ko.siteWork.approverMissing }
  if (v.approverId === me || (v.workerType === 'PERSON' && v.approverId === v.workerId)) {
    return { field: 'approver', message: ko.siteWork.approverSelf }
  }
  if ((v.content ?? '').trim().length > SITE_WORK_CONTENT_MAX) return { field: 'content', message: ko.siteWork.contentTooLong(SITE_WORK_CONTENT_MAX) }
  return null
}

/** 분기 검토 완료 창 · 완료 기록의 건수(02-data-model `periodic_check.counts` `SITE_WORK_REVIEW`) */
export type SiteWorkCounts = { works: number; vendor: number; byKind: Record<SiteWorkKind, { count: number; vendor: number }> }

/** 작업 기록 줄(종류 · 외부 업체인가) → 건수. 0건 종류도 칸을 둔다(26 "0건도 줄은 그대로") */
export function siteWorkCounts(rows: readonly { kind: string; vendor: boolean }[]): SiteWorkCounts {
  const byKind = Object.fromEntries(SITE_WORK_KINDS.map((k) => [k, { count: 0, vendor: 0 }])) as SiteWorkCounts['byKind']
  let works = 0
  let vendor = 0
  for (const r of rows) {
    const k = (SITE_WORK_KINDS as readonly string[]).includes(r.kind) ? (r.kind as SiteWorkKind) : 'OTHER'
    byKind[k].count++
    works++
    if (r.vendor) { byKind[k].vendor++; vendor++ }
  }
  return { works, vendor, byKind }
}

/** 업체 이름 제안 — 앞뒤 공백을 지우고 같은 글자는 하나로, 가나다순(03-flows 45 "작업자") */
export function vendorSuggestions(...lists: readonly (readonly (string | null | undefined)[])[]): string[] {
  const set = new Set<string>()
  for (const l of lists) for (const v of l) { const t = (v ?? '').trim(); if (t) set.add(t) }
  return [...set].sort((a, b) => a.localeCompare(b, 'ko'))
}
