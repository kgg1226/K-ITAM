// 날짜 한 칸(YYYY-MM-DD)을 다루는 순수 함수. 외부 라이브러리를 쓰지 않는다.
//
// 시각 규정 — docs/design/05-operations.md
//  - 날짜만 쓰는 칸(보증·EOL·보관 기한)은 UTC 자정으로 저장하고 자른 문자열로 읽는다(dayOf). 왕복이 어긋나지 않는다.
//  - 시각 칸을 날짜로 보여줄 때는 한국 시각으로 바꿔 자른다(kstDayOf). dayOf 를 쓰면 UTC 날짜가 나온다.
//  - "오늘" 은 한국 시각으로 센다. 자산번호의 연도도 한국 달력 연도다.
//    UTC 로 세면 한국에서 1월 1일 오전 8시에 등록한 자산에 작년 연도가 붙는다.
const KST_OFFSET_MS = 9 * 60 * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000

export const DAY_RE = /^\d{4}-\d{2}-\d{2}$/

/**
 * 실제로 있는 날짜인지 본다.
 * `Date.parse` 만으로는 안 된다 — '2026-02-31' 을 3월 3일로 굴려서 통과시킨다.
 */
export function isRealDay(value: string): boolean {
  if (!DAY_RE.test(value)) return false
  const [y, m, d] = value.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d
}

/** 날짜 뒤에 붙는 요일(`화요일` · `(화)` · `화`) — 확인하지 않고 제외한다 */
const WEEKDAY = '(?: ?\\(?[일월화수목금토](?:요일)?\\)?)?'
/** 날짜 뒤에 붙는 시각 — 0시만 인정한다(`00:00` · `0:00:00` · `오전 12:00`) */
const TIME = '(?:[ T](?:(오전|AM) ?)?(\\d{1,2}):(\\d{2})(?::(\\d{2}))?)?'
/** 숫자와 구분 기호(`2027-07-02` · `2027/7/2` · `2027.07.02`), 구글 시트의 한국어 표기(`2027. 7. 2` · `2027. 07. 02.`) */
const DAY_DOTS = new RegExp(`^(\\d{4}) ?[-/.] ?(\\d{1,2}) ?[-/.] ?(\\d{1,2})\\.?${WEEKDAY}${TIME}$`)
/** 엑셀의 한국어 표기(`2027년 7월 2일` · `2027년7월2일`) */
const DAY_KO = new RegExp(`^(\\d{4})년 ?(\\d{1,2})월 ?(\\d{1,2})일${WEEKDAY}${TIME}$`)
/** 구분 기호 없는 여덟 자리(`20270702`) */
const DAY_DIGITS = /^(\d{4})(\d{2})(\d{2})$/

/**
 * 날짜 한 칸의 해석 — **다섯 종류의 가져오기와 화면의 날짜 입력 칸이 이 함수 하나를 쓴다**(docs/flows/integrity.md 14 "날짜 형식",
 * 03-decisions 13-402 ⑤ · 13-455, 리뷰 R-355 · R-423). 맞으면 `YYYY-MM-DD`, 0시가 아닌 시각 · 없는 날 · 다른 꼴이면 null.
 * 연도가 없거나 두 자리인 값, 월 · 일이 앞에 있는 값(`7/2/2027`), 일련번호(`46570`)는 어느 날인지 정할 수 없으므로 받지 않는다.
 * 원격 접속 기록의 일시는 이 함수를 쓰지 않는다(03-flows 30).
 */
export function readImportDay(v: string): string | null {
  const t = v.trim()
  const m = DAY_DOTS.exec(t) ?? DAY_KO.exec(t) ?? DAY_DIGITS.exec(t)
  if (!m) return null
  if (m[5] !== undefined) {
    // `오전 12:00` 은 0시다 — 오전 · AM 이 붙으면 12시와 0시, 붙지 않으면 0시만 인정한다
    const h = Number(m[5])
    const midnight = m[4] ? h === 12 || h === 0 : h === 0
    if (!midnight || Number(m[6]) !== 0 || Number(m[7] ?? 0) !== 0) return null
  }
  const day = `${m[1]}-${m[2]!.padStart(2, '0')}-${m[3]!.padStart(2, '0')}`
  return isRealDay(day) ? day : null
}

/**
 * 월 한 칸의 해석 — 일이 없는 같은 표기(`2027/07` · `202707` · `2027. 7` · `2027년 7월`). 맞으면 `YYYY-MM`, 아니면 null.
 * 화면의 월 입력 칸이 쓴다(13-455 · 리뷰 R-423)
 */
export function readMonth(v: string): string | null {
  const t = v.trim()
  const m = /^(\d{4}) ?[-/.]? ?(\d{1,2})\.?$/.exec(t) ?? /^(\d{4})년 ?(\d{1,2})월$/.exec(t)
  if (!m) return null
  const mm = Number(m[2])
  return mm >= 1 && mm <= 12 ? `${m[1]}-${String(mm).padStart(2, '0')}` : null
}

/** 월 칸 하나(YYYY-MM) */
export const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/

/** 기간의 상한 — 1,200개월(100년). 월별 비용과 계약 기간에 적용한다(03-decisions 13-425 ③, 계약 개월 수의 상한과 같은 값) */
export const PERIOD_MAX_MONTHS = 1200

export type PeriodProblem = 'missing' | 'reversed' | 'tooLong'

/** 시작 달부터 종료 달까지 걸친 달 수(둘 다 포함) — `YYYY-MM` · `YYYY-MM-DD` 모두 앞 7자로 센다 */
export function spanMonths(from: string, to: string): number {
  const at = (v: string) => Number(v.slice(0, 4)) * 12 + Number(v.slice(5, 7))
  return at(to) - at(from) + 1
}

/**
 * 기간이 쓸 수 있는가 — 빈 칸 · 없는 날(달)은 `missing`, 종료가 시작보다 앞서면 `reversed`, `maxMonths` 를 넘으면 `tooLong`. 맞으면 null.
 * 날짜 칸(`YYYY-MM-DD`)과 월 칸(`YYYY-MM`)을 같은 함수로 판정한다 — 두 칸이 같은 꼴이어야 한다.
 * 기간 칸이 있는 화면 모두(월별 비용 · 기간 다운로드 · 폐기 목록 · 변경 이력 · 개인정보 접속기록 · 내보내기)가 이 함수 하나를 쓴다
 * (03-decisions 13-229 · 13-425, 리뷰 R-132 · R-382). 문구는 `core/locales` 의 `periodProblemText`
 */
export function periodProblem(
  p: { from?: string | null; to?: string | null } | null | undefined,
  opts: { maxMonths?: number } = {},
): PeriodProblem | null {
  if (!p?.from || !p.to) return 'missing'
  const month = MONTH_RE.test(p.from)
  const ok = (v: string) => (month ? MONTH_RE.test(v) : isRealDay(v))
  if (!ok(p.from) || !ok(p.to)) return 'missing'
  if (p.to < p.from) return 'reversed'
  if (opts.maxMonths !== undefined && spanMonths(p.from, p.to) > opts.maxMonths) return 'tooLong'
  return null
}

/** "이번 달 · 지난달 · 올해" 기간 버튼(03-decisions 13-107 내보내기 · 13-232 변경 이력) — 두 화면이 같은 순서 · 같은 계산을 쓴다 */
export const QUICK_PERIODS = ['thisMonth', 'lastMonth', 'thisYear'] as const
export type QuickPeriod = (typeof QUICK_PERIODS)[number]

/**
 * 버튼 하나가 채우는 기간(한국 날짜) — 이번 달 1일 ~ 오늘, 지난달 1일 ~ 말일, 올해 1월 1일 ~ 오늘(03-decisions 13-107).
 * 내보내기(evidence)와 변경 이력(core 화면)이 이 함수 하나를 쓴다 — core 는 모듈을 import 하지 않으므로(절대 규칙 4) 여기에 둔다(R-139)
 */
export function quickPeriod(kind: QuickPeriod, now: Date): { from: string; to: string } {
  const today = kstToday(now)
  if (kind === 'thisYear') return { from: `${today.slice(0, 4)}-01-01`, to: today }
  if (kind === 'thisMonth') return { from: `${today.slice(0, 8)}01`, to: today }
  const y = Number(today.slice(0, 4))
  const m = Number(today.slice(5, 7))
  const [py, pm] = m === 1 ? [y - 1, 12] : [y, m - 1]
  const last = new Date(Date.UTC(py, pm, 0)).getUTCDate()
  const mm = String(pm).padStart(2, '0')
  return { from: `${py}-${mm}-01`, to: `${py}-${mm}-${String(last).padStart(2, '0')}` }
}

/** 변경 이력의 기간 버튼 넷(03-decisions 13-232) — 내보내기의 셋 뒤에 "전체 기간"(두 날짜 칸을 비움) */
export const CHANGE_PERIODS = [...QUICK_PERIODS, 'all'] as const
export type ChangePeriod = (typeof CHANGE_PERIODS)[number]

/** 버튼 하나가 채우는 두 날짜 칸 — "전체 기간" 은 둘 다 비운다(기간 없음 = 모두) */
export function changePeriod(kind: ChangePeriod, now: Date): { from: string; to: string } {
  return kind === 'all' ? { from: '', to: '' } : quickPeriod(kind, now)
}

/**
 * 지금 두 날짜 칸과 같은 버튼들(13-232) — 같은 버튼이 선택 상태다. 날짜 칸을 직접 고쳐 어느 버튼과도 같지 않으면 빈 목록.
 * 두 칸이 모두 비었으면(처음 열 때) "전체 기간". 1월에는 "이번 달" 과 "올해" 가 같은 기간이라 둘 다 선택이다(내보내기와 같은 비교)
 */
export function pressedChangePeriods(p: { from?: string | null; to?: string | null }, now: Date): ChangePeriod[] {
  const from = p.from ?? ''
  const to = p.to ?? ''
  return CHANGE_PERIODS.filter((k) => {
    const v = changePeriod(k, now)
    return v.from === from && v.to === to
  })
}

/** 한국 시각 기준 오늘. 'YYYY-MM-DD' */
export function kstToday(now: Date = new Date()): string {
  return new Date(now.getTime() + KST_OFFSET_MS).toISOString().slice(0, 10)
}

/** 한국 달력 연도. 자산번호의 {YYYY} 가 이 값을 쓴다. */
export function kstYear(now: Date = new Date()): number {
  return Number(kstToday(now).slice(0, 4))
}

/** 저장된 시각(UTC)을 한국 시각 'YYYY-MM-DD HH:mm' 으로. 화면에 그대로 적는다. */
export function kstStamp(at: Date | string): string {
  const d = typeof at === 'string' ? new Date(at) : at
  if (Number.isNaN(d.getTime())) return ''
  return new Date(d.getTime() + KST_OFFSET_MS).toISOString().replace('T', ' ').slice(0, 16)
}

/**
 * **날짜 전용 칸**(`@db.Date`)을 화면용 문자열로. 저장이 UTC 자정이므로 그대로 자른다.
 *
 * 시각 칸(`createdAt`·`fetchedAt` 처럼 `@db.Date` 가 아닌 것)에 쓰면 UTC 날짜가 나와
 * 한국 시각 00~09시에 전날이 된다. 그 칸은 `kstDayOf()` 다(리뷰 01 R-8).
 * `tests/arch/day.test.ts` 가 `.prisma` 를 읽어 인자가 날짜 칸인지 본다.
 */
export function dayOf(d: Date | null): string | null {
  return d ? d.toISOString().slice(0, 10) : null
}

/**
 * **시각 칸**의 한국 날짜 'YYYY-MM-DD'. 수집일처럼 시각을 날짜로만 보여줄 때 쓴다.
 * `kstStamp(at).slice(0, 10)` 을 화면마다 적지 않게 여기 둔다.
 */
export function kstDayOf(at: Date | null): string | null {
  return at ? new Date(at.getTime() + KST_OFFSET_MS).toISOString().slice(0, 10) : null
}

/** 화면에서 받은 'YYYY-MM-DD' 를 저장용 Date 로. */
export function dayToDate(day: string): Date {
  return new Date(`${day}T00:00:00Z`)
}

/** 두 날짜 사이의 날수. 뒤가 앞보다 이르면 음수. */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)
}

/** 'YYYY-MM-DD' 에서 n일 앞뒤의 날(음수면 앞). 달 · 해를 넘긴다. 로그인 이력의 "최근 7일" 이 오늘에서 6일 앞을 쓴다(03-decisions 13-41) */
export function shiftDays(day: string, n: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)
}

// ── 보관 기간 · 주기 (05-operations "보관 기간 정리 작업") ─────────────

/**
 * 'YYYY-MM-DD' 에서 n년 앞뒤의 같은 날. **2월 29일은 28일로 당긴다** — 보관 기간의 기준일로
 * 쓰므로 덜 지우는 쪽으로 맞춘다. 3월 1일로 굴리면 하루치를 하루 일찍 지운다.
 */
export function shiftDayYears(day: string, years: number): string {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number]
  const last = new Date(Date.UTC(y + years, m, 0)).getUTCDate()
  const dt = new Date(Date.UTC(y + years, m - 1, Math.min(d, last)))
  return dt.toISOString().slice(0, 10)
}

/** 그 날 00:00(KST) 의 시각. 그 날은 [시작, 다음 날 시작) 이다. 시각 칸을 한국 날짜로 끊을 때 쓴다. */
export function kstDayStart(day: string): Date {
  return new Date(`${day}T00:00:00+09:00`)
}

/**
 * 시각 칸을 **한국 날짜 기간**으로 거르는 경계(리뷰 R-32) — 시작일 00:00(KST)부터 종료일 23:59:59.999(KST)까지.
 * 저장 시각은 밀리초까지라(`timestamp(3)`) 끝은 다음 날 00:00(KST) 바로 앞이다.
 * 비었거나 없는 날이면 그쪽은 열어 두고, 둘 다 없으면 `null` 이다.
 *
 * `${to}T23:59:59.999Z` 처럼 UTC 로 자르면 한국 00~09시 기록이 빠지고 다음 날 09시 전 기록이 들어온다.
 */
export function kstDayRange(from?: string | null, to?: string | null): { gte?: Date; lte?: Date } | null {
  const range = {
    ...(from && isRealDay(from) ? { gte: kstDayStart(from) } : {}),
    ...(to && isRealDay(to) ? { lte: new Date(kstDayStart(to).getTime() + DAY_MS - 1) } : {}),
  }
  return range.gte || range.lte ? range : null
}

/**
 * 1970-01-01 부터 센 날수. "이틀에 한 번" 같은 주기를 달과 무관하게 세는 데 쓴다 —
 * cron 의 날짜 칸을 "이틀마다" 로 적으면 31일 다음 1일에 하루 만에 다시 돈다.
 */
export function dayIndex(day: string): number {
  return daysBetween('1970-01-01', day)
}

// ── D-day 표시 · 남은 날 ──────────────────────────────
// 자산·계약·지원 종료가 같은 눈금을 쓰므로 모듈이 아니라 여기 둔다 —
// 층 2 가 층 1 의 rules.ts 를 부를 수는 없다(CLAUDE.md 규칙 3).

/**
 * D-day 색 등급 — docs/design-system.md 의 D-day 표.
 * 60일 초과 d0(ink3) / 31~60 d1(ink2) / 16~30 d2(gold) / 15일 이하·지남 d3(coral).
 * 두 단계로 뭉개면 "다음 달"과 "이번 주"가 같은 색이 되어 급한 건이 묻힌다.
 */
export function dayClass(days: number | null): '' | 'd0' | 'd1' | 'd2' | 'd3' {
  if (days === null) return ''
  if (days <= 15) return 'd3'
  if (days <= 30) return 'd2'
  if (days <= 60) return 'd1'
  return 'd0'
}

/**
 * 남은 날 — 날짜 아래에 작게 붙이는 글자. **사건의 말을 앞에** 적는다(03-decisions 13-68 · 13-104, design-system "D-day") —
 * "갱신 31일 전" · "오늘 갱신" · "갱신 31일 지남". `event` 는 `core/locales` 의 `common.dayEvent`(갱신 · 만료 · 유예 마감) 가운데 하나다 —
 * 말은 그곳 한 곳에 둔다(R-52 가 보증 이름을 바꿀 때 그곳만 고친다). "D-31" · "D+3" 은 쓰지 않는다(`tests/arch/days-left.test.ts`).
 * 오래 지난 것도 날수 그대로다 — "802일 지남"(03-decisions 13-409 · 리뷰 R-362, 1년 뒤 다른 말로 바꾸던 규칙은 없앴다).
 *
 * `form` 이 `'bare'` 면 **사건의 말을 뺀다** — "31일 전" · "오늘" · "31일 지남"(03-decisions 13-224). 열 이름 · 줄 이름이 이미 무엇이
 * 끝나는지 말하는 곳(소프트웨어 목록 갱신일 열 · 자산 상세 끝나는 날 줄)만 쓴다. 여러 사건이 섞이는 곳(대시보드 곧 만료 · 오늘 할 일)은
 * 사건의 말이 있는 꼴 그대로다. 화면 읽기 프로그램에는 사건의 말이 있는 꼴을 함께 준다(`core/ui/days-left.tsx`).
 */
export function daysLeftText(event: string, days: number | null, form: 'full' | 'bare' = 'full'): string {
  if (days === null) return ''
  const bare = form === 'bare'
  if (days > 0) return bare ? `${days}일 전` : `${event} ${days}일 전`
  if (days === 0) return bare ? '오늘' : `오늘 ${event}`
  return bare ? `${-days}일 지남` : `${event} ${-days}일 지남`
}

/** 곧 만료의 "가까움" — 남은 날이 이 날 수 안이면 경고색(03-decisions 13-193 ③). 지난 것은 위험색 */
export const SOON_NEAR_DAYS = 7

/**
 * 대시보드 "곧 만료" 의 남은 날(03-decisions 13-193 ③, screens "표기 다듬기") — 종류 꼬리표("계약 갱신" · "무상 수리")가 사건을 말하므로
 * 남은 날은 **"n일 남음" / "n일 지남" 한 꼴**이다. 0 은 "오늘". 사건의 말을 앞에 붙이는 `daysLeftText` 와 다르다 — 꼬리표가 없는 자리는 그것을 쓴다.
 */
export function daysRemainText(days: number): string {
  if (days === 0) return '오늘'
  return days > 0 ? `${days}일 남음` : `${-days}일 지남`
}

/** 곧 만료 남은 날의 색 — 지남은 위험(`past`), 오늘부터 7일 안은 경고(`near`), 그 밖은 없음(13-193 ③) */
export function daysRemainTone(days: number): '' | 'near' | 'past' {
  if (days < 0) return 'past'
  return days <= SOON_NEAR_DAYS ? 'near' : ''
}

/**
 * **90일 안 갱신**의 날 수 — 갱신일이 오늘부터 이 날 수 안이거나 지난 계약(03-decisions 13-68 · 13-103, 03-flows 13 "90일 안 갱신의 창").
 * 대시보드 오늘 할 일 "계약 갱신" · "곧 만료" · 갱신 일정 카드 · 소프트웨어 목록 "90일 안 갱신" · 계약 목록 "90일 안 갱신" · 만료 알림의 계약 갱신이 이 하나를 쓴다.
 * 갱신 목록을 읽는 곳에 날 수를 숫자로 쓰지 않는다(`tests/arch/days-left.test.ts`). D-day 색 네 단계(60 · 30 · 15)와는 다르다 — 색은 급한 정도다.
 */
export const RENEW_SOON_DAYS = 90

/**
 * **대시보드의 무상 수리 · 반입 · 반납 · 도메인 · 인증서 · 외부 인력** 의 날 수(03-flows 13 "90일 안 갱신의 창", 03-decisions 13-401 ③ · 13-446).
 * 오늘 할 일 "무상 수리 만료" 의 건수(expiry)와 그 항목이 여는 자산 목록의 조건(lifecycle `?due=warranty`)이 같은 값을 쓴다. 계약 갱신은 `RENEW_SOON_DAYS` 다.
 */
export const TODAY_DUE_DAYS = 30

/**
 * 상대 시각 — 대시보드 "최근 변경" 의 "10분 전" · "1시간 전" · "어제"(screens.md "대시보드", 단계 U-7b). 하루를 넘으면
 * 한국 달력으로 센다 — 23시의 일을 다음 날 1시에 "어제" 라고 적는다. 일주일이 넘으면 날짜(YYYY-MM-DD)다.
 */
export function relativeTime(at: Date, now: Date = new Date()): string {
  const min = Math.floor((now.getTime() - at.getTime()) / 60_000)
  if (min < 1) return '방금'
  if (min < 60) return `${min}분 전`
  const days = daysBetween(kstToday(at), kstToday(now))
  if (days === 0) return `${Math.floor(min / 60)}시간 전`
  if (days === 1) return '어제'
  if (days <= 7) return `${days}일 전`
  return kstToday(at)
}

// ── 달(period) — 월간 내보내기(03-flows 15, 단계 8) ─────────────

/** 한국 달력의 이번 달. 'YYYY-MM' */
export function kstPeriod(now: Date = new Date()): string {
  return kstToday(now).slice(0, 7)
}

/** 'YYYY-MM' 의 앞뒤 달. 연도를 넘긴다. */
export function shiftPeriod(period: string, months: number): string {
  const [y, m] = period.split('-').map(Number) as [number, number]
  const d = new Date(Date.UTC(y, m - 1 + months, 1))
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}

/** 그 달 1일 00:00(KST) 의 시각. 그 달은 [시작, 다음 달 시작) 이다. */
export function kstMonthStart(period: string): Date {
  return new Date(`${period}-01T00:00:00+09:00`)
}

/**
 * 이력 jsonb 에 들어 있는 **날짜 칸**(UTC 자정을 ISO 글자로 담은 것)을 'YYYY-MM-DD' 로.
 * `asset_event.after.warrantyUntil` 처럼 Date 가 JSON 을 지나며 글자가 된 값이다.
 */
export function dayOfJson(v: unknown): string | null {
  // 이력이 아니라 행에서 바로 온 날짜 칸(Date)도 같은 길로 받는다 — 말일 시점의 마지막 대안이 지금 행이다
  if (v instanceof Date) return dayOf(v)
  if (typeof v !== 'string' || v === '') return null
  const d = new Date(v)
  return Number.isNaN(d.getTime()) ? null : dayOf(d)
}
