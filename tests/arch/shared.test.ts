import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import ts from 'typescript'

/**
 * 공유할 자리가 있는 것은 그 자리에서만 정의한다(리뷰 01 R-5 · R-6 가).
 *
 * 용어를 한 번 맞춰도 공유할 자리가 없으면 다시 어긋난다. 같은 라벨 열쇠 32개를 모듈이
 * 각자 적었고 13개가 한국어가 달랐다. 금액 포맷터는 다섯 파일이 각자 만들어 같은 계약
 * 금액이 목록과 상세에서 다르게 나갔다. 원인은 같다 — 공유 창구가 없었다.
 */

const ROOT = process.cwd()
const rel = (f: string) => relative(ROOT, f).replace(/\\/g, '/')

// ── 라벨 ─────────────────────────────────────────────

/**
 * `export const <name> = { ... }` 의 **직접 적은** 최상위 열쇠. 펼친 것(`...common`)은 뺀다.
 * 값을 import 해서 보면 펼친 열쇠가 섞여 누가 적었는지 알 수 없다 — 원본을 읽는다(07-pitfalls 43).
 */
function ownKeys(file: string, name: string): string[] {
  const src = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true)
  let keys: string[] | null = null
  src.forEachChild((node) => {
    if (!ts.isVariableStatement(node)) return
    for (const d of node.declarationList.declarations) {
      if (!ts.isIdentifier(d.name) || d.name.text !== name || !d.initializer) continue
      let init: ts.Expression = d.initializer
      while (ts.isAsExpression(init) || ts.isSatisfiesExpression(init) || ts.isParenthesizedExpression(init)) {
        init = init.expression
      }
      if (!ts.isObjectLiteralExpression(init)) continue
      keys = init.properties.flatMap((p) => {
        if (ts.isSpreadAssignment(p)) return []
        const n = p.name
        if (!n) return []
        if (ts.isIdentifier(n) || ts.isStringLiteral(n)) return [n.text]
        return [n.getText(src)]
      })
    }
  })
  if (keys === null) throw new Error(`${rel(file)} 에서 export const ${name} = { ... } 를 찾지 못했다`)
  return keys
}

function moduleLocales(): { module: string; file: string; keys: string[] }[] {
  const dir = join(ROOT, 'modules')
  return readdirSync(dir)
    .map((m) => ({ module: m, file: join(dir, m, 'locales', 'ko.ts') }))
    .filter((x) => existsSync(x.file))
    .map((x) => ({ ...x, keys: ownKeys(x.file, 'ko') }))
}

describe('라벨은 한 곳에서 정의한다 — rulebook/04-ui "라벨"', () => {
  const COMMON = join(ROOT, 'core', 'locales', 'ko.ts')
  const common = ownKeys(COMMON, 'common')
  const mods = moduleLocales()

  it('가드가 빈 것을 보고 있지 않다', () => {
    expect(common.length, 'core/locales/ko.ts 의 common 이 비었다').toBeGreaterThan(10)
    expect(mods.length, '모듈 locales 를 못 찾았다').toBeGreaterThan(4)
    for (const m of mods) expect(m.keys.length, `${m.module} 의 열쇠를 못 읽었다`).toBeGreaterThan(0)
  })

  it('두 모듈이 같은 열쇠를 각자 정의하지 않는다', () => {
    const owners = new Map<string, string[]>()
    for (const m of mods) for (const k of m.keys) owners.set(k, [...(owners.get(k) ?? []), m.module])
    const bad = [...owners]
      .filter(([, ms]) => ms.length > 1)
      .map(([k, ms]) => `${k}: ${ms.join(' · ')} — 같은 뜻이면 common 으로, 다르면 열쇠를 뜻이 드러나게 바꾼다`)
    expect(bad).toEqual([])
  })

  it('common 에 있는 열쇠를 모듈이 다시 정의하지 않는다', () => {
    const shared = new Set(common)
    const bad = mods.flatMap((m) =>
      m.keys.filter((k) => shared.has(k)).map((k) => `${m.module}: ${k} — common 의 값을 고친다`),
    )
    expect(bad).toEqual([])
  })

  it('모듈 locales 는 common 을 펼쳐 합친다', () => {
    // 펼치지 않으면 화면이 공유 라벨을 쓰려고 그 모듈에 같은 열쇠를 또 적게 된다.
    const bad = mods
      .filter((m) => !/\.\.\.common\b/.test(readFileSync(m.file, 'utf8')))
      .map((m) => `${rel(m.file)}: ...common 이 없다`)
    expect(bad).toEqual([])
  })
})

// ── 금액·환율 표기 ────────────────────────────────────

const MONEY_VIEW = 'core/domain/money-view.ts'

function sources(dir: string): string[] {
  if (!existsSync(dir)) return []
  let out: string[] = []
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name.startsWith('.')) continue
    const p = join(dir, name)
    if (statSync(p).isDirectory()) out = out.concat(sources(p))
    else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(p)
  }
  return out
}

describe('금액·환율 표기는 core/domain/money-view.ts 에서만 — rulebook/04-ui "숫자"', () => {
  const files = ['app', 'core', 'modules', 'lib'].flatMap((d) => sources(join(ROOT, d)))
  const FORMAT = /\.toLocaleString\(|Intl\.NumberFormat\b/

  it('가드가 빈 것을 보고 있지 않다', () => {
    expect(files.length).toBeGreaterThan(50)
    expect(files.map(rel)).toContain(MONEY_VIEW)
    expect(FORMAT.test(readFileSync(join(ROOT, MONEY_VIEW), 'utf8')), '정본에서조차 표기 함수를 못 찾는다').toBe(true)
  })

  it('화면이 숫자 표기를 직접 만들지 않는다', () => {
    const bad: string[] = []
    for (const f of files) {
      if (rel(f) === MONEY_VIEW) continue
      readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
        if (FORMAT.test(line) && !line.trim().startsWith('*') && !line.trim().startsWith('//')) {
          bad.push(`${rel(f)}:${i + 1}  ${line.trim()}`)
        }
      })
    }
    expect(bad, 'won()·amount()·rate() 를 부른다').toEqual([])
  })
})
