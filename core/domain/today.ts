/**
 * 대시보드 "오늘 할 일" 구역 나누기(03-decisions 13-376 · 리뷰 R-308). 항목은 각 모듈이 등록하고(`Slot.today`), core 는
 * **구역 이름 셋**(조치 필요 · 확인 필요 · 외부 연동 오류)만 안다 — 항목 이름 목록이나 항목별 분기를 두지 않는다(조사 `today-tasks-survey.md` 8절 ③).
 * 화면 글은 부르는 쪽이 준다(core/domain 은 말을 모른다).
 */

/** 구역 셋. `error` 는 항목이 아니라 카드 맨 아래 한 줄로 합친다(13-376 ⑤) */
export const TODAY_ZONES = ['action', 'check', 'error'] as const
export type TodayZone = (typeof TODAY_ZONES)[number]

/** 한 구역에 먼저 보이는 항목 수의 상한 — 넘으면 일곱째 자리 "+n"(13-376 ⑥, 카드 폭 1280px 기준) */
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
  /** 숫자만 주황 — 기한 지남(13-249 ⑥). 건수가 있으면 구역 안에서 맨 앞에 놓인다(13-376 ⑥) */
  numWarn?: boolean
  /** 세는 기준(화면 글이 아니라 title) */
  title?: string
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

/**
 * 0건 항목은 빼지 않고 접는다(03-decisions 13-378 · 리뷰 R-310 — 13-377 의 "모두 표시" 를 변경). 펼치면 모두 보이고, 아예 없는 것은 로더가
 * 항목을 돌려주지 않은 것(권한 없음 · 기능 꺼짐)뿐이다. 접는 규칙은 `zoneFold` 한 곳이다.
 */

/** 구역 안 순서(0 이 맨 앞) — 기한 지남(주황 숫자), 건수가 있는 항목 · 불러오지 못한 칸, 0건(13-378) */
const rank = (c: TodayCell): 0 | 1 | 2 => {
  if (c.kind === 'fail') return 1
  if (c.item.count === 0) return 2
  return c.item.numWarn === true ? 0 : 1
}

/**
 * 불러온 등록을 구역으로 나눈다. 구역 안 순서는 기한 지남 → 건수가 있는 항목 → 0건(13-378), 같은 묶음 안은 등록 순서(`order`, 같으면 등록한 차례).
 * 등록된 항목이 없는 구역(권한 없음 · 기능 꺼짐)은 빼고, 외부 연동 오류는 이름만 모은다.
 */
export function todayZones(loaded: readonly TodayLoaded[]): TodayView {
  const sorted = loaded.map((l, i) => ({ l, i })).sort((a, b) => a.l.order - b.l.order || a.i - b.i).map((x) => x.l)
  const zones: TodayZoneView[] = []
  for (const zone of ['action', 'check'] as const) {
    const cells: TodayCell[] = []
    for (const l of sorted) {
      if (l.zone !== zone) continue
      if (!l.ok) cells.push({ kind: 'fail' })
      else for (const item of l.items) cells.push({ kind: 'item', item })
    }
    if (cells.length > 0) zones.push({ zone, cells: cells.toSorted((a, b) => rank(a) - rank(b)) })
  }
  const errors = sorted.flatMap((l) => (l.zone === 'error' && l.ok ? l.items.map((i) => i.label) : []))
  return { zones, errors }
}

/** 0건 항목인가 — 불러오지 못한 칸은 0건이 아니다(할 일이 있는지 알 수 없으므로 접지 않는다) */
const isZero = (c: TodayCell): boolean => c.kind === 'item' && c.item.count === 0

/**
 * 접힌 구역에 보일 칸과 접힌 칸 수 — 0건 항목은 자리가 남아도 접고(13-378), 나머지도 6개를 넘으면 접는다(13-376 ⑥).
 * `zeroOnly` 는 접힌 것이 모두 0건인지 — 버튼 글이 할 일이 더 있는 "+n" 과 구별되게 한다. `cells` 는 `todayZones` 가 정렬한 그대로 받는다
 */
export function zoneFold(cells: readonly TodayCell[]): { head: TodayCell[]; more: number; zeroOnly: boolean } {
  const head = cells.filter((c) => !isZero(c)).slice(0, TODAY_ZONE_MAX)
  const rest = cells.slice(head.length)
  return { head, more: rest.length, zeroOnly: rest.length > 0 && rest.every(isZero) }
}

/**
 * 부가 설명의 사유 — " · " 로 잇고 둘을 넘으면 앞 둘 뒤 "외 n"(13-376 ④). 외부 연동 오류 줄의 이름도 같은 규칙이다.
 * 0건이라 걸린 사유가 없으면 `none`(그 항목이 세는 사유 전체)을 같은 규칙으로 보인다 — 0건일 때도 무엇을 세는지 한 줄(13-377 ③ · S-16).
 * `none` 도 비면 null(부르는 쪽이 기본 설명을 쓴다)
 */
export function reasonsSub(labels: readonly string[], more: (n: number) => string, none: readonly string[] = []): string | null {
  const shown = labels.length > 0 ? labels : none
  if (shown.length === 0) return null
  return shown.length > 2 ? `${shown.slice(0, 2).join(' · ')} ${more(shown.length - 2)}` : shown.join(' · ')
}

/**
 * 대시보드 시작 순서가 보이는 동안 오늘 할 일 카드를 그릴 값이 있는가(screens/lifecycle-dashboard "시작 순서", 03-decisions 13-396 · 리뷰 R-342) —
 * 건수가 1 이상인 항목이나 외부 연동 오류 줄이 있을 때만. 0건 항목과 불러오지 못한 칸만 있으면 그리지 않는다
 */
export function todayWorthShowing(view: TodayView): boolean {
  return view.errors.length > 0 || view.zones.some((z) => z.cells.some((c) => c.kind === 'item' && c.item.count > 0))
}
