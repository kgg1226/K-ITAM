import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

/**
 * 날짜를 자르는 곳은 `core/domain/day.ts` 하나다(리뷰 01 R-6 나, 07-pitfalls 26).
 *
 * `toISOString().slice(0, 10)` 은 **UTC 날짜**를 자른다. "오늘" 에 쓰면 한국 시각 00~09시에
 * 전날이 된다 — 변경 이력 내보내기 파일명과 수집 실패 알림의 하루 1통 열쇠가 실제로 그랬다.
 * 저장된 날짜 칸(UTC 자정)을 읽을 때는 결과가 맞지만, 같은 식을 손으로 다시 쓰면 위 둘과
 * 구분되지 않는다. "오늘" 은 `kstToday()`, 날짜 칸은 `dayOf()` 로 부른다.
 *
 * 테스트 파일은 뺀다. 날짜 산수로 밑자료를 만들 뿐 화면이나 저장에 나가지 않는다.
 */

const ROOT = process.cwd()
const CANON = 'core/domain/day.ts'

/** 자르는 모양 셋. 하나만 막으면 다른 모양으로 새어 나간다. */
const CUTS = [
  /toISOString\(\)\s*\.\s*(?:slice|substring|substr)\(\s*0\s*,\s*10\s*\)/,
  /toISOString\(\)\s*\.\s*split\(\s*['"`]T['"`]\s*\)/,
]

const SKIP_DIRS = new Set(['node_modules', '.next', '.git', 'tests', 'e2e', 'public', 'docs'])

function walk(dir: string): string[] {
  if (!existsSync(dir)) return []
  let out: string[] = []
  for (const name of readdirSync(dir)) {
    if (name.startsWith('.') || SKIP_DIRS.has(name)) continue
    const p = join(dir, name)
    if (statSync(p).isDirectory()) out = out.concat(walk(p))
    else if (/\.(ts|tsx|mts)$/.test(name) && !/\.(test|spec)\.tsx?$/.test(name) && !name.endsWith('.d.ts')) out.push(p)
  }
  return out
}

const rel = (f: string) => relative(ROOT, f).replace(/\\/g, '/')

describe('날짜 자르기는 core/domain/day.ts 에서만 한다', () => {
  const files = walk(ROOT)

  it('가드가 빈 것을 보고 있지 않다', () => {
    // 아무 파일도 못 읽거나 모양이 틀려 있으면 아래 검사는 늘 초록이다(07-pitfalls 41).
    expect(files.length, '검사할 소스를 못 찾았다').toBeGreaterThan(50)
    expect(files.map(rel)).toContain(CANON)
    const canon = readFileSync(join(ROOT, CANON), 'utf8')
    expect(CUTS.some((re) => re.test(canon)), '정본에서조차 자르는 모양을 못 찾는다 — 정규식이 틀렸다').toBe(true)
  })

  it('day.ts 밖에서 toISOString 을 날짜로 자르지 않는다', () => {
    const bad: string[] = []
    for (const f of files) {
      if (rel(f) === CANON) continue
      const lines = readFileSync(f, 'utf8').split('\n')
      lines.forEach((line, i) => {
        if (CUTS.some((re) => re.test(line))) bad.push(`${rel(f)}:${i + 1}  ${line.trim()}`)
      })
    }
    expect(bad, '"오늘" 은 kstToday(), 날짜 칸은 dayOf() 를 쓴다').toEqual([])
  })
})

/**
 * `dayOf` 는 **날짜 전용 칸**(`@db.Date`)에만 쓴다(리뷰 01 R-8).
 *
 * 위 검사는 `toISOString().slice(0,10)` 모양만 본다. R-6 (나) 가 그 모양을 없앴더니 결함은
 * `dayOf(r.fetchedAt)` 로 옮겨갔다 — 타입도 import 도 맞아서 아무도 못 봤다. 시각 칸에 쓰면
 * UTC 날짜가 나와 한국 00~09시에만 틀리고, db 테스트도 하루 중 9시간만 빨개졌다.
 *
 * 그래서 칸의 **종류**를 본다. 스키마 원본(.prisma)을 읽는다 — 생성물을 보지 않는다(07-pitfalls 43).
 * `x.칸이름` 꼴의 인자만 칸으로 판정할 수 있다.
 *
 * **판정하지 못한 인자는 위반이다**(리뷰 01 R-10). 처음에는 `continue` 로 넘겼는데, 그러면
 * `const { fetchedAt } = row` 를 한 번 거친 `dayOf(fetchedAt)` 이 같은 시각 칸인데도 초록이었다.
 * 가드가 "위반이 아니다" 라고 한 것이 아니라 아무 말도 하지 않은 것이다(07-pitfalls 56).
 * 그 자리에서 UTC 자정으로 만든 값처럼 정말 칸이 아닌 것은 아래 허용 목록에 **자리를 이름으로** 적는다.
 */
type Kind = 'DATE' | 'TIMESTAMP'

/**
 * 칸으로 판정하지 못하지만 칸이 아닌 것이 분명한 자리 — `파일#함수`. **왜 칸이 아닌지 한 줄씩 적는다.**
 * 자리를 이름으로 적어 수가 조용히 늘지 않게 한다 — 새 자리는 목록에 없으니 빨개진다.
 * 그 자리가 사라졌는데 여기 남아 있으면 아래 검사가 빨개진다 — 예외가 조용히 굳지 않게.
 */
const UNRESOLVED_OK: Record<string, { arg: string; why: string }> = {
  'modules/cost/service.ts#addDays': { arg: 'd', why: 'dayToDate(day) 로 그 자리에서 만든 UTC 자정 값이다. 칸이 아니다' },
  'modules/directory/rules.ts#retainUntilFrom': { arg: 'd', why: 'Date.UTC(...) 로 그 자리에서 만든 UTC 자정 값이다. 칸이 아니다' },
  'scripts/demo-data.ts#day': { arg: 'd', why: '`${kstToday()}T00:00:00.000Z` 로 그 자리에서 만든 UTC 자정 값이다. 칸이 아니다' },
}

/**
 * 허용 목록의 자리에서도 **적어 둔 인자 그대로일 때만** 넘긴다. 이름만 보면 허용된 함수 안에 새로
 * 들어온 `dayOf(fetchedAt)` 까지 같이 넘어간다.
 */
const allowed = (place: string, arg: string) => UNRESOLVED_OK[place]?.arg === arg

function dateTimeFields(): Map<string, Set<Kind>> {
  const dir = join(ROOT, 'prisma/schema')
  const out = new Map<string, Set<Kind>>()
  for (const f of readdirSync(dir)) {
    if (!f.endsWith('.prisma')) continue
    for (const line of readFileSync(join(dir, f), 'utf8').split('\n')) {
      const m = /^\s+(\w+)\s+DateTime\??(\s|$)/.exec(line)
      if (!m) continue
      const kind: Kind = /@db\.Date\b/.test(line) ? 'DATE' : 'TIMESTAMP'
      out.set(m[1]!, (out.get(m[1]!) ?? new Set()).add(kind))
    }
  }
  return out
}

/** `dayOf(` 다음 괄호 짝까지의 인자. 한 줄에 여럿이어도 다 꺼낸다. */
function dayOfArgs(src: string): { arg: string; at: number }[] {
  const out: { arg: string; at: number }[] = []
  const re = /\bdayOf\(/g
  let m: RegExpExecArray | null
  while ((m = re.exec(src))) {
    let depth = 1
    let i = m.index + m[0].length
    const start = i
    while (i < src.length && depth > 0) {
      if (src[i] === '(') depth += 1
      else if (src[i] === ')') depth -= 1
      i += 1
    }
    out.push({ arg: src.slice(start, i - 1).trim(), at: m.index })
  }
  return out
}

const lineOf = (src: string, at: number) => src.slice(0, at).split('\n').length

/** 여는 괄호 자리에서 짝이 맞는 닫는 괄호 다음 자리. */
function matchClose(src: string, open: number, o: string, c: string): number {
  let depth = 0
  for (let i = open; i < src.length; i++) {
    if (src[i] === o) depth += 1
    else if (src[i] === c && --depth === 0) return i + 1
  }
  return src.length
}

/**
 * `function 이름(…) {…}` 선언마다 몸통의 범위. 괄호 짝으로 몸통 끝을 찾는다 — 다음 선언까지로
 * 잘라 보면 그 뒤에 붙은 다른 모양(화살표 함수 등)의 호출이 앞 함수 것으로 잘못 세어진다.
 * 반환 타입이 `{ … }` 이면 그 뒤의 `{` 가 몸통이다.
 */
function functionRanges(src: string): { name: string; from: number; to: number }[] {
  const out: { name: string; from: number; to: number }[] = []
  for (const m of src.matchAll(/\bfunction\s+(\w+)\s*(?:<[^>]*>)?\s*\(/g)) {
    let i = matchClose(src, m.index! + m[0].length - 1, '(', ')')
    let open = src.indexOf('{', i)
    while (open >= 0) {
      const close = matchClose(src, open, '{', '}')
      const next = src.slice(close).match(/^\s*\{/)
      if (!next) { out.push({ name: m[1]!, from: open, to: close }); break }
      i = close
      open = src.indexOf('{', i)
    }
  }
  return out
}

/** 호출을 둘러싼 가장 안쪽 `function` 선언의 이름. 없으면 null — 그 자리는 이름으로 허용할 수 없다. */
function enclosing(src: string, at: number): string | null {
  const inside = functionRanges(src).filter((r) => r.from <= at && at < r.to)
  return inside.sort((a, b) => (b.from - a.from))[0]?.name ?? null
}

describe('dayOf 는 날짜 전용 칸에만 쓴다 — 시각 칸은 kstDayOf', () => {
  const fields = dateTimeFields()
  const calls = walk(ROOT)
    .filter((f) => rel(f) !== CANON)
    .flatMap((f) => {
      const src = readFileSync(f, 'utf8')
      return dayOfArgs(src).map((c) => ({ ...c, file: rel(f), line: lineOf(src, c.at), fn: enclosing(src, c.at) }))
    })
  /** 칸으로 판정하지 못한 호출 — `x.칸이름` 꼴이 아니거나 그 이름의 날짜·시각 칸이 스키마에 없다. */
  const unresolved = calls.filter((c) => !/^new\s+Date\b/.test(c.arg) && !fields.has(/\.(\w+)$/.exec(c.arg)?.[1] ?? ''))
  const placeOf = (c: { file: string; fn: string | null }) => `${c.file}#${c.fn ?? '(함수 밖)'}`

  it('가드가 빈 것을 보고 있지 않다', () => {
    const kinds = [...fields.values()].flatMap((s) => [...s])
    expect(kinds.filter((k) => k === 'DATE').length, '.prisma 에서 @db.Date 칸을 못 읽었다').toBeGreaterThan(5)
    expect(kinds.filter((k) => k === 'TIMESTAMP').length, '.prisma 에서 시각 칸을 못 읽었다').toBeGreaterThan(5)
    const resolved = calls.filter((c) => fields.has(/\.(\w+)$/.exec(c.arg)?.[1] ?? ''))
    expect(resolved.length, '칸으로 판정한 dayOf 호출이 없다').toBeGreaterThan(10)
    for (const [place, { why }] of Object.entries(UNRESOLVED_OK)) expect(why.trim(), `${place} 에 이유가 없다`).not.toBe('')
  })

  it('dayOf 의 인자가 시각 칸이 아니다', () => {
    const bad: string[] = []
    for (const c of calls) {
      if (/^new\s+Date\b/.test(c.arg)) {
        bad.push(`${c.file}:${c.line}  dayOf(${c.arg}) — "오늘" 은 kstToday()`)
        continue
      }
      const field = /\.(\w+)$/.exec(c.arg)?.[1]
      const kinds = field ? fields.get(field) : undefined
      if (!kinds) {
        // 판정하지 못했다 — 넘기지 않는다(R-10). 정말 칸이 아닌 자리만 이름으로 허용한다
        if (!allowed(placeOf(c), c.arg)) {
          bad.push(`${c.file}:${c.line}  dayOf(${c.arg}) — 칸인지 판정하지 못했다. x.칸이름 으로 부르거나, 그 자리에서 만든 값이면 UNRESOLVED_OK 에 ${placeOf(c)} 와 이유를 적는다`)
        }
        continue
      }
      if (kinds.has('TIMESTAMP')) {
        bad.push(`${c.file}:${c.line}  dayOf(${c.arg}) — ${field} 는 시각 칸이다. kstDayOf() 를 쓴다`)
      }
    }
    expect(bad).toEqual([])
  })

  it('판정 못 한 자리의 허용 목록은 아직 필요한 것만 남아 있다', () => {
    // service.test.ts 의 "미결 예외는 아직 필요한 것만 남아 있다" 와 같은 방식이다.
    const live = new Set(unresolved.filter((c) => allowed(placeOf(c), c.arg)).map(placeOf))
    const stale = Object.keys(UNRESOLVED_OK).filter((place) => !live.has(place))
    expect(stale, '이 자리에는 더는 판정 못 한 dayOf 가 없다 — 허용 목록에서 지운다').toEqual([])
  })
})

/**
 * 화면 날짜 표기 · 입력은 조각 하나씩이다(03-decisions 9-5 · S-15 · 13-57, step-U U-12a 완료 조건 3-1, 리뷰 R-40).
 *
 * 브라우저 기본 날짜 칸(`<input type="date">`)은 OS 언어에 따라 `mm/dd/yyyy` 로 보인다 — 시안 · 결정의 `2026/11/25` 와 어긋난다.
 * 날짜 입력은 `core/ui/date-input.tsx` 의 `DateInput` 하나로 받고, 화면 글자는 `core/ui/date.ts` 의 `showDate` 하나로 적는다.
 * `DateInput` 은 달력 단추(`showPicker()`)를 위해 **숨은** 날짜 칸 하나를 안에 둔다 — 맨 날짜 칸은 그 파일에만 있을 수 있다.
 * 손으로 만든 날짜 칸(글자를 `parseDateInput` 으로 읽거나 날짜 자리 글자 `datePlaceholder` 를 쓰는 칸)도 그 조각 밖에서 막는다.
 */
describe('화면에서 맨 날짜 칸 · 손 날짜 칸을 쓰지 않는다 — DateInput 하나', () => {
  const files = walk(ROOT).filter((f) => f.endsWith('.tsx'))
  const HOME = 'core/ui/date-input.tsx'
  // `type="date"` · `type={'date'}` · `type={month ? 'month' : 'date'}` 를 모두 잡는다
  const NATIVE = /type\s*=\s*(?:\{[^}\n]*)?["'`](?:date|month|datetime-local|week)["'`]/
  const HAND = /\bparseDateInput\s*\(|\b(?:datePlaceholder|dateMonthPlaceholder)\b/
  const code = (f: string) =>
    readFileSync(f, 'utf8').split('\n').map((line, i) => ({ line, i, t: line.trim() }))
      // 주석 줄(문서 주석 · //)은 설명이라 뺀다
      .filter(({ t }) => !(t.startsWith('*') || t.startsWith('//') || t.startsWith('/*')))

  it('가드가 빈 것을 보고 있지 않다', () => {
    expect(files.length, '화면 파일을 못 찾았다').toBeGreaterThan(30)
    expect(files.map(rel)).toContain(HOME)
    expect(NATIVE.test('<input type="date" />'), '정규식이 브라우저 날짜 칸을 못 잡는다').toBe(true)
    expect(NATIVE.test("<input type={month ? 'month' : 'date'} />"), '정규식이 식 안의 날짜 타입을 못 잡는다').toBe(true)
    expect(NATIVE.test('<input type="text" />')).toBe(false)
    expect(HAND.test('const iso = parseDateInput(text)'), '정규식이 손 날짜 칸을 못 잡는다').toBe(true)
    // 숨은 달력 칸은 조각 안에 실제로 있다 — 가드가 그 파일을 빼는 까닭
    expect(code(join(ROOT, HOME)).some(({ line }) => NATIVE.test(line)), 'DateInput 안의 숨은 날짜 칸을 못 찾았다').toBe(true)
  })

  it('맨 <input type="date"> · "month" 는 DateInput 안에만 있다', () => {
    const bad = files.filter((f) => rel(f) !== HOME)
      .flatMap((f) => code(f).filter(({ line }) => NATIVE.test(line)).map(({ i, t }) => `${rel(f)}:${i + 1}  ${t}`))
    expect(bad, 'core/ui/date-input.tsx 의 DateInput 을 쓴다').toEqual([])
  })

  it('손으로 만든 날짜 칸(글자를 날짜로 읽기 · 날짜 자리 글자)이 화면에 없다', () => {
    const bad = files.filter((f) => rel(f) !== HOME)
      .flatMap((f) => code(f).filter(({ line }) => HAND.test(line)).map(({ i, t }) => `${rel(f)}:${i + 1}  ${t}`))
    expect(bad, '날짜 칸은 core/ui/date-input.tsx 의 DateInput 하나다').toEqual([])
  })
})

/**
 * 화면 날짜 꼴은 yyyy/mm/dd 하나다(design-system "날짜", 03-decisions 9-5, 리뷰 49).
 *
 * 시안 v1.6 의 `26.11.01`(YY.MM.DD) 꼴과 "2026년 11월" 꼴이 비용 카드 라벨에 남아 있었다 — 날짜를 손으로 잘라 붙이면
 * `showDate` 를 거치지 않아 꼴이 갈라진다. 소스(테스트 · 주석 줄 빼고)에서 세 모양을 찾는다.
 *
 * | 모양 | 예 |
 * |---|---|
 * | YY.MM.DD 글자 그대로 | `'26.11.01'` |
 * | 끼운 값 셋을 점으로 이은 템플릿 — 날짜를 잘라 YY.MM.DD 로 붙이는 모양 | `` `${d.slice(2, 4)}.${d.slice(5, 7)}.${d.slice(8, 10)}` `` |
 * | 연 · 월을 한글로 붙인 꼴(글자 그대로이거나 끼운 값) | `'2026년 11월'` · `` `${y}년 ${m}월` `` |
 *
 * 화면 글자는 `core/ui/date.ts` 의 `showDate` 로 적는다(`2026/11/01`, 달은 `2026/11`).
 * 날짜를 일부러 다른 꼴로 적어야 하는 곳이 생기면 여기 예외를 두지 말고 먼저 design-system 을 고친다.
 */
describe('화면 날짜에 YY.MM.DD · YYYY년 M월 꼴이 없다 — showDate 하나', () => {
  const files = walk(ROOT)
  const SHAPES: { name: string; re: RegExp }[] = [
    { name: 'YY.MM.DD 글자', re: /(?<![\d./])\d{2}\.\d{2}\.\d{2}(?![\d.])/ },
    { name: '끼운 값 셋을 점으로 이음', re: /\$\{[^}]+\}\.\$\{[^}]+\}\.\$\{[^}]+\}/ },
    { name: 'YYYY년 M월', re: /(?:\d{4}|\$\{[^}]+\})년\s*(?:\d{1,2}|\$\{[^}]+\})월/ },
  ]
  const hit = (text: string) => SHAPES.filter((x) => x.re.test(text)).map((x) => x.name)

  it('가드가 빈 것을 보고 있지 않다', () => {
    expect(files.length, '검사할 소스를 못 찾았다').toBeGreaterThan(50)
    expect(files.map(rel)).toContain('core/ui/date.ts')
    // 리뷰 49 에서 고친 모양 셋을 잡는다 — 못 잡으면 정규식이 틀렸다
    expect(hit("'26.11.01~27.10.31'")).toEqual(['YY.MM.DD 글자'])
    expect(hit('`${day.slice(2, 4)}.${day.slice(5, 7)}.${day.slice(8, 10)}`')).toEqual(['끼운 값 셋을 점으로 이음'])
    expect(hit('`${Number(period.slice(0, 4))}년 ${Number(period.slice(5, 7))}월 기준`')).toEqual(['YYYY년 M월'])
    expect(hit("'2026년 11월 기준'")).toEqual(['YYYY년 M월'])
    // 날짜가 아닌 것은 잡지 않는다 — IP · 버전 · 금액 소수 · 보관 연수 · 정한 꼴
    for (const ok of ["'192.168.10.10'", "'10.0.0.1'", "'v1.10.20'", '`${int}.${frac}`', '`보관 ${n}년`', "'2026/11/01~2027/10/31'", "'2026/11 기준'"]) {
      expect(hit(ok), ok).toEqual([])
    }
  })

  it('소스에 세 모양이 없다', () => {
    const bad: string[] = []
    for (const f of files) {
      readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
        // 주석 줄(문서 주석 · //)은 설명이라 뺀다
        const t = line.trim()
        if (t.startsWith('*') || t.startsWith('//') || t.startsWith('/*')) return
        const names = hit(line)
        if (names.length > 0) bad.push(`${rel(f)}:${i + 1}  [${names.join(', ')}]  ${t}`)
      })
    }
    expect(bad, '화면 날짜는 core/ui/date.ts 의 showDate 로 적는다 — yyyy/mm/dd, 달은 yyyy/mm').toEqual([])
  })
})

/**
 * 화면 머리는 조각 하나다(03-decisions S-2, step-U U-12a 완료 조건 3-1) — `<h1>` 은 `core/ui/page-head.tsx` 에만 둔다.
 * 머리를 화면마다 따로 그리면 주 버튼이 둘이 되거나 ⋯ 가 빠져도 아무 검사도 모른다.
 * 앱 뼈대 밖의 카드 화면 둘(로그인 · 비밀번호 변경)은 머리가 없어 뺀다.
 */
describe('화면 머리는 PageHead 하나 — <h1> 은 page-head.tsx 에만', () => {
  const files = walk(ROOT).filter((f) => f.endsWith('.tsx'))
  // 기기 등록(13-348 ④)은 세션 없이 여는 로그인과 같은 카드다
  const OUTSIDE_SHELL = new Set(['core/ui/login-form.tsx', 'core/ui/password-form.tsx', 'core/ui/device-register-form.tsx'])
  const H1 = /<h1[\s>]/

  it('가드가 빈 것을 보고 있지 않다', () => {
    expect(files.map(rel)).toContain('core/ui/page-head.tsx')
    expect(H1.test(readFileSync(join(ROOT, 'core/ui/page-head.tsx'), 'utf8')), '정본에서 <h1> 을 못 찾는다').toBe(true)
    for (const f of OUTSIDE_SHELL) expect(existsSync(join(ROOT, f)), `${f} 가 없다 — 예외 목록을 고친다`).toBe(true)
  })

  it('다른 화면 파일에 <h1> 이 없다', () => {
    const bad = files
      .filter((f) => rel(f) !== 'core/ui/page-head.tsx' && !OUTSIDE_SHELL.has(rel(f)))
      .filter((f) => H1.test(readFileSync(f, 'utf8')))
      .map(rel)
    expect(bad, 'core/ui/page-head.tsx 의 PageHead 로 머리를 그린다').toEqual([])
  })
})

/**
 * 보이는 `<main>` 은 하나다(리뷰 R-59, rulebook 04-ui "레이아웃") — 틀(`app/[locale]/layout.tsx`)이 본문을 감싸고,
 * 세션이 없는 틀(`.shell--bare`)만 로그인 화면이 `<main>` 을 그린다. 화면이 또 그리면 화면 읽기 프로그램의 주요 영역이 둘이 된다
 * (비밀번호 변경 화면이 그랬다).
 */
describe('<main> 은 틀과 로그인 화면에만', () => {
  const files = walk(ROOT).filter((f) => f.endsWith('.tsx'))
  // 기기 등록(13-348 ④)도 세션이 없는 틀에서 로그인과 같은 카드로 그린다
  const OWNERS = ['app/[locale]/layout.tsx', 'core/ui/login-form.tsx', 'core/ui/device-register-form.tsx']
  const MAIN = /<main[\s>]/

  it('가드가 빈 것을 보고 있지 않다', () => {
    for (const f of OWNERS) {
      expect(files.map(rel), `${f} 가 없다 — 목록을 고친다`).toContain(f)
      expect(MAIN.test(readFileSync(join(ROOT, f), 'utf8')), `${f} 에서 <main> 을 못 찾는다`).toBe(true)
    }
    expect(MAIN.test('<main className="x">')).toBe(true)
    expect(MAIN.test('<mainline>')).toBe(false)
  })

  it('다른 화면 파일에 <main> 이 없다', () => {
    const bad = files.filter((f) => !OWNERS.includes(rel(f))).filter((f) => MAIN.test(readFileSync(f, 'utf8'))).map(rel)
    expect(bad, '틀이 본문을 <main> 으로 감싼다 — 화면은 <div> 로 그린다').toEqual([])
  })
})
