import { describe, expect, it } from 'vitest'
import { PI_SCOPE_MAX, piActionOf, piReasonProblem, piScope } from './pi-access'

describe('개인정보 접속기록 — 사유 판정(03-flows 36)', () => {
  it('사유가 없거나 모르는 값이면 missing', () => {
    expect(piReasonProblem(null)).toBe('missing')
    expect(piReasonProblem({ reason: '' })).toBe('missing')
    expect(piReasonProblem({ reason: 'NOPE' })).toBe('missing')
  })
  it('기타는 메모가 있어야 한다 — 공백만이면 안 된다', () => {
    expect(piReasonProblem({ reason: 'OTHER' })).toBe('memo')
    expect(piReasonProblem({ reason: 'OTHER', memo: '   ' })).toBe('memo')
    expect(piReasonProblem({ reason: 'OTHER', memo: '감사 요청' })).toBeNull()
  })
  it('기타가 아니면 메모 없이 된다', () => {
    for (const r of ['AUDIT', 'HR', 'ASSET_AUDIT']) expect(piReasonProblem({ reason: r })).toBeNull()
  })
  it('메모는 500자까지', () => {
    expect(piReasonProblem({ reason: 'HR', memo: 'x'.repeat(501) })).toBe('long')
    expect(piReasonProblem({ reason: 'HR', memo: 'x'.repeat(500) })).toBeNull()
  })
})

describe('범위 글 · 행위', () => {
  it('칸보다 길면 잘라 끝에 … 를 붙인다', () => {
    const s = piScope('가'.repeat(PI_SCOPE_MAX + 10))
    expect(s.length).toBe(PI_SCOPE_MAX)
    expect(s.endsWith('…')).toBe(true)
    expect(piScope(' 재직 ')).toBe('재직')
  })
  it('내보내기만 내보내기, 나머지는 열람', () => {
    expect(piActionOf('EXPORT')).toBe('EXPORT')
    expect(piActionOf('PEOPLE_LIST')).toBe('VIEW')
    expect(piActionOf('PERSON_DETAIL')).toBe('VIEW')
  })
})
