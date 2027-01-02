/**
 * **연결 이동 주소 한 곳**(rulebook 04-ui "연결 이동", step-U U-12k, 03-decisions 11-3). 화면은 `/people/${id}` 같은 주소를
 * 직접 만들지 않고 이 함수들을 부른다 — `tests/arch/links.test.ts` 가 화면 파일의 주소 글자를 막는다.
 *
 * 주소는 글자일 뿐이다. 상대 모듈을 import 하지 않고(절대 규칙 3), 권한을 주지 않는다 — 가는 쪽 화면이 객체 단위 인가를
 * 다시 본다(절대 규칙 7). 걸러진 목록의 조건 이름은 그 목록이 이미 받는 질의 이름 그대로이고, 값은 거르지 않는다
 * (목록이 모르는 값은 목록이 무시한다).
 */

type QueryValue = string | number | readonly string[] | null | undefined

/** 언어를 붙인 주소. 빈 값(`null` · `undefined` · `''` · 빈 배열)은 빼고, 배열은 같은 이름으로 여러 번 싣는다 */
function at(locale: string, path: string, query?: Record<string, QueryValue>, anchor?: string): string {
  const p = new URLSearchParams()
  for (const [k, v] of Object.entries(query ?? {})) {
    if (v === null || v === undefined || v === '') continue
    if (typeof v === 'string' || typeof v === 'number') p.append(k, String(v))
    else for (const one of v) if (one !== '') p.append(k, one)
  }
  const qs = p.toString()
  return `/${locale}${path}${qs ? `?${qs}` : ''}${anchor ? `#${anchor}` : ''}`
}

const seg = (id: string) => encodeURIComponent(id)

// ── 임직원 ────────────────────────────────────────────

/** 임직원 상세 */
export const personHref = (locale: string, id: string) => at(locale, `/people/${seg(id)}`)
/**
 * 임직원 목록 — 조직(하위 조직까지, 03-decisions 13-44) · 직무로 거를 수 있다. 소속 인원 숫자에서 갈 때는 `status: 'CURRENT'`
 * (퇴사 제외 — 13-53)를 함께 실어 숫자와 건수를 맞춘다. 상태 고르기 칸의 값(재직 · 휴직 · 퇴사)도 그대로 싣는다.
 * `new: '1'` 은 머리 주 단추가 여는 임직원 추가 칸(03-decisions 13-119, 리뷰 R-47)
 */
export const peopleHref = (
  locale: string,
  q: {
    orgId?: string; jobRoleId?: string; new?: '1'
    /** 상태 선택 칸 값 — 외부 인력 둘은 03-flows 39(리뷰 R-254) */
    status?: 'CURRENT' | 'ACTIVE' | 'ON_LEAVE' | 'LEFT' | 'EXTERNAL' | 'EXTERNAL_ENDED' | 'CHECK'
    /** 보안 필터(03-flows 34 · 리뷰 R-238) — 서약 없음 · 올해 교육 미이수 */
    security?: 'pledge' | 'training'
    /** 보안 등급 필터(03-flows 6 · 13-301 · 리뷰 R-255) — '1' 이 주요 직무자 */
    grade?: string
  } = {},
) => at(locale, '/people', q)

// ── 네트워크 구성도 ─────────────────────────────────────

/** 네트워크 구성도 — 파일 판 탭(기본) · 클라우드 탭(`?tab=cloud`, 리뷰 R-294) */
export const networkMapHref = (locale: string, tab?: 'cloud') => at(locale, '/network-map', tab ? { tab } : {})

/** 구성도 그리기(03-flows 48) — `from` 은 이어 그릴 버전 */
export const networkDrawHref = (locale: string, from?: string) => at(locale, '/network-map/draw', from ? { from } : {})

// ── 자산 ──────────────────────────────────────────────

/** 자산 상세 */
export const assetHref = (locale: string, id: string) => at(locale, `/assets/${seg(id)}`)
/** 자산 수정 */
export const assetEditHref = (locale: string, id: string) => at(locale, `/assets/${seg(id)}/edit`)
/** 자산 등록 */
export const assetNewHref = (locale: string) => at(locale, '/assets/new')

/** 자산 목록이 받는 거르기 조건(`modules/lifecycle/pages/asset-list.tsx` 의 질의 이름 그대로) */
export { SHARED_HOLDER } from '@/core/domain/asset/rules'

export type AssetListQuery = {
  /** 무상 수리 만료 30일 안 · 지난 것(13-401 ③ · 리뷰 R-354) — `warranty`. 오늘 할 일 "30일 안에 만료" 가 연다 */
  due?: string
  /** 설치 위치(03-flows 26 · 리뷰 R-268) — 위치 id 또는 `none`(위치 미지정) */
  location?: string
  /** OS 상세 버전이 없는 자산(13-444 · 리뷰 R-414) — `none`. 보안 지원 종료 화면의 건수가 연다 */
  osDetail?: string
  holderId?: string | readonly string[]
  orgId?: string | readonly string[]
  classId?: string | readonly string[]
  /** 관리 책임자(사람 id) — 임직원 상세의 "관리하는 자산 n개" 에서 온다 */
  managerId?: string
  status?: string | readonly string[]
  statusOp?: string
  warranty?: string
  eol?: string
  auditUnchecked?: string
  managerLeft?: string
  q?: string
  /** 한 쪽 건수(03-decisions 13-13) — 기본값이면 싣지 않는다 */
  size?: string
  /** 속성 정의 id — 그 속성 값이 빈 자산만(속성 수정 칸의 "빈 자산 n대 보기 →", 리뷰 R-43) */
  attrEmpty?: string
  /** 보조저장매체 표시 분류의 자산만(관리대장, 13-255 · 리뷰 R-193) — 정기 점검 "보조저장매체 실태 점검" 줄 끝 링크 */
  media?: string
  /** 반출 중 · 반입 지연 자산(13-256) */
  carry?: string
  /** 보안 미준수(13-278) — `fail` */
  security?: string
  /** 목록에 없음(13-280) — `missing` */
  cloud?: string
  /** 도메인 · 인증서 자동 확인 사흘 이상 실패(03-flows 33 · R-237) — `fail` */
  domain?: string
  /** 복구 계획(03-flows 40 · R-256) — `core` · `none` · `untested` · `stale`. 정기 점검 "재해 복구 테스트" 줄 끝 링크 */
  recovery?: string
  /** 표시(03-flows 42 · R-271) — `public`(외부 공개) · `candidate`(공개 후보). 정기 점검 "공개 서버 점검" 줄 끝 링크 */
  mark?: string
}
/** 자산 목록 — 조건이 없으면 거르지 않은 목록 */
/** `Record` 는 목록이 유지하는 조건(lifecycle `assetListKeep`) 그대로 — 조건을 다시 나열하지 않는다(13-439 · 리뷰 R-400) */
export const assetListHref = (locale: string, q: AssetListQuery | Record<string, QueryValue> = {}) => at(locale, '/assets', q)
/** 클라우드 목록 대조 결과(13-280 ④) — 자산 ⋯ */
/** `link: '1'` 이면 표가 연결 후보 줄만(03-flows 31 "건수 줄" · 13-313 ③ · 리뷰 R-265) */
export const cloudCheckHref = (locale: string, q: { link?: string } = {}) => at(locale, '/assets/cloud', q)

// ── 소프트웨어 · 계약 · 계정 ──────────────────────────

/** 소프트웨어 상세 */
export const softwareHref = (locale: string, id: string, q: { plan?: string | null } = {}) => at(locale, `/software/${seg(id)}`, q)
/** 소프트웨어 상세의 플랜 수정 칸(오른쪽 영역) — 시트 상한 줄의 [시트 추가] 가 여기로 간다(03-decisions 13-223) */
export const planEditHref = (locale: string, softwareId: string, planId: string) =>
  at(locale, `/software/${seg(softwareId)}`, { do: 'plan-edit', pid: planId })
/** 소프트웨어 현황 — 관리 책임자(사람 id) · 보안 검토(03-flows 35 · 리뷰 R-239 — 검토 없음 · 조건부 · 보류)로 거를 수 있다. `apps=open` 은 원장에 없는 앱 구획을 펼친다(03-flows 47) */
export const softwareListHref = (locale: string, q: { managerId?: string; review?: 'none' | 'conditional' | 'hold'; apps?: 'open' } = {}) =>
  at(locale, '/software', q)

/** 계약 상세 */
export const contractHref = (locale: string, id: string) => at(locale, `/contracts/${seg(id)}`)
/** 계약 상세의 연도별 비용 구획(03-decisions 13-166 ③) — 재무 "내년 예상" 표의 줄이 그 소프트웨어 가장 최근 계약으로 간다(리뷰 R-101) */
export const contractYearsHref = (locale: string, id: string) => `${contractHref(locale, id)}#years-title`
/** 계약 수정 */
export const contractEditHref = (locale: string, id: string) => at(locale, `/contracts/${seg(id)}/edit`)
/** 계약 등록 — 소프트웨어 상세에서 열면 그 소프트웨어(와 플랜)를 고른 채 */
export const contractNewHref = (locale: string, q: { software?: string; plan?: string } = {}) => at(locale, '/contracts/new', q)
/** 계약 갱신 — 앞 계약 값을 채운 등록 화면(03-decisions 13-166, 리뷰 R-72) */
export const contractRenewHref = (locale: string, id: string) => at(locale, '/contracts/new', { renewFrom: id })
/** 계약 목록 */
/** 계약 목록 — 필터 버튼 `state`, 보안 조항 결과로 거른 주소 조건 `security`(03-flows 44 · 리뷰 R-275) */
export const contractListHref = (locale: string, q: { state?: string; security?: string } = {}) => at(locale, '/contracts', q)

// ── 대시보드 · 재무 상세 (screens "재무 상세", 리뷰 R-99) ─────────────

/** 대시보드 — 재무 상세 머리의 위치 표시가 돌아가는 곳 */
export const dashboardHref = (locale: string) => at(locale, '')
/** 하드웨어 자산 감가액 · 잔존가와 교체 예상가 — 대분류(`category`)로 거른다. 비우면 전체. `excluded: '1'` 이면 "계산 제외" 목록을 펼친다(13-363 ④) */
export const financeHardwareHref = (locale: string, q: { category?: string | null; excluded?: '1' } = {}) => at(locale, '/finance/hardware', q)
/** 소프트웨어 라이선스 갱신 예정 금액(리뷰 R-100) — 기간 `range`(12m · 6m) · 구분 `currency`(all · krw · fx) */
export const financeRenewalsHref = (locale: string, q: { range?: '12m' | '6m'; currency?: string } = {}) => at(locale, '/finance/renewals', q)
/** 소프트웨어 미사용 좌석 비용(리뷰 R-100) — 기간 `months`(12 · 6 · 3) */
/** 내년 소프트웨어 라이선스 예상 비용(리뷰 R-101) */
export const financeForecastHref = (locale: string) => at(locale, '/finance/forecast')
export const financeIdleSeatsHref = (locale: string, q: { months?: number } = {}) => at(locale, '/finance/idle-seats', q)
/** 팀별 1인당 소프트웨어 월 환산(리뷰 R-100) — 팀 `team`(조직 id, 비우면 전체) · 기간 `months`(3 · 6 · 12) */
export const financeTeamCostHref = (locale: string, q: { team?: string | null; months?: number } = {}) => at(locale, '/finance/team-cost', q)
/**
 * 비용·계약 비교 탭 — `card` 를 주면 소프트웨어 비용 카드의 그 비교 기준(팀별 · 직무별 …)을 연 채(리뷰 R-100). 팀별 표는 `sort`(정렬 열) ·
 * `team`(조직 id — "그 외" 에 들면 꺼낸다)으로 연다(03-decisions 13-204 ③, 리뷰 R-114)
 */
export const costCompareHref = (locale: string, q: { card?: string; sort?: string; team?: string } = {}) => at(locale, '/costs', { tab: 'compare', ...q })

/**
 * 계정 관리 — 소프트웨어로 거를 수 있다("이용 좌석 n / m석" 에서 온다). 기본 보기가 "확인 필요" 라 좌석 숫자와 건수를 맞추려면
 * `view: 'all'`(전체)을 함께 싣는다(screens "계정 확인 필요")
 */
export const accountListHref = (locale: string, q: { softwareId?: string; view?: 'all' | ('check' | 'admin')[] } = {}) => at(locale, '/accounts', q)
/** 공용 계정 — `new: '1'` 이면 등록 칸을 연 채 */
export const sharedAccountsHref = (locale: string, q: { new?: '1' } = {}) => at(locale, '/accounts/shared', q)

// ── 조직 · 직무 · 분류(그것이 골라진 채) ─────────────

/** 조직 화면 — `orgId` 를 주면 그 조직이 골라진 채 */
export const orgHref = (locale: string, orgId?: string | null) => at(locale, '/settings/org', { org: orgId })
/** 직무 화면 — `roleId` 를 주면 그 직무가 골라진 채, `anchor` 는 그 안의 칸(`job-defaults`) */
export const jobRoleHref = (locale: string, roleId?: string | null, anchor?: string) =>
  at(locale, '/settings/job-roles', { role: roleId }, anchor)
/** 분류 화면 — `classId` 를 주면 그 분류가 골라진 채 */
/** 설정 "설치 위치"(03-flows 26 · 13-316 · 리뷰 R-268) */
export const locationsHref = (locale: string, q: { new?: '1'; edit?: string } = {}) => at(locale, '/settings/locations', q)
export const classHref = (locale: string, classId?: string | null) => at(locale, '/settings/classification', { class: classId })
/** 분류 화면의 "분류 추가" 칸을 연 채(13-396 ③ · 리뷰 R-344) — 분류 수정 권한이 있을 때만 그린다 */
export const classAddHref = (locale: string) => at(locale, '/settings/classification', { new: '1' })
/** 분류 화면의 "속성" 카드 — 분류를 고른 채(`classId`), 속성 하나의 수정 칸(`attr` = 정의 id, 리뷰 R-43)이나 추가 칸(`attr` = 'new', 13-119)을 연 채 */
export const attrDefsHref = (locale: string, q: { classId?: string | null; attr?: string | null } = {}) =>
  at(locale, '/settings/classification', { class: q.classId, attr: q.attr })

// ── 변경 이력의 대상 ──────────────────────────────────

// ── 접속 위치 기록(screens "접속 위치", 03-flows 30 · 리뷰 R-195) ──

/** 기록 › 접속 위치 탭 — 사람 · 자산 · 필터(미확인 · 해외)로 걸러진 목록 */
export const accessLocationHref = (
  locale: string, q: { person?: string | null; asset?: string | null; filter?: 'unconfirmed' | 'abroad' | null } = {},
) => at(locale, '/settings/access-location', q)

/**
 * CSV 가져오기(자산 화면의 탭, flows/integrity 14-0 · 리뷰 R-322) — `kind` 는 종류(asset · people · training · purchase · access).
 * 업무 화면의 ⋯ 메뉴가 이 주소로 연결한다
 */
export const importHref = (locale: string, kind?: string) => at(locale, '/import', { kind })

/** 최고 관리자 설정 › 접속 위치(켜기 · 근무지) */
export const accessSettingHref = (locale: string) => at(locale, '/admin/access-location')

/**
 * 변경 이력 행의 대상으로 가는 주소(step-U 연결 이동 표 "변경 이력의 대상"). 상세 화면이 있는 대상 종류만 주소를 주고,
 * 그 밖(플랜 · 계정 · 설정 …)은 `null` — 화면이 글자로 둔다. 지워진 대상인지는 부르는 쪽이 가린다.
 */
export function changeTargetHref(locale: string, entity: string, id: string): string | null {
  switch (entity) {
    case 'person': return personHref(locale, id)
    case 'software': return softwareHref(locale, id)
    case 'contract': return contractHref(locale, id)
    case 'org': return orgHref(locale, id)
    case 'job_role': return jobRoleHref(locale, id)
    case 'classification': return classHref(locale, id)
    default: return null
  }
}
