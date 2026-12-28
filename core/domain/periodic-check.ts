// 정기 점검의 업무 · 주기 · 대상 기간 · 기한(03-flows 26, 03-decisions 13-249, 리뷰 R-188). 순수 함수만 둔다 — 외부 라이브러리 없음.
// 날짜는 모두 한국 날짜 `YYYY-MM-DD` 문자열로 받는다(오늘은 부르는 쪽이 `kstToday()` 로 만든다).

import type { FeatureId } from './features'

/** 업무 — 코드에 고정된 열(03-flows 26). `LOG_REVIEW` 는 `log_review`(03-flows 25), 나머지는 `periodic_check` 에 남는다 */
export const CHECK_TASKS = [
  'LOG_REVIEW', 'MONTHLY_EXPORT', 'SERVER_OS_UPDATE',
  'RESTORE_REHEARSAL', 'CLOUD_REVIEW',
  'ASSET_AUDIT', 'PERMISSION_REVIEW', 'SECRET_ROTATION', 'NETWORK_MAP_REVIEW',
  'REMOVABLE_MEDIA_REVIEW', 'CARRY_REVIEW', 'ACCOUNT_REVIEW', 'OPS_ACCESS_REVIEW', 'TRAINING_REVIEW',
  'SOFTWARE_REVIEW', 'KEY_ROLE_REVIEW', 'DR_TEST', 'PUBLIC_SERVER_REVIEW', 'SECURITY_SYSTEM_REVIEW',
  'INSTALL_LOCATION_REVIEW', 'PROTECTIVE_EQUIPMENT_REVIEW', 'SEGREGATION_REVIEW', 'WIRELESS_REVIEW', 'WORKPLACE_REVIEW', 'INTERNET_CONTROL_REVIEW',
  'VENDOR_SECURITY_REVIEW', 'SITE_WORK_REVIEW', 'VIOLATION_REVIEW', 'INCIDENT_DRILL_REVIEW',
] as const
export type CheckTask = (typeof CHECK_TASKS)[number]

/**
 * 자동 완료의 출처와 그 업무(03-flows 26 "자동 완료", 03-decisions 13-385 · 리뷰 R-317) — `periodic_check.via` 의 값.
 * 실사 회차 마감 → 자산 실사, 구성도 새 버전 저장 → 구성도 현행화, 교육 이수 가져오기 → 교육 이수 확인. 그 밖의 업무는 자동 완료하지 않는다
 */
export const CHECK_VIA_TASK = {
  AUDIT: 'ASSET_AUDIT',
  NETWORK_MAP: 'NETWORK_MAP_REVIEW',
  TRAINING_IMPORT: 'TRAINING_REVIEW',
} as const satisfies Record<string, CheckTask>
export type CheckVia = keyof typeof CHECK_VIA_TASK
export const isCheckVia = (v: unknown): v is CheckVia => typeof v === 'string' && Object.hasOwn(CHECK_VIA_TASK, v)

/** 회차 마감이 자동 완료를 남기는가 — 대상 1대 이상 · 미확인 0대(13-385 ③ · ⑤). 대상 0대인 회차는 실사로 보지 않는다 */
export const auditCompletesCheck = (targets: number, missing: number) => targets > 0 && missing === 0

/**
 * 끌 수 있는 기능에 속한 업무(03-flows 37, 03-decisions 13-339 ③ · 13-341 ③ · 리뷰 R-287). 기능이 꺼지면 그 줄은 보이지 않는다.
 * 적지 않은 업무는 기본 묶음 — 늘 보인다. 보안과 심사 기능의 업무는 그 일감이 여기에 더한다
 */
export const CHECK_FEATURE: Readonly<Partial<Record<CheckTask, FeatureId>>> = {
  MONTHLY_EXPORT: 'monthly-export',
  ASSET_AUDIT: 'inventory-audit',
  NETWORK_MAP_REVIEW: 'network-map',
  // 주요 직무자 재검토(13-301 · 리뷰 R-255) — 보안과 심사 묶음
  KEY_ROLE_REVIEW: 'key-roles',
  // 재해 복구 테스트(13-302 · 리뷰 R-256) — 보안과 심사 묶음
  DR_TEST: 'recovery-plan',
  // 공개 서버 점검(13-319 · 리뷰 R-271) — 보안과 심사 묶음
  PUBLIC_SERVER_REVIEW: 'public-servers',
  // 보안시스템 정책 검토(13-314 · 리뷰 R-266) — 보안과 심사 묶음
  SECURITY_SYSTEM_REVIEW: 'security-systems',
  // 설치 위치 현행화(13-316 · 리뷰 R-268) — 보안과 심사 묶음. 위치 목록은 기본 기능
  INSTALL_LOCATION_REVIEW: 'location-review',
  // 보호설비 점검(13-317 · 리뷰 R-269) — 보안과 심사 묶음. 기본 속성 템플릿 "보호설비" 는 늘 있다
  PROTECTIVE_EQUIPMENT_REVIEW: 'protective-equipment',
  // 직무 분리 보완 검토(13-318 · 리뷰 R-270) — 보안과 심사 묶음
  SEGREGATION_REVIEW: 'segregation-review',
  // 비인가 무선 점검(13-320 · 리뷰 R-272) — 보안과 심사 묶음. 기본 속성 템플릿 "무선 AP" 는 늘 있다
  WIRELESS_REVIEW: 'wireless-check',
  // 업무환경 보안 점검(13-321 · 리뷰 R-273) — 보안과 심사 묶음. 공용 배정 · 목록 · 비용은 기능과 관계없이 늘 있다
  WORKPLACE_REVIEW: 'workplace-check',
  // 인터넷 접속 통제 확인(13-322 · 리뷰 R-274) — 보안과 심사 묶음. 대상 기준이 모두 꺼지면 대상 없음
  INTERNET_CONTROL_REVIEW: 'internet-control',
  // 외부자 보안 이행 점검(13-323 · 리뷰 R-275) — 보안과 심사 묶음. 유효 계약이 없으면 대상 없음
  VENDOR_SECURITY_REVIEW: 'vendor-security',
  // 보호구역 작업 기록 검토(13-324 · 리뷰 R-276) — 보안과 심사 묶음. 서버 · 네트워크 분류가 없으면 대상 없음
  SITE_WORK_REVIEW: 'site-work',
  // 보안 위반 조치 검토(13-325 ② · 리뷰 R-277) — 보안과 심사 묶음. 대상 없음 판정 없음(0건도 증적)
  VIOLATION_REVIEW: 'violation-action',
  // 사고 대응 모의훈련(13-343 ④ · 리뷰 R-289) — 보안과 심사 묶음. 대상 없음 판정 없음(0건도 증적)
  INCIDENT_DRILL_REVIEW: 'incident-drill',
}

/** `periodic_check` 에 남는 업무 — 로그 점검을 뺀 나머지 */
export type StoredCheckTask = Exclude<CheckTask, 'LOG_REVIEW'>

export function isStoredCheckTask(v: string): v is StoredCheckTask {
  return v !== 'LOG_REVIEW' && (CHECK_TASKS as readonly string[]).includes(v)
}

export type CheckCycle = 'MONTHLY' | 'QUARTERLY' | 'HALF' | 'YEARLY'

/** 화면 구획 순서 — 반기는 반기 업무가 생길 때(13-255) 그린다 */
export const CHECK_CYCLES: readonly CheckCycle[] = ['MONTHLY', 'QUARTERLY', 'HALF', 'YEARLY']

/** 보조저장매체 실태 점검 주기(02-data-model `app_setting.mediaReviewCycle`, 03-decisions 13-255) — 기본 반기 */
export const MEDIA_REVIEW_CYCLES = ['QUARTER', 'HALF', 'YEAR'] as const
export type MediaReviewCycle = (typeof MEDIA_REVIEW_CYCLES)[number]

const MEDIA_CHECK_CYCLE: Readonly<Record<MediaReviewCycle, CheckCycle>> = { QUARTER: 'QUARTERLY', HALF: 'HALF', YEAR: 'YEARLY' }

/** 주기가 코드에 고정된 업무 — 보조저장매체 실태 점검만 설정을 따른다 */
type FixedCycleTask = Exclude<CheckTask, 'REMOVABLE_MEDIA_REVIEW'>

export const CHECK_CYCLE_OF: Readonly<Record<FixedCycleTask, CheckCycle>> = {
  LOG_REVIEW: 'MONTHLY',
  MONTHLY_EXPORT: 'MONTHLY',
  // 서버 OS 업데이트(03-decisions 13-312, 리뷰 R-264) — 그 달 적용 기록(os_update_record)을 완료 창에 미리 채운다
  SERVER_OS_UPDATE: 'MONTHLY',
  RESTORE_REHEARSAL: 'QUARTERLY',
  CLOUD_REVIEW: 'QUARTERLY',
  ASSET_AUDIT: 'YEARLY',
  PERMISSION_REVIEW: 'YEARLY',
  SECRET_ROTATION: 'YEARLY',
  // 구성도 현행화(03-decisions 13-253, 리뷰 R-191) — 새 판을 올려도 저절로 완료되지 않는다
  NETWORK_MAP_REVIEW: 'YEARLY',
  // 반출입 이력 점검(03-decisions 13-256, 리뷰 R-194)
  CARRY_REVIEW: 'QUARTERLY',
  // 계정 검토(03-decisions 13-259, 리뷰 R-197) — 완료 때 계정 건수를 함께 남긴다(`periodic_check.counts`)
  ACCOUNT_REVIEW: 'HALF',
  // 운영 권한 목록 확인(03-decisions 13-274, 리뷰 R-224) — 운영자 교체 직후의 완료 기록도 이 줄에 남긴다
  OPS_ACCESS_REVIEW: 'YEARLY',
  // 교육 이수 확인(03-decisions 13-284, 리뷰 R-238) — 교육 이수 가져오기를 적용하면 올해 줄이 저절로 완료된다(03-flows 34)
  TRAINING_REVIEW: 'YEARLY',
  // 도입 소프트웨어 재검토(03-decisions 13-285, 리뷰 R-239) — 완료 때 소프트웨어 · 검토 없음 · 조건부 수를 남긴다(03-flows 35)
  SOFTWARE_REVIEW: 'YEARLY',
  // 주요 직무자 재검토(03-decisions 13-301, 리뷰 R-255) — 완료 때 주요 직무자 · 1등급 직무 수를 남긴다(03-flows 26)
  KEY_ROLE_REVIEW: 'YEARLY',
  // 재해 복구 테스트(03-decisions 13-302, 리뷰 R-256) — 완료 때 핵심 자산 · 복구 계획 없음 · 테스트 기록 없음 · 테스트 1년 지남 · 목표 밖 수를 남긴다(03-flows 26)
  DR_TEST: 'YEARLY',
  // 공개 서버 점검(03-decisions 13-319 ④, 리뷰 R-271) — 완료 때 외부 공개 · 관리 포트 열림 수를 남긴다(03-flows 26 · 42)
  PUBLIC_SERVER_REVIEW: 'QUARTERLY',
  // 보안시스템 정책 검토(03-decisions 13-314, 리뷰 R-266) — 완료 때 자산마다의 결과를 items 에 남긴다(03-flows 26)
  SECURITY_SYSTEM_REVIEW: 'QUARTERLY',
  INSTALL_LOCATION_REVIEW: 'YEARLY',
  // 보호설비 점검(13-317 · 리뷰 R-269) — 주기가 돌아온 설비만 완료 창에, 완료하면 그 설비의 마지막 점검일을 바꾼다(03-flows 26)
  PROTECTIVE_EQUIPMENT_REVIEW: 'QUARTERLY',
  // 직무 분리 보완 검토(13-318 · 리뷰 R-270) — 그 반기의 최고 관리자 전용 동작 수를 완료 창에 채우고, 검토자를 함께 남긴다(03-flows 26)
  SEGREGATION_REVIEW: 'HALF',
  // 비인가 무선 점검(13-320 · 리뷰 R-272) — 무선 AP · 약한 설정 수를 업무 · 외부인별로 완료 창에 채우고 남긴다(03-flows 26)
  WIRELESS_REVIEW: 'HALF',
  // 업무환경 보안 점검(13-321 · 리뷰 R-273) — 공용 기기 대수 · 공용 PC 보안 상태를 완료 창에 채우고 남긴다(03-flows 26)
  WORKPLACE_REVIEW: 'QUARTERLY',
  // 인터넷 접속 통제 확인(13-322 · 리뷰 R-274) — 대상 단말마다 이상 유무를 받고, 대상자 · 단말 수를 남긴다(03-flows 26)
  INTERNET_CONTROL_REVIEW: 'QUARTERLY',
  // 외부자 보안 이행 점검(13-323 · 리뷰 R-275) — 유효 계약의 보안 조항 확인 결과별 수를 완료 창에 채우고 남긴다(03-flows 26 · 44)
  VENDOR_SECURITY_REVIEW: 'YEARLY',
  // 보호구역 작업 기록 검토(13-324 ② · 리뷰 R-276) — 분기
  SITE_WORK_REVIEW: 'QUARTERLY',
  // 보안 위반 조치 검토(13-325 ② · 리뷰 R-277) — 반기
  VIOLATION_REVIEW: 'HALF',
  // 사고 대응 모의훈련(13-343 ④ · 리뷰 R-289) — 연 1회
  INCIDENT_DRILL_REVIEW: 'YEARLY',
}

/**
 * 업무의 주기. 보조저장매체 실태 점검(13-255)은 설정값(`app_setting.mediaReviewCycle`)을 따르고 나머지는 고정이다.
 * 주기를 바꾸면 그 업무의 대상 기간 꼴(`YYYY-Qn` · `YYYY-Hn` · `YYYY`)이 바뀐다 — 지난 꼴의 기록은 지우지 않고 그대로 남는다.
 */
export function checkCycleOf(task: CheckTask, mediaCycle: MediaReviewCycle = 'HALF'): CheckCycle {
  return task === 'REMOVABLE_MEDIA_REVIEW' ? MEDIA_CHECK_CYCLE[mediaCycle] : CHECK_CYCLE_OF[task]
}

/** 메모 길이 상한(02-data-model `log_review.memo` · `periodic_check.memo`) */
export const CHECK_MEMO_MAX = 500

export type CheckResult = 'OK' | 'ISSUE'

/** 메모 확인 — 이상 있음이면 비울 수 없고, 500자까지. 맞으면 null(앞뒤 공백을 뺀 값으로 본다) */
export function checkMemoError(result: CheckResult, memo: string): 'required' | 'tooLong' | null {
  const v = memo.trim()
  if (v.length > CHECK_MEMO_MAX) return 'tooLong'
  if (result === 'ISSUE' && v === '') return 'required'
  return null
}

const pad = (n: number) => String(n).padStart(2, '0')

function ymd(day: string): [number, number, number] {
  return day.split('-').map(Number) as [number, number, number]
}

/** 그 달의 마지막 날 */
function lastDay(y: number, m: number): string {
  const d = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return `${y}-${pad(m)}-${pad(d)}`
}

/**
 * 오늘의 대상 기간(03-flows 26 "대상 기간 · 기한"). 매월 — **지난달**, 분기 — 이번 분기, 반기 — 이번 반기, 연 1회 — 올해.
 * 꼴은 `YYYY-MM` · `YYYY-Qn` · `YYYY-Hn` · `YYYY`.
 */
export function currentPeriod(cycle: CheckCycle, today: string): string {
  const [y, m] = ymd(today)
  switch (cycle) {
    case 'MONTHLY': return m === 1 ? `${y - 1}-12` : `${y}-${pad(m - 1)}`
    case 'QUARTERLY': return `${y}-Q${Math.ceil(m / 3)}`
    case 'HALF': return `${y}-H${m <= 6 ? 1 : 2}`
    case 'YEARLY': return `${y}`
  }
}

/** 바로 앞 기간 */
export function previousPeriod(cycle: CheckCycle, period: string): string {
  const y = Number(period.slice(0, 4))
  switch (cycle) {
    case 'MONTHLY': {
      const m = Number(period.slice(5, 7))
      return m === 1 ? `${y - 1}-12` : `${y}-${pad(m - 1)}`
    }
    case 'QUARTERLY': {
      const q = Number(period.slice(6))
      return q === 1 ? `${y - 1}-Q4` : `${y}-Q${q - 1}`
    }
    case 'HALF': return period.endsWith('H1') ? `${y - 1}-H2` : `${y}-H1`
    case 'YEARLY': return `${y - 1}`
  }
}

/** 기한(한국 날짜) — 매월은 **다음 달 10일**(점검하는 달의 10일), 분기 · 반기는 마지막 날, 연 1회는 12월 31일 */
export function periodDeadline(cycle: CheckCycle, period: string): string {
  const y = Number(period.slice(0, 4))
  switch (cycle) {
    case 'MONTHLY': {
      const m = Number(period.slice(5, 7))
      return m === 12 ? `${y + 1}-01-10` : `${y}-${pad(m + 1)}-10`
    }
    case 'QUARTERLY': return lastDay(y, Number(period.slice(6)) * 3)
    case 'HALF': return period.endsWith('H1') ? `${y}-06-30` : `${y}-12-31`
    case 'YEARLY': return `${y}-12-31`
  }
}

/** 기간의 첫날(한국 날짜) — "대상이 생기면 다음 기간부터"(03-decisions 13-346 ③)가 이 날과 견준다 */
export function periodStartDay(cycle: CheckCycle, period: string): string {
  const y = Number(period.slice(0, 4))
  switch (cycle) {
    case 'MONTHLY': return `${period.slice(0, 7)}-01`
    case 'QUARTERLY': return `${y}-${pad((Number(period.slice(6)) - 1) * 3 + 1)}-01`
    case 'HALF': return period.endsWith('H1') ? `${y}-01-01` : `${y}-07-01`
    case 'YEARLY': return `${y}-01-01`
  }
}

export type CheckTarget = { period: string; deadline: string; overdue: boolean }

/**
 * 오늘 보일 줄의 기간과 기한 지남(03-flows 26 "기한 지남").
 *
 * - 분기 · 반기 · 연 1회 — 바로 앞 기간이 미완료면 그 기간을 "기한 지남" 으로 보인다(기한이 이미 지났다). 그 기간을 마치면 이번 기간으로 넘어간다.
 * - 매월 — 대상은 지난달 하나뿐이다. 이번 달 10일이 지나도록 미완료면 그 달이 "기한 지남" 이다. 그 앞 달은 묻지 않는다 —
 *   로그 점검(03-flows 25 · 13-241)이 지난달분만 받으므로 같은 줄의 두 업무를 같은 규칙으로 둔다.
 * - 두 기간 앞은 묻지 않는다 — 빠진 기간은 기록이 없는 채로 남는다.
 *
 * `done` 은 이 업무의 기록이 있는 기간.
 */
export function checkTarget(cycle: CheckCycle, today: string, done: ReadonlySet<string>): CheckTarget {
  const now = currentPeriod(cycle, today)
  if (cycle !== 'MONTHLY') {
    const prev = previousPeriod(cycle, now)
    const prevDeadline = periodDeadline(cycle, prev)
    if (!done.has(prev) && prevDeadline < today) return { period: prev, deadline: prevDeadline, overdue: true }
  }
  const deadline = periodDeadline(cycle, now)
  return { period: now, deadline, overdue: !done.has(now) && deadline < today }
}

/**
 * 기능을 다시 켠 날(`onSince`, 한국 날짜)을 아는 업무의 줄(03-flows 37 "켜기" — 꺼져 있던 동안의 줄은 만들지 않고 다음 대상 기간부터).
 * **켠 날보다 앞에 끝난 기간은 묻지 않는다** — 분기 · 반기 · 연 1회는 지금 기간으로 넘어가고, 매월은 지난달이 꺼진 동안 끝났으면 줄이 없다(null).
 * `onSince` 가 없으면(켠 기록 없음 — 처음부터 켜짐) `checkTarget` 그대로.
 */
export function checkTargetSince(
  cycle: CheckCycle, today: string, done: ReadonlySet<string>, onSince: string | null,
): CheckTarget | null {
  const t = checkTarget(cycle, today, done)
  if (!onSince) return t
  // 켠 날이 든 기간부터 묻는다. 매월의 `currentPeriod` 는 지난달(점검 대상)이라 켠 날의 달을 따로 적는다
  const firstAsked = cycle === 'MONTHLY' ? onSince.slice(0, 7) : currentPeriod(cycle, onSince)
  if (t.period >= firstAsked) return t
  if (cycle === 'MONTHLY') return null
  const now = currentPeriod(cycle, today)
  const deadline = periodDeadline(cycle, now)
  return { period: now, deadline, overdue: !done.has(now) && deadline < today }
}

/**
 * 대상이 생긴 업무의 줄(03-decisions 13-346 ③ — "대상이 생기면 다음 기간부터"). `lastAbsentDay` 는 대상이 없다고 마지막으로 본 한국 날짜.
 * 줄의 기간이 그날 뒤에 시작하면 그대로. 아니면 그 기간은 묻지 않는다 — 분기 · 반기 · 연 1회는 지금 기간이 그날 뒤에 시작했으면 지금 기간으로 넘어가고
 * (앞 기간의 기한 지남을 떠안지 않는다), 지금 기간 안이면 줄이 없다(null — "대상 없음" 안 "다음 기간부터"). 매월은 대상 달 하나뿐이라 null.
 */
export function checkTargetAfterAbsent(
  cycle: CheckCycle, today: string, done: ReadonlySet<string>, target: CheckTarget, lastAbsentDay: string,
): CheckTarget | null {
  if (periodStartDay(cycle, target.period) > lastAbsentDay) return target
  if (cycle === 'MONTHLY') return null
  const now = currentPeriod(cycle, today)
  if (now === target.period || periodStartDay(cycle, now) <= lastAbsentDay) return null
  const deadline = periodDeadline(cycle, now)
  return { period: now, deadline, overdue: !done.has(now) && deadline < today }
}

/** 화면의 대상 기간 — "2026/11" · "2026 4분기" · "2026 하반기" · "2026"(screens "정기 점검") */
export function periodLabel(period: string): string {
  const y = period.slice(0, 4)
  if (/^\d{4}-\d{2}$/.test(period)) return `${y}/${period.slice(5, 7)}`
  if (/^\d{4}-Q[1-4]$/.test(period)) return `${y} ${period.slice(6)}분기`
  if (/^\d{4}-H[12]$/.test(period)) return `${y} ${period.endsWith('H1') ? '상반기' : '하반기'}`
  return y
}

/** 대시보드 원이 세는 기한 — 기한까지 며칠 이하인 미완료 줄(03-flows 26 "대시보드", 03-decisions 13-326 ③ · 리뷰 R-278). 고정값 */
export const CHECK_SOON_DAYS = 14

/** 한국 날짜 `YYYY-MM-DD` 에 날수를 더한다 */
function addDays(day: string, n: number): string {
  const [y, m, d] = ymd(day)
  const t = new Date(Date.UTC(y, m - 1, d + n))
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`
}

/** 대시보드 "정기 점검 n건" 이 세는 줄인가 — 미완료이고, 기한이 지났거나 기한까지 14일 이하(13-326 ③) */
export function isCheckDue(row: { done: unknown; overdue: boolean; deadline: string }, today: string): boolean {
  return !row.done && (row.overdue || row.deadline <= addDays(today, CHECK_SOON_DAYS))
}

/** 구획 안 줄 순서(screens "정기 점검" 줄 순서 · 접기, 13-326) — 기한 지남 → 미완료 → 완료. 같은 무리 안은 업무 순서 그대로(안정 정렬) */
export function checkRowRank(row: { done: unknown; overdue: boolean }): number {
  return row.done ? 2 : row.overdue ? 0 : 1
}

/** 완료 창 표 한 줄의 결과(03-flows 26 "보안시스템 정책 검토 줄", 13-314 · 리뷰 R-266) */
export type CheckItemResult = { assetId: string; result: CheckResult; memo: string }

/**
 * 줄마다의 결과를 확인하고 전체 결과를 정한다 — 한 줄이라도 이상 있음이면 `ISSUE`. 이상 있음 줄의 메모가 비었거나 500자를 넘으면
 * 그 줄의 자산 id 와 이유를 돌려준다(앞뒤 공백을 뺀 값으로 본다)
 */
export function itemsOutcome(items: readonly CheckItemResult[]): { result: CheckResult } | { bad: string; why: 'required' | 'tooLong' } {
  for (const it of items) {
    const why = checkMemoError(it.result, it.memo)
    if (why) return { bad: it.assetId, why }
  }
  return { result: items.some((it) => it.result === 'ISSUE') ? 'ISSUE' : 'OK' }
}

/** 사고 대응 모의훈련의 걸린 시간(03-flows 26 "사고 대응 모의훈련 줄" · 리뷰 R-289) — 신고부터 판정까지 분, 내림 */
export function elapsedMinutes(from: Date, to: Date): number {
  return Math.max(0, Math.floor((to.getTime() - from.getTime()) / 60000))
}

/** 걸린 시간 글 — "3시간 20분" · "45분" · "2시간", 1분 미만은 "1분 미만"(03-flows 26) */
export function elapsedText(minutes: number): string {
  if (minutes < 1) return '1분 미만'
  const h = Math.floor(minutes / 60); const m = minutes % 60
  if (h === 0) return `${m}분`
  return m === 0 ? `${h}시간` : `${h}시간 ${m}분`
}
