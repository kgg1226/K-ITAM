// 순수 함수만 둔다. Prisma·zod·next 를 import 하지 않는다.
import { judgeLost, lostText } from '@/core/domain/csv/lost'
import type { CsvEncoding } from '@/core/domain/csv/decode'
import { daysBetween, dayOf, dayToDate, isRealDay, readImportDay, shiftDays } from '@/core/domain/day'
import { headerIndex, headerKey, unknownColumns, type UnknownColumn } from '@/core/domain/csv/header'
import { sheetErrorsOf } from '@/core/domain/csv/sheet-error'
import { TransitionDenied } from '@/core/domain/errors'
import type { Cia, CiaCriteria, CriteriaRow, Grade, PersonDto, PersonEmployment, PersonStatus } from './dto'
import { ko } from './locales/ko'

export const GRADES: Grade[] = [1, 2, 3]

export function isGrade(v: unknown): v is Grade {
  return v === 1 || v === 2 || v === 3
}

export function isCia(v: { c: unknown; i: unknown; a: unknown }): v is Cia {
  return isGrade(v.c) && isGrade(v.i) && isGrade(v.a)
}

/**
 * 퇴사로 바꿀 수 있는지. 받는 수는 회수 접수하지 않은 자산(사용 중 · 수리 중)이다(03-decisions 13-155).
 * 남아 있으면 막는다 — 기기를 받지 않은 채 퇴사 처리되면 그 기기를 찾을 실마리가 끊긴다.
 */
export function canMarkLeft(assetCount: number): boolean {
  return assetCount === 0
}

/**
 * 상태 전이. 퇴사에서 나가는 길은 여기 두지 않는다 — 퇴사 되돌리기는 시스템 운영자만, 파기 전에만, 사유를 받아
 * 따로 한다(service `revertPersonLeft`, 01-structure R-23).
 */
export function canChangeStatus(from: PersonStatus, to: PersonStatus): boolean {
  if (from === to) return false
  if (from === 'LEFT') return false
  return true
}

const PERSON_STATUSES: readonly PersonStatus[] = ['ACTIVE', 'ON_LEAVE', 'LEFT']

/**
 * 상태를 바꿀 수 없을 때 던질 오류. 코드만 싣는다 — 문장은 core/locales `transitionText` 가 api 응답에서 만든다(리뷰 50).
 * "그 상태로 바꿀 수 있는 상태" 는 `canChangeStatus` 에서 뽑는다 — 규칙을 두 곳에 적지 않는다.
 */
export function statusDenied(from: PersonStatus, to: PersonStatus): TransitionDenied {
  return new TransitionDenied('person', to, from, PERSON_STATUSES.filter((s) => canChangeStatus(s, to)))
}

/** 퇴사 되돌리기 사유의 최대 길이(01-structure R-23). service · api · 화면이 같은 값을 쓴다. */
export const REVERT_REASON_MAX = 200

/**
 * 파기 예정일 기본값. 퇴사일로부터 보유기간이 지난 날.
 * 날짜 계산만 하고 저장은 service 가 한다.
 */
export function retainUntilFrom(leftOn: Date, months: number): string {
  const y = leftOn.getUTCFullYear()
  const m = leftOn.getUTCMonth() + months
  // 1월 31일 + 1개월을 그대로 두면 3월 3일로 굴러간다. 그 달의 마지막 날로 맞춘다.
  const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate()
  const d = new Date(Date.UTC(y, m, Math.min(leftOn.getUTCDate(), lastDay)))
  return dayOf(d)!
}

/**
 * 보유기간 기본값(03-flows 18 "보유기간 기본 12개월"). 퇴사 칸이 채워 여는 날과, 칸이 비어 왔을 때 서버가 정하는 날이
 * **이 값 하나**를 쓴다(03-decisions 13-172 ②) — 값을 두 벌 두지 않는다.
 */
export const RETAIN_MONTHS = 12

/** 오늘(한국 날짜 'YYYY-MM-DD')에 퇴사하면 정해지는 파기 예정일 — 퇴사 칸을 열 때 채우는 값이고, 서버의 기본값이다. */
export function defaultRetainUntil(today: string): string {
  return retainUntilFrom(dayToDate(today), RETAIN_MONTHS)
}

/**
 * 파기 예정일의 가장 이른 날 — **내일**(03-decisions 13-172 ②). 오늘 · 지난 날을 받으면 퇴사와 파기가 같은 날 끝나
 * 퇴사 되돌리기(R-23)를 쓸 틈이 없다. 날짜 칸의 `min` 과 서버의 거부가 이 함수 하나를 쓴다.
 */
export function earliestRetainDay(today: string): string {
  return shiftDays(today, 1)
}

/** 파기 예정일이 가장 이른 날(내일)보다 이른가. 'YYYY-MM-DD' 끼리는 글자 순서가 날짜 순서다. */
export function isRetainTooEarly(retainUntil: string, today: string): boolean {
  return retainUntil < earliestRetainDay(today)
}

// ── 사람 등급 이어 갱신(03-decisions 13-158, 03-flows 166) ──────────────────

/**
 * 직무를 바꿔 저장한 응답에서 화면이 할 일. 바꾼 건수(`regraded`)는 알림으로 보이고, 버전 충돌로 건너뛴 건(`skipped`)이 있으면 남은 수를
 * 다시 읽어 "남은 건 이어 갱신" 줄을 띄운다 — 바꾼 건수만 보고 건너뛴 건을 버리지 않는다(리뷰 102).
 */
export function regradeOutcome(out: { regraded?: number; skipped?: number }): { regraded: number; checkPending: boolean } {
  return { regraded: out.regraded ?? 0, checkPending: (out.skipped ?? 0) > 0 }
}

/** 정보 수정을 저장한 뒤 칸을 그대로 둘지 — 바꾼 건이나 남은 건이 있으면 두어 알림 · 이어 갱신 줄을 보인다. 둘 다 없으면 머리로 돌아간다 */
export function keepEditOpen(regraded: number, pending: number): boolean {
  return regraded > 0 || pending > 0
}

/** "남은 건 이어 갱신" 줄을 보일지 — `directory` 수정 권한이 있고 남은 건이 1 이상일 때(13-158). 이어 갱신 api 가 같은 권한을 본다 */
export function showRegradeLine(canManage: boolean, pending: number | null | undefined): boolean {
  return canManage && (pending ?? 0) > 0
}

/** 등급이 올라가는 방향인지. 알림 문구를 가르는 데 쓴다. */
export function isUpgrade(before: Cia, after: Cia): boolean {
  return after.c + after.i + after.a > before.c + before.i + before.a
}

// ── CIA 점수 기준 문구(03-decisions 7-7, 단계 U-8) ──────────────────

/** 기준 문구 한 칸의 최대 길이(screens.md "직무 및 보안 등급"). service · api · 화면이 같은 값을 쓴다. */
export const CRITERIA_MAX = 120
/** 표의 줄 — 뜻, 3 · 2 · 1점. 화면의 줄 순서와 같다 */
export const CRITERIA_ROWS: readonly CriteriaRow[] = ['meaning', '3', '2', '1']
const DIMS = ['c', 'i', 'a'] as const

/** 기본 문구 — screens.md 직무 및 보안 등급의 표. `app_setting.ciaCriteria` 가 비면 이것이다. */
export const DEFAULT_CRITERIA: CiaCriteria = Object.fromEntries(
  DIMS.map((d) => [d, Object.fromEntries(CRITERIA_ROWS.map((r, i) => [r, ko.aboutRows[i]![d]]))]),
) as CiaCriteria

/**
 * 저장값을 화면에 쓸 기준 문구로. **칸마다** 저장값이 글자이고 비어 있지 않으면 그것, 아니면 기본 문구다 — 저장값의 모양이
 * 어긋나도(칸이 빠졌거나 글자가 아님) 표는 늘 열두 칸이 찬다.
 */
export function criteriaOf(raw: unknown): CiaCriteria {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  return Object.fromEntries(DIMS.map((d) => {
    const col = (obj[d] && typeof obj[d] === 'object' ? obj[d] : {}) as Record<string, unknown>
    return [d, Object.fromEntries(CRITERIA_ROWS.map((r) => {
      const v = col[r]
      return [r, typeof v === 'string' && v.trim() ? v.trim() : DEFAULT_CRITERIA[d][r]]
    }))]
  })) as CiaCriteria
}

/** 고친 기준 문구가 맞는지 — 칸이 비었거나 120자를 넘으면 그 칸의 이름과 함께 알린다. 맞으면 null */
export function checkCriteria(input: CiaCriteria): string | null {
  for (const d of DIMS) {
    for (const r of CRITERIA_ROWS) {
      const v = input[d]?.[r]?.trim() ?? ''
      const where = `${ko.aboutHead[d]} · ${ko.aboutRows[CRITERIA_ROWS.indexOf(r)]!.label}`
      if (!v) return `${where} 칸이 비었습니다.`
      if (v.length > CRITERIA_MAX) return `${where} 칸은 ${CRITERIA_MAX}자까지입니다.`
    }
  }
  return null
}

/** 기본 문구와 같은가 — 같으면 저장값을 비운다(기본 문구로 되돌린 것과 같다) */
export function isDefaultCriteria(input: CiaCriteria): boolean {
  return DIMS.every((d) => CRITERIA_ROWS.every((r) => input[d][r].trim() === DEFAULT_CRITERIA[d][r]))
}

// ── 같은 이름의 조직(03-decisions 13-178, 리뷰 R-93) ──────────────────

/** 이름 겹침을 따질 때 쓰는 조직 한 줄 — 조직도 노드 · 조직 표의 행 어느 쪽이든 이 셋만 본다 */
export type OrgNameRow = { id: string; parentId: string | null; name: string }

/** 조직 이름의 비교 값 — 앞뒤 공백만 뺀다. 대소문자는 가린다(02-data-model org) */
export function orgNameKey(name: string): string {
  return name.trim()
}

/**
 * 같은 상위(최상위끼리 포함) 아래 이 이름을 이미 쓴 **다른** 조직. 없으면 null. 만들기 · 이름 바꾸기 · 상위 옮기기에서 service 가
 * 같은 트랜잭션 안에 부른다(13-178). `id` 는 고치는 조직 자신 — 자기 자신은 겹침이 아니다. 만들 때는 빼고 부른다.
 */
export function findSiblingNamed(
  rows: readonly OrgNameRow[], target: { id?: string; parentId: string | null; name: string },
): OrgNameRow | null {
  const key = orgNameKey(target.name)
  return rows.find((r) => r.id !== target.id && r.parentId === target.parentId && orgNameKey(r.name) === key) ?? null
}

/** 같은 상위 아래 이름이 겹친 조직의 수 — 겹친 무리의 조직을 모두 센다("개발팀" 둘이면 2). 조직도 머리의 알림 줄이 쓴다(screens 조직) */
export function countSiblingDupes(rows: readonly OrgNameRow[]): number {
  const groups = new Map<string, number>()
  for (const r of rows) {
    const k = `${r.parentId ?? ''}\u0000${orgNameKey(r.name)}`
    groups.set(k, (groups.get(k) ?? 0) + 1)
  }
  return [...groups.values()].filter((n) => n > 1).reduce((sum, n) => sum + n, 0)
}

/** 경로 글의 이음표 — "본사 › 운영팀"(screens 조직 "같은 이름") */
export const ORG_PATH_SEP = ' › '

/**
 * 조직을 고르는 칸 · 조직도 · 필터에 적을 글(screens 조직 "같은 이름", 13-178). 이름이 원장 전체에서 **둘 이상**인 조직만 맨 위부터의
 * 경로("본사 › 운영팀")이고, 나머지는 이름 그대로다. 상위 관계가 끊겨 있거나 돌면 닿은 데까지만 적는다.
 */
export function orgLabels(rows: readonly OrgNameRow[]): Map<string, string> {
  const byId = new Map(rows.map((r) => [r.id, r]))
  const counts = new Map<string, number>()
  for (const r of rows) counts.set(orgNameKey(r.name), (counts.get(orgNameKey(r.name)) ?? 0) + 1)
  const out = new Map<string, string>()
  for (const r of rows) {
    const name = orgNameKey(r.name)
    if ((counts.get(name) ?? 0) < 2) { out.set(r.id, name); continue }
    const path = [name]
    const seen = new Set([r.id])
    let up = r.parentId ? byId.get(r.parentId) : undefined
    while (up && !seen.has(up.id)) {
      seen.add(up.id)
      path.unshift(orgNameKey(up.name))
      up = up.parentId ? byId.get(up.parentId) : undefined
    }
    out.set(r.id, path.join(ORG_PATH_SEP))
  }
  return out
}

/**
 * 직무 및 보안 등급의 빈 목록 · 오른쪽 안내(리뷰 R-136, 03-decisions 13-230 과 같은 원칙).
 * `job_grade` 수정 권한이 없으면 "직무 추가" · "고칩니다" 를 말하지 않는다 — 직무가 없으면 왼쪽 한 줄만, 있으면 보기 안내.
 */
export function roleHintKeys(canManage: boolean, hasRoles: boolean): { empty: 'roleEmpty' | 'roleEmptyView'; side: 'rolePickHint' | 'rolePickHintView' | null } {
  if (canManage) return { empty: 'roleEmpty', side: 'rolePickHint' }
  return { empty: 'roleEmptyView', side: hasRoles ? 'rolePickHintView' : null }
}

/** 직무 막대의 범주색 개수 — 사람 수 순 앞 여섯, 나머지는 회색 "그 외 n개"(design-system "차트", 시안 README 공통 4) */
export const JOB_BARS_MAX = 6
/** 조직별 재직자 칩 — 열 개를 넘으면 앞 아홉 개와 "그 외 n곳"(시안 README 임직원) */
export const ORG_CHIPS_MAX = 10

export type PeopleFigures = {
  total: number
  counts: Record<PersonStatus, number>
  /** 재직자 직무 막대 — `person.job` 이 숨김이면 null(카드째 뺀다). 회색 줄(그 외 · 직무 없음)은 끝에 */
  jobs: { id: string | null; name: string | null; n: number; kind: 'job' | 'other' | 'none'; folded?: number }[] | null
  /**
   * 조직별 재직자 칩 — 하위 조직을 포함한 인원(퇴사자만 뺌, 13-44 · 13-235) 순. 조직도 막대와 같은 `peopleCount` 를 쓴다.
   * `id` 가 null 이면 조직 없음, `folded` 가 있으면 "그 외 n곳". 상위 · 하위 조직이 함께 나오므로 칩의 합은 재직자 수보다 클 수 있다
   */
  orgs: { id: string | null; name: string | null; n: number | null; folded?: number }[]
  /** 보유 자산 합 · 자산 없는 재직자 — `asset.holder` 가 숨김이면 null */
  assets: { held: number; none: number } | null
}

const byCount = <T extends { n: number; name: string | null }>(a: T, b: T) =>
  b.n - a.n || (a.name ?? '').localeCompare(b.name ?? '', 'ko')

/**
 * 임직원 목록 위 세 카드의 값(리뷰 R-158). 서버가 준 줄(dto)만으로 센다 — 새 값을 만들지 않는다.
 * 직무 · 조직 카드는 재직자 기준(시안 "재직자 n명 기준"), 보유 자산은 줄마다 온 보유 자산 수의 합이다.
 */
export function peopleFigures(
  people: readonly PersonDto[],
  show: { job: boolean; assets: boolean },
  orgRows: readonly { id: string; name: string; n: number }[] = [],
): PeopleFigures {
  const counts: Record<PersonStatus, number> = { ACTIVE: 0, ON_LEAVE: 0, LEFT: 0 }
  for (const p of people) counts[p.status] += 1
  const total = people.length
  const order: PersonStatus[] = ['ACTIVE', 'ON_LEAVE', 'LEFT']
  const active = people.filter((p) => p.status === 'ACTIVE')

  let jobs: PeopleFigures['jobs'] = null
  if (show.job) {
    const m = new Map<string, { id: string; name: string; n: number }>()
    let none = 0
    for (const p of active) {
      if (!p.jobRoleId) { none += 1; continue }
      const row = m.get(p.jobRoleId) ?? { id: p.jobRoleId, name: p.jobRoleName ?? '', n: 0 }
      row.n += 1
      m.set(p.jobRoleId, row)
    }
    const sorted = [...m.values()].sort(byCount)
    // 일곱 개 이상이면 앞 여섯 + 회색 한 줄 — 딱 일곱이어도 묶는다(공통 4 "일곱 개 이상")
    const head = sorted.length > JOB_BARS_MAX ? sorted.slice(0, JOB_BARS_MAX) : sorted
    const rest = sorted.slice(head.length)
    jobs = [
      ...head.map((r) => ({ ...r, kind: 'job' as const })),
      ...(rest.length ? [{ id: null, name: null, n: rest.reduce((s, r) => s + r.n, 0), kind: 'other' as const, folded: rest.length }] : []),
      ...(none ? [{ id: null, name: null, n: none, kind: 'none' as const }] : []),
    ]
  }

  // 조직 칩 — 숫자는 조직도와 같은 하위 조직 포함 인원(`listOrgTree` 의 `peopleCount`, R-160). 0명 조직은 칩이 없다
  const om: { id: string | null; name: string | null; n: number }[] = orgRows.filter((r) => r.n > 0).map((r) => ({ ...r }))
  // 조직 없음도 같은 사람 기준(퇴사자만 뺌)
  const noOrg = people.filter((p) => p.status !== 'LEFT' && !p.orgId).length
  if (noOrg) om.push({ id: null, name: null, n: noOrg })
  // 조직 없음은 끝에(직무 없음과 같은 자리)
  const orgSorted = [...om].sort((a, b) => Number(a.id === null) - Number(b.id === null) || byCount(a, b))
  const orgs: PeopleFigures['orgs'] = orgSorted.length > ORG_CHIPS_MAX
    // "그 외 n곳" 은 숫자 없이 — 상위 · 하위 조직 인원이 겹쳐 더한 값이 사람 수가 아니다(R-160)
    ? [...orgSorted.slice(0, ORG_CHIPS_MAX - 1), { id: null, name: null, n: null, folded: orgSorted.length - (ORG_CHIPS_MAX - 1) }]
    : orgSorted

  const assets = show.assets
    ? { held: people.reduce((s, p) => s + (p.assetCount ?? 0), 0), none: active.filter((p) => (p.assetCount ?? 0) === 0).length }
    : null

  return { total, counts, jobs, orgs, assets }
}

/** 전체에서 차지하는 비율(%) — 반올림, 전체가 0 이면 null(비율을 적지 않는다) */
export function sharePct(part: number, total: number): number | null {
  return total > 0 ? Math.round((part / total) * 100) : null
}

export type OrgSplitPart = { id: string | null; name: string | null; n: number; kind: 'org' | 'other' | 'direct'; folded?: number }

/**
 * 조직도 상세의 "구성원 n명의 소속"(리뷰 R-159, 시안 OrgInfo) — 바로 아래 하위 조직마다 하위 포함 인원(퇴사자 제외, 13-44),
 * 그리고 이 조직에 바로 속한 사람(전체에서 하위 조직 인원을 뺀 값). 하위 조직은 인원 순 앞 여섯까지(범주색), 나머지는 "그 외 n곳",
 * 바로 속한 사람은 맨 끝. 인원이 0 인 하위 조직도 남긴다(범례에 0).
 */
/** 조직도 나무의 조직마다 하위 조직 포함 인원(`peopleCount`). 임직원 화면 조직 칩이 조직도와 같은 숫자를 쓰게 한다(R-160) */
export function orgPeopleCounts(nodes: readonly { id: string; peopleCount: number; children: readonly unknown[] }[]): Map<string, number> {
  const out = new Map<string, number>()
  const walk = (ns: readonly { id: string; peopleCount: number; children: readonly unknown[] }[]) => {
    for (const n of ns) { out.set(n.id, n.peopleCount); walk(n.children as typeof ns) }
  }
  walk(nodes)
  return out
}

export function orgSplit(node: { peopleCount: number; children: readonly { id: string; name: string; peopleCount: number }[] }): OrgSplitPart[] {
  const kids = [...node.children]
    .map((c) => ({ id: c.id, name: c.name, n: c.peopleCount }))
    .sort((a, b) => b.n - a.n || a.name.localeCompare(b.name, 'ko'))
  const head = kids.length > JOB_BARS_MAX ? kids.slice(0, JOB_BARS_MAX) : kids
  const rest = kids.slice(head.length)
  const direct = Math.max(0, node.peopleCount - kids.reduce((s, k) => s + k.n, 0))
  return [
    ...head.map((k) => ({ ...k, kind: 'org' as const })),
    ...(rest.length ? [{ id: null, name: null, n: rest.reduce((s, k) => s + k.n, 0), kind: 'other' as const, folded: rest.length }] : []),
    { id: null, name: null, n: direct, kind: 'direct' as const },
  ]
}

// ── 임직원 가져오기(03-flows 14-1, 03-decisions 13-240, 리뷰 R-176) ──────────────

/** 가져오기 열 — 이 순서로 예시 파일을 만든다. 파일의 열 순서는 달라도 된다 */
export const PEOPLE_IMPORT_COLUMNS = ['이름', '이메일', '조직', '직책', '직무'] as const
export type PeopleImportColumn = (typeof PEOPLE_IMPORT_COLUMNS)[number]

/** 선택 열(03-flows 14-1, 리뷰 R-254) — 머리글에 없으면 그 칸은 바꾸지 않는다. 예시 파일에는 함께 싣는다 */
export const PEOPLE_IMPORT_OPTIONAL = ['고용형태', '소속업체', '종료예정일'] as const
export type PeopleImportOptional = (typeof PEOPLE_IMPORT_OPTIONAL)[number]
export type PeopleImportAt = Record<PeopleImportColumn, number> & Partial<Record<PeopleImportOptional, number>>

/** 칸 길이 상한 — 임직원 추가 칸 · api 와 같다(이름 60 · 이메일 120 · 직책 40) */
export const PEOPLE_IMPORT_MAX = { name: 60, email: 120, title: 40 } as const

/** 이메일 모양 — 공백 없이 `무엇@무엇.무엇`. 실제 수신 여부는 보지 않는다 */
const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** 예시 파일 이름 — `임직원 가져오기 예시_<YYYY-MM-DD>.csv`(03-flows 14-1) */
export function peopleTemplateFilename(today: string): string {
  return `임직원 가져오기 예시_${today}.csv`
}

/** 예시 두 줄 — `example.com` 과 지어낸 이름만(13-150). 조직 · 직무는 예시 이름이다 */
export const PEOPLE_TEMPLATE_ROWS: readonly (readonly string[])[] = [
  ['이서윤', 'seoyun.lee@example.com', '인사팀', '매니저', '인사 담당', '임직원', '', ''],
  ['박도현', 'dohyun.park@example.com', '본사 > 개발1팀', '', '개발자', '외부 인력', '예시파트너스', '2027-06-30'],
]

/** 머리글을 열 위치로. 빠진 열이 있으면 그 이름들. 모르는 열은 가져오지 않고 `unknown` 으로 알린다(리뷰 R-415) */
export function readPeopleHeader(cells: readonly string[], rows: readonly (readonly string[])[] = []): { at: PeopleImportAt; unknown: UnknownColumn[] } | { missing: PeopleImportColumn[] } {
  // 공백을 지우고 비교한다 — 화면과 같은 "고용 형태" 도 `고용형태` 열이다(flows/integrity 14, 리뷰 R-374)
  const names = cells.map(headerKey)
  const at = {} as PeopleImportAt
  for (const col of PEOPLE_IMPORT_OPTIONAL) {
    const i = headerIndex(names, col)
    if (i >= 0) at[col] = i
  }
  const missing: PeopleImportColumn[] = []
  for (const col of PEOPLE_IMPORT_COLUMNS) {
    const i = headerIndex(names, col)
    if (i < 0) missing.push(col)
    else at[col] = i
  }
  return missing.length > 0 ? { missing } : { at, unknown: unknownColumns(cells, Object.values(at), [], rows) }
}

/** 조직 칸의 비교 값 — 경로 구분은 `>` 와 `›` 모두(flows/integrity 14-1, 13-418 ②), 앞뒤 공백을 맞춘다 */
export function orgCellKey(v: string): string {
  return v.split(/[>›]/).map((p) => p.trim()).filter(Boolean).join(ORG_PATH_SEP)
}

/**
 * 조직 칸에서 조직 id 를 찾는 표. 칸에 적을 수 있는 것 — 화면의 조직 글(`orgLabels`: 이름이 하나면 이름, 여럿이면 경로)과
 * 맨 위부터의 전체 경로. 이름이 여럿인 조직을 이름만 적으면 `ambiguous`(03-flows 14-1).
 */
export function orgLookup(rows: readonly OrgNameRow[]): { byKey: Map<string, string>; ambiguous: Set<string> } {
  const byId = new Map(rows.map((r) => [r.id, r]))
  const labels = orgLabels(rows)
  const byKey = new Map<string, string>()
  const names = new Map<string, number>()
  for (const r of rows) names.set(orgNameKey(r.name), (names.get(orgNameKey(r.name)) ?? 0) + 1)
  for (const r of rows) {
    byKey.set(labels.get(r.id)!, r.id)
    const path = [orgNameKey(r.name)]
    const seen = new Set([r.id])
    let up = r.parentId ? byId.get(r.parentId) : undefined
    while (up && !seen.has(up.id)) { seen.add(up.id); path.unshift(orgNameKey(up.name)); up = up.parentId ? byId.get(up.parentId) : undefined }
    byKey.set(path.join(ORG_PATH_SEP), r.id)
  }
  const ambiguous = new Set([...names].filter(([, n]) => n > 1).map(([k]) => k))
  return { byKey, ambiguous }
}

export type ImportPerson = {
  id: string; email: string; name: string; orgId: string | null; jobRoleId: string | null; title: string | null
  status: PersonStatus; version: number
} & EmploymentFields

export type PeopleImportSet = {
  name?: string; orgId?: string; jobRoleId?: string; title?: string
  /** 고용 형태 · 업체 · 종료일(리뷰 R-254) — 임직원으로 바꾸면 업체 · 종료일이 null 로 온다 */
  employment?: PersonEmployment; vendor?: string | null; endsOn?: string | null
}

export type JudgedPersonRow =
  | { rowNo: number; kind: 'ERROR'; reasons: string[] }
  | { rowNo: number; kind: 'NEW'; email: string; set: Required<Pick<PeopleImportSet, 'name' | 'orgId' | 'jobRoleId'>> & { title: string | null } & EmploymentFields }
  | { rowNo: number; kind: 'UPDATE'; personId: string; version: number; set: PeopleImportSet }
  | { rowNo: number; kind: 'UNCHANGED'; personId: string; version: number }

/**
 * 줄마다 판정(03-flows 14-1 표). `rows` 는 머리글 다음 줄부터, 행 번호는 엑셀과 같이 머리글이 1행이다. 칸이 모두 빈 줄은 건너뛴다.
 * 오류 이유는 한 줄에 여럿일 수 있다. 열 이름 뒤에 조사를 붙이지 않는다(13-171 ④) — 값은 쌍점 뒤 따옴표 안.
 */
export function judgePeopleRows(
  at: PeopleImportAt,
  rows: readonly (readonly string[])[],
  look: {
    people: readonly ImportPerson[]
    orgs: { byKey: Map<string, string>; ambiguous: Set<string> }
    roles: Map<string, string>
    /** 파일의 형식 — CP949 에 없는 글자의 판정(13-454 · 리뷰 R-422). 없으면 UTF-8 */
    encoding?: CsvEncoding
  },
): JudgedPersonRow[] {
  const cell = (r: readonly string[], c: PeopleImportColumn | PeopleImportOptional) => (at[c] === undefined ? '' : (r[at[c]!] ?? '')).trim()
  const lines = rows
    .map((r, i) => ({ r, rowNo: i + 2 }))
    .filter(({ r }) => PEOPLE_IMPORT_COLUMNS.some((c) => cell(r, c) !== ''))
  const seen = new Map<string, number>()
  for (const { r } of lines) {
    const e = cell(r, '이메일').toLowerCase()
    if (e) seen.set(e, (seen.get(e) ?? 0) + 1)
  }
  const byEmail = new Map(look.people.map((p) => [p.email.toLowerCase(), p]))

  return lines.map(({ r, rowNo }): JudgedPersonRow => {
    const email = cell(r, '이메일').toLowerCase()
    const hit = email ? byEmail.get(email) : undefined
    // 수식 오류 값(`#N/A` · `#REF!`)은 같은 칸의 다른 오류보다 먼저 판정하고, 있으면 그 행은 오류다(flows/integrity 14, 13-455 · 리뷰 R-423)
    const sheet = sheetErrorsOf(r, at)
    if (sheet.length > 0) return { rowNo, kind: 'ERROR', reasons: sheet }
    const reasons: string[] = []
    // CP949 파일에 저장되지 않은 글자(flows/integrity 14-1, 13-454 · 리뷰 R-422) — 기존 값에서 그 글자의 위치만 다르면 기존 값을 유지하고
    // 변경으로 집계하지 않는다(미리보기에 표시하지 않음). 대조할 수 없는 `?` 는 적용 전에 오류로 알린다
    const enc = look.encoding ?? 'utf-8'
    const text = (c: '이름' | '직책' | '소속업체', was: string | null | undefined) => {
      const got = cell(r, c)
      const lost = judgeLost(enc, was, got)
      if (lost === 'error') reasons.push(lostText.error(c, got))
      return lost === 'keep' ? was! : got
    }
    const name = text('이름', hit?.name)
    const orgRaw = cell(r, '조직')
    const title = text('직책', hit?.title)
    const roleRaw = cell(r, '직무')
    const vendorRaw = text('소속업체', hit?.vendor)
    // 조직 · 직무의 `?` 도 찾지 못한 이유 대신 같은 오류다
    const lostRef = (c: '조직' | '직무', v: string) => judgeLost(enc, null, v) === 'error' ? lostText.error(c, v) : null
    for (const [c, v] of [['이름', name], ['이메일', email], ['조직', orgRaw], ['직무', roleRaw]] as const) {
      if (!v) reasons.push(ko.importBlank(c))
    }
    if (name.length > PEOPLE_IMPORT_MAX.name) reasons.push(ko.importTooLong('이름', PEOPLE_IMPORT_MAX.name))
    if (title.length > PEOPLE_IMPORT_MAX.title) reasons.push(ko.importTooLong('직책', PEOPLE_IMPORT_MAX.title))
    if (email && (email.length > PEOPLE_IMPORT_MAX.email || !EMAIL_SHAPE.test(email))) reasons.push(ko.importEmailShape)
    else if (email && (seen.get(email) ?? 0) > 1) reasons.push(ko.importEmailTwice)

    let orgId: string | undefined
    if (orgRaw) {
      const key = orgCellKey(orgRaw)
      orgId = look.orgs.byKey.get(key)
      if (!orgId) reasons.push(lostRef('조직', orgRaw) ?? (look.orgs.ambiguous.has(orgNameKey(orgRaw)) ? ko.importOrgAmbiguous(orgRaw) : ko.importOrgMissing(orgRaw)))
    }
    const jobRoleId = roleRaw ? look.roles.get(roleRaw) : undefined
    if (roleRaw && !jobRoleId) reasons.push(lostRef('직무', roleRaw) ?? ko.importRoleMissing(roleRaw))

    const found = email ? byEmail.get(email) : undefined
    if (found?.status === 'LEFT') reasons.push(ko.importLeft)

    // 고용 형태 · 업체 · 종료일(03-flows 14-1 선택 열, 리뷰 R-254) — 빈 칸은 바꾸지 않는다. 판정은 임직원 수정과 같은 규칙
    const empRaw = cell(r, '고용형태')
    const emp = employmentCell(empRaw)
    if (emp === null) reasons.push(ko.importEmployment(empRaw))
    const endsRaw = cell(r, '종료예정일')
    // 날짜 형식은 다섯 종류의 가져오기가 같다(03-decisions 13-402 ⑤ · R-355) — 못 읽으면 받은 글자 그대로 넘겨 `badDay` 가 된다
    const endsDay = endsRaw ? readImportDay(endsRaw) ?? endsRaw : ''
    const base: EmploymentFields = found ?? { employment: 'EMPLOYEE', vendor: null, endsOn: null }
    const next = nextEmployment(base, { employment: emp ?? undefined, vendor: vendorRaw || undefined, endsOn: endsDay || undefined })
    if (emp !== null && typeof next === 'string') {
      reasons.push(next === 'vendorLong' ? ko.importTooLong('소속업체', VENDOR_MAX) : next === 'badDay' ? ko.importEndsDay(endsRaw) : ko.importNotExternal)
    }
    if (reasons.length > 0 || typeof next === 'string') return { rowNo, kind: 'ERROR', reasons }

    if (!found) return { rowNo, kind: 'NEW', email, set: { name, orgId: orgId!, jobRoleId: jobRoleId!, title: title || null, ...next } }
    const set: PeopleImportSet = {}
    if (found.name !== name) set.name = name
    if (found.orgId !== orgId) set.orgId = orgId
    if (found.jobRoleId !== jobRoleId) set.jobRoleId = jobRoleId
    // 빈 직책 칸은 지우지 않는다(03-flows 14-1)
    if (title && found.title !== title) set.title = title
    if (found.employment !== next.employment) set.employment = next.employment
    if (found.vendor !== next.vendor) set.vendor = next.vendor
    if (found.endsOn !== next.endsOn) set.endsOn = next.endsOn
    return Object.keys(set).length > 0
      ? { rowNo, kind: 'UPDATE', personId: found.id, version: found.version, set }
      : { rowNo, kind: 'UNCHANGED', personId: found.id, version: found.version }
  })
}

/** 미리보기 건수 줄의 네 값 */
export function countJudged(rows: readonly JudgedPersonRow[]): { created: number; updated: number; unchanged: number; error: number } {
  const n = (k: JudgedPersonRow['kind']) => rows.filter((r) => r.kind === k).length
  return { created: n('NEW'), updated: n('UPDATE'), unchanged: n('UNCHANGED'), error: n('ERROR') }
}

// ── 근무지(02-data-model `work_location`, 03-flows 30 · 리뷰 R-195) ──

export const WORK_LOCATION_NAME_MAX = 40
export const WORK_LOCATION_CITY_MAX = 60

/** 근무지 칸 검사 — 이름(40자) · 국가(ISO 3166-1 alpha-2 두 글자) · 도시(60자, 비워도 됨) */
export function workLocationError(input: { name: string; country: string; city: string | null }): 'name' | 'nameLong' | 'country' | 'city' | null {
  const name = input.name.trim()
  if (!name) return 'name'
  if (name.length > WORK_LOCATION_NAME_MAX) return 'nameLong'
  if (!/^[A-Za-z]{2}$/.test(input.country.trim())) return 'country'
  if ((input.city?.trim().length ?? 0) > WORK_LOCATION_CITY_MAX) return 'city'
  return null
}

// ── 보안 서약 · 교육 이수(03-flows 34, 03-decisions 13-284 · 리뷰 R-238) ──────────────

/** 서약서 파일 상한 — 첨부와 같은 10MB(03-flows 16) */
export const PLEDGE_FILE_MAX_BYTES = 10 * 1024 * 1024

/** 목록 "보안" 필터 값(`?security=`) — 서약 없음 · 올해 교육 미이수 */
export const SECURITY_FILTERS = ['pledge', 'training'] as const
export type SecurityFilter = (typeof SECURITY_FILTERS)[number]

export function securityFilterOf(v: string | undefined | null): SecurityFilter | undefined {
  return (SECURITY_FILTERS as readonly string[]).includes(v ?? '') ? (v as SecurityFilter) : undefined
}

/** 올해(한국 날짜) 1월 1일 · 12월 31일 — "올해 미이수" 판정의 범위 */
export function yearRange(today: string): { from: string; to: string } {
  const y = today.slice(0, 4)
  return { from: `${y}-01-01`, to: `${y}-12-31` }
}

/** 이수일이 올해인가 — 연도 경계는 한국 날짜 */
export function isThisYear(day: string | null, today: string): boolean {
  return day !== null && day.slice(0, 4) === today.slice(0, 4)
}

/** 서약 입력 검사 — 날짜 형식 · 미래 날짜. 맞으면 null */
export function pledgeDayError(day: string, today: string): 'shape' | 'future' | null {
  if (!isRealDay(day)) return 'shape'
  return day > today ? 'future' : null
}

/** 교육 이수 가져오기 열 — 이 순서로 예시 파일을 만든다 */
export const TRAINING_IMPORT_COLUMNS = ['이메일', '이수일'] as const
export type TrainingImportColumn = (typeof TRAINING_IMPORT_COLUMNS)[number]

/** 예시 파일 이름 — `교육 이수 가져오기 예시_<YYYY-MM-DD>.csv` */
export function trainingTemplateFilename(today: string): string {
  return `교육 이수 가져오기 예시_${today}.csv`
}

/** 주요 직무자 명단 파일 이름(03-flows 26, 13-301 · 리뷰 R-255) — `주요 직무자 명단_<YYYY-MM-DD>.csv` */
export function keyRoleListFilename(today: string): string {
  return `주요 직무자 명단_${today}.csv`
}

/** 목록 "보안 등급" 필터 값(`?grade=`, 03-flows 6 · 리뷰 R-255) — 1 · 2 · 3 만 받는다 */
export function gradeFilterOf(v: string | undefined | null): 1 | 2 | 3 | undefined {
  return v === '1' ? 1 : v === '2' ? 2 : v === '3' ? 3 : undefined
}

/** 예시 두 줄 — `example.com` 과 지어낸 이름만(13-150) */
export const TRAINING_TEMPLATE_ROWS: readonly (readonly string[])[] = [
  ['seoyun.lee@example.com', '2026-03-14'],
  ['dohyun.park@example.com', '2026-03-15'],
]

/** 머리글을 열 위치로. 빠진 열이 있으면 그 이름들. 모르는 열은 `unknown`(리뷰 R-415) */
export function readTrainingHeader(cells: readonly string[], rows: readonly (readonly string[])[] = []): { at: Record<TrainingImportColumn, number>; unknown: UnknownColumn[] } | { missing: TrainingImportColumn[] } {
  const names = cells.map(headerKey)
  const at = {} as Record<TrainingImportColumn, number>
  const missing: TrainingImportColumn[] = []
  for (const col of TRAINING_IMPORT_COLUMNS) {
    const i = headerIndex(names, col)
    if (i < 0) missing.push(col)
    else at[col] = i
  }
  return missing.length > 0 ? { missing } : { at, unknown: unknownColumns(cells, Object.values(at), [], rows) }
}

export type TrainingPerson = { id: string; email: string; status: PersonStatus }

export type JudgedTrainingRow =
  | { rowNo: number; kind: 'ERROR'; reasons: string[] }
  | { rowNo: number; kind: 'UNKNOWN' }
  | { rowNo: number; kind: 'DONE'; personId: string; day: string; exists: boolean }

/**
 * 줄마다 판정(03-flows 34). 칸이 모두 빈 줄은 건너뛴다. 미등록 = 이메일로 사람을 못 찾은 줄(적용하지 않음, 오류가 아니다).
 * 오류 = 빈 칸 · 이메일 모양 · 날짜 형식 · 미래 날짜 · 퇴사자. `exists` 는 같은 (사람, 이수일) 줄이 이미 있는지 — 이수에 세되 새로 만들지 않는다.
 */
export function judgeTrainingRows(
  at: Record<TrainingImportColumn, number>,
  rows: readonly (readonly string[])[],
  look: { people: readonly TrainingPerson[]; existing: ReadonlySet<string>; today: string },
): JudgedTrainingRow[] {
  const cell = (r: readonly string[], c: TrainingImportColumn) => (r[at[c]] ?? '').trim()
  const byEmail = new Map(look.people.map((p) => [p.email.toLowerCase(), p]))
  return rows
    .map((r, i) => ({ r, rowNo: i + 2 }))
    .filter(({ r }) => TRAINING_IMPORT_COLUMNS.some((c) => cell(r, c) !== ''))
    .map(({ r, rowNo }): JudgedTrainingRow => {
      // 수식 오류 값은 다른 오류보다 먼저 판정하고, 있으면 그 행은 오류다(13-455 · 리뷰 R-423)
      const sheet = sheetErrorsOf(r, at)
      if (sheet.length > 0) return { rowNo, kind: 'ERROR', reasons: sheet }
      const email = cell(r, '이메일').toLowerCase()
      const raw = cell(r, '이수일')
      const reasons: string[] = []
      for (const [c, v] of [['이메일', email], ['이수일', raw]] as const) if (!v) reasons.push(ko.importBlank(c))
      if (email && !EMAIL_SHAPE.test(email)) reasons.push(ko.importEmailShape)
      const day = raw ? readImportDay(raw) : null  // 다섯 종류의 가져오기가 같은 날짜 형식(03-decisions 13-402 ⑤)
      if (raw && !day) reasons.push(ko.trainingDayShape(raw))
      else if (day && day > look.today) reasons.push(ko.trainingDayFuture(raw))
      const found = email ? byEmail.get(email) : undefined
      if (found?.status === 'LEFT') reasons.push(ko.trainingLeft)
      if (reasons.length > 0) return { rowNo, kind: 'ERROR', reasons }
      if (!found) return { rowNo, kind: 'UNKNOWN' }
      return { rowNo, kind: 'DONE', personId: found.id, day: day!, exists: look.existing.has(`${found.id}|${day}`) }
    })
}

/** 미리보기 건수 줄 "이수 · 미등록 · 오류"(03-flows 34) — 이수는 이미 있는 줄도 센다. `added` 는 새로 만들 줄 수(이력에만 남긴다) */
export function countTraining(rows: readonly JudgedTrainingRow[]): { done: number; unknown: number; error: number; added: number } {
  const done = rows.filter((r): r is Extract<JudgedTrainingRow, { kind: 'DONE' }> => r.kind === 'DONE')
  // 같은 파일 안에서 같은 (사람, 이수일) 이 두 번 나오면 새 줄은 하나다
  const added = new Set(done.filter((r) => !r.exists).map((r) => `${r.personId}|${r.day}`)).size
  return { done: done.length, unknown: rows.filter((r) => r.kind === 'UNKNOWN').length, error: rows.filter((r) => r.kind === 'ERROR').length, added }
}

/**
 * 임직원 목록 열람의 범위 글(03-flows 36 "목록 열람", 리뷰 R-243) — 걸린 필터를 화면의 말로 " · " 로 잇는다. 이름 · 이메일은 없다.
 * 아무 필터도 없으면 빈 글 — 기록 창구가 "전체" 로 적는다.
 */
export function peopleScopeText(f: { status?: string | null; org?: string | null; role?: string | null; security?: string | null }): string {
  return [f.status, f.org, f.role, f.security].filter((x): x is string => Boolean(x && x.trim())).join(' · ')
}

// ── 외부 인력(03-flows 39, 03-decisions 13-300 · 리뷰 R-254) ──────────────

/** 소속 업체 길이 상한(02-data-model person.vendor) */
export const VENDOR_MAX = 60

/** 곧 만료에 올리는 창 — 종료 예정일이 오늘부터 이 날 수 안이거나 지난 외부 인력(03-flows 39, 대시보드 곧 만료와 같은 30일) */
export const EXTERNAL_SOON_DAYS = 30

export type EmploymentFields = { employment: PersonEmployment; vendor: string | null; endsOn: string | null }
export type EmploymentInput = { employment?: PersonEmployment; vendor?: string | null; endsOn?: string | null }
export type EmploymentError = 'vendorLong' | 'notExternal' | 'badDay'

/**
 * 저장할 고용 형태 · 업체 · 종료일(03-flows 39 "저장 규칙"). 보내지 않은 칸(undefined)은 지금 값 그대로. 임직원이면 업체 · 종료일을
 * 받지 않고 비운다 — 임직원에게 값을 보내면 `notExternal`. 업체는 앞뒤 공백을 빼고 비면 null, 60자까지. 종료일은 실제 날짜만.
 */
export function nextEmployment(before: EmploymentFields, input: EmploymentInput): EmploymentFields | EmploymentError {
  const employment = input.employment ?? before.employment
  const vendorIn = input.vendor === undefined ? undefined : (input.vendor?.trim() || null)
  const endsIn = input.endsOn === undefined ? undefined : (input.endsOn?.trim() || null)
  if (employment === 'EMPLOYEE') {
    if (vendorIn || endsIn) return 'notExternal'
    return { employment, vendor: null, endsOn: null }
  }
  const vendor = vendorIn === undefined ? before.vendor : vendorIn
  const endsOn = endsIn === undefined ? before.endsOn : endsIn
  if (vendor && vendor.length > VENDOR_MAX) return 'vendorLong'
  if (endsOn && !isRealDay(endsOn)) return 'badDay'
  return { employment, vendor, endsOn }
}

/** 오늘부터 종료 예정일까지 남은 날 — 외부 인력이고 날짜가 있을 때만(음수면 지남) */
export function externalDaysLeft(p: { employment: PersonEmployment; endsOn: string | null }, today: string): number | null {
  return p.employment === 'EXTERNAL' && p.endsOn ? daysBetween(today, p.endsOn) : null
}

/** 종료 예정일이 지났나 — 퇴사 전 외부 인력만. 오늘은 아직 지나지 않았다 */
export function externalEnded(p: { employment: PersonEmployment; endsOn: string | null; status: PersonStatus }, today: string): boolean {
  const d = externalDaysLeft(p, today)
  return p.status !== 'LEFT' && d !== null && d < 0
}

/** CSV `고용형태` 칸 값 → 고용 형태. 비면 undefined, 모르는 값이면 null */
export function employmentCell(v: string): PersonEmployment | null | undefined {
  if (!v) return undefined
  // `외부 인력` 은 화면의 이름이고, 이전 파일의 `외부` 도 인정한다(flows/integrity 14-1, 13-455 · 리뷰 R-423)
  return v === '임직원' ? 'EMPLOYEE' : v === '외부 인력' || v === '외부' ? 'EXTERNAL' : null
}
