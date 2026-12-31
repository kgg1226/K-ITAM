import { describe, expect, it } from 'vitest'
import { zMoney, zPriceCurrency } from './zod'

const first = (r: { success: boolean; error?: { issues: { message: string }[] } }) => (r.success ? null : r.error!.issues[0]!.message)

/** 금액 칸이 틀린 까닭마다 문장 하나(03-decisions 13-176 ④, 리뷰 R-90 마) — 까닭을 가르는 것은 core/domain/money-input */
describe('zMoney', () => {
  it('맞는 금액은 그대로 받는다', () => {
    for (const ok of ['0', '12.5', '999999999999.99']) expect(zMoney.safeParse(ok)).toEqual({ success: true, data: ok })
  })

  it.each([
    ['-5', '금액은 0 이상으로 입력하십시오.'],
    ['1234567890123', '금액은 999,999,999,999 까지 입력할 수 있습니다.'],
    ['1.005', '소수점은 두 자리까지입니다.'],
    ['1,000', '금액은 숫자로 입력하십시오.'],
  ])('%s → "%s" 한 문장', (text, message) => {
    const r = zMoney.safeParse(text)
    expect(first(r)).toBe(message)
    expect(r.error!.issues).toHaveLength(1)
  })
})

/** 단가 칸의 통화 — KRW 와 고시 통화만(03-decisions 13-176 ③, 리뷰 R-90 라) */
describe('zPriceCurrency', () => {
  it('KRW · USD · JPY · EUR · CNH · GBP 는 받고, 그 밖은 고를 수 있는 목록을 말한다', () => {
    for (const ok of ['KRW', 'USD', 'JPY', 'EUR', 'CNH', 'GBP']) expect(zPriceCurrency.safeParse(ok).success).toBe(true)
    for (const bad of ['ABC', 'CNY', 'usd', '']) {
      expect(first(zPriceCurrency.safeParse(bad))).toBe('통화는 KRW · USD · JPY · EUR · CNH · GBP 가운데 하나로 선택하십시오.')
    }
  })
})
