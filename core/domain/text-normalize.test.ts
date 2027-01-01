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
