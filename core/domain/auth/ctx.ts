// 요청 한 번의 권한 문맥(07-permissions "코드"). 순수 타입과 값만 둔다 — 외부 라이브러리도 모듈도 import 하지 않는다.

import type { FeatureId } from '@/core/domain/features'

/**
 * `user.role`. **`USER` · `SUPERADMIN` 둘만 남았다**(2026-11-23, 03-decisions U-7) — `ADMIN` 이던 계정은 마이그레이션이
 * 기본 권한 그룹 "자산 담당자" 로 옮겼다(03-flows 22).
 */
export type Role = 'USER' | 'SUPERADMIN'

/**
 * 권한 항목(07-permissions "권한 항목과 단계", 열셋). 순서는 그 표의 순서이며 화면의 항목별 권한 표도 이 순서다.
 * `perm_group_grant` · `user_perm_grant` 의 CHECK 가 같은 목록이다(마이그레이션 `20261124053000_permission_groups`).
 */
export const AREAS = [
  'asset', 'loss', 'software', 'cost', 'export', 'directory', 'job_grade',
  'classification', 'change_log', 'login_log', 'company', 'notify', 'access_security',
] as const
export type Area = (typeof AREAS)[number]

/** 없음 · 조회 · 수정 · 삭제. **위 단계가 아래를 모두 포함한다**(03-decisions 7-1). */
export type Level = 0 | 1 | 2 | 3
export const LEVELS = [0, 1, 2, 3] as const satisfies readonly Level[]

/**
 * 항목마다의 최고 단계(07-permissions 항목 표의 "최고 단계" 칸). 지우는 동작이 없는 항목에는 삭제가 없다.
 * 서버는 이보다 높은 값을 저장하지 않고, 화면은 그 단계에 줄을 그어 고를 수 없게 한다.
 */
export const MAX_LEVEL: Readonly<Record<Area, Level>> = {
  asset: 3,
  loss: 2,
  software: 3,
  cost: 3,
  export: 2,
  directory: 3,
  job_grade: 3,
  classification: 3,
  change_log: 1,
  login_log: 1,
  company: 2,
  notify: 2,
  // 허용 IP 고치기 · 지우기 · 전체 끄기는 최고 관리자 전용이다(03-decisions 8-1)
  access_security: 2,
}

export type Perms = Readonly<Record<Area, Level>>

/** 아무 권한도 없음 — 일반 사용자. */
export const NO_PERMS: Perms = Object.freeze(
  Object.fromEntries(AREAS.map((a) => [a, 0])) as Record<Area, Level>,
)

/**
 * 정보 공개 범위의 저장값 한 줄(07-permissions "정보 공개 범위"). requireCtx 가 `app_setting.visibility` 에서 싣는다.
 * `reader` 는 항목 조회 권한이 있는 사람의 칸이다 — 선언에 `readersOnly` 가 있는 정보만 저장하고, 없으면 보임이다.
 */
export type VisibilityValue = { general: boolean; manager: boolean; reader?: boolean }

export type Ctx = {
  userId: string
  /** 임직원 레코드와 연결된 계정만 값이 있다. 자기 자산 · 관리 책임자 판정에 쓴다. */
  personId: string | null
  role: Role
  /** 실제 권한. 그룹과 개별 추가를 항목마다 최댓값으로 합친 것. requireCtx 가 요청마다 한 번 읽는다 */
  perms: Perms
  /** 정보 공개 범위의 저장값. 줄이 없으면 모듈이 선언한 기본값을 쓴다 */
  visibility: Readonly<Record<string, VisibilityValue>>
  /** IP 제한 대상으로 지정되었는가(ip_restricted_user). 최고 관리자는 이 값과 관계없이 대상이다 — 03-decisions 7-8 */
  ipRestricted: boolean
  /**
   * 켠 기능 중 끌 수 있는 것(03-flows 37, 02-data-model `app_setting.featuresOn`). requireCtx 가 요청마다 한 번 싣는다.
   * 비어 있으면(역할만 아는 자리 · 테스트 · 예약 작업) 처음 설치 값으로 본다 — `isFeatureOn`
   */
  features?: ReadonlySet<FeatureId>
}

/**
 * 스케줄 작업이 쓰는 ctx 하나(05-questions X-4). 모든 항목 최고 단계, 공개 범위 모두 보임(항목 권한이 있으면 늘 보인다),
 * 사람 아님, IP 제한 아님. **이력은 `writeSystemChangeLog` 로만 남긴다** — 이 ctx 의 userId 를 수행자로 적지 않는다.
 */
export const SYSTEM_CTX: Ctx = Object.freeze({
  userId: 'system',
  personId: null,
  role: 'USER',
  perms: MAX_LEVEL,
  visibility: Object.freeze({}),
  ipRestricted: false,
})

/** 실제 권한 = 받은 권한 가운데 항목마다 가장 높은 단계(07-permissions "실제 권한 — 더하기만 한다"). 최고 단계를 넘는 값은 깎는다. */
export function effectivePerms(grants: Iterable<{ area: string; level: number }>): Perms {
  const out: Record<Area, Level> = { ...NO_PERMS }
  for (const g of grants) {
    if (!isArea(g.area)) continue
    const lv = Math.min(Math.max(0, Math.trunc(g.level)), MAX_LEVEL[g.area]) as Level
    if (lv > out[g.area]) out[g.area] = lv
  }
  return Object.freeze(out)
}

/** DB · 세션의 role 문자열을 읽는다. 모르는 값(옛 `ADMIN` 포함)은 일반 사용자다 — 권한은 그룹이 준다. */
export const roleOf = (v: unknown): Role => (v === 'SUPERADMIN' ? 'SUPERADMIN' : 'USER')

/**
 * 역할만 아는 자리(로그인 훅 · proxy · 남의 계정 판정)에서 쓰는 ctx. 실제 권한은 비어 있다 — 역할로만 갈리는
 * 판정(`isSuperadmin` · `isIpRestricted` 의 앞부분)에만 넘긴다. 항목 권한이 필요하면 `permsOf` 로 읽는다.
 */
export const roleCtx = (userId: string, role: unknown): Ctx => ({
  userId, personId: null, role: roleOf(role), perms: NO_PERMS, visibility: {}, ipRestricted: false,
})

export const isArea = (v: unknown): v is Area => typeof v === 'string' && (AREAS as readonly string[]).includes(v)

/** 저장할 수 있는 단계인가 — 1 이상, 그 항목의 최고 단계 이하. 없음(0)은 줄을 두지 않으므로 저장하지 않는다. */
export const isGrantable = (area: Area, level: number): level is 1 | 2 | 3 =>
  Number.isInteger(level) && level >= 1 && level <= MAX_LEVEL[area]
