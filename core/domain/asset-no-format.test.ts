import { describe, expect, it } from 'vitest'
import { DEFAULT_ASSET_NO_FORMAT, checkAssetNoFormat, fillAssetNo, startsWithClass } from './asset-no-format'

describe('자산번호 양식 검사(02-data-model assetNoFormat, 05-questions U6-3)', () => {
  it('기본 양식과 자리를 줄인 양식은 맞다', () => {
    expect(checkAssetNoFormat('{분류}-{YYYY}-{seq:4}')).toBeNull()
    expect(checkAssetNoFormat('IT-{seq:6}')).toBeNull()
    expect(checkAssetNoFormat('{seq:1}')).toBeNull()
  })

  it('{seq:N} 이 없으면 막는다 — 두 번째 등록부터 번호가 겹친다', () => {
    expect(checkAssetNoFormat('{분류}-{YYYY}')).toMatch(/하나 넣으십시오/)
  })

  it('{seq:N} 이 둘이면 막는다', () => {
    expect(checkAssetNoFormat('{seq:2}-{seq:3}')).toMatch(/하나만/)
  })

  it('모르는 자리 · 깨진 괄호 · 자릿수 0 · 10 은 막는다', () => {
    expect(checkAssetNoFormat('{부서}-{seq:4}')).toMatch(/쓸 수 있는 자리/)
    expect(checkAssetNoFormat('{분류-{seq:4}')).toMatch(/쓸 수 있는 자리/)
    expect(checkAssetNoFormat('A-{seq:0}')).toMatch(/하나 넣으십시오/)
    expect(checkAssetNoFormat('A-{seq:10}')).not.toBeNull()
  })

  it('띄어쓰기 · 빗금 · 한글 글자는 자리 밖에 쓰지 못한다', () => {
    expect(checkAssetNoFormat('IT {seq:4}')).toMatch(/영문/)
    expect(checkAssetNoFormat('IT/{seq:4}')).toMatch(/영문/)
    expect(checkAssetNoFormat('자산-{seq:4}')).toMatch(/영문/)
  })

  it('비었거나 40자를 넘으면 막는다', () => {
    expect(checkAssetNoFormat('  ')).toMatch(/입력/)
    expect(checkAssetNoFormat(`${'A'.repeat(40)}{seq:4}`)).toMatch(/40자/)
  })
})

describe('자산번호 채우기 — 미리보기와 발급이 같은 함수', () => {
  it('분류 · 연도 · 일련번호를 채운다', () => {
    expect(fillAssetNo('{분류}-{YYYY}-{seq:4}', 'NB', 42, 2026)).toBe('NB-2026-0042')
    expect(fillAssetNo('{분류}-{seq:3}', null, 1, 2026)).toBe('GEN-001')
    expect(fillAssetNo('{YYYY}{분류}{YYYY}-{seq:2}', 'M', 7, 2026)).toBe('2026M2026-07')
  })
})

describe('분류 없이 등록할 때 — 양식이 분류 코드로 시작하는지(13-396 ③ · 리뷰 R-344)', () => {
  it('기본 양식은 {분류} 로 시작하고, 앞에 글자가 있거나 자리가 없는 양식은 아니다', () => {
    expect(startsWithClass(DEFAULT_ASSET_NO_FORMAT)).toBe(true)
    expect(startsWithClass('  {분류}-{seq:4}')).toBe(true)
    expect(startsWithClass('IT-{분류}-{seq:6}')).toBe(false)
    expect(startsWithClass('{YYYY}-{seq:5}')).toBe(false)
  })
})
