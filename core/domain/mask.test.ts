import { describe, expect, it } from 'vitest'
import { maskLogin, maskName } from './mask'

describe('이름 가림 — 03-flows 15 "즉시 내보내기" 의 가림 표', () => {
  it('3자 이상은 첫 · 끝 글자만 남긴다', () => {
    expect(maskName('김지원')).toBe('김*원')
    expect(maskName('남궁민수')).toBe('남**수')
    expect(maskName('Alex Kim')).toBe('A******m')
  })
  it('2자는 끝 글자, 1자는 전부를 가린다', () => {
    expect(maskName('이산')).toBe('이*')
    expect(maskName('김')).toBe('*')
  })
  it('빈 값은 빈 값 — 앞뒤 빈칸은 떼고 센다', () => {
    expect(maskName(null)).toBeNull()
    expect(maskName(undefined)).toBeNull()
    expect(maskName('')).toBe('')
    expect(maskName('   ')).toBe('')
    expect(maskName(' 김지원 ')).toBe('김*원')
  })
})

describe('이메일 · 로그인 아이디 가림', () => {
  it('@ 앞 3글자 + *** + @ 뒤', () => {
    expect(maskLogin('jiwon@example.com')).toBe('jiw***@example.com')
  })
  it('앞이 3자 이하면 그대로 + *** — 길이를 드러내지 않는다', () => {
    expect(maskLogin('ab@example.com')).toBe('ab***@example.com')
    expect(maskLogin('abc@example.com')).toBe('abc***@example.com')
    expect(maskLogin('@example.com')).toBe('***@example.com')
  })
  it('@ 가 없으면 앞 3글자 + ***', () => {
    expect(maskLogin('admin01')).toBe('adm***')
    expect(maskLogin('관리자계정')).toBe('관리자***')
  })
  it('빈 값은 빈 값', () => {
    expect(maskLogin(null)).toBeNull()
    expect(maskLogin('')).toBe('')
    expect(maskLogin('  ')).toBe('')
  })
})
