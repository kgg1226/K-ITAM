import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import ts from 'typescript'
import {
  ASSET_EVENT_WORKS, CHANGE_ENTITY_WORDS, CHANGE_ENUM_AXES, CHANGE_ENUM_WORDS, CHANGE_FIELD_WORDS, CHANGE_FIELD_WORDS_BY_ENTITY,
  CHANGE_HIDDEN_FIELDS, CHANGE_TEXT_VALUE_WORDS, CHANGE_TYPE_DETAILS, CHANGE_TYPE_WORDS, CHANGE_WORK_GROUP, CHANGE_WORKS,
} from '@/core/domain/change-words'
import { common } from '@/core/locales/ko'
import { ko as classificationKo } from '@/modules/classification/locales/ko'
import { ko as lifecycleKo } from '@/modules/lifecycle/locales/ko'
import { ATTR_TYPES } from '@/modules/classification/rules'
import { readDoc } from './doc-text'
import { PERMISSION_FIELD_WORDS } from '@/core/app/access/permission-diff'

/**
 * 변경 이력의 작업명 · 대상 종류의 말(rulebook 06-glossary "변경 이력의 작업명", step-U U-12g).
 *
 * 화면은 영문 이벤트 코드를 보이지 않고 이 말을 쓴다. 말이 빠진 이벤트는 화면에 "기타" 로 **조용히** 나온다 —
 * 그래서 네 곳을 맞댄다: 06-glossary 의 두 표 = `core/domain/change-words.ts`, 기록하는 곳(`writeChangeLog` ·
 * `writeSystemChangeLog` · `writeSeedChangeLog`)이 쓰는 `type` · `entity` ⊆ 표, 03-flows 6 의 `change_log.type` 목록 ⊆ 표.
 */

const ROOT = process.cwd()
const GLOSSARY = 'docs/rulebook/06-glossary.md'
const FLOWS = 'docs/design/03-flows.md'

/** 제목 아래 첫 표의 줄(머리 · 구분선 뺌). 머리가 다르면 던진다 */
function tableUnder(doc: string, heading: string, header: string[]): string[][] {
  const lines = readDoc(doc).split('\n')
  const at = lines.findIndex((l) => l.trim() === heading)
  if (at < 0) throw new Error(`${doc} 에서 "${heading}" 을 찾지 못했다`)
  const rows: string[][] = []
  for (let i = at + 1; i < lines.length && !lines[i]!.startsWith('#'); i++) {
    if (lines[i]!.startsWith('|')) rows.push(lines[i]!.split('|').slice(1, -1).map((c) => c.trim()))
    else if (rows.length > 0) break
  }
  if (rows.length === 0 || rows[0]!.join('|') !== header.join('|')) throw new Error(`"${heading}" 표의 머리 행이 다르다`)
  return rows.slice(2)
}

function wordsTable(heading: string, header: string[]): Record<string, string> {
  return Object.fromEntries(tableUnder(GLOSSARY, heading, header).map(([key, word]) => {
    const m = /^`([A-Za-z_][A-Za-z0-9_]*)`$/.exec(key ?? '')
    if (!m || !word) throw new Error(`"${heading}" 표의 줄을 읽지 못했다: ${key} | ${word}`)
    return [m[1]!, word]
  }))
}

/**
 * 작업명 표 셋 칸(이벤트 · 작업명 · 고유한 말, 03-decisions 13-100 · 13-101) — 작업명과 고유한 말(— 은 없음)을 따로 돌려준다.
 */
function worksTable(heading: string, header: string[]): { works: Record<string, string>; details: Record<string, string> } {
  const works: Record<string, string> = {}
  const details: Record<string, string> = {}
  for (const [key, work, detail] of tableUnder(GLOSSARY, heading, header)) {
    const m = /^`([A-Za-z_][A-Za-z0-9_]*)`$/.exec(key ?? '')
    if (!m || !work || !detail) throw new Error(`"${heading}" 표의 줄을 읽지 못했다: ${key} | ${work} | ${detail}`)
    works[m[1]!] = work
    if (detail !== '—') details[m[1]!] = detail
  }
  return { works, details }
}

/** 03-flows 6 "`change_log.type` 은 …" 표의 값 칸에 적힌 이벤트들 — 이벤트 이름은 밑줄이 든 대문자다(같은 칸의 `permission_change`(`MANAGER`) 같은 꼬리는 뺀다) */
function flowsTypes(): string[] {
  const text = readDoc(FLOWS)
  const at = text.indexOf('`change_log.type` 은 자산 밖의 변경에 쓴다')
  if (at < 0) throw new Error('03-flows 의 change_log.type 목록을 찾지 못했다')
  const lines = text.slice(at).split('\n')
  const out = new Set<string>()
  let inTable = false
  for (const line of lines.slice(1)) {
    if (line.startsWith('|')) { inTable = true; const value = line.split('|')[2] ?? ''; for (const m of value.matchAll(/`([A-Z][A-Z0-9]*_[A-Z0-9_]+)`/g)) out.add(m[1]!) }
    else if (inTable) break
  }
  return [...out]
}

type Found = { types: Set<string>; entities: Set<string>; dynamic: string[] }

/** 문자열 · 삼항의 양쪽 문자열만 받는다 — 그 밖의 식은 "어떤 값이 기록되는지 모름" 으로 모은다 */
function literals(n: ts.Expression): string[] | null {
  if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) return [n.text]
  if (ts.isParenthesizedExpression(n)) return literals(n.expression)
  if (ts.isConditionalExpression(n)) {
    const a = literals(n.whenTrue)
    const b = literals(n.whenFalse)
    return a && b ? [...a, ...b] : null
  }
  return null
}

function scan(sources: { file: string; text: string }[]): Found {
  const found: Found = { types: new Set(), entities: new Set(), dynamic: [] }
  for (const { file, text } of sources) {
    const src = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true)
    const visit = (n: ts.Node) => {
      if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && /^write(System|Seed)?ChangeLog$/.test(n.expression.text)) {
        const obj = n.arguments.find(ts.isObjectLiteralExpression)
        for (const p of obj?.properties ?? []) {
          if (!ts.isPropertyAssignment(p) || !ts.isIdentifier(p.name) || !['type', 'entity'].includes(p.name.text)) continue
          const v = literals(p.initializer)
          if (!v) { found.dynamic.push(`${file}: ${p.name.text} = ${p.initializer.getText().slice(0, 60)}`); continue }
          for (const x of v) (p.name.text === 'type' ? found.types : found.entities).add(x)
        }
      }
      ts.forEachChild(n, visit)
    }
    visit(src)
  }
  return found
}

function sourcesUnder(dirs: string[], tsx = false): { file: string; text: string }[] {
  const out: { file: string; text: string }[] = []
  const walk = (d: string) => {
    for (const f of readdirSync(d)) {
      const p = join(d, f)
      if (statSync(p).isDirectory()) { if (f !== 'node_modules' && f !== 'tests') walk(p) }
      else if ((f.endsWith('.ts') || (tsx && f.endsWith('.tsx'))) && !/\.test\.tsx?$/.test(f)) out.push({ file: p.replace(`${ROOT}/`, ''), text: readFileSync(p, 'utf8') })
    }
  }
  for (const d of dirs) walk(join(ROOT, d))
  return out
}

/**
 * `writeSeedChangeLog` 를 쓰는 파일 — 정의한 곳 밖의 import · 호출 · 넘김을 모두 센다.
 * 시드 기록의 수행자는 "시스템(초기 자료)" 로 보인다(03-decisions 13-26). 다른 곳이 이 함수를 쓰면
 * 사람이 한 일이 초기 자료로 가려지므로, 쓰는 곳은 `prisma/seed.ts` 하나다.
 */
function seedWriters(sources: { file: string; text: string }[]): string[] {
  const files = new Set<string>()
  for (const { file, text } of sources) {
    if (file === 'core/app/record/change-log.ts') continue
    const src = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
    const visit = (n: ts.Node) => {
      if (ts.isIdentifier(n) && n.text === 'writeSeedChangeLog') files.add(file)
      ts.forEachChild(n, visit)
    }
    visit(src)
  }
  return [...files].sort()
}

const missing = (have: Readonly<Record<string, string>>, want: Iterable<string>) => [...want].filter((k) => !Object.hasOwn(have, k)).sort()

describe('변경 이력의 작업명 · 대상 종류의 말 — 06-glossary 가 정본(step-U U-12g)', () => {
  it('06-glossary 의 표들과 core/domain/change-words.ts 가 같다(작업명 · 대상 종류 · 항목 이름 · 보이지 않는 칸)', () => {
    const table = worksTable('### 작업명', ['이벤트', '작업명', '고유한 말'])
    expect(CHANGE_TYPE_WORDS).toEqual(table.works)
    expect(CHANGE_TYPE_DETAILS).toEqual(table.details)
    expect(CHANGE_ENTITY_WORDS).toEqual(wordsTable('### 대상 종류', ['대상', '화면의 말']))
    expect(CHANGE_FIELD_WORDS).toEqual(wordsTable('### 항목 이름', ['칸', '항목 이름']))
    const hidden = tableUnder(GLOSSARY, '### 보이지 않는 칸', ['칸']).map(([k]) => /^`([A-Za-z_]+)`$/.exec(k ?? '')?.[1])
    expect([...CHANGE_HIDDEN_FIELDS].sort()).toEqual(hidden.sort())
    // 한 칸이 이름도 있고 숨김이기도 하면 어느 쪽인지 모른다
    expect([...CHANGE_HIDDEN_FIELDS].filter((k) => Object.hasOwn(CHANGE_FIELD_WORDS, k))).toEqual([])
  })

  it('기록하는 곳이 쓰는 이벤트 · 대상은 모두 표에 있고, 값은 글자로 적힌다', () => {
    const found = scan(sourcesUnder(['core', 'modules', 'prisma']))
    expect(found.types.size, '기록하는 곳을 못 읽었다').toBeGreaterThan(50)
    expect(found.dynamic, '어떤 값이 기록되는지 글자로 보이게 적는다').toEqual([])
    expect(missing(CHANGE_TYPE_WORDS, found.types), '06-glossary "작업명" 표에 한 줄 더한다').toEqual([])
    expect(missing(CHANGE_ENTITY_WORDS, found.entities), '06-glossary "대상 종류" 표에 한 줄 더한다').toEqual([])
  })

  it('열거값의 축 — 06-glossary 표 = 코드, 축은 "상태값" 표에 있고, 같은 대상 · 칸이 두 번 없다(03-decisions 13-27)', () => {
    const rows = tableUnder(GLOSSARY, '### 열거값의 축', ['대상', '칸', '축']).map(([e, f, a]) => {
      const m = [e, f, a].map((c) => /^`([A-Za-z_][A-Za-z0-9_]*)`$/.exec(c ?? '')?.[1])
      if (m.some((x) => !x)) throw new Error(`"열거값의 축" 표의 줄을 읽지 못했다: ${e} | ${f} | ${a}`)
      return { id: `${m[0]}.${m[1]}`, entity: m[0]!, field: m[1]!, axis: m[2]! }
    })
    expect(rows.length, '"열거값의 축" 표를 못 읽었다').toBeGreaterThan(5)
    const ids = rows.map((r) => r.id)
    expect(ids.filter((k, i) => ids.indexOf(k) !== i), '같은 대상 · 칸이 두 번 있다').toEqual([])
    expect(CHANGE_ENUM_AXES).toEqual(Object.fromEntries(rows.map((r) => [r.id, r.axis])))
    // 대상 · 칸은 위 두 표에 있는 말이다
    expect(rows.filter((r) => !Object.hasOwn(CHANGE_ENTITY_WORDS, r.entity)).map((r) => r.id), '"대상 종류" 표에 없는 대상').toEqual([])
    expect(rows.filter((r) => !Object.hasOwn(CHANGE_FIELD_WORDS, r.field)).map((r) => r.id), '"항목 이름" 표에 없는 칸').toEqual([])

    // 축의 값 → 화면의 말은 "상태값" 표 그대로(화면의 말이 — 인 값은 싣지 않는다)
    const status = tableUnder(GLOSSARY, '## 상태값', ['축', '값', '화면의 말', '뜻']).map(([a, v, w]) => ({
      axis: /^`(\w+)`$/.exec(a ?? '')?.[1] ?? '', value: /^`(\w+)`$/.exec(v ?? '')?.[1] ?? '', word: w ?? '',
    }))
    const axes = [...new Set(rows.map((r) => r.axis))].sort()
    expect(axes.filter((a) => !status.some((s) => s.axis === a)), '"상태값" 표에 없는 축').toEqual([])
    expect(Object.keys(CHANGE_ENUM_WORDS).sort()).toEqual(axes)
    for (const a of axes) {
      const want = Object.fromEntries(status.filter((s) => s.axis === a && s.word !== '—').map((s) => [s.value, s.word]))
      expect(CHANGE_ENUM_WORDS[a], `${a} 의 화면 말이 "상태값" 표와 다르다`).toEqual(want)
    }
  })

  it('03-flows 6 의 change_log.type 목록도 모두 표에 있다', () => {
    const listed = flowsTypes()
    expect(listed.length, '03-flows 의 목록을 못 읽었다').toBeGreaterThan(50)
    expect(missing(CHANGE_TYPE_WORDS, listed)).toEqual([])
  })

  it('작업명은 열 가지 가운데 하나이고 묶음이 있다 — 변경 이력 · 자산 이력 모두(03-decisions 13-70 · 13-100 · 13-101)', () => {
    const ten = new Set<string>(CHANGE_WORKS)
    expect(ten.size).toBe(10)
    expect(Object.keys(CHANGE_WORK_GROUP).sort()).toEqual([...CHANGE_WORKS].sort())
    expect(Object.entries(CHANGE_TYPE_WORDS).filter(([, w]) => !ten.has(w))).toEqual([])
    expect(Object.entries(ASSET_EVENT_WORKS).filter(([, v]) => !ten.has(v.work))).toEqual([])
    // 고유한 말은 작업명과 다를 때만 둔다
    expect(Object.entries(CHANGE_TYPE_DETAILS).filter(([e, d]) => d === CHANGE_TYPE_WORDS[e])).toEqual([])
    // 차단 해제는 접속 통제라 로그인(13-100) — "해제" 는 계정 · 좌석을 놓는 일
    expect([CHANGE_TYPE_WORDS.BLOCK_RELEASE, CHANGE_TYPE_WORDS.LOGIN_UNLOCK, CHANGE_TYPE_WORDS.BLOCK_PERMANENT]).toEqual(['로그인', '로그인', '로그인'])
  })

  it('자산 이력의 작업명 — 06-glossary 표 = 코드, 모든 자산 이력 종류가 표에 있다(새 종류를 빠뜨리면 실패)', () => {
    const table = worksTable('### 자산 이력의 작업명 (2026-12-01, 03-decisions 13-101, 리뷰 R-44)', ['자산 이력 종류', '작업명', '고유한 말'])
    expect(Object.fromEntries(Object.entries(ASSET_EVENT_WORKS).map(([k, v]) => [k, v.work]))).toEqual(table.works)
    expect(Object.fromEntries(Object.entries(ASSET_EVENT_WORKS).filter(([, v]) => v.detail !== null).map(([k, v]) => [k, v.detail]))).toEqual(table.details)
    // 자산 이력 종류의 이름표(03-flows 6 의 목록 전부, core/locales "eventType")에 있는 종류는 모두 이 표에 있다
    expect(missing(Object.fromEntries(Object.keys(ASSET_EVENT_WORKS).map((k) => [k, k])), Object.keys(common.eventType))).toEqual([])
  })

  it('대상마다 다른 항목 이름 — 속성 정의의 type 은 타입이고 06-glossary 에 그 줄이 있다(리뷰 R-44)', () => {
    expect(CHANGE_FIELD_WORDS_BY_ENTITY).toEqual({ attr_def: { type: '타입' }, person: { vendor: '소속 업체' } })
    expect(readDoc(GLOSSARY)).toContain('임직원(`person`)의 `vendor` 는 **소속 업체**다')
    expect(readDoc(GLOSSARY)).toContain('속성 정의(`attr_def`)의 `type` 은 **타입**이다')
  })

  it('문자열 칸의 값 — 06-glossary 표 = 변경 이력(core) = 속성 정의 화면 · 자산 이력 출처(모듈 locale)(리뷰 R-44)', () => {
    const rows = tableUnder(GLOSSARY, '### 문자열 칸의 값', ['대상', '칸', '값', '화면의 말']).map(([e, f, v, w]) => {
      const m = [e, f, v].map((c) => /^`([a-z_]+)`$/.exec(c ?? '')?.[1])
      if (m.some((x) => !x) || !w) throw new Error(`"문자열 칸의 값" 표의 줄을 읽지 못했다: ${e} | ${f} | ${v} | ${w}`)
      return { id: `${m[0]}.${m[1]}`, value: m[2]!, word: w }
    })
    const of = (id: string) => Object.fromEntries(rows.filter((r) => r.id === id).map((r) => [r.value, r.word]))
    expect([...new Set(rows.map((r) => r.id))].sort()).toEqual(['asset_event.source', 'attr_def.type'])
    // 속성 정의의 타입 — 값은 모듈의 ATTR_TYPES 전부, 말은 변경 이력과 속성 정의 화면이 같다
    expect(Object.keys(of('attr_def.type')).sort()).toEqual([...ATTR_TYPES].sort())
    expect(CHANGE_TEXT_VALUE_WORDS).toEqual({ 'attr_def.type': of('attr_def.type') })
    expect(classificationKo.attrTplType).toEqual(of('attr_def.type'))
    // 자산 이력의 출처 — 02-data-model 의 값(ui / csv / api / system)
    expect(lifecycleKo.eventSource).toEqual(of('asset_event.source'))
    expect(readDoc('docs/design/02-data-model.md')).toContain('| source | string | ui / csv / api / system |')
    // 열거값의 축과 겹치지 않는다
    expect(Object.keys(CHANGE_TEXT_VALUE_WORDS).filter((id) => Object.hasOwn(CHANGE_ENUM_AXES, id))).toEqual([])
  })

  it('검사가 일한다 — 표에 없는 이벤트 · 글자가 아닌 값을 잡는다', () => {
    const found = scan([{
      file: 'fake.ts',
      text: `writeChangeLog(tx, ctx, { entity: 'mystery', type: 'MYSTERY_DO', label: null, action: 'UPDATE' })
             writeSystemChangeLog(tx, { entity: 'person', type: kind, label: null, action: 'UPDATE' })`,
    }])
    expect(missing(CHANGE_TYPE_WORDS, found.types)).toEqual(['MYSTERY_DO'])
    expect(missing(CHANGE_ENTITY_WORDS, found.entities)).toEqual(['mystery'])
    expect(found.dynamic).toEqual(['fake.ts: type = kind'])
  })

  it('시드 기록(수행자 "시스템(초기 자료)")을 쓰는 곳은 prisma/seed.ts 하나다(03-decisions 13-26)', () => {
    expect(seedWriters(sourcesUnder(['app', 'core', 'lib', 'modules', 'prisma', 'scripts'], true))).toEqual(['prisma/seed.ts'])
    // 검사가 일한다 — 모듈이 가져다 쓰면 잡는다
    expect(seedWriters([{
      file: 'modules/x/service.ts',
      text: `import { writeSeedChangeLog as w } from '@/core/app/record/change-log'\nawait w(tx, input)`,
    }])).toEqual(['modules/x/service.ts'])
  })
})

describe('권한 변경 기록의 항목 — 06-glossary-changes 표가 정본(03-decisions 13-413 ① · 리뷰 R-367)', () => {
  it('표의 칸 · 항목 이름 = 코드의 PERMISSION_FIELD_WORDS', () => {
    const rows = tableUnder(GLOSSARY, '### 권한 변경 기록의 항목', ['칸', '항목 이름', '값']).map(([key, word]) => {
      const m = /^`([A-Za-z_][A-Za-z0-9_]*)`$/.exec(key ?? '')
      if (!m || !word) throw new Error(`"권한 변경 기록의 항목" 표의 줄을 읽지 못했다: ${key} | ${word}`)
      return [m[1]!, word] as const
    })
    expect(rows.length, '"권한 변경 기록의 항목" 표를 못 읽었다').toBeGreaterThan(5)
    expect(PERMISSION_FIELD_WORDS).toEqual(Object.fromEntries(rows))
  })
})
