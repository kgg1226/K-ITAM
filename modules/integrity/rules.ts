// CSV 가져오기의 순수 판단 — 열 이름·대조·상태 전이 계획·칸 비교. DB 를 모른다.
// 정본은 docs/design/03-flows.md 14. 열 목록은 tests/arch/import-columns.test.ts 가 그 문서와 맞춰 본다.

import { canTransition } from '@/core/domain/asset/rules'
import type { OpStatus } from '@/core/domain/asset/types'
import { isRealDay } from '@/core/domain/day'
import { common } from '@/core/locales/ko'

/** 가져오는 칸(03-flows 14 "가져오는 칸"). 열 이름 → 칸. */
export const COLUMNS = {
  자산번호: 'assetNo',
  시리얼: 'serial',
  이름: 'name',
  분류: 'classCode',
  모델: 'model',
  'OS 제품': 'osProduct',
  'OS 릴리스': 'osRelease',
  'OS 에디션': 'osEdition',
  '보증 만료일': 'warrantyUntil',
  '내용연수 만료일': 'eolUntil',
  '운영 상태': 'opStatus',
  사용자: 'holderEmail',
} as const

export type Field = (typeof COLUMNS)[keyof typeof COLUMNS]

/** 분류 속성 열의 머리. `속성:cpu` → attrs.cpu */
export const ATTR_PREFIX = '속성:'

/**
 * 가져오지 않는 칸(03-flows 14 "빼는 칸", 2026-11-07). 열이 있으면 미리보기에 알린다 — 조용히 버리면
 * 사용자는 바꿨다고 믿는다. 값은 화면에 보일 이유다.
 */
export const IGNORED_COLUMNS: Record<string, string> = {
  '사고 상태': '분실은 사용자 재확인과 관리자 판정을 거친다',
  '실사 미확인': '실사 회차의 결과다',
  'CIA 점수': '할당과 직무의 CIA 점수 변경으로만 바뀐다',
  기밀성: '할당과 직무의 CIA 점수 변경으로만 바뀐다',
  무결성: '할당과 직무의 CIA 점수 변경으로만 바뀐다',
  가용성: '할당과 직무의 CIA 점수 변경으로만 바뀐다',
}

export type Header = {
  /** 열 순서대로 — 칸, 속성 열쇠, 또는 무시(null) */
  cols: ({ field: Field } | { attr: string } | null)[]
  ignored: string[]
  unknown: string[]
}

export function readHeader(cells: string[]): Header | { error: string } {
  const names = cells.map((c) => c.trim())
  const seen = new Set<string>()
  const out: Header = { cols: [], ignored: [], unknown: [] }
  for (const n of names) {
    if (seen.has(n)) return { error: `머리글에 "${n}" 열이 두 번 있습니다.` }
    seen.add(n)
    if (n in COLUMNS) out.cols.push({ field: COLUMNS[n as keyof typeof COLUMNS] })
    else if (n.startsWith(ATTR_PREFIX) && n.length > ATTR_PREFIX.length) out.cols.push({ attr: n.slice(ATTR_PREFIX.length).trim() })
    else {
      out.cols.push(null)
      if (n in IGNORED_COLUMNS) out.ignored.push(n)
      else if (n) out.unknown.push(n)
    }
  }
  if (!out.cols.some((c) => c && 'field' in c && (c.field === 'assetNo' || c.field === 'serial' || c.field === 'name'))) {
    return { error: '머리글에 자산번호·시리얼·이름 중 하나는 있어야 합니다. 첫 줄이 머리글인지 확인하십시오.' }
  }
  return out
}

export type RowValues = { values: Partial<Record<Field, string>>; attrs: Record<string, string> }

/** **빈 칸은 바꾸지 않는다**(03-flows 14) — 빈 값은 담지 않는다. */
export function readRow(header: Header, cells: string[]): RowValues {
  const out: RowValues = { values: {}, attrs: {} }
  header.cols.forEach((col, i) => {
    const v = (cells[i] ?? '').trim()
    if (!col || v === '') return
    if ('field' in col) out.values[col.field] = v
    else out.attrs[col.attr] = v
  })
  return out
}

const OP_CODES: OpStatus[] = ['IN_USE', 'WIPE_REQUIRED', 'IN_STOCK', 'REPAIR', 'DISPOSED']

/** 운영 상태 열 — 화면의 이름이나 코드. 모르는 값이면 null. */
export function readOpStatus(v: string): OpStatus | null {
  const upper = v.toUpperCase()
  if ((OP_CODES as string[]).includes(upper)) return upper as OpStatus
  const hit = Object.entries(common.opStatus).find(([, label]) => label === v)
  return hit ? (hit[0] as OpStatus) : null
}

/** 날짜 열의 형식 오류. 맞으면 null. */
export function dayError(label: string, v: string | undefined): string | null {
  if (v === undefined) return null
  return isRealDay(v) ? null : `${label} 은 YYYY-MM-DD 로 적습니다(받은 값: ${v}).`
}

// ── 대조 (03-flows 14 "대조 규칙") ─────────────────────────

export type Found = { id: string; assetNo: string; serial: string | null } | null

export type Match =
  | { kind: 'NEW' }
  | { kind: 'MATCH'; assetId: string }
  | {
    kind: 'CONFLICT'
    matchType: 'ASSET_NO_ONLY' | 'SERIAL_ONLY' | 'DIFFERENT_ASSETS'
    field: 'serial' | 'assetNo'
    oldValue: string | null
    newValue: string
  }

/**
 * 한 값만 적혀 있으면 그 값으로 찾는다. 둘 다 적혀 있는데 엇갈릴 때만 충돌이다.
 * 자산번호로 찾은 자산에 시리얼이 비어 있으면 새 시리얼을 채운다 — 엇갈림이 아니다.
 */
export function matchRow(csv: { assetNo?: string; serial?: string }, byNo: Found, bySerial: Found): Match {
  const { assetNo, serial } = csv
  if (assetNo && serial) {
    if (byNo && bySerial) {
      return byNo.id === bySerial.id
        ? { kind: 'MATCH', assetId: byNo.id }
        : { kind: 'CONFLICT', matchType: 'DIFFERENT_ASSETS', field: 'serial', oldValue: byNo.serial, newValue: serial }
    }
    if (byNo) {
      return byNo.serial === null
        ? { kind: 'MATCH', assetId: byNo.id }
        : { kind: 'CONFLICT', matchType: 'ASSET_NO_ONLY', field: 'serial', oldValue: byNo.serial, newValue: serial }
    }
    if (bySerial) {
      return { kind: 'CONFLICT', matchType: 'SERIAL_ONLY', field: 'assetNo', oldValue: bySerial.assetNo, newValue: assetNo }
    }
    return { kind: 'NEW' }
  }
  if (assetNo) return byNo ? { kind: 'MATCH', assetId: byNo.id } : { kind: 'NEW' }
  if (serial) return bySerial ? { kind: 'MATCH', assetId: bySerial.id } : { kind: 'NEW' }
  return { kind: 'NEW' }
}

// ── 운영 상태·사용자 (03-flows 14 "전이표로 한 번에 갈 수 있을 때만") ─────────

export type Action = 'ASSIGN' | 'RETURN' | 'WIPE_DONE' | 'REPAIR_IN' | 'REPAIR_OUT' | 'DISPOSE'

export type TransitionPlan =
  | { kind: 'NONE' }
  | { kind: 'ACTION'; action: Action; holderId?: string; repairTo?: 'IN_USE' | 'WIPE_REQUIRED' }
  | { kind: 'ERROR'; message: string }

const label = (s: OpStatus) => common.opStatus[s] ?? s

/** 지금 상태에서 CSV 가 적은 상태·사용자로 **한 단계**에 갈 수 있으면 그 동작, 아니면 오류. */
export function planTransition(
  cur: { opStatus: OpStatus; holderId: string | null },
  want: { opStatus?: OpStatus; holderId?: string },
): TransitionPlan {
  const to = want.opStatus ?? (want.holderId ? 'IN_USE' : undefined)
  const sameHolder = !want.holderId || want.holderId === cur.holderId
  if (cur.opStatus === 'DISPOSED') {
    return to === undefined || to === 'DISPOSED' ? { kind: 'NONE' } : { kind: 'ERROR', message: '폐기된 자산은 상태를 바꿀 수 없습니다.' }
  }
  if (to === undefined) return { kind: 'NONE' }
  if (to !== 'IN_USE' && !sameHolder) {
    return { kind: 'ERROR', message: '사용자는 사용 중으로 할당할 때만 바꿉니다.' }
  }
  if (to === cur.opStatus) {
    return sameHolder
      ? { kind: 'NONE' }
      : { kind: 'ERROR', message: '다른 사람에게 다시 할당하려면 회수 → 초기화 완료 → 할당을 차례로 거칩니다. CSV 로는 한 단계만 갑니다.' }
  }
  if (!canTransition(cur.opStatus, to)) {
    return { kind: 'ERROR', message: `${label(cur.opStatus)} 에서 ${label(to)} 로는 한 번에 갈 수 없습니다. 전이표의 단계를 차례로 거칩니다.` }
  }
  switch (`${cur.opStatus}>${to}`) {
    case 'IN_STOCK>IN_USE':
      return want.holderId
        ? { kind: 'ACTION', action: 'ASSIGN', holderId: want.holderId }
        : { kind: 'ERROR', message: '사용 중으로 바꾸려면 사용자(이메일)를 함께 적습니다.' }
    case 'IN_USE>WIPE_REQUIRED':
      return { kind: 'ACTION', action: 'RETURN' }
    case 'WIPE_REQUIRED>IN_STOCK':
      return { kind: 'ACTION', action: 'WIPE_DONE' }
    case 'REPAIR>IN_USE':
      return sameHolder
        ? { kind: 'ACTION', action: 'REPAIR_OUT', repairTo: 'IN_USE' }
        : { kind: 'ERROR', message: '수리를 마치면 원래 사용자에게 돌려줍니다. 다른 사람이면 회수 절차를 탑니다.' }
    case 'REPAIR>WIPE_REQUIRED':
      return { kind: 'ACTION', action: 'REPAIR_OUT', repairTo: 'WIPE_REQUIRED' }
    default:
      if (to === 'REPAIR') return { kind: 'ACTION', action: 'REPAIR_IN' }
      if (to === 'DISPOSED') return { kind: 'ACTION', action: 'DISPOSE' }
      return { kind: 'ERROR', message: `${label(cur.opStatus)} 에서 ${label(to)} 로는 바꿀 수 없습니다.` }
  }
}

// ── 칸 비교 ──────────────────────────────────────────────

/** IMPORT_UPDATE 가 바꾸고 되돌리기가 되돌리는 칸 — 상태·사용자·사고·실사·CIA 는 들지 않는다. */
export const DESCRIPTIVE = [
  'name', 'serial', 'classId', 'attrs', 'model', 'osProduct', 'osRelease', 'osEdition', 'warrantyUntil', 'eolUntil',
] as const

export type Descriptive = {
  name: string
  serial: string | null
  classId: string | null
  attrs: Record<string, unknown>
  model: string | null
  osProduct: string | null
  osRelease: string | null
  osEdition: string | null
  warrantyUntil: string | null
  eolUntil: string | null
}

/** CSV 값을 지금 자산에 덮어 본 결과와 바뀐 칸. 빈 칸은 이미 빠져 있다(readRow). */
export function applyValues(
  cur: Descriptive,
  v: Partial<Record<Field, string>>,
  attrs: Record<string, string>,
  classId: string | null | undefined,
): { next: Descriptive; changed: (keyof Descriptive)[] } {
  const next: Descriptive = {
    ...cur,
    ...(v.name !== undefined ? { name: v.name } : {}),
    ...(v.serial !== undefined ? { serial: v.serial } : {}),
    ...(classId !== undefined ? { classId } : {}),
    ...(v.model !== undefined ? { model: v.model } : {}),
    ...(v.osProduct !== undefined ? { osProduct: v.osProduct } : {}),
    ...(v.osRelease !== undefined ? { osRelease: v.osRelease } : {}),
    ...(v.osEdition !== undefined ? { osEdition: v.osEdition } : {}),
    ...(v.warrantyUntil !== undefined ? { warrantyUntil: v.warrantyUntil } : {}),
    ...(v.eolUntil !== undefined ? { eolUntil: v.eolUntil } : {}),
    attrs: Object.keys(attrs).length > 0 ? { ...cur.attrs, ...attrs } : cur.attrs,
  }
  const changed = DESCRIPTIVE.filter((k) => JSON.stringify(next[k]) !== JSON.stringify(cur[k]))
  return { next, changed }
}
