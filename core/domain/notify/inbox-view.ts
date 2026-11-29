// 알림함의 보이는 모양 — 탭 · 일자별 묶음(screens.md "알림함", 03-decisions ⑩ S-10, step-U U-12h). 순수 함수만 둔다(절대 규칙 5).
import { daysBetween } from '../day'

/** 알림함 탭 — 안 읽음 · 전체 · 처리 완료(03-decisions ⑩ S-10 · 13-28, 03-flows 17) */
export const INBOX_TABS = ['unread', 'all', 'done'] as const
export type InboxTab = (typeof INBOX_TABS)[number]

/**
 * 주소의 탭. **처음 열면 안 읽음**이다(정본 Ex12 — 탭 순서의 첫째). 예전 주소의 `unread=1` 도 안 읽음으로 읽는다 —
 * 필터 버튼(13-5) 시절의 즐겨찾기가 다른 화면을 열지 않게. 모르는 값은 첫 탭.
 */
export function pickInboxTab(tab: unknown): InboxTab {
  return tab === 'all' || tab === 'done' ? tab : 'unread'
}

/** 하루 묶음 하나. `label` 은 오늘 · 어제 · 'YYYY/MM/DD' */
export type DayGroup<T> = { day: string; label: string; items: T[] }

/**
 * 받은 시각(한국 시각 'YYYY-MM-DD HH:mm')으로 날마다 묶는다. 들어온 순서(최신이 위)를 그대로 지킨다 — 묶음도 처음 나온 날 순서.
 * `today` 는 한국 날짜 'YYYY-MM-DD'(`kstToday()`) — 서버 시간대와 무관하게 한국 날로 오늘 · 어제를 가른다.
 */
export function groupByDay<T extends { receivedAt: string }>(items: readonly T[], today: string): DayGroup<T>[] {
  const groups: DayGroup<T>[] = []
  for (const item of items) {
    const day = item.receivedAt.slice(0, 10)
    let g = groups.find((x) => x.day === day)
    if (!g) {
      const gap = daysBetween(day, today)
      const label = gap === 0 ? '오늘' : gap === 1 ? '어제' : day.replaceAll('-', '/')
      g = { day, label, items: [] }
      groups.push(g)
    }
    g.items.push(item)
  }
  return groups
}

/** 줄의 본문 첫 줄 — 목록에는 한 줄만, 펼치면 전체 */
export function firstLine(body: string): string {
  return body.split('\n').find((l) => l.trim() !== '')?.trim() ?? ''
}
