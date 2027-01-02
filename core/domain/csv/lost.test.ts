// CP949 파일에 저장되지 않은 글자의 판정 — docs/flows/integrity.md 14 "내보낸 파일을 다시 가져올 때" · 14-1, 03-decisions 13-454 · 리뷰 R-422
import { describe, expect, it } from 'vitest'
import { inCp949 } from './cp949'
import { judgeLost, lostText, onlyLostDiffers } from './lost'

describe('inCp949', () => {
  it('CP949 에 있는 글자와 없는 글자', () => {
    for (const c of ['A', '?', '가', '똠', '™', '®', '″', '²', '①', '·', '€']) expect(inCp949(c), c).toBe(true)
    for (const c of ['é', 'ü', 'ễ', '–', '—', '‑', '•', '›', '©', '国', '😀']) expect(inCp949(c), c).toBe(false)
  })
})

describe('onlyLostDiffers', () => {
  it('CP949 에 없는 글자가 ? 로 바뀐 값', () => {
    expect(onlyLostDiffers('Nexa Phone 9 Café', 'Nexa Phone 9 Caf?')).toBe(true)
    expect(onlyLostDiffers('테스트용 휴대폰 – 예비', '테스트용 휴대폰 ? 예비')).toBe(true)
    expect(onlyLostDiffers('Viewline 27‑inch', 'Viewline 27?inch')).toBe(true)
    expect(onlyLostDiffers('José García', 'Jos? Garc?a')).toBe(true)
    expect(onlyLostDiffers('Nguyễn Văn An', 'Nguy?n V?n An')).toBe(true)
    expect(onlyLostDiffers('北京国际 지사', '北京?际 지사')).toBe(true) // 간체 国 만 CP949 에 없다
  })

  it('그림 문자는 ? 하나 또는 둘', () => {
    expect(onlyLostDiffers('회의실 😀 모니터', '회의실 ? 모니터')).toBe(true)
    expect(onlyLostDiffers('회의실 😀 모니터', '회의실 ?? 모니터')).toBe(true)
    expect(onlyLostDiffers('회의실 😀 모니터', '회의실 ??? 모니터')).toBe(false)
    expect(onlyLostDiffers('😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀', '?'.repeat(49))).toBe(false)
  })

  it('비슷한 글자로 대체된 값', () => {
    expect(onlyLostDiffers('Café', 'Cafe')).toBe(true)
    expect(onlyLostDiffers('Zoë Müller', 'Zoe Muller')).toBe(true)
  })

  it('다른 위치도 수정된 값 · 같은 값 · 기존 값 없음', () => {
    expect(onlyLostDiffers('테스트용 휴대폰 – 예비', '영업용 휴대폰 ? 예비')).toBe(false)
    expect(onlyLostDiffers('Café', 'Caf?s')).toBe(false)
    expect(onlyLostDiffers('Café', 'Café')).toBe(false)
    expect(onlyLostDiffers(null, 'Caf?')).toBe(false)
    // CP949 에 없는 글자가 없으면 위치가 달라도 해당하지 않는다
    expect(onlyLostDiffers('Cafe', 'Caf?')).toBe(false)
  })

  it('정규식 특수문자가 있는 이름', () => {
    expect(onlyLostDiffers('A.B (Café) [1]+*', 'A.B (Caf?) [1]+*')).toBe(true)
    expect(onlyLostDiffers('A.B (Café) [1]+*', 'AxB (Caf?) [1]+*')).toBe(false)
    expect(onlyLostDiffers('^$é\\', '^$?\\')).toBe(true)
  })
})

describe('judgeLost', () => {
  it('UTF-8 파일은 판정하지 않는다', () => {
    expect(judgeLost('utf-8', 'Café', 'Caf?')).toBeNull()
    expect(judgeLost('utf-8', null, '영업용 태블릿?')).toBeNull()
  })
  it('CP949 파일 — 유지 · 오류 · 대상 아님', () => {
    expect(judgeLost('cp949', 'Café', 'Caf?')).toBe('keep')
    expect(judgeLost('cp949', null, 'Zo? M?ller')).toBe('error')
    expect(judgeLost('cp949', '테스트용 휴대폰 – 예비', '영업용 휴대폰 ? 예비')).toBe('error')
    // 기존 값에 이미 있는 ? 는 변경이 아니다
    expect(judgeLost('cp949', '무엇? 모니터', '무엇? 모니터')).toBeNull()
    expect(judgeLost('cp949', null, 'Cafe')).toBeNull()
    expect(judgeLost('cp949', 'Cafe', 'Cafe 2')).toBeNull()
    expect(judgeLost('cp949', null, '')).toBeNull()
  })
  it('문구', () => {
    expect(lostText.kept('이름')).toBe('이름: 파일에 저장되지 않은 글자가 있어 기존 값을 유지합니다.')
    expect(lostText.error('이름', 'Zo? M?ller')).toBe('이름: ?로 저장된 글자가 있습니다(받은 값: Zo? M?ller). 엑셀 원본을 "CSV UTF-8(쉼표로 분리)" 형식으로 저장하십시오.')
  })
})
