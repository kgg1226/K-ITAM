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
/** 임직원 목록 */
export const peopleHref = (locale: string) => at(locale, '/people')

// ── 자산 ──────────────────────────────────────────────

/** 자산 상세 */
export const assetHref = (locale: string, id: string) => at(locale, `/assets/${seg(id)}`)
/** 자산 수정 */
export const assetEditHref = (locale: string, id: string) => at(locale, `/assets/${seg(id)}/edit`)
/** 자산 등록 */
export const assetNewHref = (locale: string) => at(locale, '/assets/new')

/** 자산 목록이 받는 거르기 조건(`modules/lifecycle/pages/asset-list.tsx` 의 질의 이름 그대로) */
export type AssetListQuery = {
  holderId?: string | readonly string[]
  orgId?: string | readonly string[]
  classId?: string | readonly string[]
  status?: string | readonly string[]
  warranty?: string
  auditUnchecked?: string
}
/** 자산 목록 — 조건이 없으면 거르지 않은 목록 */
export const assetListHref = (locale: string, q: AssetListQuery = {}) => at(locale, '/assets', q)

// ── 소프트웨어 · 계약 · 계정 ──────────────────────────

/** 소프트웨어 상세 */
export const softwareHref = (locale: string, id: string) => at(locale, `/software/${seg(id)}`)
/** 소프트웨어 현황 */
export const softwareListHref = (locale: string) => at(locale, '/software')

/** 계약 상세 */
export const contractHref = (locale: string, id: string) => at(locale, `/contracts/${seg(id)}`)
/** 계약 수정 */
export const contractEditHref = (locale: string, id: string) => at(locale, `/contracts/${seg(id)}/edit`)
/** 계약 등록 — 소프트웨어 상세에서 열면 그 소프트웨어(와 플랜)를 고른 채 */
export const contractNewHref = (locale: string, q: { software?: string; plan?: string } = {}) => at(locale, '/contracts/new', q)
/** 계약 목록 */
export const contractListHref = (locale: string) => at(locale, '/contracts')

/** 계정 관리 */
export const accountListHref = (locale: string) => at(locale, '/accounts')
/** 공용 계정 */
export const sharedAccountsHref = (locale: string) => at(locale, '/accounts/shared')

// ── 조직 · 직무 · 분류(그것이 골라진 채) ─────────────

/** 조직 화면 — `orgId` 를 주면 그 조직이 골라진 채 */
export const orgHref = (locale: string, orgId?: string | null) => at(locale, '/settings/org', { org: orgId })
/** 직무 화면 — `roleId` 를 주면 그 직무가 골라진 채, `anchor` 는 그 안의 칸(`job-defaults`) */
export const jobRoleHref = (locale: string, roleId?: string | null, anchor?: string) =>
  at(locale, '/settings/job-roles', { role: roleId }, anchor)
/** 분류 화면 — `classId` 를 주면 그 분류가 골라진 채 */
export const classHref = (locale: string, classId?: string | null) => at(locale, '/settings/classification', { class: classId })
