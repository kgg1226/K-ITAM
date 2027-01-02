// 순수 함수만 둔다. Prisma·zod·next 를 import 하지 않는다.
import { kstToday } from '@/core/domain/day'
import { unknownColumns, type UnknownColumn } from '@/core/domain/csv/header'

/** 로그 점검 메모의 길이 상한(02-data-model `log_review.memo`) */
export const LOG_REVIEW_MEMO_MAX = 500

export type LogReviewResult = 'OK' | 'ISSUE'

/**
 * 점검 대상 달 — **지난달**, 한국 날짜 기준(03-flows 25). 12월 어느 날 점검하면 11월분, 1월이면 지난해 12월분. `YYYY-MM`.
 */
export function reviewMonthOf(now: Date = new Date()): string {
  const [y, m] = kstToday(now).split('-').map(Number) as [number, number]
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`
}

/** `YYYY-MM` 의 달 숫자 — 화면의 "n월분" */
export function monthNumber(month: string): number {
  return Number(month.slice(5, 7))
}

/** 메모 확인 — 정기 점검(03-flows 26)과 같은 규칙이라 core 의 것을 쓴다. 이상 있음이면 비울 수 없고, 500자까지 */
export { checkMemoError as reviewMemoError } from '@/core/domain/periodic-check'

// ── 접속 위치 기록(03-flows 30, 03-decisions 13-257 · 리뷰 R-195) ─────────

/** 원격 접속 기록의 출처(리뷰 R-235) — 화면 선택 칸의 순서 */
export const REMOTE_ACCESS_SOURCES = ['VPN', 'SECURE_ACCESS'] as const
export type RemoteAccessSource = (typeof REMOTE_ACCESS_SOURCES)[number]
export const isRemoteAccessSource = (v: unknown): v is RemoteAccessSource => (REMOTE_ACCESS_SOURCES as readonly unknown[]).includes(v)

/** 가져오기 파일 상한 — 자산 가져오기(1MB · 2,000줄)보다 크게. 원격 접속 기록은 한 달에 사람 수 × 근무일이라 줄이 많다 */
export const ACCESS_IMPORT_MAX_BYTES = 5 * 1024 * 1024
export const ACCESS_IMPORT_MAX_ROWS = 20_000

/** 열 — 일시 · 계정(이메일) · 출발지 IP 는 필수, 기기 이름 또는 자산번호는 선택(03-flows 30 "가져오기") */
export const ACCESS_COLUMNS = ['at', 'email', 'ip', 'device'] as const
export type AccessColumn = (typeof ACCESS_COLUMNS)[number]

/** 머리 이름 — 화면 말이 정본이고, VPN · 보안 접속 서비스 내보내기에 흔한 영문 이름도 받는다(소문자 · 공백 · 밑줄 무시) */
const HEADER_NAMES: Record<AccessColumn, string[]> = {
  at: ['일시', '접속일시', '시각', 'time', 'timestamp', 'datetime', 'date', 'logintime', 'connecttime'],
  email: ['계정', '이메일', '계정(이메일)', 'email', 'user', 'username', 'account', 'login'],
  ip: ['출발지ip', '접속ip', 'ip', 'sourceip', 'srcip', 'clientip', 'publicip', 'remoteip'],
  device: ['기기', '기기이름', '자산번호', '기기이름또는자산번호', 'device', 'hostname', 'host', 'computer', 'assetno'],
}

const headerKey = (h: string) => h.trim().toLowerCase().replace(/[\s_\-·]/g, '')

/** 머리 줄에서 열 위치. 필수 열이 없으면 그 열 이름 목록을 `missing` 으로, 읽지 않는 열은 `unknown` 으로(리뷰 R-415) */
export function readAccessHeader(header: readonly string[], rows: readonly (readonly string[])[] = []): { at: Partial<Record<AccessColumn, number>>; missing: AccessColumn[]; unknown: UnknownColumn[] } {
  const keys = header.map(headerKey)
  const at: Partial<Record<AccessColumn, number>> = {}
  for (const c of ACCESS_COLUMNS) {
    const i = keys.findIndex((k) => HEADER_NAMES[c].includes(k))
    if (i >= 0) at[c] = i
  }
  const missing = (['at', 'email', 'ip'] as const).filter((c) => at[c] === undefined)
  return { at, missing, unknown: unknownColumns(header, Object.values(at), [], rows) }
}

/**
 * 일시 — `YYYY-MM-DD HH:mm[:ss]`(한국 시각으로 읽음, `/` · `T` 구분도 받음) 또는 시간대가 붙은 ISO 8601. 못 읽으면 null.
 * 초 아래는 버린다 — (사람, 일시, IP) 한 번만의 기준이 같은 초 단위가 되게.
 */
export function parseAccessAt(raw: string): Date | null {
  const s = raw.trim()
  const local = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?$/.exec(s)
  if (local) {
    const [y, mo, d, h, mi] = local.slice(1, 6).map(Number) as [number, number, number, number, number]
    const se = local[6] === undefined ? 0 : Number(local[6])
    if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || se > 59) return null
    const t = Date.UTC(y, mo - 1, d, h - 9, mi, se)
    const back = new Date(t + 9 * 3600_000)
    if (back.getUTCDate() !== d) return null
    return new Date(t)
  }
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/.test(s)) {
    const t = Date.parse(s)
    return Number.isNaN(t) ? null : new Date(Math.floor(t / 1000) * 1000)
  }
  return null
}

/** 판정(03-flows 30 "판정") — 근무지가 없거나 위치를 모르면 판정 안 함 */
export type AccessJudge = 'OK' | 'UNCONFIRMED' | 'UNKNOWN'

/**
 * 근무지와 비교한다. **국가가 다르면 미확인.** 도시 판정을 켰으면 같은 나라라도 도시가 다를 때 미확인(근무지에 도시가 있을 때만 —
 * 도시를 적지 않은 근무지는 나라만 본다). 도시 이름은 대소문자 · 앞뒤 공백을 무시해 비교한다.
 */
export function judgeAccess(
  place: { country: string; city: string | null } | null, geo: { country: string; city: string | null } | null, cityCheck: boolean,
): AccessJudge {
  if (!place || !geo) return 'UNKNOWN'
  if (geo.country.toUpperCase() !== place.country.toUpperCase()) return 'UNCONFIRMED'
  if (cityCheck && place.city) {
    const norm = (c: string | null) => (c ?? '').trim().toLowerCase()
    if (!geo.city || norm(geo.city) !== norm(place.city)) return 'UNCONFIRMED'
  }
  return 'OK'
}

/** 국내 · 해외 — 건수 줄(03-flows 30)의 갈래. 그 사람 근무지의 나라와 다르면 해외 — 근무지가 없으면 대한민국(KR)을 기준으로 센다. 위치를 모르면 국내로 센다 */
export function isAbroad(place: { country: string } | null, geo: { country: string } | null, home = 'KR'): boolean {
  if (!geo) return false
  return geo.country.toUpperCase() !== (place?.country ?? home).toUpperCase()
}

/** 확인 메모 · 결과 — 로그 점검과 같은 규칙(500자, 이상 있음이면 필수) */
export { checkMemoError as accessMemoError } from '@/core/domain/periodic-check'
