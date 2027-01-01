// 입력 글자의 정규화(03-decisions 13-436 · 리뷰 R-395)
import { describe, expect, it } from 'vitest'
import { FILE_NAME_MAX, cleanFileName, normalizeJson, normalizeText } from './text-normalize'

const NFD = '한글'.normalize('NFD')

describe('normalizeText', () => {
  it('분리형 한글을 결합형으로 바꾼다', () => {
    expect(NFD).not.toBe('한글')
    expect(normalizeText(NFD)).toBe('한글')
    expect(normalizeText('Cafe\u0301')).toBe('Café')
  })

  it('폭 없는 공백 · BOM 은 삭제하고 줄바꿈 없는 공백은 일반 공백으로', () => {
    expect(normalizeText('SN-001\u200B')).toBe('SN-001')
    expect(normalizeText('\uFEFF자산')).toBe('자산')
    expect(normalizeText('홍\u00A0길동')).toBe('홍 길동')
  })

  it.each([
    ['방향 표시 U+200E', '\u200E'],
    ['방향 표시 U+200F', '\u200F'],
    ['방향 표시 U+202A', '\u202A'],
    ['방향 표시 U+202B', '\u202B'],
    ['방향 표시 U+202C', '\u202C'],
    ['방향 표시 U+202D', '\u202D'],
    ['방향 표시 U+202E', '\u202E'],
    ['방향 표시 U+2066', '\u2066'],
    ['방향 표시 U+2067', '\u2067'],
    ['방향 표시 U+2068', '\u2068'],
    ['방향 표시 U+2069', '\u2069'],
    ['소프트 하이픈 U+00AD', '\u00AD'],
    ['단어 결합 U+2060', '\u2060'],
  ])('%s 는 삭제한다(13-441 · 리뷰 R-403)', (_name, ch) => {
    expect(normalizeText(`개발${ch}팀`)).toBe('개발팀')
    expect(normalizeText(`${ch}AB:CD${ch}`)).toBe('AB:CD')
  })

  it.each([
    ['좁은 공백 U+202F', '\u202F'],
    ['전각 공백 U+3000', '\u3000'],
    ['얇은 공백 U+2009', '\u2009'],
    ['En 공백 U+2002', '\u2002'],
    ['탭', '\t'],
  ])('%s 는 일반 공백으로 바꾼다(13-441 · 리뷰 R-403)', (_name, ch) => {
    expect(normalizeText(`개발${ch}팀`)).toBe('개발 팀')
  })

  it('줄바꿈이 없는 값의 탭 · 연속 공백은 공백 하나로(13-441 · 리뷰 R-403)', () => {
    expect(normalizeText('개발  팀')).toBe('개발 팀')
    expect(normalizeText('개발\t\t팀')).toBe('개발 팀')
    expect(normalizeText('개발 \t \u3000팀')).toBe('개발 팀')
    expect(normalizeText('SN   0001')).toBe('SN 0001')
  })

  it('줄바꿈이 있는 값(메모)은 탭과 연속 공백을 그대로 둔다', () => {
    expect(normalizeText('첫 줄\n  들여쓰기\t값')).toBe('첫 줄\n  들여쓰기\t값')
    expect(normalizeText('a  b\r\nc')).toBe('a  b\r\nc')
  })

  it('폭 없는 결합 문자(U+200C · U+200D)는 그대로 둔다', () => {
    expect(normalizeText('a\u200Cb')).toBe('a\u200Cb')
    expect(normalizeText('a\u200Db')).toBe('a\u200Db')
  })

  it('이모지 결합 문자(U+200D)와 줄바꿈은 그대로 둔다', () => {
    const family = '👩\u200D👩\u200D👧'
    expect(normalizeText(family)).toBe(family)
    expect(normalizeText('첫 줄\n둘째 줄\r\n셋째')).toBe('첫 줄\n둘째 줄\r\n셋째')
  })

  it('호환 정규화(NFKC)는 하지 않는다 — 전각 문자 · 원문자는 그대로', () => {
    expect(normalizeText('ＡＢＣ①')).toBe('ＡＢＣ①')
  })
})

describe('normalizeJson', () => {
  it('객체 · 배열 안의 모든 문자열과 키를 정규화한다', () => {
    expect(normalizeJson({ name: NFD, tags: [`a\u200B`, 1, null], extra: { [NFD]: 'x\u00A0y' } }))
      .toEqual({ name: '한글', tags: ['a', 1, null], extra: { 한글: 'x y' } })
  })

  it('바뀐 글자가 없으면 같은 값을 돌려준다', () => {
    const v = { name: '자산', n: 3, list: ['a', { ok: true }] }
    expect(normalizeJson(v)).toBe(v)
  })
})

describe('cleanFileName', () => {
  it('경로 · 제어 문자를 삭제하고 정규화한다', () => {
    expect(cleanFileName(`C:\\docs\\${NFD}\u0007.pdf`)).toBe('한글.pdf')
    expect(cleanFileName('../../x\u200B.png')).toBe('x.png')
    expect(cleanFileName('/')).toBe('file')
    expect(cleanFileName('/', 'notice')).toBe('notice')
  })

  it('200자를 넘으면 확장자를 유지하고 이름을 자른다 — 201자 · 255자', () => {
    for (const len of [201, 255]) {
      const name = `${'가'.repeat(len - 4)}.pdf`
      expect(name).toHaveLength(len)
      const out = cleanFileName(name)
      expect(out).toHaveLength(FILE_NAME_MAX)
      expect(out.endsWith('.pdf')).toBe(true)
    }
  })

  it('분리형 이름은 결합형으로 바꾼 뒤 길이를 센다 — 한글 150자는 자르지 않는다', () => {
    const name = `${'한'.repeat(150)}.docx`.normalize('NFD')
    expect(name.length).toBeGreaterThan(FILE_NAME_MAX)
    expect(cleanFileName(name)).toBe(`${'한'.repeat(150)}.docx`)
  })

  it('자른 끝이 이모지의 앞 절반이면 함께 뺀다', () => {
    const out = cleanFileName(`${'a'.repeat(195)}😀😀.png`)
    expect(out).toBe(`${'a'.repeat(195)}.png`)
  })
})
