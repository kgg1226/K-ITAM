// 정기 점검 업무마다의 정의 하나(03-flows 26, 03-decisions 13-385 ⑥ · 리뷰 R-318, 조사 `docs/survey/periodic-check-merge-survey.md` 7 · 10절).
// 업무 하나의 주기 · 기능 · 기록 권한 · 줄 끝 링크 · 대상 없음 판정 · 남길 건수의 형식 · 모듈이 채우는 갈래를 한곳에 적는다.
// 업무를 늘릴 때는 `CHECK_TASKS` 와 이 표에 함께 적는다 — 정의가 빠진 업무는 타입 검사에서 실패한다(`satisfies Record<CheckTask, CheckDef>`).
// 순수 값과 함수만 둔다 — 외부 라이브러리 · 모듈을 import 하지 않는다(절대 규칙 4 · 5).

import { SHARED_HOLDER } from './asset/rules'
import type { FeatureId } from './features'
import type { CheckCycle, CheckTask } from './periodic-check'

/**
 * 기록할 수 있는 사람(03-flows 26 "누가", 13-249 ⑦) — 로그 점검은 로그인 이력 조회, 월간 내보내기 확인은 `export` 조회,
 * 교육 이수 확인은 `directory` 수정(13-284), 도입 소프트웨어 재검토는 `software` 수정(13-285), 나머지는 최고 관리자.
 * 판정 함수는 `core/domain/auth/policy.ts` 가 이 값으로 고른다
 */
export type CheckRole = 'LOGIN_LOG' | 'EXPORTS' | 'DIRECTORY' | 'SOFTWARE' | 'SUPERADMIN'

/**
 * 줄 끝 링크(screens "정기 점검" 업무(고정)). 주소는 화면이 `core/ui/links` 로 만든다 — 여기는 어느 화면 · 어떤 필터인지만 적는다.
 * `path` 는 locale 을 뺀 앱 안 주소, `list` 는 목록 화면과 그 필터, `to` 는 화면이 기간 · 고정값으로 주소를 만드는 곳
 */
export type CheckLink =
  | { readonly path: string }
  | { readonly list: 'assets' | 'accounts' | 'people' | 'software' | 'contracts'; readonly q: Readonly<Record<string, string | readonly string[]>> }
  | { readonly to: 'locations' | 'siteWork' | 'violations'; readonly kind?: string }

/** 모듈이 채우는 갈래(04-architecture `checkNotes` · `checkItems` · `checkPeople` · `checkDone`). 건수(`checkCounts`)는 `counts`, 대상 판정(`checkTargets`)은 `target` 이 정한다 */
export type CheckSlot = 'notes' | 'items' | 'people' | 'done'

/** 줄 목록의 칸 하나 — `nullable` 이면 형식이 맞지 않는 값을 null 로 읽는다 */
export type CountRowField =
  | { readonly type: 'text' | 'number' | 'bool'; readonly nullable?: true }
  | { readonly type: 'enum'; readonly of: readonly string[] }

/**
 * 남길 건수의 형식(02-data-model `periodic_check.counts`, 조사 10절) — 셋뿐이다.
 * - `fields` 숫자 칸만. `nullable` 은 비어 있을 수 있는 칸(늘 싣고 숫자가 아니면 null), `paired` 는 모두 숫자일 때만 함께 싣는 칸
 * - `kinds` 합계 숫자 칸 + 정해진 종류마다의 숫자 칸. 종류가 하나라도 없거나 숫자가 아니면 기록 전체를 읽지 않는다
 * - `rows` 합계 숫자 칸 + 개수가 정해지지 않은 줄 목록. 형식이 맞지 않는 줄은 `badRow` 대로 건너뛰거나(`skip`) 기록 전체를 읽지 않는다(`reject`)
 */
export type CountsSpec =
  | { readonly shape: 'fields'; readonly fields: readonly string[]; readonly nullable?: readonly string[]; readonly paired?: readonly string[] }
  | { readonly shape: 'kinds'; readonly totals: readonly string[]; readonly key: string; readonly kinds: readonly string[]; readonly fields: readonly string[] }
  | { readonly shape: 'rows'; readonly totals: readonly string[]; readonly key: string; readonly row: Readonly<Record<string, CountRowField>>; readonly badRow: 'skip' | 'reject' }

/**
 * 완료 창 읽기 전용 표의 값 하나(03-flows 26 업무별 줄, 조사 7절 `table`) — 저장한 건수(`counts`)에서 읽는다.
 * 문자열은 건수 칸의 경로(`byKind.PART.count`), `minus` 는 두 값의 차, `sum` 은 `*` 자리의 종류를 모두 더한 값(`violations.*.detected`)
 */
export type TableValue = string | { readonly minus: readonly [TableValue, TableValue] } | { readonly sum: string }

/** 숫자 칸 하나 — `warn` 이면 1 이상일 때 숫자만 주황, `link` 가 있으면 1 이상일 때 그 목록 링크(새 창) */
export type TableCell = TableValue | { readonly v: TableValue; readonly warn?: true; readonly link?: CheckLink } | null

/**
 * 표의 줄 하나 — 이름은 그 표 글 묶음의 열쇠(`rows.NONE` 처럼 점으로 잇는다) 또는 상태값 표기(`enum`).
 * 값 `null` 은 "—". `link` 는 줄 끝 목록 칸의 "보기 →", `total` 줄은 목록 칸을 비운다
 */
export type TableRow = {
  readonly label: string | { readonly enum: 'SiteWorkKind'; readonly key: string }
  readonly cells: readonly TableCell[]
  readonly link?: CheckLink
  readonly total?: true
}

/**
 * 완료 창 읽기 전용 표(조사 7절 `table`) — 정해진 줄 × 숫자 열만 이 형식으로 적는다.
 * `words` 는 locales `checks` 안 그 표의 글 묶음, `head` 는 첫 열과 숫자 열의 머리 열쇠, `list` 가 있으면 줄 끝 목록 열을 둔다.
 * 모든 줄의 값이 비는(`null`) 열은 그리지 않는다(업무환경 보안 점검 — PC 관리 프로그램 연동이 없던 때).
 * 줄 수가 정해지지 않은 표(설치 위치 · 모의훈련 · 공개 서버 · 직무 분리)는 화면 함수가 그대로 만든다(리뷰 R-319)
 */
export type CheckTable = {
  readonly words: 'vendorTable' | 'siteWorkTable' | 'violationTable' | 'wirelessTable' | 'workplaceTable'
  readonly head: readonly string[]
  readonly list?: true
  readonly rows: readonly TableRow[]
}

/** 종류마다 한 줄 + 합계 줄(`kinds` 형식) — 종류 줄은 `cells(k)`, 목록 링크는 `link(k)` */
function kindRows(kinds: readonly string[], label: (k: string) => TableRow['label'], cells: (k: string) => readonly TableCell[], link: (k: string) => CheckLink, total: readonly TableCell[]): TableRow[] {
  return [...kinds.map((k) => ({ label: label(k), cells: cells(k), link: link(k) })), { label: 'total', cells: total, total: true }]
}

const SITE_WORK_KINDS = ['INSPECT', 'PART', 'CONFIG', 'INSTALL', 'OTHER'] as const
const VIOLATION_KINDS = ['ENDPOINT', 'CARRY_OVERDUE', 'LOAN_OVERDUE', 'PLEDGE_TRAINING'] as const
const WEAK: CheckLink = { list: 'assets', q: { mark: 'weak' } }
const SHARED_FAIL: CheckLink = { list: 'assets', q: { holderId: SHARED_HOLDER, security: 'fail' } }
const open = (k: string): TableValue => ({ minus: [`violations.${k}.detected`, `violations.${k}.acted`] })

export type CheckDef = {
  /** 주기 — `SETTING` 은 설정값을 따르는 업무(보조저장매체 실태 점검, 13-255 `app_setting.mediaReviewCycle`) */
  readonly cycle: CheckCycle | 'SETTING'
  /** 속한 끌 수 있는 기능(03-flows 37, 13-339 ③) — 없으면 기본 묶음이라 항상 보인다 */
  readonly feature?: FeatureId
  readonly role: CheckRole
  readonly link?: CheckLink
  /** 대상이 없으면 줄을 숨기는가(04-architecture `checkTargets`, 13-326 ①). 사유 글은 locales `checks.noTarget` */
  readonly target: boolean
  /** 완료 때 함께 남길 건수의 형식(04-architecture `checkCounts`, 13-259) — 없으면 건수를 남기지 않는다 */
  readonly counts?: CountsSpec
  readonly slots: readonly CheckSlot[]
  /** 완료 창 읽기 전용 표 — 없으면 표가 없거나 화면 함수가 만든다 */
  readonly table?: CheckTable
}

export const CHECK_DEFS = {
  LOG_REVIEW: { cycle: 'MONTHLY', role: 'LOGIN_LOG', link: { path: '/settings/login-log' }, target: false, slots: ['notes'] },
  MONTHLY_EXPORT: { cycle: 'MONTHLY', feature: 'monthly-export', role: 'EXPORTS', link: { path: '/exports' }, target: false, slots: [] },
  // 서버 OS 업데이트(13-312 · 리뷰 R-264) — 그 달 적용 기록(os_update_record)을 완료 창에 미리 채운다
  SERVER_OS_UPDATE: { cycle: 'MONTHLY', role: 'SUPERADMIN', target: false, slots: [] },
  RESTORE_REHEARSAL: { cycle: 'QUARTERLY', role: 'SUPERADMIN', target: false, slots: [] },
  CLOUD_REVIEW: { cycle: 'QUARTERLY', role: 'SUPERADMIN', target: false, slots: [] },
  ASSET_AUDIT: { cycle: 'YEARLY', feature: 'inventory-audit', role: 'SUPERADMIN', link: { path: '/audit' }, target: false, slots: [] },
  // 권한 검토(13-390 ③ · 리뷰 R-329) — "K-ITAM 사용자 · 권한" 만 골라 둔 내보내기 화면(`core/ui/export-pick` `EXPORT_USERS_QUERY` 와 같은 주소)
  PERMISSION_REVIEW: { cycle: 'YEARLY', role: 'SUPERADMIN', link: { path: '/exports?target=users' }, target: false, slots: [] },
  SECRET_ROTATION: { cycle: 'YEARLY', role: 'SUPERADMIN', target: false, slots: [] },
  // 구성도 현행화(13-253 · 리뷰 R-191) — 새 버전 저장으로 자동 완료된다(13-385 · 리뷰 R-317)
  NETWORK_MAP_REVIEW: { cycle: 'YEARLY', feature: 'network-map', role: 'SUPERADMIN', link: { path: '/network-map' }, target: false, slots: [] },
  // 보조저장매체 실태 점검(13-255) — 보조저장매체 표시 분류로 거른 자산 목록(관리대장)
  REMOVABLE_MEDIA_REVIEW: { cycle: 'SETTING', role: 'SUPERADMIN', link: { list: 'assets', q: { media: '1' } }, target: true, slots: [] },
  // 반출입 이력 점검(13-256 · 리뷰 R-194)
  CARRY_REVIEW: { cycle: 'QUARTERLY', role: 'SUPERADMIN', link: { list: 'assets', q: { carry: '1' } }, target: false, slots: [] },
  // 계정 검토(13-259) — 개인 계정 탭에 "관리 전용 + 확인 필요" 두 필터를 건 주소
  ACCOUNT_REVIEW: {
    cycle: 'HALF', role: 'SUPERADMIN', link: { list: 'accounts', q: { view: ['check', 'admin'] } }, target: false, slots: [],
    counts: { shape: 'fields', fields: ['accounts', 'adminOnly', 'needsCheck'] },
  },
  // 운영 권한 목록 확인(13-274 · 리뷰 R-224) — 권한 검토 줄과 같은 내보내기 화면
  OPS_ACCESS_REVIEW: { cycle: 'YEARLY', role: 'SUPERADMIN', link: { path: '/exports?target=users' }, target: false, slots: [] },
  // 교육 이수 확인(13-284 · 리뷰 R-238) — 임직원 목록 "보안: 올해 교육 미이수". 교육 이수 가져오기로 자동 완료된다(03-flows 34)
  TRAINING_REVIEW: {
    cycle: 'YEARLY', role: 'DIRECTORY', link: { list: 'people', q: { security: 'training' } }, target: false, slots: [],
    counts: { shape: 'fields', fields: ['completed', 'missing'] },
  },
  // 도입 소프트웨어 재검토(13-285 · 리뷰 R-239) — 소프트웨어 목록 "보안 검토: 검토 없음". 원장에 없는 앱(03-flows 47)은 기능이 켜졌던 해만 남는다
  SOFTWARE_REVIEW: {
    cycle: 'YEARLY', role: 'SOFTWARE', link: { list: 'software', q: { review: 'none' } }, target: false, slots: ['notes'],
    counts: { shape: 'fields', fields: ['software', 'noReview', 'conditional'], paired: ['apps', 'undecided'] },
  },
  // 주요 직무자 재검토(13-301 · 리뷰 R-255) — 임직원 목록 "퇴사 제외 · 보안 등급: 주요 직무자(1등급)"
  KEY_ROLE_REVIEW: {
    cycle: 'YEARLY', feature: 'key-roles', role: 'SUPERADMIN', link: { list: 'people', q: { status: 'CURRENT', grade: '1' } }, target: true, slots: [],
    counts: { shape: 'fields', fields: ['people', 'roles'] },
  },
  // 재해 복구 테스트(13-302 · 리뷰 R-256) — 자산 목록 "복구 계획: 핵심 자산"
  DR_TEST: {
    cycle: 'YEARLY', feature: 'recovery-plan', role: 'SUPERADMIN', link: { list: 'assets', q: { recovery: 'core' } }, target: true, slots: [],
    counts: { shape: 'fields', fields: ['core', 'none', 'untested', 'stale', 'over'] },
  },
  // 공개 서버 점검(13-319 ④ · 리뷰 R-271) — 자산 목록 "표시: 외부 공개"
  PUBLIC_SERVER_REVIEW: {
    cycle: 'QUARTERLY', feature: 'public-servers', role: 'SUPERADMIN', link: { list: 'assets', q: { mark: 'public' } }, target: true, slots: [],
    counts: { shape: 'fields', fields: ['servers', 'wide'] },
  },
  // 보안시스템 정책 검토(13-314 · 리뷰 R-266) — 자산 목록(분류 필터로 거른다), 자산마다의 결과를 items 에 남긴다
  SECURITY_SYSTEM_REVIEW: { cycle: 'QUARTERLY', feature: 'security-systems', role: 'SUPERADMIN', link: { list: 'assets', q: {} }, target: true, slots: ['items'] },
  // 설치 위치 현행화(13-316 · 리뷰 R-268) — 설정 "설치 위치". 위치별 대수 줄은 형식이 맞지 않으면 그 줄만 건너뛴다
  INSTALL_LOCATION_REVIEW: {
    cycle: 'YEARLY', feature: 'location-review', role: 'SUPERADMIN', link: { to: 'locations' }, target: true, slots: [],
    counts: {
      shape: 'rows', totals: ['unassigned'], key: 'locations', badRow: 'skip',
      row: { name: { type: 'text' }, count: { type: 'number' }, protectedZone: { type: 'bool', nullable: true } },
    },
  },
  // 보호설비 점검(13-317 · 리뷰 R-269) — 주기가 돌아온 설비만 완료 창에, 완료하면 그 설비의 마지막 점검일을 바꾼다
  PROTECTIVE_EQUIPMENT_REVIEW: { cycle: 'QUARTERLY', feature: 'protective-equipment', role: 'SUPERADMIN', link: { list: 'assets', q: {} }, target: true, slots: ['items', 'done'] },
  // 직무 분리 보완 검토(13-318 · 리뷰 R-270) — 그 반기의 최고 관리자 전용 동작 수는 core 가 센다(`segregationCountsIn`)
  SEGREGATION_REVIEW: { cycle: 'HALF', feature: 'segregation-review', role: 'SUPERADMIN', target: false, slots: [] },
  // 비인가 무선 점검(13-320 · 리뷰 R-272) — 무선 AP · 약한 설정 수를 업무 · 외부인별로
  WIRELESS_REVIEW: {
    cycle: 'HALF', feature: 'wireless-check', role: 'SUPERADMIN', target: true, slots: [],
    counts: { shape: 'fields', fields: ['aps', 'weak', 'workAps', 'workWeak', 'guestAps', 'guestWeak'] },
    // 약한 설정이 1 이상이면 숫자만 주황이고 "표시: 약한 설정" 으로 거른 자산 목록(새 창)
    table: {
      words: 'wirelessTable', head: ['kind', 'aps', 'weak'],
      rows: [
        { label: 'work', cells: ['workAps', { v: 'workWeak', warn: true, link: WEAK }] },
        { label: 'guest', cells: ['guestAps', { v: 'guestWeak', warn: true, link: WEAK }] },
        { label: 'total', cells: ['aps', { v: 'weak', warn: true, link: WEAK }] },
      ],
    },
  },
  // 업무환경 보안 점검(13-321 · 리뷰 R-273) — 미수집 · 미준수는 PC 관리 프로그램 연동이 없던 때 null
  WORKPLACE_REVIEW: {
    cycle: 'QUARTERLY', feature: 'workplace-check', role: 'SUPERADMIN', target: false, slots: [],
    counts: { shape: 'fields', fields: ['devices', 'pcs', 'printers', 'others'], nullable: ['uncollected', 'noncompliant'] },
    // 미수집 · 미준수는 PC · 합계 줄에만 값. 미준수 1 이상은 "공용 · 보안 미준수" 목록(새 창), 미수집은 거를 필터 값이 없어 주황 숫자만
    table: {
      words: 'workplaceTable', head: ['kind', 'count', 'uncollected', 'noncompliant'],
      rows: [
        { label: 'pc', cells: ['pcs', { v: 'uncollected', warn: true }, { v: 'noncompliant', warn: true, link: SHARED_FAIL }] },
        { label: 'printer', cells: ['printers', null, null] },
        { label: 'other', cells: ['others', null, null] },
        { label: 'total', cells: ['devices', { v: 'uncollected', warn: true }, { v: 'noncompliant', warn: true, link: SHARED_FAIL }] },
      ],
    },
  },
  // 인터넷 접속 통제 확인(13-322 · 리뷰 R-274) — 자산 목록 "표시: 인터넷 통제", 대상 단말마다 이상 유무 · 대상자 펼침(13-358)
  INTERNET_CONTROL_REVIEW: {
    cycle: 'QUARTERLY', feature: 'internet-control', role: 'SUPERADMIN', link: { list: 'assets', q: { mark: 'internet' } }, target: true, slots: ['items', 'people'],
    counts: { shape: 'fields', fields: ['people', 'devices', 'noDevice'] },
  },
  // 외부자 보안 이행 점검(13-323 · 리뷰 R-275) — 계약 목록 "보안 조항 확인 필요"
  VENDOR_SECURITY_REVIEW: {
    cycle: 'YEARLY', feature: 'vendor-security', role: 'SUPERADMIN', link: { list: 'contracts', q: { state: 'security' } }, target: true, slots: [],
    counts: { shape: 'fields', fields: ['contracts', 'onetime', 'included', 'general', 'notNeeded', 'none', 'unrecorded', 'stale'] },
    // "없음" · "기록 없음" 은 1 이상이면 숫자만 주황. 목록 칸은 결과마다 그 결과로 거른 계약 목록
    table: {
      words: 'vendorTable', head: ['result', 'count'], list: true,
      rows: [
        { label: 'rows.INCLUDED', cells: ['included'], link: { list: 'contracts', q: { security: 'INCLUDED' } } },
        { label: 'rows.GENERAL', cells: ['general'], link: { list: 'contracts', q: { security: 'GENERAL' } } },
        { label: 'rows.NOT_NEEDED', cells: ['notNeeded'], link: { list: 'contracts', q: { security: 'NOT_NEEDED' } } },
        { label: 'rows.NONE', cells: [{ v: 'none', warn: true }], link: { list: 'contracts', q: { security: 'NONE' } } },
        { label: 'rows.UNRECORDED', cells: [{ v: 'unrecorded', warn: true }], link: { list: 'contracts', q: { security: 'UNRECORDED' } } },
        { label: 'total', cells: ['contracts'], total: true },
      ],
    },
  },
  // 보호구역 작업 기록 검토(13-324 ② · 리뷰 R-276) — 변경 이력 "작업 기록" 그 분기
  SITE_WORK_REVIEW: {
    cycle: 'QUARTERLY', feature: 'site-work', role: 'SUPERADMIN', link: { to: 'siteWork' }, target: true, slots: [],
    counts: { shape: 'kinds', totals: ['works', 'vendor'], key: 'byKind', kinds: SITE_WORK_KINDS, fields: ['count', 'vendor'] },
    // 0건도 줄은 그대로, 주황 없음. 목록 칸은 그 분기 · 그 종류의 변경 이력
    table: {
      words: 'siteWorkTable', head: ['kind', 'count', 'vendor'], list: true,
      rows: kindRows(SITE_WORK_KINDS, (k) => ({ enum: 'SiteWorkKind', key: k }), (k) => [`byKind.${k}.count`, `byKind.${k}.vendor`], (k) => ({ to: 'siteWork', kind: k }), ['works', 'vendor']),
    },
  },
  // 보안 위반 조치 검토(13-325 ② · 리뷰 R-277) — 조치 필요 탭. 대상 없음 판정 없음(0건도 증적)
  VIOLATION_REVIEW: {
    cycle: 'HALF', feature: 'violation-action', role: 'SUPERADMIN', link: { to: 'violations' }, target: false, slots: [],
    counts: { shape: 'kinds', totals: [], key: 'violations', kinds: VIOLATION_KINDS, fields: ['detected', 'acted'] },
    // 0건도 줄은 그대로, 미조치가 1 이상이면 숫자만 주황. 목록 칸은 그 종류 · 그 반기의 조치 필요 탭
    table: {
      words: 'violationTable', head: ['kind', 'detected', 'acted', 'open'], list: true,
      rows: kindRows(
        VIOLATION_KINDS, (k) => `kinds.${k}`,
        (k) => [`violations.${k}.detected`, `violations.${k}.acted`, { v: open(k), warn: true }],
        (k) => ({ to: 'violations', kind: k }),
        [{ sum: 'violations.*.detected' }, { sum: 'violations.*.acted' }, { v: { minus: [{ sum: 'violations.*.detected' }, { sum: 'violations.*.acted' }] }, warn: true }],
      ),
    },
  },
  // 사고 대응 모의훈련(13-343 ④ · 리뷰 R-289) — 보안 사고 탭. 대상 없음 판정 없음(0건도 증적). 줄 하나라도 형식이 맞지 않으면 기록을 읽지 않는다
  INCIDENT_DRILL_REVIEW: {
    cycle: 'YEARLY', feature: 'incident-drill', role: 'SUPERADMIN', link: { path: '/incidents' }, target: false, slots: [],
    counts: {
      shape: 'rows', totals: ['drills', 'judged', 'minutes'], key: 'rows', badRow: 'reject',
      row: {
        kind: { type: 'enum', of: ['LOSS', 'MALWARE', 'LEAK', 'CARRY', 'OTHER'] }, reportedAt: { type: 'text' },
        judgedAt: { type: 'text', nullable: true }, checksDone: { type: 'number', nullable: true }, checksTotal: { type: 'number', nullable: true },
      },
    },
  },
} as const satisfies Record<CheckTask, CheckDef>

type Defs = typeof CHECK_DEFS

/** 업무의 정의 — 넓힌 타입으로 읽는다 */
export const checkDefOf = (task: CheckTask): CheckDef => CHECK_DEFS[task]

/** 업무가 속한 끌 수 있는 기능 — 없으면 null(기본 묶음) */
export const checkFeatureOf = (task: CheckTask): FeatureId | null => checkDefOf(task).feature ?? null

// ── 정의에서 이끌어 낸 업무 묶음(이름 · 순서는 `CHECK_TASKS` 순) ──

type TasksWhere<P> = { [K in CheckTask]: Defs[K] extends P ? K : never }[CheckTask]
type TasksWithSlot<S extends CheckSlot> = { [K in CheckTask]: S extends Defs[K]['slots'][number] ? K : never }[CheckTask]

/** 대상이 없으면 줄을 숨기는 업무 */
export type TargetedCheck = TasksWhere<{ target: true }>
/** 완료 때 건수를 남기는 업무 */
export type CountedCheck = TasksWhere<{ counts: CountsSpec }>
/** 줄 상태 뒤에 건수를 붙이는 업무 */
export type NotedCheck = TasksWithSlot<'notes'>
/** 완료 창에 대상 자산 줄을 채우는 업무 */
export type ItemizedCheck = TasksWithSlot<'items'>
/** 완료 창에 사람 줄을 펼치는 업무 */
export type PeopleCheck = TasksWithSlot<'people'>
/** 완료 기록과 같은 트랜잭션에서 모듈이 잇는 일이 있는 업무 */
export type DoneCheck = TasksWithSlot<'done'>

// ── 건수 형식에서 이끌어 낸 저장값 타입 ──

type Flat<T> = { [P in keyof T]: T[P] }
type Nums<K extends string> = { [P in K]: number }
type RowFieldOf<F> =
  F extends { type: 'enum'; of: readonly (infer E)[] } ? E
    : (F extends { type: 'text' } ? string : F extends { type: 'number' } ? number : boolean) | (F extends { nullable: true } ? null : never)
type RowOf<R> = { -readonly [P in keyof R]: RowFieldOf<R[P]> }
type CountsOf<S> =
  S extends { shape: 'fields'; fields: readonly (infer F extends string)[] }
    ? Flat<Nums<F>
      & (S extends { nullable: readonly (infer N extends string)[] } ? { [P in N]: number | null } : unknown)
      & (S extends { paired: readonly (infer Q extends string)[] } ? { [P in Q]?: number } : unknown)>
    : S extends { shape: 'kinds'; totals: readonly (infer T extends string)[]; key: infer Key extends string; kinds: readonly (infer Kd extends string)[]; fields: readonly (infer F extends string)[] }
      ? Flat<Nums<T> & { [P in Key]: Record<Kd, Nums<F>> }>
      : S extends { shape: 'rows'; totals: readonly (infer T extends string)[]; key: infer Key extends string; row: infer R }
        ? Flat<Nums<T> & { [P in Key]: RowOf<R>[] }>
        : never

/** 업무마다 남기는 건수의 모양(02-data-model `periodic_check.counts`) — `CHECK_DEFS` 의 `counts` 에서 이끌어 낸다 */
export type CheckCounts = { [K in CountedCheck]: CountsOf<Defs[K]['counts']> }

// ── 저장값 읽기 ──

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null
const num = (o: Record<string, unknown>, k: string): number | null => (typeof o[k] === 'number' ? o[k] as number : null)

/** 숫자 칸을 모두 읽는다 — 하나라도 숫자가 아니면 null */
function nums(o: Record<string, unknown>, keys: readonly string[]): Record<string, number> | null {
  const out: Record<string, number> = {}
  for (const k of keys) {
    const n = num(o, k)
    if (n === null) return null
    out[k] = n
  }
  return out
}

/** 줄 하나 — 필수 칸이 맞지 않으면 null */
function rowOf(x: unknown, spec: Readonly<Record<string, CountRowField>>): Record<string, unknown> | null {
  const r = isObj(x) ? x : {}
  const out: Record<string, unknown> = {}
  for (const [k, f] of Object.entries(spec)) {
    const v = r[k]
    if (f.type === 'enum') {
      const hit = f.of.find((e) => e === v)
      if (hit === undefined) return null
      out[k] = hit
      continue
    }
    const ok = f.type === 'text' ? typeof v === 'string' : f.type === 'number' ? typeof v === 'number' : typeof v === 'boolean'
    if (ok) out[k] = v
    else if (f.nullable) out[k] = null
    else return null
  }
  return out
}

/** 저장된 건수(json)를 형식대로 읽는다 — 형식이 아니면 null(화면은 그 기록의 건수 줄을 그리지 않는다) */
export function readCounts(spec: CountsSpec, v: unknown): Record<string, unknown> | null {
  if (!isObj(v)) return null
  if (spec.shape === 'fields') {
    const base = nums(v, spec.fields)
    if (!base) return null
    const out: Record<string, unknown> = { ...base }
    for (const k of spec.nullable ?? []) out[k] = num(v, k)
    const paired = spec.paired ? nums(v, spec.paired) : null
    return paired ? { ...out, ...paired } : out
  }
  const totals = nums(v, spec.totals)
  if (!totals) return null
  const inner = v[spec.key]
  if (spec.shape === 'kinds') {
    if (!isObj(inner)) return null
    const by: Record<string, Record<string, number>> = {}
    for (const kind of spec.kinds) {
      const c = inner[kind]
      const got = isObj(c) ? nums(c, spec.fields) : null
      if (!got) return null
      by[kind] = got
    }
    return { ...totals, [spec.key]: by }
  }
  if (!Array.isArray(inner)) return null
  const rows: Record<string, unknown>[] = []
  for (const x of inner as unknown[]) {
    const r = rowOf(x, spec.row)
    if (r) rows.push(r)
    else if (spec.badRow === 'reject') return null
  }
  return { ...totals, [spec.key]: rows }
}

/** 업무의 저장된 건수를 그 업무의 모양으로 — 건수를 남기지 않는 업무이거나 형식이 아니면 null */
export function readCheckCounts<K extends CheckTask>(task: K, v: unknown): (K extends CountedCheck ? CheckCounts[K] : never) | null {
  const spec = checkDefOf(task).counts
  return spec ? readCounts(spec, v) as (K extends CountedCheck ? CheckCounts[K] : never) | null : null
}

// ── 완료 창 표 읽기 ──

/** 경로(`a.b.c`) 하나의 숫자 — 없거나 숫자가 아니면 null */
function at(v: unknown, path: string): number | null {
  let x: unknown = v
  for (const k of path.split('.')) x = x && typeof x === 'object' ? (x as Record<string, unknown>)[k] : undefined
  return typeof x === 'number' ? x : null
}

/** 표의 값 하나를 저장한 건수에서 읽는다 — 읽을 수 없으면 null */
export function tableValue(value: TableValue, counts: unknown): number | null {
  if (typeof value === 'string') return at(counts, value)
  if ('minus' in value) {
    const a = tableValue(value.minus[0], counts)
    const b = tableValue(value.minus[1], counts)
    return a === null || b === null ? null : a - b
  }
  const [head, tail] = value.sum.split('.*.')
  const group = head && counts && typeof counts === 'object' ? (counts as Record<string, unknown>)[head] : undefined
  if (!group || typeof group !== 'object' || !tail) return null
  let n = 0
  for (const x of Object.values(group)) {
    const one = at(x, tail)
    if (one === null) return null
    n += one
  }
  return n
}

/** 칸 하나의 값과 표시 — 값 `null` 은 "—" 칸 */
export type TableCellValue = { n: number; warn: boolean; link?: CheckLink } | null

/** 칸 하나를 읽는다 — 주황 · 링크는 1 이상일 때만 */
export function tableCell(cell: TableCell, counts: unknown): TableCellValue {
  if (cell === null) return null
  const spec = typeof cell === 'object' && 'v' in cell ? cell : { v: cell }
  const n = tableValue(spec.v, counts)
  if (n === null) return null
  const on = n > 0
  return { n, warn: Boolean('warn' in spec && spec.warn) && on, ...('link' in spec && spec.link && on ? { link: spec.link } : {}) }
}

/** 그릴 숫자 열의 자리 — 모든 줄의 값이 비는 열은 뺀다 */
export function tableColumns(table: CheckTable, counts: unknown): number[] {
  const width = table.head.length - 1
  return Array.from({ length: width }, (_, i) => i).filter((i) => table.rows.some((r) => tableCell(r.cells[i] ?? null, counts) !== null))
}
