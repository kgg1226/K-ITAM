// CSV 가져오기의 순수 판단 — 열 이름·대조·상태 전이 계획·칸 비교. DB 를 모른다.
// 정본은 docs/design/03-flows.md 14. 열 목록은 tests/arch/import-columns.test.ts 가 그 문서와 맞춰 본다.

import { ACTION_FROM, REPAIR_OUT_WIPE_ONLY, canRepairOutToUse, canStartAction, canTransition } from '@/core/domain/asset/rules'
import type { IncidentKind, IncidentStatus, OpStatus } from '@/core/domain/asset/types'
import { EXAMPLE_ASSET_NO_PREFIX, isExampleAssetNo } from '@/core/domain/asset-no-format'
import { readImportDay } from '@/core/domain/day'
import { headerKey, unknownColumns, type UnknownColumn } from '@/core/domain/csv/header'
import { normalizeOsDetail } from '@/core/domain/asset/os-detail'
import { common, transitionText } from '@/core/locales/ko'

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
  // OS 상세 버전(13-444 · 리뷰 R-414) — 기록일은 가져오지 않는다(`IGNORED_COLUMNS`)
  'OS 상세 버전': 'osDetail',
  // 끝나는 날 이름(03-decisions 13-97 · 리뷰 R-52). 예전 머리는 아래 `OLD_COLUMNS` 가 같은 칸으로 받는다
  '무상 수리 만료': 'warrantyUntil',
  '내용연수 만료': 'eolUntil',
  '운영 상태': 'opStatus',
  사용자: 'holderEmail',
} as const

export type Field = (typeof COLUMNS)[keyof typeof COLUMNS]

/**
 * 예전 머리 → 지금 머리(03-flows 14 "가져오는 칸", 03-decisions 13-97 · 리뷰 R-52). 예전 서식으로 만든 파일이 그대로 들어오게 같은 칸으로 받는다.
 * 예시 파일 · 내보내기는 지금 머리만 쓴다. 한 파일에 예전 머리와 지금 머리가 함께 있으면 어느 값을 쓸지 몰라 막는다(`readHeader`).
 */
export const OLD_COLUMNS: Record<string, keyof typeof COLUMNS> = {
  '보증 만료일': '무상 수리 만료',
  '내용연수 만료일': '내용연수 만료',
}

/** 분류 속성 열의 머리. `속성:cpu` → attrs.cpu */
export const ATTR_PREFIX = '속성:'

/** 미리보기 줄의 속성 칸 이름. `attrs.cpu` 는 열 `속성:cpu` 다. */
const ATTR_FIELD = 'attrs.'

/** 칸 → 열 이름. 분류는 열에 코드로 들어와 `classId` 로 바뀌므로 둘 다 "분류" 다. */
const COLUMN_OF: Record<string, string> = Object.fromEntries(Object.entries(COLUMNS).map(([col, field]) => [field, col]))
COLUMN_OF.classId = COLUMN_OF.classCode!

/**
 * 화면에 적을 열 이름(03-flows 14 "가져오는 칸" 의 열 이름 — 예시 CSV 머리와 같은 `COLUMNS` 한 곳). 미리보기의 바뀌는 칸 · 충돌 칸 ·
 * 날짜 오류가 코드 이름(`name` · `serial`)이 아니라 사용자가 CSV 에서 고치는 머리글로 적는다(리뷰 R-80 라 ①). 속성은 `속성:<열쇠>`.
 * 모르는 칸은 받은 이름 그대로다.
 */
export function columnOf(field: string): string {
  if (field.startsWith(ATTR_FIELD)) return `${ATTR_PREFIX}${field.slice(ATTR_FIELD.length)}`
  return COLUMN_OF[field] ?? field
}

/**
 * 가져오지 않는 칸(03-flows 14 "빼는 칸", 2026-11-07) — 변경할 수 있는 위치별 묶음(screens/integrity "제외되는 열의 안내", 03-decisions 13-445 ·
 * 리뷰 R-415). 열이 있으면 미리보기에 알린다 — 조용히 버리면 사용자는 바꿨다고 믿는다. 업로드 화면의 숫자 태그와 미리보기의 숫자 태그가 이 상수를
 * 함께 사용한다(목록 전체 · 파일에 있는 열만).
 */
export const IGNORED_GROUPS: readonly { where: string; names: readonly string[] }[] = [
  { where: '자산 상세에서 변경', names: ['사고 상태', '관리 책임자'] },
  { where: '구매 정보 가져오기에서 변경', names: ['구매가', '취득일'] },
  { where: '할당과 직무에 따라 자동 변경', names: ['기밀성', '무결성', '가용성'] },
  // OS 상세 버전의 기록일(13-444 · 리뷰 R-414) — 자동으로 정해지는 값끼리 이어서 둔다
  { where: '상세 버전을 변경하면 자동 기록', names: ['OS 상세 버전 기록일'] },
  { where: '실사에서 확인', names: ['실사 미확인'] },
  { where: '임직원 정보에서 변경', names: ['사용자 조직', '사용자 직책'] },
  { where: '예시 파일의 열로 나누어 입력', names: ['OS', '속성'] },
]

/**
 * 내보낸 자산 목록에만 있는 열 — 가져오지 않지만 속성 예약 라벨은 아니다(조사 csv-roundtrip 5절). 같은 이름의 속성은 `속성:` 이 붙은 열로
 * 들어오므로 이 이름과 겹치지 않는다.
 */
export const EXPORT_ONLY_COLUMNS: readonly string[] = ['사용자 조직', '사용자 직책', 'OS', '속성']

/** 예전 열 이름 → 묶음 안에서 보일 이름. "구매일" 은 "취득일" 로, "CIA 점수" 는 기밀성 묶음에 그 이름으로 보인다 */
const IGNORED_OLD: Record<string, { name: string; where: string }> = {
  구매일: { name: '취득일', where: '구매 정보 가져오기에서 변경' },
  'CIA 점수': { name: 'CIA 점수', where: '할당과 직무에 따라 자동 변경' },
}

/** 열 이름 → 묶음 안의 이름과 위치 */
export const IGNORED_COLUMNS: Record<string, { name: string; where: string }> = {
  ...Object.fromEntries(IGNORED_GROUPS.flatMap((g) => g.names.map((n) => [n, { name: n, where: g.where }]))),
  ...IGNORED_OLD,
}

// ── 속성 값 (03-flows 14 "가져오는 칸" — `속성:<열쇠>`) ─────────

const YES = new Set(['예', 'true'])
const NO = new Set(['아니요', '아니오', 'false'])

/**
 * CSV 의 글자를 속성 형식의 값으로 바꾼다. `number` 는 숫자, `boolean` 은 예 · 아니요(아니오 · true · false).
 * 바꿀 수 없으면 글자를 그대로 돌려준다 — 그러면 속성 검사(`validateAttrs`)가 형식 오류로 적는다.
 * 나머지 형식(`text` · `select` · `date`)은 글자 그대로다.
 */
export function readAttrValue(type: string, raw: string): unknown {
  const v = raw.trim()
  // 세 자리마다 있는 쉼표(`1,024`)는 제외하고 해석한다 — 스프레드시트가 천 단위 구분 기호를 붙여 저장한다(13-455 · 리뷰 R-423)
  if (type === 'number') {
    const n = /^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(v) ? v.replaceAll(',', '') : v
    return /^-?\d+(\.\d+)?$/.test(n) ? Number(n) : v
  }
  // 날짜는 다섯 종류의 가져오기가 같은 형식(03-decisions 13-402 ⑤ · R-355) — 못 읽으면 글자 그대로 넘겨 속성 검사가 형식 오류로 적는다
  if (type === 'date') return readImportDay(v) ?? v
  if (type === 'boolean') {
    const low = v.toLowerCase()
    if (YES.has(low)) return true
    if (NO.has(low)) return false
  }
  return v
}

// ── 예시 파일 (03-flows 14 "예시 파일", 05-questions U9-2 (가)) ───────

/** 예시 행인가 — 자산번호가 `예시-` 로 시작한다. 가져올 때 오류로 세지 않고 건너뛴다. */
export function isExampleRow(v: Partial<Record<Field, string>>): boolean {
  return isExampleAssetNo(v.assetNo)
}

/** 예시 파일에 담을 속성 정의 — classification 의 AttrDefDto 에서 이 모듈이 쓰는 칸만. */
export type TemplateAttr = { key: string; label: string; type: string; required: boolean; options: string[] | null }

/** 화면의 "입력 형식" 칸. */
export function attrFormatLabel(a: Pick<TemplateAttr, 'type' | 'options'>): string {
  switch (a.type) {
    case 'number': return '숫자'
    case 'date': return '날짜(YYYY-MM-DD)'
    case 'boolean': return '예 / 아니요'
    case 'select': return `목록: ${(a.options ?? []).join(' · ')}`
    default: return '텍스트'
  }
}

/** 예시 행의 값 — 형식에서 만든다. 실제 자산 값은 넣지 않는다. */
export function exampleAttrValue(a: Pick<TemplateAttr, 'type' | 'options'>, today: string): string {
  switch (a.type) {
    case 'number': return '0'
    case 'date': return today
    case 'boolean': return '예'
    case 'select': return a.options?.[0] ?? ''
    default: return '예시'
  }
}

export const EXAMPLE_ASSET_NO = `${EXAMPLE_ASSET_NO_PREFIX}0001`
export const EXAMPLE_NAME = '예시 자산'

/**
 * 예시 파일의 머리글과 예시 행. `classes` 는 고른 순서대로이고 각자의 속성은 표시 순서(상위 단계부터)다.
 * - 속성 열은 **같은 열쇠를 한 번만** 적는다 — 처음 나온 분류의 정의를 쓴다.
 * - 예시 행은 하나다. 분류는 처음 고른 분류의 코드이고, 속성은 그 분류의 것만 채운다(다른 분류에만 있는 칸은 비운다).
 */
export function buildTemplate(
  classes: { code: string; attrs: TemplateAttr[] }[],
  today: string,
): { header: string[]; example: string[]; attrs: TemplateAttr[] } {
  const attrs: TemplateAttr[] = []
  const seen = new Set<string>()
  for (const c of classes) {
    for (const a of c.attrs) {
      if (seen.has(a.key)) continue
      seen.add(a.key)
      attrs.push(a)
    }
  }
  const first = classes[0]
  const firstKeys = new Map((first?.attrs ?? []).map((a) => [a.key, a]))
  const common = (Object.values(COLUMNS) as Field[]).map((f) => {
    if (f === 'assetNo') return EXAMPLE_ASSET_NO
    if (f === 'name') return EXAMPLE_NAME
    if (f === 'classCode') return first?.code ?? ''
    return ''
  })
  return {
    header: [...Object.keys(COLUMNS), ...attrs.map((a) => `${ATTR_PREFIX}${a.key}`)],
    example: [...common, ...attrs.map((a) => {
      const own = firstKeys.get(a.key)
      return own ? exampleAttrValue(own, today) : ''
    })],
    attrs,
  }
}

/** 예시 파일 이름 — `자산 가져오기 예시_<분류 코드>_<YYYY-MM-DD>.csv`. 분류가 여럿이면 고른 순서대로 `-` 로 잇는다. */
export function templateFilename(codes: string[], today: string): string {
  return `자산 가져오기 예시_${codes.join('-')}_${today}.csv`
}

export type Header = {
  /** 열 순서대로 — 칸, 속성 열쇠, 또는 무시(null) */
  cols: ({ field: Field } | { attr: string } | null)[]
  ignored: string[]
  unknown: UnknownColumn[]
}

/** 머리글 비교 값 → 열 이름. 공백을 지우고 비교한다(flows/integrity 14 "머리글은 공백을 제외하고 비교한다", 리뷰 R-374) */
const byKey = <V>(o: Record<string, V>): Map<string, [string, V]> => new Map(Object.entries(o).map(([k, v]) => [headerKey(k), [k, v]]))
const COLUMN_KEYS = byKey(COLUMNS)
const OLD_COLUMN_KEYS = byKey(OLD_COLUMNS)
const IGNORED_KEYS = byKey(IGNORED_COLUMNS)
const ATTR_KEY = headerKey(ATTR_PREFIX)

/**
 * 파일에 있는 가져오지 않는 열을 위치별로 묶는다 — 묶음 순서는 `IGNORED_GROUPS`, 묶음 안은 그 순서 뒤에 예전 이름. 공백만 다른 머리(`사고상태`)도
 * 같은 열이다. 같은 이름이 두 번 보이지 않는다(구매일 · 취득일이 함께 있어도 취득일 하나)
 */
export function ignoredGroupsOf(columns: readonly string[]): { where: string; names: string[] }[] {
  const found = new Set(columns.flatMap((c) => {
    const hit = IGNORED_KEYS.get(headerKey(c))?.[1]
    return hit ? [hit.name] : []
  }))
  const order = [...IGNORED_GROUPS.map((g) => ({ where: g.where, names: [...g.names] }))]
  for (const o of Object.values(IGNORED_OLD)) {
    const g = order.find((x) => x.where === o.where)!
    if (!g.names.includes(o.name)) g.names.push(o.name)
  }
  return order.flatMap((g) => {
    const names = g.names.filter((n) => found.has(n))
    return names.length > 0 ? [{ where: g.where, names }] : []
  })
}

/** 머리글을 열로 — 이름이 빈 열은 제외하고 중복 열로 판정하지 않는다. 값이 있으면 `unknown` 에 열 문자로 알린다(`rows`, 13-455 · 리뷰 R-423) */
export function readHeader(cells: string[], rows: readonly (readonly string[])[] = []): Header | { error: string } {
  const names = cells.map((c) => c.trim())
  // 공백만 다른 두 열은 같은 열이다 — 중복 열 오류(13-418 ①)
  const seen = new Set<string>()
  // 칸마다 처음 본 머리 — 예전 머리와 지금 머리가 같은 칸을 두 번 채우지 않게(R-52)
  const byField = new Map<Field, string>()
  const out: Header = { cols: [], ignored: [], unknown: [] }
  /** 읽는 열과 알려진 제외 열의 위치 — 나머지가 모르는 열이다 */
  const known: number[] = []
  for (const [i, n] of names.entries()) {
    const k = headerKey(n)
    // 엑셀이 서식만 남은 오른쪽 열까지 저장한 빈 이름 — 빈 이름끼리는 중복 열이 아니다(13-455)
    if (k === '') { out.cols.push(null); continue }
    known.push(i)
    if (seen.has(k)) return { error: `머리글에 "${n}" 열이 두 번 있습니다.` }
    seen.add(k)
    // 비교 표는 Map 이라 "toString" · "constructor" 같은 머리를 물려받은 열쇠로 알아보지 않는다
    const col = (COLUMN_KEYS.get(k)?.[0] ?? OLD_COLUMN_KEYS.get(k)?.[1]) as keyof typeof COLUMNS | undefined
    if (col) {
      const field = COLUMNS[col]
      const prev = byField.get(field)
      // 열 이름 바로 뒤에 조사를 붙이지 않는다(13-171 ④ · 리뷰 R-82 나)
      if (prev) return { error: `머리글에 같은 칸(${col})을 가리키는 열이 둘 있습니다 — "${prev}" · "${n}". 하나만 남기십시오.` }
      byField.set(field, n)
      out.cols.push({ field })
    }
    // `속성:` 뒤의 속성 이름은 앞뒤 공백만 지운다 — 속성 열쇠의 가운데 공백은 그대로다(13-418 ①)
    else if (k.startsWith(ATTR_KEY) && k.length > ATTR_KEY.length) out.cols.push({ attr: n.slice(n.indexOf(':') + 1).trim() })
    else {
      out.cols.push(null)
      if (IGNORED_KEYS.has(k)) out.ignored.push(n)
      else known.pop()
    }
  }
  out.unknown = unknownColumns(cells, known, [], rows)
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

/**
 * 날짜 열의 형식 오류. 맞으면 null. 열 이름 뒤에 조사를 붙이지 않는다 — 고정된 말 "날짜 칸" 을 앞에 두고 열 이름은 쌍점 앞에
 * 둔다(03-decisions 13-171 ④, 리뷰 R-80 라 ②). 받침에 따라 바뀌는 조사를 이름에 붙이면 반은 틀린다.
 */
export function dayError(column: string, v: string | undefined): string | null {
  if (v === undefined) return null
  // 다섯 종류의 가져오기가 같은 날짜 형식(03-flows 14 "날짜 형식", 03-decisions 13-402 ⑤ · R-355) — 화면의 형식 안내는 그대로다
  return readImportDay(v) ? null : `날짜 칸 ${column}: YYYY-MM-DD 로 입력하십시오(받은 값: ${v}).`
}

// ── 내보낸 파일을 다시 가져올 때 (03-flows 14, 03-decisions 13-402 · 리뷰 R-355) ─────────

/** 스프레드시트가 바꿨을 수 있는 칸 — 텍스트로 저장하는 칸(`text` 속성은 부르는 쪽이 고른다) */
export const TEXT_FIELDS = ['serial', 'name', 'model', 'osProduct', 'osRelease', 'osEdition', 'osDetail'] as const

/**
 * 엑셀이 12자리 이상의 숫자를 지수로 바꾼 값인가 — `3.56938E+14` · `3.56938035643809E+014`. 지수가 11 이상(12자리 이상)이고 `E+` 가
 * 있어야 한다 — `4C5300E12` 처럼 글자가 섞였거나 `E+` 가 없는 시리얼은 정상이다.
 */
export function isExcelExponent(v: string): boolean {
  const m = /^-?\d(?:\.\d+)?E\+(\d+)$/i.exec(v.trim())
  return m !== null && Number(m[1]) >= 11
}

/** 기존 값에서 앞자리 0만 빠진 값인가 — `00482913` → `482913`. 기존 값이 숫자만이고 앞자리가 0일 때만 */
export function lostLeadingZeros(existing: string | null | undefined, got: string): boolean {
  if (!existing || !/^0+\d*$/.test(existing) || got === existing) return false
  const tail = existing.replace(/^0+/, '')
  return tail !== '' && tail === got
}

/**
 * 기존 값에서 소수점 뒤 끝자리 0만 빠진 값인가 — `26100.10250` → `26100.1025`(13-444 · 리뷰 R-414). 스프레드시트가 소수로 읽어
 * 끝자리 0을 지운다. 기존 값이 `숫자.숫자` 꼴이고 끝자리가 0일 때만(`26100.10` → `26100.1`, 점까지 지운 `26100` 도)
 */
export function lostTrailingZeros(existing: string | null | undefined, got: string): boolean {
  if (!existing || !/^\d+\.\d*0$/.test(existing) || got === existing) return false
  const head = existing.replace(/0+$/, '').replace(/\.$/, '')
  return got === head || got === existing.replace(/0+$/, '')
}

/**
 * 기존 자산의 텍스트 칸을 유지할 이유 — 지수 표기(`exponent`) · 앞자리 0 빠짐(`zeros`) · 끝자리 0 빠짐(`trailing`). 유지하지 않으면 null.
 * 지수 표기는 받은 값이 기존 값과 같으면(원래 그 글자였으면) 유지하지 않는다 — 바뀐 것이 없다.
 */
export function keepReason(existing: string | null | undefined, got: string): 'exponent' | 'zeros' | 'trailing' | null {
  if (existing === got) return null
  if (isExcelExponent(got)) return 'exponent'
  if (lostLeadingZeros(existing, got)) return 'zeros'
  return lostTrailingZeros(existing, got) ? 'trailing' : null
}

/** 유지한 칸의 알림 한 줄 — 이유마다 다른 문구(03-flows 14 "내보낸 파일을 다시 가져올 때") */
export function keptNote(why: 'exponent' | 'zeros' | 'trailing', column: string): string {
  return why === 'exponent' ? ROUNDTRIP.keptExponent(column) : why === 'zeros' ? ROUNDTRIP.keptZeros(column) : ROUNDTRIP.keptTrailing(column)
}

/** 미리보기 · 오류 문구(03-flows 14 "오류 문구") — 값 바로 뒤에 조사를 붙이지 않고 "열 이름: 이유(받은 값: …)." */
export const ROUNDTRIP = {
  keptExponent: (column: string) => `${column}: 엑셀 지수 표기라 기존 값을 유지합니다.`,
  keptZeros: (column: string) => `${column}: 앞자리 0이 없는 값이라 기존 값을 유지합니다.`,
  keptTrailing: (column: string) => `${column}: 끝자리 0이 없는 값이라 기존 값을 유지합니다.`,
  exponent: (column: string, v: string) => `${column}: 엑셀이 지수로 변경한 값입니다(받은 값: ${v}). 셀 서식을 텍스트로 변경한 뒤 입력하십시오.`,
  classMissing: (v: string) => `분류: 최하위 분류의 코드나 경로가 아닙니다(받은 값: ${v}).`,
  classDup: (v: string) => `분류: 같은 경로의 분류가 둘 이상입니다. 분류 코드로 입력하십시오(받은 값: ${v}).`,
  holderName: (v: string) => `사용자: 이메일로 입력하십시오(받은 값: ${v}).`,
  holderMissing: (v: string) => `사용자: 임직원에 없는 이메일입니다(받은 값: ${v}).`,
  holderLeft: (v: string) => `사용자: 퇴사한 임직원입니다(받은 값: ${v}).`,
  opStatus: (v: string) => `운영 상태: 사용 중 · 초기화 필요 · 재고 · 수리 중 중에서 입력하십시오(받은 값: ${v}).`,
}

/**
 * 사용자 칸이 지금 사용자와 같은가 — `@` 가 없는 값은 지금 사용자의 이름 또는 마스킹된 이름과 같을 때만(03-decisions 13-402 ②).
 * 이름으로 사람을 찾지 않는다(동명이인). `holderName` 은 서버에서만 쓰고 화면으로 보내지 않는다.
 */
export function isSameHolderName(v: string, holderName: string | null | undefined, masked: string | null | undefined): boolean {
  if (!holderName) return false
  const t = v.trim()
  return t === holderName.trim() || (!!masked && t === masked)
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

/** 가져오기가 실행하는 동작 — **폐기는 없다**(03-decisions 13-10, 05-questions R35-1 (가)). 폐기는 자산 상세에서 한 대씩, 다시 적기 · 사유를 거친다 */
export type Action = 'ASSIGN' | 'RETURN' | 'WIPE_DONE' | 'REPAIR_IN' | 'REPAIR_OUT'

/** 운영 상태 "폐기" 행의 오류 — 동작 api 의 확인 · 사유를 건너는 길을 남기지 않는다(R-35, 리뷰 51) */
export const DISPOSE_NOT_IMPORTED = '폐기는 자산 상세에서 한 대씩 합니다(자산번호 · 시리얼 확인 · 사유).'
/**
 * 보조저장매체 표시 분류(물려받은 것까지)의 자산에 지금과 다른 사용자를 적은 행(신규 행 포함)은 오류(03-decisions 13-260 · 03-flows 14, 리뷰 R-198).
 * 대여는 승인자 · 사유 · 반납 예정일이 필요해(13-255) 자산 상세의 배정 창에서만 한다 — 폐기(13-10)와 같은 꼴.
 */
export const MEDIA_NOT_IMPORTED = '보조저장매체는 자산 상세에서 할당합니다.'

/** 이 행이 보조저장매체 배정인가 — 사용자를 적었고 지금 사용자와 다르며, 행이 갈 분류가 보조저장매체 표시 분류다 */
export function isMediaAssignRow(
  row: { holderId: string | undefined; classId: string | null },
  existing: { holderId: string | null } | null,
  removable: ReadonlySet<string>,
): boolean {
  if (!row.holderId || !row.classId || !removable.has(row.classId)) return false
  return !existing || existing.holderId !== row.holderId
}

export type TransitionPlan =
  | { kind: 'NONE' }
  | { kind: 'ACTION'; action: Action; holderId?: string; repairTo?: 'IN_USE' | 'WIPE_REQUIRED' }
  | { kind: 'ERROR'; message: string }

const label = (s: OpStatus) => common.opStatus[s] ?? s

/**
 * 지금 상태에서 CSV 가 적은 상태·사용자로 **한 단계**에 갈 수 있으면 그 동작, 아니면 오류.
 * 분실로 확정한 자산은 어떤 동작도 받지 않는다 — 자산 상세 · 일괄 처리와 같은 판정(`canStartAction`) · 같은 문장(13-461 · 리뷰 R-428).
 */
export function planTransition(
  cur: {
    opStatus: OpStatus; holderId: string | null; sharedOrgId?: string | null; repairAfterReturn?: boolean
    incidentStatus?: IncidentStatus; incidentKind?: IncidentKind | null
  },
  want: { opStatus?: OpStatus; holderId?: string },
): TransitionPlan {
  const plan = planStep(cur, want)
  if (plan.kind !== 'ACTION' || cur.incidentStatus !== 'LOST') return plan
  if (canStartAction({ opStatus: cur.opStatus, incidentStatus: cur.incidentStatus }, plan.action)) return plan
  return {
    kind: 'ERROR',
    message: transitionText({
      subject: 'asset', action: plan.action, from: cur.opStatus, allowed: ACTION_FROM[plan.action],
      incident: cur.incidentStatus, incidentKind: cur.incidentKind ?? null,
    }),
  }
}

function planStep(
  cur: { opStatus: OpStatus; holderId: string | null; sharedOrgId?: string | null; repairAfterReturn?: boolean },
  want: { opStatus?: OpStatus; holderId?: string },
): TransitionPlan {
  const to = want.opStatus ?? (want.holderId ? 'IN_USE' : undefined)
  const sameHolder = !want.holderId || want.holderId === cur.holderId
  // 이미 폐기한 자산 — 상태 칸이 비었거나 "폐기" 그대로면 바뀜 없음, 다른 상태면 오류(리뷰 51 둘째 판)
  if (cur.opStatus === 'DISPOSED') {
    return to === undefined || to === 'DISPOSED' ? { kind: 'NONE' } : { kind: 'ERROR', message: '폐기된 자산은 상태를 변경할 수 없습니다.' }
  }
  // 폐기하지 않은 자산 · 새 자산을 폐기로 보내는 행은 오류다 — 폐기는 자산 상세에서 한 대씩(13-10 · R35-1 (가))
  if (to === 'DISPOSED') return { kind: 'ERROR', message: DISPOSE_NOT_IMPORTED }
  if (to === undefined) return { kind: 'NONE' }
  if (to !== 'IN_USE' && !sameHolder) {
    return { kind: 'ERROR', message: '사용자는 사용 중으로 할당할 때만 변경합니다.' }
  }
  if (to === cur.opStatus) {
    return sameHolder
      ? { kind: 'NONE' }
      : { kind: 'ERROR', message: '다른 사람에게 다시 할당하려면 회수 → 초기화 완료 → 할당을 차례로 거칩니다. CSV 로는 한 단계만 갑니다.' }
  }
  if (!canTransition(cur.opStatus, to)) {
    return { kind: 'ERROR', message: `${label(cur.opStatus)} 에서 ${label(to)} 로는 바로 갈 수 없습니다. 전이표의 단계를 차례로 거칩니다.` }
  }
  switch (`${cur.opStatus}>${to}`) {
    case 'IN_STOCK>IN_USE':
      return want.holderId
        ? { kind: 'ACTION', action: 'ASSIGN', holderId: want.holderId }
        : { kind: 'ERROR', message: '사용 중으로 변경하려면 사용자(이메일)를 함께 입력하십시오.' }
    case 'IN_USE>WIPE_REQUIRED':
      return { kind: 'ACTION', action: 'RETURN' }
    case 'WIPE_REQUIRED>IN_STOCK':
      return { kind: 'ACTION', action: 'WIPE_DONE' }
    case 'REPAIR>IN_USE':
      // 회수한 기기 · 사용자가 없는 자산은 초기화 필요로만(03-flows lifecycle "회수한 기기의 수리") — 자산 상세 · 일괄 처리와 같은 판정 · 문장
      if (!canRepairOutToUse({ holderId: cur.holderId, sharedOrgId: cur.sharedOrgId ?? null, repairAfterReturn: cur.repairAfterReturn ?? false })) {
        return { kind: 'ERROR', message: REPAIR_OUT_WIPE_ONLY }
      }
      return sameHolder
        ? { kind: 'ACTION', action: 'REPAIR_OUT', repairTo: 'IN_USE' }
        : { kind: 'ERROR', message: '수리를 마치면 원래 사용자에게 돌려줍니다. 다른 사람이면 회수 절차를 탑니다.' }
    case 'REPAIR>WIPE_REQUIRED':
      return { kind: 'ACTION', action: 'REPAIR_OUT', repairTo: 'WIPE_REQUIRED' }
    default:
      if (to === 'REPAIR') return { kind: 'ACTION', action: 'REPAIR_IN' }
      return { kind: 'ERROR', message: `${label(cur.opStatus)} 에서 ${label(to)} 로는 변경할 수 없습니다.` }
  }
}

// ── 칸 비교 ──────────────────────────────────────────────

/** IMPORT_UPDATE 가 바꾸고 되돌리기가 되돌리는 칸 — 상태·사용자·사고·실사·CIA 는 들지 않는다. */
export const DESCRIPTIVE = [
  'name', 'serial', 'classId', 'attrs', 'model', 'osProduct', 'osRelease', 'osEdition', 'osDetail', 'warrantyUntil', 'eolUntil',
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
  /** OS 상세 버전(13-444 · R-414) — 기록일은 core 가 저장할 때 정한다 */
  osDetail: string | null
  warrantyUntil: string | null
  eolUntil: string | null
}

/** CSV 값을 지금 자산에 덮어 본 결과와 바뀐 칸. 빈 칸은 이미 빠져 있다(readRow). */
export function applyValues(
  cur: Descriptive,
  v: Partial<Record<Field, string>>,
  attrs: Record<string, unknown>,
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
  // Windows 는 `10.0.` 을 제외해 수집한 값과 같은 형식으로(flows/eol "OS 상세 버전과 기록일")
  if (v.osDetail !== undefined) next.osDetail = normalizeOsDetail(next.osProduct, v.osDetail)
  const changed = DESCRIPTIVE.filter((k) => JSON.stringify(next[k]) !== JSON.stringify(cur[k]))
  return { next, changed }
}

/** 분류가 없는 자산의 분류 칸 — 미리보기 줄에서 빈 글자 대신 적는다(리뷰 R-82 가). */
export const NO_CLASS = '(빈 칸)'

/**
 * 미리보기 줄의 값 하나(리뷰 R-82 가). 참/거짓은 "예" · "아니오"(자산 상세 · 변경 이력과 같은 말), 비면 빈 글자, 글자는 그대로,
 * 그 밖(숫자 · 목록)은 JSON 글자 그대로다.
 */
export function showValue(v: unknown): string {
  if (v === null || v === undefined) return ''
  if (typeof v === 'boolean') return v ? '예' : '아니요'
  return typeof v === 'string' ? v : JSON.stringify(v)
}

/**
 * 미리보기의 바뀌는 칸 줄. 속성은 묶음 하나(`attrs`)가 아니라 **바뀐 열쇠마다 한 줄**(`attrs.<열쇠>`)이다 — 화면이 열 이름
 * `속성:<열쇠>` 로 적는다(리뷰 R-80 라 ①). 값은 `showValue` 로 적고, 분류는 id 가 아니라 사용자가 CSV 의 "분류" 열에 적는
 * **분류 코드**다(`classCode` — 부르는 쪽이 id 로 찾아 준다, 리뷰 R-82 가). 분류가 없으면 `NO_CLASS`. 코드를 못 찾으면 id 를 그대로 적는다
 * (자산이 가리키는 분류는 지울 수 없어 생기지 않는 일이다).
 */
export function changeLines(
  cur: Descriptive,
  next: Descriptive,
  changed: readonly (keyof Descriptive)[],
  classCode: (id: string) => string | undefined,
): { field: string; oldValue: string; newValue: string }[] {
  const showClass = (id: string | null) => (id === null ? NO_CLASS : classCode(id) ?? id)
  return changed.flatMap((f) => {
    if (f === 'classId') return [{ field: f, oldValue: showClass(cur.classId), newValue: showClass(next.classId) }]
    if (f !== 'attrs') return [{ field: f, oldValue: showValue(cur[f]), newValue: showValue(next[f]) }]
    const keys = [...new Set([...Object.keys(cur.attrs), ...Object.keys(next.attrs)])]
    return keys
      .filter((k) => JSON.stringify(cur.attrs[k]) !== JSON.stringify(next.attrs[k]))
      .map((k) => ({ field: `${ATTR_FIELD}${k}`, oldValue: showValue(cur.attrs[k]), newValue: showValue(next.attrs[k]) }))
  })
}
