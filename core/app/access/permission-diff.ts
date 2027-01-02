// 권한 변경 기록의 "항목 · 변경 전 · 변경 후" 표(docs/screens/core-settings.md "권한 변경 기록", 03-decisions 13-413 ① · 리뷰 R-367).
// 저장 형식(`{"role":"USER"}`)을 그대로 보이지 않고, 변경된 항목만 변경 이력과 같은 표로 보인다.
// 권한은 권한 이름과 단계, 정보 공개 범위는 화면의 정보 이름 · 칸 이름, 계정 목록은 인원수. 항목 이름은 06-glossary-changes
// "권한 변경 기록의 항목" 표다. 표에 없는 칸은 키 이름 그대로 보이고 행을 생략하지 않는다(13-413 ③).
// 값만 받는 순수 함수다 — 정보 공개 범위의 정보 이름은 부르는 쪽이 넘긴다(모듈 선언, core/slots).
import { AREAS, type Area, type Level } from '@/core/domain/auth/ctx'
import { CHANGE_ENUM_WORDS } from '@/core/domain/change-words'
import type { ChangeItem } from '@/core/domain/change-diff'
import { AREA_LABEL, LEVEL_LABEL } from '@/core/locales/ko'

/** 06-glossary-changes "권한 변경 기록의 항목" — 펼친 표의 항목 이름 */
export const PERMISSION_FIELD_WORDS: Readonly<Record<string, string>> = {
  groups: '권한 그룹',
  // 2026-11-24 권한 그룹 전환 마이그레이션이 남긴 기록 — 그룹 이름 하나
  group: '권한 그룹',
  members: '소속 인원',
  restricted: 'IP 제한 적용',
  role: '사용자 종류',
  sessionsEnded: '로그아웃된 접속 수',
  name: '이름',
  description: '설명',
  affected: '권한이 변경된 인원',
  deleted: '그룹 삭제',
  accountDeleted: '계정 삭제',
  managerId: '관리 책임자',
  pendingId: '이관 대기 관리 책임자',
  // "단계" 는 권한의 조회 · 수정 · 삭제를 뜻하므로 쓰지 않는다
  step: '처리',
}

/** 정보 공개 범위 한 줄의 세 칸 — 화면의 열 이름(adminText.colGeneral · colManager · holders) */
const VISIBILITY_COLS = { general: '일반 사용자', manager: '관리 책임자', reader: '관리 권한이 있는 사람' } as const
/** 정보 공개 범위 · IP 제한의 값 — 각 설정 화면의 단어(06-glossary-changes "권한 변경 기록의 항목") */
const SHOWN = { true: '보임', false: '숨김' } as const
const APPLIED = { true: '적용', false: '적용 안 함' } as const

/** 표에 보이지 않는 칸 — 관리 책임자 기록의 객체 종류 · id · 이름은 "대상" 열에 이미 있다 */
const HIDDEN = new Set(['object', 'id', 'label'])

const EMPTY = '—'
type Obj = Record<string, unknown>
const asObj = (v: unknown): Obj => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Obj) : {})
const isNil = (v: unknown) => v === null || v === undefined
const same = (a: unknown, b: unknown) => (isNil(a) && isNil(b)) || JSON.stringify(a) === JSON.stringify(b)
const isArea = (k: string): k is Area => (AREAS as readonly string[]).includes(k)

function levelWord(v: unknown): string {
  return typeof v === 'number' && v in LEVEL_LABEL ? LEVEL_LABEL[v as Level] : isNil(v) ? LEVEL_LABEL[0] : String(v)
}

function people(v: unknown): string {
  if (!Array.isArray(v)) return EMPTY
  // 권한이 변경된 인원은 계정 · 권한 쌍의 목록이다 — 사람 수로 센다
  const ids = new Set(v.map((x) => (typeof x === 'object' && x !== null ? String((x as Obj).userId) : String(x))))
  return `${ids.size}명`
}

function show(key: string, v: unknown): string {
  if (key === 'members' || key === 'affected') return isNil(v) ? EMPTY : people(v)
  if (isNil(v)) return EMPTY
  if (key === 'role' && typeof v === 'string') return CHANGE_ENUM_WORDS.Role?.[v] ?? v
  if (key === 'groups' && Array.isArray(v)) return v.length === 0 ? EMPTY : v.map(String).join(', ')
  if (key === 'restricted' && typeof v === 'boolean') return APPLIED[`${v}`]
  if (typeof v === 'boolean') return v ? '예' : '아니요'
  if (typeof v === 'number' || typeof v === 'string') return String(v)
  if (Array.isArray(v)) return `${v.length}개`
  return JSON.stringify(v)
}

/** 권한 단계 묶음(`grants` · `levels`) — 권한마다 바뀐 줄 하나 */
function levelItems(b: unknown, a: unknown): ChangeItem[] {
  const bo = asObj(b)
  const ao = asObj(a)
  const keys = [...new Set([...Object.keys(bo), ...Object.keys(ao)])]
  const ordered = [...AREAS.filter((x) => keys.includes(x)), ...keys.filter((k) => !isArea(k))]
  return ordered.flatMap((k) => {
    const before = levelWord(bo[k])
    const after = levelWord(ao[k])
    return before === after ? [] : [{ key: `level.${k}`, label: isArea(k) ? AREA_LABEL[k] : k, before, after }]
  })
}

/** 사람 · 객체 칸 — id 는 보이지 않는다(변경 이력과 같은 규칙: 지정됨 · 변경됨 · —) */
function refPair(b: unknown, a: unknown): [string, string] {
  if (!isNil(b) && !isNil(a)) return ['이전 값', '변경됨']
  return [isNil(b) ? EMPTY : '지정됨', isNil(a) ? EMPTY : '지정됨']
}

const shown = (v: unknown) => (typeof v === 'boolean' ? SHOWN[`${v}`] : EMPTY)

/** 정보 공개 범위 — 정보마다 일반 사용자 · 관리 책임자 · 관리 권한이 있는 사람 칸 중 바뀐 것 */
function visibilityItems(b: unknown, a: unknown, fieldLabel: (key: string) => string | null): ChangeItem[] {
  const bo = asObj(b)
  const ao = asObj(a)
  const keys = [...new Set([...Object.keys(bo), ...Object.keys(ao)])]
  return keys.flatMap((k) => {
    const name = fieldLabel(k) ?? k
    const bv = asObj(bo[k])
    const av = asObj(ao[k])
    return (Object.keys(VISIBILITY_COLS) as (keyof typeof VISIBILITY_COLS)[]).flatMap((col) =>
      same(bv[col], av[col]) ? [] : [{ key: `${k}.${col}`, label: `${name} · ${VISIBILITY_COLS[col]}`, before: shown(bv[col]), after: shown(av[col]) }],
    )
  })
}

/** 권한 변경 기록 한 줄의 펼친 표. 바뀐 항목이 없으면 빈 목록 */
export function viewPermissionChange(kind: string, before: unknown, after: unknown, fieldLabel: (key: string) => string | null = () => null): ChangeItem[] {
  if (kind === 'VISIBILITY') return visibilityItems(before, after, fieldLabel)
  const b = asObj(before)
  const a = asObj(after)
  const keys = [...new Set([...Object.keys(b), ...Object.keys(a)])].filter((k) => !HIDDEN.has(k))
  return keys.flatMap((key): ChangeItem[] => {
    if (same(b[key], a[key])) return []
    if (key === 'grants' || key === 'levels') return levelItems(b[key], a[key])
    const label = Object.hasOwn(PERMISSION_FIELD_WORDS, key) ? PERMISSION_FIELD_WORDS[key]! : key
    const [bs, as] = key === 'managerId' || key === 'pendingId' ? refPair(b[key], a[key]) : [show(key, b[key]), show(key, a[key])]
    return bs === as ? [] : [{ key, label, before: bs, after: as }]
  })
}
