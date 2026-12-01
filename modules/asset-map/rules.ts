// 대시보드 "최근 변경" 을 섞고 묶는 규칙(screens.md "대시보드", 05-questions U7-7, 단계 U-7b). 순수 함수만 둔다.

/** 섞기 전의 한 건 — 자산 이력(lifecycle)이나 소프트웨어 할당 · 해제(account) */
export type RecentEvent = {
  id: string
  at: Date
  kind: 'ASSIGN' | 'RETURN' | 'LOST_REPORT' | 'SEAT_ASSIGN' | 'SEAT_RELEASE'
  /** 자산 id 또는 소프트웨어 id */
  targetId: string | null
  target: string
  /** 사용자 이름 — 가진 모듈이 공개 범위로 거른 값. 숨김이면 undefined, 없으면 null */
  user?: string | null
  /** 사용자 id — 이름과 같은 판정으로 온다(이름이 보일 때만). 같은 이름 판정에만 쓴다(리뷰 R-57) */
  userId?: string | null
  actorId: string | null
}

/** 묶은 뒤의 한 줄. `count` 가 2 이상이면 "· N명" 이다 */
export type RecentLine = RecentEvent & { count: number }

/** 같은 수행자가 같은 소프트웨어를 이 시간 안에 여러 명에게 할당했으면 한 줄로(screens.md) */
export const GROUP_WINDOW_MS = 60_000

/**
 * 최근 순으로 섞고, 같은 수행자 · 같은 소프트웨어 · 1분 안의 할당은 한 줄로 묶어 앞의 `limit` 줄을 낸다.
 * 묶음의 시각은 그 가운데 가장 최근 것이다. 수행자를 모르는 할당(시스템)은 묶지 않는다.
 */
export function mergeRecent(events: readonly RecentEvent[], limit: number): RecentLine[] {
  const sorted = [...events].sort((a, b) => b.at.getTime() - a.at.getTime() || a.id.localeCompare(b.id))
  const out: RecentLine[] = []
  for (const e of sorted) {
    if (e.kind === 'SEAT_ASSIGN' && e.actorId && e.targetId) {
      const g = out.find((l) =>
        l.kind === 'SEAT_ASSIGN' && l.actorId === e.actorId && l.targetId === e.targetId &&
        l.at.getTime() - e.at.getTime() <= GROUP_WINDOW_MS)
      if (g) {
        g.count += 1
        continue
      }
    }
    out.push({ ...e, count: 1 })
  }
  return out.slice(0, limit)
}
