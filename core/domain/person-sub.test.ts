import { describe, expect, it } from 'vitest'
import { personOptionLabel, personSubText } from './person-sub'

describe('사람 이름 옆 보조 글 "조직 · 직책"(03-decisions 13-99 · 리뷰 R-54)', () => {
  it('비면 있는 것만, 둘 다 없으면 빈 글자 — 앞뒤 공백은 뺀다', () => {
    expect(personSubText({ orgName: '개발팀', title: '선임' })).toBe('개발팀 · 선임')
    expect(personSubText({ orgName: '개발팀', title: null })).toBe('개발팀')
    expect(personSubText({ orgName: null, title: ' 선임 ' })).toBe('선임')
    expect(personSubText({ orgName: ' ', title: '' })).toBe('')
    expect(personSubText({})).toBe('')
  })

  it('고르기 칸의 줄은 "이름 (조직 · 직책)", 보조 글이 없으면 이름만', () => {
    expect(personOptionLabel({ name: '김지원', orgName: '개발팀', title: '선임' })).toBe('김지원 (개발팀 · 선임)')
    expect(personOptionLabel({ name: '김지원', orgName: null, title: null })).toBe('김지원')
  })
})
