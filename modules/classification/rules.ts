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
  'assetNo', 'serial', 'name', 'classId', 'model', 'osProduct', 'osRelease', 'osEdition', 'warrantyUntil', 'eolUntil',
  'opStatus', 'holderId', 'managerId', 'managerPendingId', 'incidentStatus', 'auditUnchecked', 'ciaC', 'ciaI', 'ciaA',
  'ciaSource', 'purchasePrice', 'purchasedAt',
] as const

export const RESERVED_ATTR_LABELS = [
  '자산번호', '시리얼', '이름', '분류', '모델', 'OS 제품', 'OS 릴리스', 'OS 에디션', '보증 만료일', '내용연수 만료일',
  '운영 상태', '사용자', '관리 책임자', '구매가', '취득일', '구매일', '사고 상태', '실사 미확인', 'CIA 점수', '기밀성', '무결성', '가용성',
  '보안 등급',
] as const

/** 키 비교 — `_` 를 빼고 소문자로. 속성 키는 snake_case 라 `asset_no` 가 `assetNo` 와 같아진다. */
const normKey = (k: string) => k.replace(/_/g, '').toLowerCase()
/** 라벨 비교 — 공백을 모두 빼고 소문자로. "보증만료일" · "os 제품" 도 같아진다. */
const normLabel = (l: string) => l.replace(/\s+/g, '').toLowerCase()

const KEYS = new Map(RESERVED_ATTR_KEYS.map((k) => [normKey(k), k]))
const LABELS = new Map(RESERVED_ATTR_LABELS.map((l) => [normLabel(l), l]))

/** 예약 키 · 라벨이면 화면에 보일 이유, 아니면 null. 넘긴 것만 본다 — 라벨만 고칠 때는 라벨만 넘긴다. */
export function reservedAttrError(input: { key?: string; label?: string }): string | null {
  const key = input.key === undefined ? undefined : KEYS.get(normKey(input.key))
  if (key) return `키 ${input.key} 는 자산의 고정 칸(${key})과 겹쳐 쓸 수 없습니다.`
  const label = input.label === undefined ? undefined : LABELS.get(normLabel(input.label))
  if (label) return `라벨 "${input.label}" 은 자산의 고정 칸(${label})과 겹쳐 쓸 수 없습니다. 이미 자산 화면과 CSV 에 있는 칸입니다.`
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
  for (const d of defs) {
    // 공백만 있는 문자열은 빈 값으로 본다. 그대로 두면 필수 칸을 스페이스로 통과한다.
    const raw = attrs[d.key]
    const v = typeof raw === 'string' ? raw.trim() : raw
    const empty = v === undefined || v === null || v === ''
    if (empty) {
      if (d.required) errors.push(`${d.label} 을(를) 입력해야 합니다.`)
      continue
    }
    switch (d.type) {
      case 'text':
        if (typeof v !== 'string') errors.push(`${d.label} 은(는) 글자여야 합니다.`)
        else if (v.length > 500) errors.push(`${d.label} 은(는) 500자를 넘을 수 없습니다.`)
        break
      case 'number':
        // Number.isNaN 만으로는 Infinity 가 통과한다. jsonb 에 무한대를 넣을 수 없다.
        if (typeof v !== 'number' || !Number.isFinite(v)) {
          errors.push(`${d.label} 은(는) 유한한 숫자여야 합니다.`)
        }
        break
      case 'select':
        if (!d.options || d.options.length === 0) {
          // 값이 아니라 정의가 잘못된 경우다. 값 탓으로 돌리면 원인을 못 찾는다.
          errors.push(`${d.label} 의 선택지가 비어 있습니다. 속성 정의를 고쳐야 합니다.`)
        } else if (typeof v !== 'string' || !d.options.includes(v)) {
          errors.push(`${d.label} 은(는) 목록에 있는 값이어야 합니다.`)
        }
        break
      case 'date':
        if (typeof v !== 'string' || !isRealDay(v)) {
          errors.push(`${d.label} 은(는) YYYY-MM-DD 형식의 실제 날짜여야 합니다.`)
        }
        break
      case 'boolean':
        if (typeof v !== 'boolean') errors.push(`${d.label} 은(는) 예/아니오여야 합니다.`)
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
