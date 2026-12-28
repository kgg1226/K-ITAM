import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { docParts } from './doc-text'

/**
 * 문서 구성(03-decisions 13-382, `docs/review/00-protocol.md` "문서를 두는 곳").
 *
 * - 문서는 `docs` 아래 폴더 한 단계에만 둔다. 화면 시안의 README 만 그림과 함께 `docs/design/mockup/` 에 둔다.
 * - 작업 전에 읽는 문서는 25,000자를 넘지 않는다. 지난 기록(`records`) · 조사 문서(`survey`) · 시안 설명 · 업데이트 내역은 보지 않는다.
 * - 긴 문서를 나누면 원래 문서에 "문서 구성" 표를 두고 나눈 파일을 모두 적는다. 코드 주석의 `05-operations "배포"` 같은 참조가 이 표로 찾아간다.
 * - 지적 R-n 은 `review/01-structure.md` 와 `records/R-<범위>.md` 를 합쳐 1번부터 빠짐없이 한 번씩 있고, 기록에는 닫힌 지적만 있다.
 *   결정 13-n 은 `review/03-decisions.md` 와 `records/13-<범위>.md` 를 합쳐 빠짐없이 있다. 옮기다 잃거나 두 번 적으면 여기서 걸린다.
 * - 가장 큰 번호는 `review` 에 남는다 — 다음 번호를 여기서 이어 붙인다.
 * - 작업 전에 읽는 문서는 기술 용어로 쓴다(13-384, 00-protocol "문서의 문체"). 바꿔 쓸 용어가 하나로 정해지는 말만 본다.
 *
 * **판정하지 못한 입력은 위반이다**(07-pitfalls 56) — 문서를 적게 찾으면 실패한다.
 */

const ROOT = process.cwd()
const LIMIT = 25_000

/** 아직 나누지 않은 긴 문서(13-382 의 2단계). 나누어 기준 안에 들어오면 이 목록에서 뺀다. 새로 더하지 않는다. */
const LONG = [
  'docs/design/02-data-model.md',
  'docs/design/03-flows.md',
  'docs/design/07-permissions.md',
  'docs/screens.md',
]

/** main 에 들어온 적이 없는 번호 — R-121 은 지적으로 열지 않았고, 13-219 는 13-226 으로 대체되었다 */
const UNUSED_FINDINGS = [121]
const UNUSED_DECISIONS = [219]

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name)
    return statSync(p).isDirectory() ? walk(p) : name.endsWith('.md') ? [relative(ROOT, p).split('\\').join('/')] : []
  })
}

const read = (p: string) => readFileSync(join(ROOT, p), 'utf8')
/** 줄바꿈을 포함한 글자 수. 이모지처럼 두 자리를 쓰는 글자도 하나로 센다 */
const lengthOf = (text: string) => [...text].length

/** `docs/<파일>.md` 와 `docs/<폴더>/<파일>.md` 만 맞다. 시안 폴더의 README.md 는 예외다 */
function tooDeep(path: string): boolean {
  if (/^docs\/design\/mockup\/(?:.+\/)?README\.md$/.test(path)) return false
  return path.split('/').length > 3
}

/** 작업 전에 읽는 문서인가 */
const readBeforeWork = (path: string) => !/^docs\/(?:records|survey|releases|design\/mockup)\//.test(path)

/**
 * 문서에 쓰지 않는 말 → 쓸 용어(13-384). "막다" · "돌리다" 처럼 문장에 따라 용어가 달라지는 말은 넣지 않는다 —
 * 가드가 틀린 용어를 권하게 된다. 그런 말은 리뷰가 00-protocol "문서의 문체" 표로 본다.
 */
const PLAIN_WORDS: [RegExp, string][] = [
  [/꼬리표/, '태그'],
  [/단추/, '버튼'],
  [/까닭/, '이유'],
  [/갈고리/, '훅'],
  [/꺾은선/, '선 그래프'],
  [/창구/, '인터페이스'],
  [/바깥/, '외부'],
  [/말없이/, '오류 없이'],
  [/원복/, '롤백 · 복원'],
  [/내려받/, '다운로드'],
  [/고른다|골라/, '선택'],
  [/지운다/, '삭제'],
  [/거른다/, '필터링'],
  [/(?<![가-힣])부른다/, '호출'],
  [/어긋난|어긋나/, '불일치'],
]

/** 용어집은 쓰지 않는 말을 적는 문서이고, 목록 넷은 기존 문장을 그대로 두기로 했다(13-384 ④) */
const WORDS_EXEMPT = [
  'docs/rulebook/06-glossary.md',
  'docs/rulebook/06-glossary-screens.md',
  'docs/rulebook/06-glossary-changes.md',
  'docs/rulebook/06-glossary-status.md',
  'docs/review/01-structure.md',
  'docs/review/03-decisions.md',
  'docs/review/05-questions.md',
  'docs/review/planning-backlog.md',
]

/** 문서에 쓰지 않는 말이 있는 줄. 제목 · 코드 · 인용("…") · 대괄호([저장] 같은 화면 글)는 원문을 두므로 보지 않는다 */
function plainWords(text: string): string[] {
  let fenced = false
  return text.split('\n').flatMap((line, i) => {
    if (line.trimStart().startsWith('```')) {
      fenced = !fenced
      return []
    }
    if (fenced || line.startsWith('#')) return []
    const prose = line.replace(/``[^`]*``|`[^`]*`/g, '').replace(/"[^"]*"/g, '').replace(/\[[^\]]*\]/g, '')
    return PLAIN_WORDS.flatMap(([re, term]) => {
      const m = re.exec(prose)
      return m ? [`${i + 1}행 ${m[0]} → ${term}`] : []
    })
  })
}

/** 코드 블록 밖의 지적 제목 — [번호, 본문] */
function findings(text: string): { id: string; body: string }[] {
  const out: { id: string; lines: string[] }[] = []
  let fenced = false
  for (const line of text.split('\n')) {
    if (line.trimStart().startsWith('```')) fenced = !fenced
    const m = fenced ? null : /^## R-(\d+b?) · /.exec(line)
    if (m) out.push({ id: m[1], lines: [] })
    else out.at(-1)?.lines.push(line)
  }
  return out.map((f) => ({ id: f.id, body: f.lines.join('\n') }))
}

/** 결정 표의 줄 번호. 세 칸짜리 표(올라온 까닭만 적은 줄)는 결정이 아니라 뺀다 */
function decisions(text: string): number[] {
  let columns = 0
  return text.split('\n').flatMap((line) => {
    if (/^\| # \|/.test(line)) columns = line.split('|').length - 2
    const m = /^\| 13-(\d+) \|/.exec(line)
    return m && columns === 4 ? [Number(m[1])] : []
  })
}

const docs = walk(join(ROOT, 'docs'))
const inRange = (path: string, n: number) => {
  const m = /-(\d{3})-(\d{3})\.md$/.exec(path)
  return m !== null && Number(m[1]) <= n && n <= Number(m[2])
}
const numbered = (prefix: string) => docs.filter((p) => new RegExp(`^docs/records/${prefix}-\\d{3}-\\d{3}\\.md$`).test(p))

describe('문서 구성 — 폴더 단계와 길이(13-382)', () => {
  it('가드가 빈 것을 보고 있지 않다', () => {
    expect(docs.length).toBeGreaterThan(150)
    expect(docs.filter(readBeforeWork).length).toBeGreaterThan(25)
  })

  it('폴더 단계 판정 — 한 단계와 시안 README 만 맞다', () => {
    expect(['docs/a.md', 'docs/review/a.md', 'docs/design/mockup/v2/README.md', 'docs/design/mockup/README.md'].filter(tooDeep)).toEqual([])
    const deep = ['docs/review/qa/a.md', 'docs/design/mockup/v2/a.md', 'docs/review/x/README.md']
    expect(deep.filter(tooDeep)).toEqual(deep)
  })

  it('문서는 docs 아래 폴더 한 단계에만 있다', () => {
    expect(docs.filter(tooDeep), '00-protocol "문서를 두는 곳" 의 폴더로 옮긴다').toEqual([])
  })

  it(`작업 전에 읽는 문서는 ${LIMIT.toLocaleString('en-US')}자를 넘지 않는다`, () => {
    const over = ['CLAUDE.md', 'README.md', ...docs.filter(readBeforeWork)]
      .filter((p) => !LONG.includes(p))
      .map((p) => ({ p, n: lengthOf(read(p)) }))
      .filter(({ n }) => n > LIMIT)
      .map(({ p, n }) => `${p} ${n}자`)
    expect(over, '끝난 내용은 docs/records/ 로 옮긴다(00-protocol "기록으로 옮기는 법")').toEqual([])
  })

  it('긴 문서 목록에는 아직 기준을 넘는 문서만 있다', () => {
    expect(LONG.filter((p) => !existsSync(join(ROOT, p)) || lengthOf(read(p)) <= LIMIT), '나눈 문서는 LONG 에서 뺀다').toEqual([])
  })

  it('분리한 문서는 원래 문서의 "문서 구성" 표에 빠짐없이 있다', () => {
    const listed = docs.filter(readBeforeWork).flatMap((p) => docParts(p).map((part) => ({ from: p, part })))
    expect(listed.length, '"문서 구성" 표를 못 읽었다 — 이 검사의 식이 틀렸다').toBeGreaterThan(15)
    expect(listed.filter(({ part }) => !docs.includes(part)).map(({ from, part }) => `${from} → ${part}`), '표에 있는데 파일이 없다').toEqual([])
    const split = docs.filter((p) => readBeforeWork(p) && /^> v[\d.]+ .*에서 분리(?:했|한)/m.test(read(p)))
    const missing = split.filter((p) => !listed.some(({ part }) => part === p))
    expect(missing, '원래 문서의 "문서 구성" 표에 한 행을 더한다').toEqual([])
  })
})

describe('문서의 문체 — 작업 전에 읽는 문서는 기술 용어로 쓴다(13-384)', () => {
  const targets = ['CLAUDE.md', 'README.md', ...docs.filter(readBeforeWork)].filter((p) => !WORDS_EXEMPT.includes(p))

  it('판정 — 본문의 말은 잡고 제목 · 코드 · 인용 · 화면 글은 지나간다', () => {
    expect(plainWords('값을 지운다.\n열을 고른다')).toEqual(['1행 지운다 → 삭제', '2행 고른다 → 선택'])
    expect(plainWords('# 지운다\n"지운다" · `지운다` · [지운다]\n```\n지운다\n```')).toEqual([])
    expect(targets.length).toBeGreaterThan(25)
    expect(WORDS_EXEMPT.filter((p) => !docs.includes(p)), '없는 문서').toEqual([])
  })

  it('바꿔 쓸 용어가 정해진 말이 남아 있지 않다', () => {
    const found = targets.flatMap((p) => plainWords(read(p)).map((w) => `${p} ${w}`))
    expect(found, '00-protocol "문서의 문체" 표의 용어로 바꾼다').toEqual([])
  })
})

describe('문서 구성 — 번호가 빠지거나 겹치지 않는다(13-382)', () => {
  const OPEN = 'docs/review/01-structure.md'
  const RECENT = 'docs/review/03-decisions.md'

  it('지적은 1번부터 빠짐없이 한 번씩 있다', () => {
    const all = [OPEN, ...numbered('R')].flatMap((p) => findings(read(p)).map((f) => f.id))
    expect(all.filter((id, i) => all.indexOf(id) !== i), '두 번 적힌 지적').toEqual([])
    const nums = new Set(all.map((id) => parseInt(id, 10)))
    const max = Math.max(...nums)
    expect(max).toBeGreaterThanOrEqual(313)
    const missing = Array.from({ length: max }, (_, i) => i + 1).filter((n) => !nums.has(n))
    expect(missing, '빠진 지적').toEqual(UNUSED_FINDINGS)
    expect(findings(read(OPEN)).map((f) => parseInt(f.id, 10)), '가장 큰 번호는 01-structure 에 남긴다').toContain(max)
  })

  it('기록에는 닫힌 지적만 있고, 번호가 파일 이름의 범위 안이다', () => {
    const bad = numbered('R').flatMap((p) =>
      findings(read(p)).flatMap((f) => [
        ...(/^\*\*상태\*\*: 닫힘/m.test(f.body) ? [] : [`${p} R-${f.id} 상태가 닫힘이 아님`]),
        ...(inRange(p, parseInt(f.id, 10)) ? [] : [`${p} R-${f.id} 범위 밖`]),
      ]),
    )
    expect(bad).toEqual([])
  })

  it('결정은 1번부터 빠짐없이 한 번씩 있다', () => {
    const all = [RECENT, ...numbered('13')].flatMap((p) => decisions(read(p)))
    expect(all.filter((n, i) => all.indexOf(n) !== i), '두 번 적힌 결정').toEqual([])
    const max = Math.max(...all)
    expect(max).toBeGreaterThanOrEqual(384)
    const missing = Array.from({ length: max }, (_, i) => i + 1).filter((n) => !all.includes(n))
    expect(missing, '빠진 결정').toEqual(UNUSED_DECISIONS)
    expect(decisions(read(RECENT)), '가장 큰 번호는 03-decisions 에 남긴다').toContain(max)
    const outside = numbered('13').flatMap((p) => decisions(read(p)).filter((n) => !inRange(p, n)).map((n) => `${p} 13-${n}`))
    expect(outside, '파일 이름의 범위 밖').toEqual([])
  })
})
