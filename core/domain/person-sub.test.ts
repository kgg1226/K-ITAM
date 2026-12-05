import { describe, expect, it } from 'vitest'
import { personOptionLabel, personSubText, withPersonSub } from './person-sub'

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

  it('목록 필터 줄의 사람 고르기 칸도 같은 줄 — 같은 이름 둘이 서로 다른 줄로 갈린다(03-decisions 13-176 ⑤, 리뷰 R-91 나)', () => {
    const twins = [
      { name: '한지우', orgName: '개발팀', title: '선임' },
      { name: '한지우', orgName: '운영팀', title: null },
    ].map(personOptionLabel)
    expect(twins).toEqual(['한지우 (개발팀 · 선임)', '한지우 (운영팀)'])
    expect(new Set(twins).size).toBe(2)
  })

  it('글자 자리(알림 본문)는 "이름 (조직 · 직책)" — 보조 글이 없거나 비면 이름 그대로(리뷰 R-57)', () => {
    expect(withPersonSub('김지원', { orgName: '개발팀', title: '선임' })).toBe('김지원 (개발팀 · 선임)')
    expect(withPersonSub('김지원', { orgName: '운영팀', title: null })).toBe('김지원 (운영팀)')
    expect(withPersonSub('김지원', { orgName: null, title: ' 수석 ' })).toBe('김지원 (수석)')
    expect(withPersonSub('김지원', { orgName: ' ', title: '' })).toBe('김지원')
    expect(withPersonSub('김지원', null)).toBe('김지원')
    expect(withPersonSub('김지원', undefined)).toBe('김지원')
  })
})
