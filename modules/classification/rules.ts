// 순수 함수만 둔다. Prisma·zod·next 를 import 하지 않는다.
import { isRealDay } from '@/core/domain/day'
import type { AttrDefDto, AttrType } from './dto'

export const ATTR_TYPES: AttrType[] = ['text', 'number', 'select', 'date', 'boolean']

const CODE = /^[A-Z]{2,4}$/
const KEY = /^[a-z][a-z0-9_]{0,29}$/
export function isValidCode(code: string): boolean {
  return CODE.test(code)
}

/** asset.attrs 의 키. 영소문자로 시작하는 snake_case 30자 이내. */
export function isValidKey(key: string): boolean {
  return KEY.test(key)
}

/**
 * 자산의 고정 칸과 겹치는 속성 키 · 라벨(02-data-model "attr_def", 05-questions U9-1 (가)). 같은 값이 두 곳에 적히면
 * CSV 열과 등록 화면에서 어느 쪽이 정본인지 알 수 없다. 라벨 목록은 CSV 가져오기의 열 이름 전부를 담는다 —
 * `tests/arch/import-columns.test.ts` 가 02 의 표 · 03-flows 14 의 표와 맞춰 본다.
 */
export const RESERVED_ATTR_KEYS = [
  'assetNo', 'serial', 'name', 'classId', 'model', 'osProduct', 'osRelease', 'osEdition', 'osDetail', 'osDetailAt', 'warrantyUntil', 'eolUntil',
  'opStatus', 'holderId', 'managerId', 'managerPendingId', 'incidentStatus', 'auditUnchecked', 'ciaC', 'ciaI', 'ciaA',
  'ciaSource', 'purchasePrice', 'purchasedAt',
] as const

export const RESERVED_ATTR_LABELS = [
  '자산번호', '시리얼', '이름', '분류', '모델', 'OS 제품', 'OS 릴리스', 'OS 에디션', 'OS 상세 버전', 'OS 상세 버전 기록일',
  // 끝나는 날 이름(03-decisions 13-97 · 리뷰 R-52) — 지금 이름 넷과 예전 이름 둘(예전 CSV 머리로 받으므로 속성 라벨로도 막는다)
  '무상 수리 만료', '무상 수리(보증) 만료', '보안 지원 종료', '내용연수 만료', '보증 만료일', '내용연수 만료일',
  '운영 상태', '사용자', '관리 책임자', '구매가', '취득일', '구매일', '사고 상태', '실사 미확인', 'CIA 점수', '기밀성', '무결성', '가용성',
  '보안 등급',
] as const

/** 키 비교 — `_` 를 빼고 소문자로. 속성 키는 snake_case 라 `asset_no` 가 `assetNo` 와 같아진다. */
const normKey = (k: string) => k.replace(/_/g, '').toLowerCase()
/** 라벨 비교 — 공백을 모두 빼고 소문자로. "보증만료일" · "os 제품" 도 같아진다. */
const normLabel = (l: string) => l.replace(/\s+/g, '').toLowerCase()

const KEYS = new Map(RESERVED_ATTR_KEYS.map((k) => [normKey(k), k]))
const LABELS = new Map(RESERVED_ATTR_LABELS.map((l) => [normLabel(l), l]))
/** 예전 이름이 걸리면 안내는 지금 이름으로 한다(03-decisions 13-97) — 화면에 예전 이름을 다시 보이지 않게 */
const NOW_NAME: Partial<Record<(typeof RESERVED_ATTR_LABELS)[number], string>> = { '보증 만료일': '무상 수리 만료', '내용연수 만료일': '내용연수 만료' }

/** 예약 키 · 라벨이면 화면에 보일 이유, 아니면 null. 넘긴 것만 본다 — 라벨만 고칠 때는 라벨만 넘긴다. */
export function reservedAttrError(input: { key?: string; label?: string }): string | null {
  const key = input.key === undefined ? undefined : KEYS.get(normKey(input.key))
  if (key) return `키 ${input.key} 는 자산의 고정 칸(${key})과 겹쳐 쓸 수 없습니다.`
  const label = input.label === undefined ? undefined : LABELS.get(normLabel(input.label))
  if (label) return `라벨 "${input.label}" 은 자산의 고정 칸(${NOW_NAME[label] ?? label})과 겹쳐 쓸 수 없습니다. 이미 자산 화면과 CSV 에 있는 칸입니다.`
  return null
}

/** 부모의 level 로 자식의 level 을 정한다. 3단계를 넘지 못한다. */
export function childLevel(parentLevel: number | null): 1 | 2 | 3 {
  if (parentLevel === null) return 1
  if (parentLevel === 1) return 2
  if (parentLevel === 2) return 3
  throw new Error('분류는 3단계까지만 만든다')
}

/**
 * 상속 병합. 위에서 아래 순서로 받은 정의를 합친다.
 * 같은 key 가 상위와 하위에 있으면 하위가 이긴다 — docs/design/02-data-model.md.
 */
export function mergeAttrDefs(chainTopDown: AttrDefDto[][], leafClassId: string): AttrDefDto[] {
  // key → {정의, 그 정의가 온 단계}. 같은 key 는 뒤(하위)가 앞을 덮는다.
  const byKey = new Map<string, { def: AttrDefDto; depth: number }>()
  chainTopDown.forEach((defs, depth) => {
    for (const d of defs) {
      byKey.set(d.key, { def: { ...d, inherited: d.classId !== leafClassId }, depth })
    }
  })

  // 상위 단계부터 보여준다 — order 는 분류마다 0 부터 매겨지므로
  // 단계를 먼저 보지 않으면 상속 칸이 하위 칸 사이에 끼어든다.
  return [...byKey.values()]
    .sort((a, b) =>
      a.depth - b.depth ||
      a.def.order - b.def.order ||
      a.def.key.localeCompare(b.def.key))
    .map((x) => x.def)
}

/**
 * 값 검증. jsonb 는 DB 가 타입을 보지 않으므로 여기서 본다.
 * 정의에 없는 키는 고아 키이므로 오류로 보지 않고 그대로 둔다 — 분류를 되돌리면 살아나야 한다.
 */
export function validateAttrValues(
  defs: AttrDefDto[],
  attrs: Record<string, unknown>,
): string[] {
  const errors: string[] = []
  // 문장은 고정된 말 "속성" 과 라벨 뒤 쌍점으로 시작한다 — 라벨 바로 뒤에 받침 따라 바뀌는 조사를 붙이지 않는다(03-decisions 13-171 ④ · 리뷰 R-82 나)
  for (const d of defs) {
    // 공백만 있는 문자열은 빈 값으로 본다. 그대로 두면 필수 칸을 스페이스로 통과한다.
    const raw = attrs[d.key]
    const v = typeof raw === 'string' ? raw.trim() : raw
    const empty = v === undefined || v === null || v === ''
    if (empty) {
      if (d.required) errors.push(`속성 ${d.label}: 값을 입력해야 합니다.`)
      continue
    }
    switch (d.type) {
      case 'text':
        if (typeof v !== 'string') errors.push(`속성 ${d.label}: 글자여야 합니다.`)
        else if (v.length > 500) errors.push(`속성 ${d.label}: 500자를 넘을 수 없습니다.`)
        break
      case 'number':
        // Number.isNaN 만으로는 Infinity 가 통과한다. jsonb 에 무한대를 넣을 수 없다.
        if (typeof v !== 'number' || !Number.isFinite(v)) {
          errors.push(`속성 ${d.label}: 유한한 숫자여야 합니다.`)
        }
        break
      case 'select':
        if (!d.options || d.options.length === 0) {
          // 값이 아니라 정의가 잘못된 경우다. 값 탓으로 돌리면 원인을 못 찾는다.
          errors.push(`속성 ${d.label}: 선택지가 비어 있습니다. 분류 화면에서 속성을 수정하십시오.`)
        } else if (typeof v !== 'string' || !d.options.includes(v)) {
          errors.push(`속성 ${d.label}: 목록에 있는 값이어야 합니다.`)
        }
        break
      case 'date':
        if (typeof v !== 'string' || !isRealDay(v)) {
          errors.push(`속성 ${d.label}: YYYY-MM-DD 형식의 실제 날짜여야 합니다.`)
        }
        break
      case 'boolean':
        if (typeof v !== 'boolean') errors.push(`속성 ${d.label}: 예/아니요여야 합니다.`)
        break
    }
  }
  return errors
}

// ── 분류 옮기기(03-flows 20, 03-decisions 6-3) ─────────────────────

/** 분류 트리의 한 줄 — 옮기기 계획에 필요한 칸만. */
export type ClassLink = { id: string; parentId: string | null; level: number }

/** 옮기기를 막는 까닭. 화면의 말은 locales 의 `moveBlocked` 에 있다. */
export type MoveBlock = 'INTO_ITSELF' | 'SAME_PARENT' | 'TOO_DEEP' | 'PARENT_HAS_ASSETS'

export type MovePlan =
  | {
      ok: true
      /** 옮기는 분류와 그 하위 분류 전체의 id. 옮기는 분류가 맨 앞이다. */
      subtree: string[]
      fromLevel: number
      toLevel: number
      /** 옮긴 뒤 하위까지 세어 가장 깊은 단계. */
      deepest: number
    }
  | { ok: false; reason: Exclude<MoveBlock, 'PARENT_HAS_ASSETS'>; deepest?: number }

/** 분류는 3단계까지다(02-data-model "classification"). */
export const MAX_CLASS_LEVEL = 3

/** `id` 와 그 아래 분류 전체. 옮기는 분류가 맨 앞이다. 상위 관계가 고리를 이뤄도 끝난다. */
export function subtreeOf(rows: ClassLink[], id: string): string[] {
  const kids = new Map<string, string[]>()
  for (const r of rows) {
    if (r.parentId) kids.set(r.parentId, [...(kids.get(r.parentId) ?? []), r.id])
  }
  const out: string[] = []
  const seen = new Set<string>()
  const stack = [id]
  while (stack.length > 0) {
    const cur = stack.shift()!
    if (seen.has(cur)) continue
    seen.add(cur)
    out.push(cur)
    stack.push(...(kids.get(cur) ?? []))
  }
  return out
}

/**
 * 옮기기 계획. 막는 경우 셋을 본다 — 자기 자신이나 하위 아래로, 지금 상위와 같은 곳으로,
 * 옮긴 뒤 하위까지 세어 3단계를 넘는 곳으로. 넷째(새 상위가 자산이 붙은 말단)는 자산 수가 있어야 하므로 service 가 본다.
 *
 * `newParentId` 가 null 이면 맨 위(대분류)로 옮긴다. `rows` 에 `id` 와 `newParentId` 가 있어야 한다.
 */
export function planClassMove(rows: ClassLink[], id: string, newParentId: string | null): MovePlan {
  const byId = new Map(rows.map((r) => [r.id, r]))
  const moving = byId.get(id)
  if (!moving) throw new Error(`분류 ${id} 가 목록에 없다`)
  const subtree = subtreeOf(rows, id)
  if (newParentId !== null && subtree.includes(newParentId)) return { ok: false, reason: 'INTO_ITSELF' }
  if ((moving.parentId ?? null) === newParentId) return { ok: false, reason: 'SAME_PARENT' }

  const parent = newParentId === null ? null : byId.get(newParentId)
  if (newParentId !== null && !parent) throw new Error(`분류 ${newParentId} 가 목록에 없다`)
  const toLevel = parent ? parent.level + 1 : 1
  const below = Math.max(...subtree.map((x) => byId.get(x)!.level)) - moving.level
  const deepest = toLevel + below
  if (deepest > MAX_CLASS_LEVEL) return { ok: false, reason: 'TOO_DEEP', deepest }
  return { ok: true, subtree, fromLevel: moving.level, toLevel, deepest }
}

/** 한 분류의 속성이 옮기기 전과 뒤에 어떻게 다른가. 두 목록은 상속을 적용한 것(`mergeAttrDefs`)이다. */
export type AttrDiff = {
  /** 앞에는 있고 뒤에는 없는 속성. 값은 지우지 않고 보관한다(6-3 ㄷ (가)). */
  removed: AttrDefDto[]
  /** 뒤에서 필수인데 앞에는 없거나 필수가 아니던 속성. */
  newlyRequired: AttrDefDto[]
  /** 같은 키인데 형식이 바뀐 속성. 이미 들어간 값이 새 형식에 맞지 않을 수 있다. */
  typeChanged: { before: AttrDefDto; after: AttrDefDto }[]
}

export function diffAttrDefs(before: AttrDefDto[], after: AttrDefDto[]): AttrDiff {
  const b = new Map(before.map((d) => [d.key, d]))
  const a = new Map(after.map((d) => [d.key, d]))
  return {
    removed: before.filter((d) => !a.has(d.key)),
    newlyRequired: after.filter((d) => d.required && !b.get(d.key)?.required),
    typeChanged: after.flatMap((d) => {
      const old = b.get(d.key)
      return old && old.type !== d.type ? [{ before: old, after: d }] : []
    }),
  }
}

/** 속성 값이 비었나. 공백만 있는 글자도 빈 값이다 — `validateAttrValues` 와 같은 기준이다. */
export function isEmptyAttrValue(raw: unknown): boolean {
  const v = typeof raw === 'string' ? raw.trim() : raw
  return v === undefined || v === null || v === ''
}

// ── 속성 정의 수정(03-decisions 13-60 · 13-69 · 13-95, 리뷰 R-43) ─────────────────────

/** 정의를 고칠 때 보는 자산 한 줄 — core 창구 `listAssetValuesInClasses` 가 주는 모양이다(규칙은 core/app 을 import 하지 않는다). */
export type AttrValueRow = { id: string; assetNo: string; classId: string; attrs: Record<string, unknown>; disposed: boolean }

/**
 * **적용 범위**(02-data-model "attr_def" — 정의를 고칠 때) — 정의가 놓인 분류(`rootId`)와 그 하위 분류. 하위 분류가 같은 키를
 * 따로 정의했으면(`definedElsewhere`) 그 하위와 그 아래는 빠진다 — 그 자산에는 하위의 정의가 이긴다(`mergeAttrDefs`).
 * 트리 순서대로 돌려준다(정의가 놓인 분류가 맨 앞). 상위 관계에 순환이 있어도 멈춘다.
 */
export function attrScopeIds(
  classes: readonly { id: string; parentId: string | null }[], rootId: string, definedElsewhere: ReadonlySet<string>,
): string[] {
  const kids = new Map<string, string[]>()
  for (const c of classes) if (c.parentId) kids.set(c.parentId, [...(kids.get(c.parentId) ?? []), c.id])
  const out: string[] = []
  const seen = new Set<string>()
  const walk = (id: string) => {
    if (seen.has(id)) return
    seen.add(id)
    out.push(id)
    for (const k of kids.get(id) ?? []) if (!definedElsewhere.has(k)) walk(k)
  }
  walk(rootId)
  return out
}

/**
 * **값이 빈 자산 — 판정 하나**(13-95 조건 1). 필수로 바꿀 때 막는 문구 · "빈 자산 n대 보기 →" 의 수 · 자산 목록 `?attrEmpty=` 가
 * 모두 이 함수를 지난다. 폐기한 자산은 뺀다 — 필수는 앞으로 등록 · 수정할 자산에 거는 규칙이고 폐기 자산은 고칠 수 없다(13-10).
 * 빈 값은 `isEmptyAttrValue` 와 같다 — `boolean` 의 `false` 는 값이다.
 */
export function emptyLiveRows<T extends Pick<AttrValueRow, 'attrs' | 'disposed'>>(rows: readonly T[], key: string): T[] {
  return rows.filter((r) => !r.disposed && isEmptyAttrValue(r.attrs[key]))
}

/** 몇 대 · 그중 폐기 몇 대 */
export type UseCount = { total: number; disposed: number }

/** 값이 있는 자산 — 타입 잠금의 건수. **폐기를 넣어 센다**(13-95) — 타입은 저장된 값의 뜻을 바꾸므로 폐기 기록도 지킨다. */
export function countValued(rows: readonly Pick<AttrValueRow, 'attrs' | 'disposed'>[], key: string): UseCount {
  const valued = rows.filter((r) => !isEmptyAttrValue(r.attrs[key]))
  return { total: valued.length, disposed: valued.filter((r) => r.disposed).length }
}

/** 값마다 쓰는 자산 수 — 선택지 옆 "n대" 와 선택지 빼기 검사. 폐기를 넣어 센다(13-95). 글자 값만 센다(선택 목록은 글자로 저장한다). */
export function countByValue(rows: readonly Pick<AttrValueRow, 'attrs' | 'disposed'>[], key: string): Map<string, UseCount> {
  const out = new Map<string, UseCount>()
  for (const r of rows) {
    const v = r.attrs[key]
    if (typeof v !== 'string' || isEmptyAttrValue(v)) continue
    const c = out.get(v) ?? { total: 0, disposed: 0 }
    c.total += 1
    if (r.disposed) c.disposed += 1
    out.set(v, c)
  }
  return out
}

/** 자산번호의 끝번호(05-questions §29) — 끝의 숫자 묶음(`NB-2026-0012` → `0012`). 끝이 숫자가 아니면(직접 고친 번호) 번호 전체. */
export function assetNoTail(assetNo: string): string {
  return /(\d+)$/.exec(assetNo)?.[1] ?? assetNo
}

/**
 * 필수 막는 문구의 재료(13-69) — 분류 이름 순, 같은 분류 안은 자산번호 순으로 **앞 `max` 대**를 분류별로 묶고 나머지 수를 센다.
 * 문구는 locales 한 곳(`attrRequiredBlocked`)이 만든다.
 */
export function requiredBlockGroups(
  rows: readonly Pick<AttrValueRow, 'assetNo' | 'classId'>[], nameOf: (classId: string) => string, max = 10,
): { groups: { name: string; tails: string[] }[]; rest: number } {
  const sorted = [...rows].sort((a, b) => nameOf(a.classId).localeCompare(nameOf(b.classId), 'ko') || a.assetNo.localeCompare(b.assetNo))
  const groups: { name: string; tails: string[] }[] = []
  for (const r of sorted.slice(0, max)) {
    const name = nameOf(r.classId)
    const last = groups.at(-1)
    if (last && last.name === name) last.tails.push(assetNoTail(r.assetNo))
    else groups.push({ name, tails: [assetNoTail(r.assetNo)] })
  }
  return { groups, rest: Math.max(0, rows.length - max) }
}

/** 선택지 고치기의 모양 — 앞뒤 공백을 떼고, 빈 값 · 겹침 없이 하나 이상(02-data-model "attr_def" — 정의를 고칠 때). */
export function cleanOptions(options: readonly string[]):
  | { ok: true; options: string[] }
  | { ok: false; reason: 'none' | 'blank' } | { ok: false; reason: 'duplicate'; value: string } {
  const out = options.map((o) => o.trim())
  if (out.length === 0) return { ok: false, reason: 'none' }
  if (out.some((o) => o === '')) return { ok: false, reason: 'blank' }
  const dup = out.find((o, i) => out.indexOf(o) !== i)
  if (dup !== undefined) return { ok: false, reason: 'duplicate', value: dup }
  return { ok: true, options: out }
}

/** 빼는 선택지 가운데 쓰는 자산이 있는 첫 값(13-60) — 없으면 null. 이름 바꾸기도 빼고 더하는 것이라 여기서 걸린다. */
export function removedOptionInUse(
  before: readonly string[], after: readonly string[], use: ReadonlyMap<string, UseCount>,
): { value: string; count: UseCount } | null {
  for (const v of before) {
    const c = use.get(v)
    if (!after.includes(v) && c && c.total > 0) return { value: v, count: c }
  }
  return null
}

/**
 * 속성 정의의 템플릿 패널이 처음 보일 템플릿(03-flows 23 "패널을 열 때", 03-decisions 13-177). 템플릿 이름을 ` · ` 로 나눈 낱말 가운데
 * 지금 분류 이름과 같은 것이 있으면 그 템플릿, 없으면 상위 분류로 하나씩 올라가며 같은 방법으로 찾는다. 끝까지 없으면 첫 템플릿.
 * `ancestors` 는 **가까운 상위부터**(부모 · 조부모 …) 적는다. 이름 앞뒤 빈칸은 떼고 견준다. 템플릿이 없으면 `null`.
 */
export function matchTemplate<T extends { name: string }>(className: string, ancestors: readonly string[], templates: readonly T[]): T | null {
  if (templates.length === 0) return null
  const words = templates.map((t) => t.name.split(' · ').map((w) => w.trim()))
  for (const name of [className, ...ancestors]) {
    const n = name.trim()
    const i = words.findIndex((ws) => ws.includes(n))
    if (i >= 0) return templates[i]!
  }
  return templates[0]!
}

/**
 * 분류 관리의 빈 목록 · 오른쪽 안내가 어느 글인가(03-decisions 13-230, 리뷰 R-133). 화면이 서버에서 이미 구한 수정 권한 값을 넘긴다.
 * - 수정 권한이 있으면 지금 그대로 — 빈 목록은 "분류 추가" 로 만들라는 글, 오른쪽은 고치고 옮긴다는 글.
 * - 없으면 빈 목록은 "등록된 분류가 없습니다." 한 줄, 오른쪽은 분류가 있을 때만 "분류를 선택하면 상세가 표시됩니다.", 없으면 그리지 않는다.
 */
export function classHintKeys(canManage: boolean, hasClasses: boolean): {
  empty: 'classEmpty' | 'classEmptyView'
  side: 'classPickHint' | 'classPickHintView' | null
} {
  if (canManage) return { empty: 'classEmpty', side: 'classPickHint' }
  return { empty: 'classEmptyView', side: hasClasses ? 'classPickHintView' : null }
}

/** 분류 경로의 구분 기호 — 내보내기의 `>` 와 화면의 `›`(03-flows 14 "가져오는 칸", 03-decisions 13-402 ② · 리뷰 R-355) */
const PATH_SEP = /\s*[>›]\s*/

/**
 * 최상위부터의 분류 경로(`IT 장비 > 노트북` · `IT 장비 › 노트북`)로 최하위 분류를 찾는다(03-decisions 13-402 ② · 리뷰 R-355).
 * `leaves` 는 최하위 분류만의 경로다(`listLeafClassPaths`) — 상위 분류의 경로는 찾지 않는다. 같은 경로가 둘 이상이면 `dup`, 없으면 null.
 * 구분 기호 앞뒤 공백 · 앞뒤 공백은 무시하고 이름은 글자 그대로 비교한다.
 */
export function matchClassPath(
  leaves: readonly { id: string; names: readonly string[]; codes: readonly string[] }[],
  text: string,
): { id: string; code: string } | 'dup' | null {
  const want = text.trim().split(PATH_SEP)
  if (want.some((s) => s === '')) return null
  const hits = leaves.filter((l) => l.names.length === want.length && l.names.every((n, i) => n.trim() === want[i]))
  if (hits.length > 1) return 'dup'
  return hits[0] ? { id: hits[0].id, code: hits[0].codes.at(-1)! } : null
}
