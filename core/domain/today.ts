/**
 * 대시보드 "오늘 할 일" 구역 나누기(03-decisions 13-376 · 리뷰 R-308). 항목은 각 모듈이 등록하고(`Slot.today`), core 는
 * **구역 이름 셋**(조치 필요 · 확인 필요 · 외부 연동 오류)만 안다 — 항목 이름 목록이나 항목별 분기를 두지 않는다(조사 `today-tasks-survey.md` 8절 ③).
 * 화면 글은 부르는 쪽이 준다(core/domain 은 말을 모른다).
 */

/** 구역 셋. `error` 는 항목이 아니라 카드 맨 아래 한 줄로 합친다(13-376 ⑤) */
export const TODAY_ZONES = ['action', 'check', 'error'] as const
export type TodayZone = (typeof TODAY_ZONES)[number]

/** 한 구역에 보이는 항목 수 — 넘으면 일곱째 자리 "+n"(13-376 ⑥, 카드 폭 1280px 기준) */
export const TODAY_ZONE_MAX = 6

/** 항목 하나 — 모듈이 돌려주는 값. 외부 연동 오류 구역은 `label` 에 짧은 이름(예: "PC 보안")만 쓴다 */
export type TodayItem = {
  label: string
  count: number
  /** 숫자 아래 한 줄 — 비울 수 없다(S-16) */
  sub: string
  href: string
  /** 원 바탕 의미색 — 분실 자산 · 초기화 필요만(design-system "의미색") */
  tone?: 'danger' | 'warn' | null
  /** 숫자만 주황 — 기한 지남(13-249 ⑥). 구역 안에서 먼저 놓인다(13-376 ⑥) */
  numWarn?: boolean
  /** 세는 기준(화면 글이 아니라 title) */
  title?: string
  /**
   * 0건이어도 보인다 — 판정 대기 · 초기화 필요 · 30일 안에 만료 · 실사 미확인 넷의 지금 동작(S-16). 0건 판정은 `todayZones` 한 곳에서 한다 —
   * 결정 보드 2번 답이 오면 여기만 바꾼다(R-308 완료 조건)
   */
  keepZero?: boolean
}

/** 등록 하나를 불러온 결과 — 실패하면 그 자리에 "불러오지 못했습니다." 한 칸(하나가 실패해도 나머지는 보인다) */
export type TodayLoaded = { zone: TodayZone; order: number; ok: true; items: readonly TodayItem[] } | { zone: TodayZone; order: number; ok: false }

/** 구역 안 칸 하나 — 항목이거나 불러오지 못한 칸 */
export type TodayCell = { kind: 'item'; item: TodayItem } | { kind: 'fail' }

export type TodayZoneView = { zone: Exclude<TodayZone, 'error'>; cells: TodayCell[] }
export type TodayView = {
  zones: TodayZoneView[]
  /** 외부 연동 오류 이름(등록 순서). 없으면 빈 목록 — 줄을 그리지 않는다. 불러오지 못한 등록은 세지 않는다 */
  errors: string[]
}

/** 보일 항목인가 — 0건은 `keepZero` 만(지금 동작) */
export const shownItem = (i: TodayItem): boolean => i.count > 0 || i.keepZero === true

/** 기한 지남(주황 숫자)인가 — 0건은 아니다 */
const late = (i: TodayItem): boolean => i.numWarn === true && i.count > 0

/**
 * 불러온 등록을 구역으로 나눈다. 구역 안 순서는 기한 지남 먼저, 그다음 등록 순서(`order`, 같으면 등록한 차례).
 * 보일 칸이 없는 구역은 빼고(13-376 ①), 외부 연동 오류는 이름만 모은다.
 */
export function todayZones(loaded: readonly TodayLoaded[]): TodayView {
  const sorted = loaded.map((l, i) => ({ l, i })).sort((a, b) => a.l.order - b.l.order || a.i - b.i).map((x) => x.l)
  const zones: TodayZoneView[] = []
  for (const zone of ['action', 'check'] as const) {
    const cells: TodayCell[] = []
    for (const l of sorted) {
      if (l.zone !== zone) continue
      if (!l.ok) cells.push({ kind: 'fail' })
      else for (const item of l.items) if (shownItem(item)) cells.push({ kind: 'item', item })
    }
    // 안정 정렬 — 기한 지남이 앞, 나머지는 등록 순서 그대로(불러오지 못한 칸은 기한 지남이 아니다)
    const first = cells.filter((c) => c.kind === 'item' && late(c.item))
    const rest = cells.filter((c) => !(c.kind === 'item' && late(c.item)))
    if (cells.length > 0) zones.push({ zone, cells: [...first, ...rest] })
  }
  const errors = sorted.flatMap((l) => (l.zone === 'error' && l.ok ? l.items.map((i) => i.label) : []))
  return { zones, errors }
}

/** 접힌 구역에 보일 칸과 "+n" 의 n — 6개까지는 모두, 넘으면 앞 6개와 나머지 수(13-376 ⑥) */
export function zoneFold<T>(cells: readonly T[]): { head: T[]; more: number } {
  if (cells.length <= TODAY_ZONE_MAX) return { head: [...cells], more: 0 }
  return { head: cells.slice(0, TODAY_ZONE_MAX), more: cells.length - TODAY_ZONE_MAX }
}

/**
 * 부가 설명의 사유 — " · " 로 잇고 둘을 넘으면 앞 둘 뒤 "외 n"(13-376 ④). 비면 null(부르는 쪽이 기본 설명을 쓴다).
 * 외부 연동 오류 줄의 이름도 같은 규칙이다
 */
export function reasonsSub(labels: readonly string[], more: (n: number) => string): string | null {
  if (labels.length === 0) return null
  return labels.length > 2 ? `${labels.slice(0, 2).join(' · ')} ${more(labels.length - 2)}` : labels.join(' · ')
}
