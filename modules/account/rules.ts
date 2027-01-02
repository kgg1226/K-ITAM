// 순수 함수만 둔다. Prisma·zod·next 를 import 하지 않는다.
// 직무로 사람을 고르는 규칙이 여기 있다 — DB 없이 돌려 확인할 수 있어야 한다.
import type { PersonDto } from '@/modules/directory/reads'
import type { AccountPickDto, AccountStatus, AssignChoicesDto, JobRolePickDto, SeatConnectionDto } from './dto'
import type { IntegrationStatus } from '@/core/domain/integration'
import { isPriceCurrency } from '@/core/domain/price-currency'
import { readMoneyInput, readSeatInput } from '@/core/domain/money-input'
import { isRealDay } from '@/core/domain/day'
import { ko } from './locales/ko'

/**
 * 할당 묶음이 고를 수 있는 것을 만든다. **직무를 그룹으로 쓴다** — 새 표 없이(04-usage-feedback 17).
 *
 * - 퇴사자는 빠진다. 계정을 줄 수 없다.
 * - 직무로 고르는 사람은 **재직자(`ACTIVE`)만**이다. 휴직은 "자산과 계정을 그대로 두는" 상태라(06-glossary)
 *   직무로 해제할 때 함께 풀리면 안 되고, 할당할 때만 넣으면 할당과 해제가 다른 사람을 고른다.
 * - 직무로 들어오지 않는 사람은 수로 알린다 — 직무가 없는 재직자, 휴직자.
 */
export function assignChoicesOf(
  people: Pick<PersonDto, 'id' | 'name' | 'status' | 'jobRoleId' | 'jobRoleName'>[],
): Omit<AssignChoicesDto, 'canEditPlan'> {
  const open = people.filter((p) => p.status !== 'LEFT')
  const roles = new Map<string, JobRolePickDto>()
  let activeWithoutJobRole = 0
  let onLeave = 0

  for (const p of open) {
    if (p.status === 'ON_LEAVE') {
      onLeave += 1
      continue
    }
    if (!p.jobRoleId) {
      activeWithoutJobRole += 1
      continue
    }
    const role = roles.get(p.jobRoleId) ?? {
      jobRoleId: p.jobRoleId, name: p.jobRoleName ?? '', activePersonIds: [],
    }
    role.activePersonIds.push(p.id)
    roles.set(p.jobRoleId, role)
  }

  return {
    jobRoles: [...roles.values()].sort((a, b) => a.name.localeCompare(b.name, 'ko')),
    activeWithoutJobRole,
    onLeave,
  }
}

// ── 직무 기본 라이선스(단계 U-8, 03-flows 21) ──────────────────

/** 직무를 정한 뒤 자동 요청을 만드는 기간(일). 작업이 며칠 멈춰도 놓치지 않을 여유이고, 오래 재직한 사람에게 기본을 새로 더했을 때
 *  요청이 한꺼번에 쏟아지지 않게 하는 경계다(03-flows 21). */
export const JOB_DEFAULT_WINDOW_DAYS = 7

/** 이 시각 이후에 직무가 정해진 사람이 대상이다 — 최근 7일과 자동 요청을 켠 시각 가운데 늦은 쪽(05-questions U8-2 (나)) */
export function jobDefaultSince(now: Date, from: Date): Date {
  const week = new Date(now.getTime() - JOB_DEFAULT_WINDOW_DAYS * 24 * 60 * 60 * 1000)
  return week > from ? week : from
}

/** 부여 근거 — 저장하지 않고 계산한다. 지금 직무의 기본 → 전사 공통 → 개별 부여(05-questions U8-1 (가)) */
export function grantBasisOf(a: { inJobDefaults: boolean; companyWide: boolean }): 'JOB' | 'COMPANY' | 'INDIVIDUAL' {
  if (a.inJobDefaults) return 'JOB'
  if (a.companyWide) return 'COMPANY'
  return 'INDIVIDUAL'
}

// ── 소프트웨어 상세의 계정 목록 — 플랜 칩 · 검색(03-decisions 13-64, 리뷰 R-37) ─────────────────

/** 소프트웨어 상세 계정 목록의 한 쪽 건수 — 20명씩(R-37 완료 조건) */
export const SOFTWARE_ACCOUNT_PAGE_SIZE = 20

/** 플랜 칩 가운데 플랜이 아닌 셋 — 전체 · 공용 · 플랜 없음(관리 전용 계정). 그 밖의 값은 플랜 id 다 */
export const CHIP_ALL = 'all'
export const CHIP_SHARED = 'shared'
export const CHIP_NO_PLAN = 'none'

type ChipRow = {
  isShared: boolean
  planId: string | null
  personName: string | null
  sharedAccountResponsibleName: string | null
  loginId?: string | null
}

export type AccountChipCounts = {
  all: number
  /** 공용 계정 — 플랜이 있어도 여기에 센다(칩끼리 겹치지 않게) */
  shared: number
  /** 플랜 없는 개인 계정(관리 전용 · 내부 시스템) */
  noPlan: number
  /** 플랜 id → 그 플랜의 개인 계정 수. 계정이 없는 플랜도 0 으로 든다 */
  byPlan: Record<string, number>
}

/**
 * 칩마다의 건수. **칩은 서로 겹치지 않는다** — 공용 계정은 "공용" 에만, 개인 계정은 자기 플랜(없으면 "플랜 없음")에만 센다.
 * 그래서 칩의 합이 "전체" 다. 좌석 수(`used` — 좌석을 쓰는 계정)와는 다른 숫자다(03-flows 10).
 */
export function accountChipCounts(rows: readonly ChipRow[], planIds: readonly string[]): AccountChipCounts {
  const byPlan: Record<string, number> = Object.fromEntries(planIds.map((id) => [id, 0]))
  let shared = 0
  let noPlan = 0
  for (const r of rows) {
    if (r.isShared) shared += 1
    else if (r.planId === null) noPlan += 1
    else byPlan[r.planId] = (byPlan[r.planId] ?? 0) + 1
  }
  return { all: rows.length, shared, noPlan, byPlan }
}

/** 주소의 칩 값을 고른다 — 이 소프트웨어의 플랜 id · `shared` · `none` 이 아니면 "전체"(목록에 없는 값은 무시, 04-ui) */
export function pickAccountChip(value: string | undefined, planIds: readonly string[]): string {
  if (value === CHIP_SHARED || value === CHIP_NO_PLAN) return value
  return value !== undefined && planIds.includes(value) ? value : CHIP_ALL
}

/**
 * 칩과 검색어로 거른다. 검색은 **이름 · 로그인 아이디**(공용 계정은 관리 책임자 이름)에 대소문자 없이 들어 있는지 본다.
 * 이름 · 로그인 아이디가 이 사람에게 가려져 오지 않았으면 그 칸으로는 찾아지지 않는다 — 가린 칸으로 거를 수 없다(07-permissions).
 */
export function filterSoftwareAccounts<T extends ChipRow>(rows: readonly T[], chip: string, q: string): T[] {
  const needle = q.trim().toLowerCase()
  return rows.filter((r) => {
    if (chip === CHIP_SHARED ? !r.isShared : chip === CHIP_NO_PLAN ? r.isShared || r.planId !== null : chip !== CHIP_ALL && (r.isShared || r.planId !== chip)) return false
    if (!needle) return true
    return [r.isShared ? r.sharedAccountResponsibleName : r.personName, r.loginId]
      .some((v) => typeof v === 'string' && v.toLowerCase().includes(needle))
  })
}

// ── 쪽을 넘는 선택 · 직무로 고르기(03-decisions 13-82, 리뷰 R-37) ─────────────────

type PoolSource = { id: string; personId: string | null; planId: string | null; version: number; isShared: boolean; status: string }
/**
 * 거른 계정 목록(쪽을 나누기 전)에서 **고를 수 있는 계정**만 가볍게 추린다 — 해제되지 않은 개인 계정. 표의 체크칸이 붙는 줄과 같은 판정이다.
 * 받은 줄에 무엇이 더 있든 **네 칸만** 옮긴다 — 이름 · 로그인 아이디 · 이메일이 따라가지 않게(13-82).
 */
export function accountPool(rows: readonly PoolSource[]): AccountPickDto[] {
  return rows
    .filter((r) => r.status !== 'RELEASED' && !r.isShared && r.personId !== null)
    .map((r) => ({ id: r.id, personId: r.personId!, planId: r.planId, version: r.version }))
}

/** 직무의 재직자가 든 계정 id — 쪽과 관계없이 가벼운 목록 전체에서 고른다. 한 사람이 계정을 여럿 들면 모두 든다 */
export function pickByJobRole(pool: readonly AccountPickDto[], activePersonIds: readonly string[]): string[] {
  const members = new Set(activePersonIds)
  return pool.filter((a) => members.has(a.personId)).map((a) => a.id)
}

/**
 * 고른 것 가운데 **지금도 고를 수 있는 것**과 그중 **다른 쪽의 것** 수. 다시 그려진 뒤(해제 · 다른 사람의 변경) 목록에서 빠진 계정은
 * 선택에서 떨어진다 — 없는 계정을 풀라고 보내지 않게. 순서는 고른 순서다.
 */
export function livePicks(picked: readonly string[], pool: readonly { id: string }[], hereIds: readonly string[]): { ids: string[]; elsewhere: number } {
  const can = new Set(pool.map((a) => a.id))
  const here = new Set(hereIds)
  const ids = picked.filter((id) => can.has(id))
  return { ids, elsewhere: ids.filter((id) => !here.has(id)).length }
}

// ── 플랜의 순서(03-decisions 13-176 ②, 리뷰 R-90 가) ─────────────────

/**
 * "첫 플랜" 과 플랜을 늘어놓는 모든 목록의 순서 — 순서 값(`order`) 오름 → 같으면 먼저 만든 플랜(`createdAt`) → id.
 * **이름은 보지 않는다** — 이름 가나다 순이면 플랜을 하나 더할 때 기본으로 붙는 플랜(라이선스 부여 · 직무 기본 · 할당 묶음의
 * 처음 값 · "첫 플랜 외 n")이 말없이 바뀌었다(QA 순회 2026-12-04 둘째 #4). service 가 이 열쇠로 정렬 하나(`PLAN_ORDER`)를
 * 만들어 플랜을 읽는 모든 곳에 쓴다 — 곳마다 다시 적지 않는다.
 */
export const PLAN_ORDER_KEYS = ['order', 'createdAt', 'id'] as const

// ── 소프트웨어 삭제가 막히는 까닭(03-decisions 13-176 ⑦, 리뷰 R-90 다) ─────────────────

/**
 * 걸린 것을 **다 센 뒤** 한 문장으로 — "삭제할 수 없습니다 — 플랜 n개 · 계정 n개 · 요청 n건 · 직무 기본 n개 · 계약 대상 · 비용 기록" 에서 걸린 것만.
 * 예전에는 하나씩 막아, 플랜을 지우고 다시 누르면 계정으로 · 그다음 계약 대상으로 막혔다. 걸린 것이 없으면 `null`.
 * 플랜은 기본 플랜을 세지 않는다 — 계정이 없으면 함께 지운다(13-123). 비용 기록은 이 달보다 앞선 달 줄만(13-121 ③).
 */
export function softwareDeleteBlocked(c: {
  plans: number; accounts: number; requests: number; jobDefaults: number; contractTargets: number; pastCost: number
}): string | null {
  const parts = [
    c.plans > 0 ? ko.deleteBlockPlans(c.plans) : null,
    c.accounts > 0 ? ko.deleteBlockAccounts(c.accounts) : null,
    // 요청은 처리가 끝난 것도 센다 — 기록이라 함께 지우지 않는다(13-428 ⑥ · 리뷰 R-386)
    c.requests > 0 ? ko.deleteBlockRequests(c.requests) : null,
    c.jobDefaults > 0 ? ko.deleteBlockJobDefaults(c.jobDefaults) : null,
    c.contractTargets > 0 ? ko.deleteBlockTarget : null,
    c.pastCost > 0 ? ko.deleteBlockPastCost : null,
  ].filter((p): p is string => p !== null)
  return parts.length > 0 ? ko.deleteSoftwareBlocked(parts) : null
}

// ── 플랜 추가 · 수정 칸이 보내는 본문(리뷰 R-37) ─────────────────

export type PlanFormValues = { name: string; seatTotal: string; unitPrice: string; currency: string; unitPriceMonths: number }

/**
 * 플랜 칸의 값을 api 본문으로. **좌석 상한을 비우면 `null`(무제한)이다 — 0 과 뜻이 다르다**(03-flows 10).
 * 단가를 비우면 통화 · 단가 기준도 비운다(단가와 짝, 02-data-model).
 *
 * **단가 칸이 숨김인 사람(`software.planPrice`)이 고칠 때는 단가 칸들을 보내지 않는다.** 보내면 빈 칸이 `null` 로 가서
 * 볼 수 없는 단가를 지운다 — 예전 칸이 그랬다. 새로 만들 때는 api 가 칸을 요구하므로 `null` 을 보낸다.
 *
 * **고칠 때 단가 칸이 받지 않는 통화가 이미 저장돼 있고 그대로 두었으면 통화를 보내지 않는다**(`currencyWas`, 03-decisions
 * 13-176 ③ · 리뷰 R-90 라) — api 는 KRW 와 고시 통화만 받으므로, 보내면 좌석 상한만 고쳐도 막힌다. 저장된 통화는 바꾸지 않는다.
 */
export function planBody(
  f: PlanFormValues, o: { showPrice: boolean; editing: boolean; currencyWas?: string | null },
): Record<string, unknown> {
  // 시트 수 · 단가는 표시 형식(쉼표 · 기호)을 해석한다. 해석할 수 없으면 그대로 보내 api 가 거절한다 — 상한 없음(null)으로 바꾸지 않는다(13-440)
  const base = { name: f.name.trim(), seatTotal: readSeatInput(f.seatTotal) }
  if (!o.showPrice) return o.editing ? base : { ...base, unitPrice: null, currency: null }
  const unitPrice = readMoneyInput(f.unitPrice, { currency: f.currency }) || null
  const keepCurrency = o.editing && unitPrice !== null && f.currency === o.currencyWas && !isPriceCurrency(f.currency)
  return {
    ...base, unitPrice, ...(keepCurrency ? {} : { currency: unitPrice ? f.currency : null }),
    unitPriceMonths: unitPrice ? f.unitPriceMonths : null,
  }
}

// ── 직무 기본 라이선스의 모양(03-decisions 13-93, 리뷰 R-42) ─────────────────

export type JobDefaultItem = { softwareId: string; planId: string | null }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
/** 한 번에 받는 줄의 상한 — 등록된 소프트웨어 수와 견주기 전에 터무니없이 긴 값을 먼저 버린다 */
export const JOB_DEFAULT_MAX_ITEMS = 500

/**
 * 직무 추가 칸이 `extra.account` 로 보낸 값을 읽는다 — `[{ softwareId, planId }]`. **모양이 틀리면 `null`** 이고 부르는 쪽이
 * `Invalid` 로 막는다. 아무것도 고르지 않았으면(값이 없거나 빈 목록) 빈 목록이다. 뜻(전사 공통 · 플랜의 주인 · 권한)은 service 가 본다.
 */
export function parseJobDefaultItems(value: unknown): JobDefaultItem[] | null {
  if (value === undefined || value === null) return []
  if (!Array.isArray(value) || value.length > JOB_DEFAULT_MAX_ITEMS) return null
  const out: JobDefaultItem[] = []
  for (const v of value) {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) return null
    const keys = Object.keys(v)
    if (keys.some((k) => k !== 'softwareId' && k !== 'planId')) return null
    const { softwareId, planId } = v as Record<string, unknown>
    if (typeof softwareId !== 'string' || !UUID.test(softwareId)) return null
    if (planId !== undefined && planId !== null && (typeof planId !== 'string' || !UUID.test(planId))) return null
    out.push({ softwareId, planId: typeof planId === 'string' ? planId : null })
  }
  return out
}

/**
 * 퇴사 정리 상자의 "해제할 계정"(03-decisions 13-161 · 리뷰 R-68, 03-flows 10 "퇴사와 계정 회수") — 그 사람이 사용자인 **해제 전** 계정.
 * 비활성(`SUSPENDED`)도 든다 — 비활성은 해제가 아니다(SaaS 쪽에 계정이 남는다). 공용 계정은 사용자가 없어 빠진다(맡은 것의 몫).
 */
export function leaveAccountsOf<T extends { isShared: boolean; status: AccountStatus }>(rows: readonly T[]): T[] {
  return rows.filter((r) => !r.isShared && r.status !== 'RELEASED')
}

/** 퇴사 정리 상자의 "맡은 것" 가운데 공용 계정 — 책임자로 맡은 해제 전 공용 계정(해제된 계정은 맡을 일이 없다, `listManagedShared` 와 같다) */
export function leaveSharedOf<T extends { isShared: boolean; status: AccountStatus }>(rows: readonly T[]): T[] {
  return rows.filter((r) => r.isShared && r.status !== 'RELEASED')
}

// ── 도입 보안 검토(03-flows 35, 03-decisions 13-285 · 리뷰 R-239) ──────────────

/** 검토 결론 — 06-glossary `SoftwareReviewResult` */
export const SOFTWARE_REVIEW_RESULTS = ['APPROVED', 'CONDITIONAL', 'ON_HOLD'] as const
export type SoftwareReviewResult = (typeof SOFTWARE_REVIEW_RESULTS)[number]

export function isSoftwareReviewResult(v: unknown): v is SoftwareReviewResult {
  return typeof v === 'string' && (SOFTWARE_REVIEW_RESULTS as readonly string[]).includes(v)
}

/** 검토 문서 상한 — 첨부와 같은 10MB(03-flows 16) */
export const SOFTWARE_REVIEW_FILE_MAX_BYTES = 10 * 1024 * 1024

/** 목록 "보안 검토" 선택 칸의 값(`?review=`) — 검토 없음 · 조건부 · 보류(가장 늦은 기록의 결론 기준) */
export const REVIEW_FILTERS = ['none', 'conditional', 'hold'] as const
export type ReviewFilter = (typeof REVIEW_FILTERS)[number]

export function reviewFilterOf(v: string | undefined | null): ReviewFilter | undefined {
  return (REVIEW_FILTERS as readonly string[]).includes(v ?? '') ? (v as ReviewFilter) : undefined
}

/** 필터 값 → 가장 늦은 기록의 결론(검토 없음은 null) */
export const REVIEW_FILTER_RESULT: Readonly<Record<ReviewFilter, SoftwareReviewResult | null>> = {
  none: null, conditional: 'CONDITIONAL', hold: 'ON_HOLD',
}

/** 검토일 검사 — 날짜 형식 · 미래 날짜. 맞으면 null */
export function reviewDayError(day: string, today: string): 'shape' | 'future' | null {
  if (!isRealDay(day)) return 'shape'
  return day > today ? 'future' : null
}

/** 정기 점검 "도입 소프트웨어 재검토" 건수 — 소프트웨어마다 가장 늦은 결론(없으면 null)을 받아 센다 */
export function countSoftwareReviews(latest: readonly (SoftwareReviewResult | null)[]): { software: number; noReview: number; conditional: number } {
  return {
    software: latest.length,
    noReview: latest.filter((r) => r === null).length,
    conditional: latest.filter((r) => r === 'CONDITIONAL').length,
  }
}

/**
 * 소프트웨어 등록 · 수정 창의 "연동 라이선스" 칸을 그릴 플랜(03-decisions 13-351 ①) — 칸 값(`choices`)이 있고
 * (기능 켜짐 · 연결 정보 있음) 플랜이 기본 플랜 하나뿐일 때만 그 플랜. 플랜이 둘 이상이면 플랜 수정 칸에서 본다(③).
 * 등록(`plans` 가 null — 아직 플랜이 없음)은 기본 플랜 하나가 저절로 생기므로 칸 값만 본다. 그리지 않으면 null
 */
export function softwareSeatSkuOf<T>(
  choices: T | null,
  plans: readonly { id: string; isDefault: boolean }[] | null,
): { choices: T; planId: string | null } | null {
  if (choices === null) return null
  if (plans === null) return { choices, planId: null }
  return plans.length === 1 && plans[0]!.isDefault ? { choices, planId: plans[0]!.id } : null
}

/**
 * 업무 도구 줄 하나(Google Workspace · Microsoft 365)의 상태를 R-314 한 틀 꼴로(리뷰 R-315 · 리뷰 450). 한 틀의 등록(`seat`)은
 * 두 공급자를 합친 값 하나라, 공급자마다 그리는 줄은 이 함수로 같은 꼴을 만든다 — 연결 정보 없음 · 실패 중 · 연결됨 · 기록 없음
 */
export function seatStatusOf(l: Pick<SeatConnectionDto, 'provider' | 'connection' | 'lastOk' | 'failDays'>): IntegrationStatus {
  const key = `seat-${l.provider.toLowerCase()}`
  if (!l.connection) return { key, state: 'NOT_SET', lastOkAt: null, failDays: 0 }
  if (l.failDays > 0) return { key, state: 'FAILING', lastOkAt: l.lastOk?.at ?? null, failDays: l.failDays }
  if (l.lastOk) return { key, state: 'CONNECTED', lastOkAt: l.lastOk.at, failDays: 0 }
  return { key, state: 'NO_HISTORY', lastOkAt: null, failDays: 0 }
}

/**
 * 업무 도구 연결 정보 삭제 창의 한 줄(13-383 ③ 보충 · 리뷰 R-316). `intune` 은 "Microsoft" 줄에서 Intune 이 화면 값을 쓸 때만 있다
 * (`.env` 값 없음 · PC 관리 갈래 있음). 다른 앱 등록도 같은 암호문이라 연결 정보와 함께 지워진다.
 */
export function seatDeleteLine(intune: { saved: boolean } | null): string {
  if (!intune) return ko.seatConnDeleteLine
  return intune.saved ? ko.msDeleteLineSeparate : ko.msDeleteLinePc
}
