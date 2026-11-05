// 순수 함수만 둔다. Prisma·zod·next 를 import 하지 않는다.
import type { AttrDefDto, AttrType } from './dto'

export const ATTR_TYPES: AttrType[] = ['text', 'number', 'select', 'date', 'boolean']

const CODE = /^[A-Z]{2,4}$/
const KEY = /^[a-z][a-z0-9_]{0,29}$/
const DATE = /^\d{4}-\d{2}-\d{2}$/

/**
 * 실제로 존재하는 날짜인지 본다.
 * Date.parse 만으로는 안 된다 — '2026-02-31' 을 3월 3일로 굴려서 통과시킨다.
 */
function isRealDate(value: string): boolean {
  if (!DATE.test(value)) return false
  const [y, m, d] = value.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d
}

export function isValidCode(code: string): boolean {
  return CODE.test(code)
}

/** asset.attrs 의 키. 영소문자로 시작하는 snake_case 30자 이내. */
export function isValidKey(key: string): boolean {
  return KEY.test(key)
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
        if (typeof v !== 'string' || !isRealDate(v)) {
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
