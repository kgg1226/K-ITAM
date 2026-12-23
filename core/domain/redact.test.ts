import { describe, expect, it } from 'vitest'
import { REDACT_MARK, redactMatcher, redactText, redactWith } from './redact'

// 예시 이름 · 이메일 · 번호는 모두 지어낸 것이다.
const words = {
  names: ['김민수', '김민', '이서연', 'Jane Doe', '가'],
  assetNos: ['NB-2026-0001', 'MO-2025-0042'],
  serials: ['SN-1.2(3)', 'c02xk1abcd'],
}

describe('이슈 본문 거름(03-decisions 13-111)', () => {
  it('이메일은 꼴로 바꾼다 — 원장에 없어도', () => {
    expect(redactText('연락은 someone.x+tag@example.com 으로', words)).toEqual({ text: `연락은 ${REDACT_MARK.email} 으로`, count: 1 })
  })

  it('이름 · 자산번호 · 시리얼은 원장의 값과 맞대어 바꾼다 — 한글 이름은 붙은 조사째로 찾는다', () => {
    // 지어낸 이름이지만 "두세 글자 + 님" 이 이어진 글은 사람 이름 검사(13-297)가 막아 둘로 나눠 적는다
    const r = redactText('김민수' + '님이 NB-2026-0001 을 돌려줬고 시리얼은 C02XK1ABCD 입니다. 이서연에게 갔습니다.', words)
    expect(r.text).toBe(`${REDACT_MARK.name}님이 ${REDACT_MARK.assetNo} 을 돌려줬고 시리얼은 ${REDACT_MARK.serial} 입니다. ${REDACT_MARK.name}에게 갔습니다.`)
    expect(r.count).toBe(4)
  })

  it('긴 값이 먼저다 — "김민수" 를 "[이름]수" 로 반만 지우지 않는다', () => {
    expect(redactText('김민수 · 김민', words).text).toBe(`${REDACT_MARK.name} · ${REDACT_MARK.name}`)
  })

  it('정규식 특수 글자가 든 값도 글자 그대로 찾고, 영문은 대소문자를 가리지 않는다', () => {
    expect(redactText('sn-1.2(3) 와 JANE DOE', words)).toEqual({ text: `${REDACT_MARK.serial} 와 ${REDACT_MARK.name}`, count: 2 })
    // "." 이 아무 글자로 읽히면 SN-1x2(3) 도 지워진다
    expect(redactText('SN-1x2(3)', words).count).toBe(0)
  })

  it('한 글자 값은 맞대지 않는다 — 보통 글자를 다 지우지 않게(2글자 이상)', () => {
    expect(redactText('가나다', words)).toEqual({ text: '가나다', count: 0 })
  })

  it('이메일 안의 이름을 먼저 지우지 않는다 — 이메일이 통째로 가려진다', () => {
    expect(redactText('jane.doe@example.com', { names: ['jane'], assetNos: [], serials: [] }).text).toBe(REDACT_MARK.email)
  })

  it('목록이 비어도 이메일은 거른다 · 같은 값이 두 갈래에 있으면 자산번호가 먼저', () => {
    expect(redactText('a@b.co', { names: [], assetNos: [], serials: [] }).count).toBe(1)
    expect(redactText('AB-1', { names: ['AB-1'], assetNos: ['ab-1'], serials: [] }).text).toBe(REDACT_MARK.assetNo)
  })

  it('한 번 만든 식으로 여러 글을 거른다 — 가린 값은 돌려주지 않는다', () => {
    const m = redactMatcher(words)
    const a = redactWith('이서연', m)
    const b = redactWith('MO-2025-0042', m)
    expect([a, b]).toEqual([{ text: REDACT_MARK.name, count: 1 }, { text: REDACT_MARK.assetNo, count: 1 }])
    expect(Object.keys(a).sort()).toEqual(['count', 'text'])
  })
})
