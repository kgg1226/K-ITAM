import { describe, expect, it } from 'vitest'
import { normalizeSearch, searchSettings } from './settings-search'

const items = [
  { label: 'Slack 연결', path: '관리자 설정 › 알림 · Slack', description: '연결 상태와 테스트 발송', keywords: ['webhook'] },
  { label: 'Slack 발송', path: '관리자 설정 › 알림 · Slack', description: '알림 종류별 Slack 발송 켜기 · 끄기', keywords: [] },
  { label: '받을 알림', path: '일반 설정', description: '본인이 받는 알림을 켜고 끕니다', keywords: ['slack'] },
  { label: '허용 IP', path: '관리자 설정 › 접속 보안', description: '접속을 허용할 IP 목록', keywords: ['ip 제한'] },
  { label: '화면 테마', path: '일반 설정', description: '라이트 · 다크', keywords: ['theme'] },
]

describe('설정 검색(screens.md "설정 검색", 단계 U-6)', () => {
  it('"슬랙" 과 "Slack" 이 같은 결과를 낸다 — 완료 조건', () => {
    const ko = searchSettings(items, '슬랙').map((i) => i.label)
    expect(ko).toEqual(['Slack 연결', 'Slack 발송', '받을 알림'])
    expect(searchSettings(items, 'Slack').map((i) => i.label)).toEqual(ko)
    expect(searchSettings(items, 'slack').map((i) => i.label)).toEqual(ko)
    expect(searchSettings(items, ' S L A C K ').map((i) => i.label)).toEqual(ko)
  })

  it('한글 표기 "아이피" 도 IP 로 찾는다 · 띄어쓰기를 가리지 않는다', () => {
    expect(searchSettings(items, '아이피').map((i) => i.label)).toEqual(['허용 IP'])
    expect(searchSettings(items, '접속보안').map((i) => i.label)).toEqual(['허용 IP'])
  })

  it('빈 검색어는 아무것도 내지 않고, 없는 말은 빈 결과다', () => {
    expect(searchSettings(items, '   ')).toEqual([])
    expect(searchSettings(items, '세션')).toEqual([])
  })

  it('목록 밖의 것은 찾지 않는다 — 받은 목록(권한으로 거른 것) 안에서만 고른다', () => {
    expect(searchSettings(items.filter((i) => !i.path.includes('접속 보안')), 'ip')).toEqual([])
  })

  it('맞추기 전에 대소문자 · 띄어쓰기 · 한글 표기를 고른다', () => {
    expect(normalizeSearch('Slack 연결')).toBe('slack연결')
    expect(normalizeSearch('슬랙 웹훅')).toBe('slackwebhook')
  })
})
