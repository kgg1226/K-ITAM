import { describe, expect, it } from 'vitest'
import {
  ISSUE_URL_MAX, cleanScreenPath, issueBody, issueLabels, issueNewUrl, issueNumberOf, issueTitle, isRepo, parseIssueUrl,
} from '../rules'

describe('의견의 순수 규칙(03-flows 24, 03-decisions 13-71)', () => {
  it('화면 경로 — 언어 앞머리 · 질의 문자열 · # 뒤를 떼고, 앱 안 경로가 아니면 버린다', () => {
    expect(cleanScreenPath('/ko/dashboard')).toBe('/dashboard')
    expect(cleanScreenPath('/ko')).toBe('/')
    expect(cleanScreenPath('/ko/people/3f1c?status=LEFT&q=김민수#top')).toBe('/people/3f1c')
    expect(cleanScreenPath('https://evil.example/ko')).toBeNull()
    expect(cleanScreenPath('//evil.example/x')).toBeNull()
    expect(cleanScreenPath('/ko/a b')).toBeNull()
    expect(cleanScreenPath('  ')).toBeNull()
    expect(cleanScreenPath(`/ko/${'a'.repeat(300)}`)!.length).toBe(200)
  })

  it('제목 · 본문 — 정해진 칸 순서, 빈 칸은 뺀다, 직무가 없으면 "직무 없음"', () => {
    expect(issueTitle(23, '월 환산이 ₩0')).toBe('[의견 #23] 월 환산이 ₩0')
    expect(issueBody({ no: 23, screenPath: '/dashboard', happened: '₩0 입니다.', expected: '이번 달 비용이 나와야 합니다.', writerJob: '인사 담당' })).toBe(
      '## 화면\n/dashboard\n\n## 무엇이 일어났는지\n₩0 입니다.\n\n## 어떻게 되어야 하는지\n이번 달 비용이 나와야 합니다.\n\n— 원장 의견 #23 · 적은 사람 직무: 인사 담당',
    )
    expect(issueBody({ no: 1, screenPath: null, happened: 'x', expected: '  ', writerJob: null })).toBe(
      '## 무엇이 일어났는지\nx\n\n— 원장 의견 #1 · 적은 사람 직무: 직무 없음',
    )
  })

  it('라벨 — from-ledger + 종류, 보안은 없음', () => {
    expect(issueLabels('BUG')).toEqual(['from-ledger', 'bug'])
    expect(issueLabels('DEFECT')).toEqual(['from-ledger', 'defect'])
    expect(issueLabels('FEATURE')).toEqual(['from-ledger', 'feature'])
    expect(issueLabels('SECURITY')).toEqual([])
  })

  it('저장소 이름 꼴 — owner/name 만', () => {
    expect(isRepo('kgg1226/assetManager_Renewal')).toBe(true)
    expect(isRepo('a/b.c-d_e')).toBe(true)
    for (const bad of ['', 'owner', 'owner/', '/name', 'o/n/x', 'https://github.com/o/n', 'o/..', 'o w/n', null, undefined]) {
      expect(isRepo(bad), String(bad)).toBe(false)
    }
  })

  it('새 이슈 주소 — 값을 모두 싸서 줄바꿈 · & · # 이 주소를 깨지 않는다', () => {
    const url = issueNewUrl('o/n', { title: '[의견 #2] a&b', body: '## 화면\n/x#y', labels: ['from-ledger', 'bug'] })
    expect(url.startsWith('https://github.com/o/n/issues/new?')).toBe(true)
    const q = new URL(url).searchParams
    expect(q.get('title')).toBe('[의견 #2] a&b')
    expect(q.get('body')).toBe('## 화면\n/x#y')
    expect(q.get('labels')).toBe('from-ledger,bug')
    expect(ISSUE_URL_MAX).toBe(8000)
  })

  it('붙여 넣은 이슈 주소 — 그 저장소의 이슈 번호만, 같은 꼴로 다시 적는다', () => {
    expect(parseIssueUrl('https://github.com/o/n/issues/171', 'o/n')).toEqual({ url: 'https://github.com/o/n/issues/171', number: 171 })
    expect(parseIssueUrl(' https://github.com/O/N/issues/171/#issuecomment-1 ', 'o/n')).toEqual({ url: 'https://github.com/o/n/issues/171', number: 171 })
    for (const bad of [
      'https://github.com/other/n/issues/1', 'https://github.com/o/n/pull/1', 'http://github.com/o/n/issues/1',
      'https://github.com.evil/o/n/issues/1', 'https://github.com/o/n/issues/0', 'https://github.com/o/n/issues/abc', 'javascript:alert(1)',
    ]) expect(parseIssueUrl(bad, 'o/n'), bad).toBeNull()
    expect(issueNumberOf('https://github.com/o/n/issues/171')).toBe(171)
    expect(issueNumberOf(null)).toBeNull()
  })
})
