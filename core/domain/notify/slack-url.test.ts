import { describe, expect, it } from 'vitest'
import { SLACK_HOOK_PREFIX, parseSlackUrl, pickSlackUrl, slackUrlTail } from './slack-url'

// 예시 주소는 지어낸 값이다 — 실제 Slack 으로 보내지 않는다
const OK = 'https://hooks.slack.com/services/T0000EXAMPLE/B0000EXAMPLE/abcdEXAMPLE1234'

describe('Slack 주소(03-decisions 13-147, 리뷰 R-62)', () => {
  it('받는 꼴 — hooks.slack.com/services/ 로 시작하고 그 뒤가 영문 · 숫자 · / _ - 만', () => {
    expect(SLACK_HOOK_PREFIX).toBe('https://hooks.slack.com/services/')
    expect(parseSlackUrl(OK)).toBe(OK)
    // 앞뒤 공백은 뗀다
    expect(parseSlackUrl(`  ${OK}\n`)).toBe(OK)
    // 빈 값은 지우기
    expect(parseSlackUrl('')).toBeNull()
    expect(parseSlackUrl('   ')).toBeNull()
  })

  it('받지 않는 꼴 — 다른 호스트 · http · 앞부분만 · 이상한 글자 · 질의 · 사용자 정보', () => {
    for (const bad of [
      'https://hooks.example.com/services/T0/B0/x',
      'https://evil.example/https://hooks.slack.com/services/T0/B0/x',
      'http://hooks.slack.com/services/T0/B0/x',
      'https://hooks.slack.com/services/',
      'https://hooks.slack.com/workflows/T0/B0/x',
      'https://hooks.slack.com/services/T0/B0/x?redirect=https://evil.example',
      'https://hooks.slack.com/services/T0/B0/x#frag',
      'https://hooks.slack.com/services/T0/B0/a b',
      'https://hooks.slack.com/services/T0/B0/<x>',
      'https://hooks.slack.com.evil.example/services/T0/B0/x',
      'https://user@hooks.slack.com/services/T0/B0/x',
      'HTTPS://HOOKS.SLACK.COM/services/T0/B0/x',
      'javascript:alert(1)',
    ]) {
      expect(parseSlackUrl(bad), bad).toBe('INVALID')
    }
  })

  it('어느 주소를 쓰나 — 서버 설정이 먼저, 없으면 화면에서 넣은 주소, 둘 다 없으면 없음', () => {
    expect(pickSlackUrl('https://hooks.slack.com/services/ENV/x', OK)).toEqual({ url: 'https://hooks.slack.com/services/ENV/x', source: 'ENV' })
    expect(pickSlackUrl(undefined, OK)).toEqual({ url: OK, source: 'SETTING' })
    expect(pickSlackUrl('  ', OK)).toEqual({ url: OK, source: 'SETTING' })
    expect(pickSlackUrl(null, null)).toEqual({ url: null, source: 'NONE' })
    expect(pickSlackUrl('', '')).toEqual({ url: null, source: 'NONE' })
  })

  it('화면에는 끝 네 자리만', () => {
    expect(slackUrlTail(OK)).toBe('1234')
    expect(slackUrlTail(null)).toBeNull()
  })
})
