import { CHANGE_HIDDEN_FIELDS, changeEnumWord, changeFieldWord } from './change-words'

/**
 * 변경 이력의 **변경 내용 한 줄**과 **항목별 변경 전 · 후 표**(03-decisions 13-25 (가), step-U U-12g, 06-glossary "항목 이름").
 *
 * core 가 **보일 때** 기록의 `before` · `after` 윗단 칸을 견준다 — 기록하는 모듈은 바뀌지 않고 예전 기록도 같은 모양이다.
 * 기술 칸(`id` · `version` …)은 빼고, 값이 같은 칸도 뺀다. 사람 · 객체를 가리키는 칸(`…Id` · `…Ids` · `…By`)은 값 대신
 * "바뀜" — 같은 기록에 그 이름(`software` 의 `name`, `…Name`)이 있으면 이름을 보인다. **id 를 지금 이름으로 바꾸어 읽지 않는다**
 * (파기로 가린 이름이 되살아나지 않게). 상태 · 사용자 종류 같은 **열거값**은 대상 · 칸으로 축을 찾아 화면의 말로 보인다
 * (06-glossary "열거값의 축", 03-decisions 13-27) — 표에 없는 칸은 값 그대로. 외부 라이브러리를 쓰지 않는다(절대 규칙 5).
 */

export type ChangeItem = { key: string; label: string; before: string; after: string }
/**
 * 변경 내용 한 줄. 고친 기록은 앞의 한 항목 "전 → 후"(+ 나머지 수) — 화면이 변경 전 값을 긋는다(정본 Ex10).
 * 만들기 · 지우기는 앞의 항목 둘을 "항목 값 · 항목 값" 글자로.
 */
export type ChangeSummary =
  | { kind: 'pair'; label: string; before: string; after: string; more: number }
  | { kind: 'text'; text: string }
export type ChangeView = { summary: ChangeSummary | null; items: ChangeItem[] }

const EMPTY = '—'
const CELL_MAX = 200
const LINE_MAX = 40

type Obj = Record<string, unknown>
const asObj = (v: unknown): Obj => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Obj) : {})
const isNil = (v: unknown) => v === null || v === undefined
const same = (a: unknown, b: unknown) => (isNil(a) && isNil(b)) || JSON.stringify(a) === JSON.stringify(b)
const cut = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1)}…` : s)

/** 이름은 `…Id` 로 끝나도 사람이 읽는 값인 칸 — 로그인 아이디는 그대로 보인다 */
const NOT_REF = new Set(['loginId'])

/** 사람 · 객체를 가리키는 칸 — 값은 id 다 */
function refBase(key: string): string | null {
  if (NOT_REF.has(key)) return null
  const m = /^(.+?)(Ids|Id|By)$/.exec(key)
  return m ? m[1]! : null
}

/** 같은 기록에 함께 적힌 이름 — `xName` 또는 `x.name` */
function nameBeside(obj: Obj, base: string): string | null {
  const named = obj[`${base}Name`]
  if (typeof named === 'string' && named) return named
  const nested = obj[base]
  if (typeof nested === 'object' && nested !== null && typeof (nested as Obj).name === 'string') return (nested as Obj).name as string
  return null
}

/** 한국 시각(UTC+9, 서머타임 없음)의 `YYYY/MM/DD HH:mm` — 화면의 날짜 꼴(core/ui/date)과 같다 */
function kstStamp(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  const k = new Date(d.getTime() + 9 * 60 * 60 * 1000).toISOString()
  return `${k.slice(0, 4)}/${k.slice(5, 7)}/${k.slice(8, 10)} ${k.slice(11, 16)}`
}

function show(v: unknown): string {
  if (isNil(v)) return EMPTY
  if (typeof v === 'boolean') return v ? '예' : '아니요'
  if (typeof v === 'number') return String(v)
  if (typeof v === 'string') {
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v)) return kstStamp(v)
    if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v.replaceAll('-', '/')
    return cut(v, CELL_MAX)
  }
  if (Array.isArray(v)) {
    const names = v.map((x) => (typeof x === 'object' && x !== null && typeof (x as Obj).name === 'string' ? ((x as Obj).name as string) : null))
    if (v.length > 0 && names.every((n) => n !== null)) return names.length > 3 ? `${names.slice(0, 3).join(', ')} 외 ${names.length - 3}` : names.join(', ')
    return `${v.length}개`
  }
  const o = v as Obj
  if (typeof o.name === 'string') return cut(o.name, CELL_MAX)
  return cut(JSON.stringify(o), CELL_MAX)
}

/** 사람 · 객체 칸의 한 쪽 값 — 이름이 있으면 이름, 목록은 n개, 비면 —, 아니면 `fallback` */
function showRef(v: unknown, name: string | null, fallback: string): string {
  if (isNil(v)) return EMPTY
  if (Array.isArray(v)) return `${v.length}개`
  return name ?? fallback
}

export function viewChange(entity: string, before: unknown, after: unknown): ChangeView {
  const b = asObj(before)
  const a = asObj(after)
  const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => !CHANGE_HIDDEN_FIELDS.has(k))
  const items: ChangeItem[] = []
  for (const key of keys) {
    if (same(b[key], a[key])) continue
    const base = refBase(key)
    let pair: [string, string]
    if (base !== null) {
      const nb = nameBeside(b, base)
      const na = nameBeside(a, base)
      // 둘 다 값이 있고 이름이 없으면 무엇에서 무엇으로인지 보일 수 없다 — "이전 값 → 바뀜"
      pair = !isNil(b[key]) && !isNil(a[key]) && nb === null && na === null
        ? ['이전 값', '변경됨']
        : [showRef(b[key], nb, '지정됨'), showRef(a[key], na, isNil(b[key]) ? '지정됨' : '변경됨')]
    } else {
      pair = [changeEnumWord(entity, key, b[key]) ?? show(b[key]), changeEnumWord(entity, key, a[key]) ?? show(a[key])]
    }
    if (pair[0] === pair[1]) continue
    items.push({ key, label: changeFieldWord(key, entity), before: pair[0], after: pair[1] })
  }
  return { summary: mergeSummary(entity, b, a) ?? summarize(items, Object.keys(b).length === 0, Object.keys(a).length === 0), items }
}

/** 설치 위치 합침 한 줄 — "위치 합침 · '변경한 이름' · 자산 n대"(03-flows 26 "이름 변경", 03-decisions 13-353 ③, 리뷰 R-297) */
function mergeSummary(entity: string, b: Obj, a: Obj): ChangeSummary | null {
  if (entity !== 'install_location' || typeof b.merged !== 'string') return null
  const n = typeof a.assets === 'number' ? a.assets : 0
  return { kind: 'text', text: `위치 합침 · '${cut(b.merged, LINE_MAX)}' · 자산 ${n}대` }
}

/** 한 줄 — 만든 기록은 앞의 항목 둘(값), 지운 기록은 앞의 둘(이전 값), 고친 기록은 앞의 하나 "전 → 후"와 나머지 수 */
function summarize(items: ChangeItem[], created: boolean, deleted: boolean): ChangeSummary | null {
  if (items.length === 0) return null
  if (created || deleted) {
    return { kind: 'text', text: items.slice(0, 2).map((i) => `${i.label} ${cut(created ? i.after : i.before, LINE_MAX)}`).join(' · ') }
  }
  const first = items[0]!
  return { kind: 'pair', label: first.label, before: cut(first.before, LINE_MAX), after: cut(first.after, LINE_MAX), more: items.length - 1 }
}
