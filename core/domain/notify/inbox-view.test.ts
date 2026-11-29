import { describe, expect, it } from 'vitest'
import { firstLine, groupByDay, pickInboxTab } from './inbox-view'

describe('알림함의 탭 · 일자별 묶음(step-U U-12h, 03-decisions ⑩ S-10)', () => {
  it('처음 열면 안 읽음 — 예전 주소 unread=1 · 모르는 값도 안 읽음, all 은 전체 · done 은 처리 완료', () => {
    expect(pickInboxTab(undefined)).toBe('unread')
    expect(pickInboxTab('unread')).toBe('unread')
    expect(pickInboxTab('closed')).toBe('unread')
    expect(pickInboxTab(['all'])).toBe('unread')
    expect(pickInboxTab('all')).toBe('all')
    expect(pickInboxTab('done')).toBe('done')
  })

  it('한국 날짜로 오늘 · 어제 · 그 전은 YYYY/MM/DD, 들어온 순서(최신이 위)를 지킨다', () => {
    const items = [
      { id: 'a', receivedAt: '2026-11-29 09:30' },
      { id: 'b', receivedAt: '2026-11-29 08:00' },
      { id: 'c', receivedAt: '2026-11-28 17:40' },
      { id: 'd', receivedAt: '2026-11-20 10:05' },
    ]
    const g = groupByDay(items, '2026-11-29')
    expect(g.map((x) => [x.label, x.items.map((i) => i.id)])).toEqual([
      ['오늘', ['a', 'b']],
      ['어제', ['c']],
      ['2026/11/20', ['d']],
    ])
    // 해를 넘겨도 어제다
    expect(groupByDay([{ receivedAt: '2026-12-31 23:59' }], '2027-01-01')[0]!.label).toBe('어제')
    expect(groupByDay([], '2026-11-29')).toEqual([])
  })

  it('본문 첫 줄 — 빈 줄은 건너뛴다', () => {
    expect(firstLine('\n  신고자 이서연\n조사를 시작해 주십시오.')).toBe('신고자 이서연')
    expect(firstLine('')).toBe('')
  })
})
