// 테스트가 쓰는 ctx 셋. 실제 권한(perms)을 손으로 적으면 파일마다 항목 열셋이 흩어지므로 여기 한 곳에서 만든다.
// 값의 정본은 07-permissions "권한 항목과 단계" 의 "자산 담당자 기본값" 칸이다.
import { NO_PERMS, roleCtx, type Area, type Ctx, type Level, type Perms } from '@/core/domain/auth/ctx'

/** 기본 그룹 "자산 담당자" 의 권한(07-permissions · 05-questions U3-1). 마이그레이션이 넣는 값과 같다. */
export const ASSET_MANAGER: Perms = Object.freeze({
  ...NO_PERMS,
  asset: 3, loss: 2, software: 3, cost: 1, export: 2, directory: 3,
  job_grade: 3, classification: 3, change_log: 1, company: 1, notify: 1,
})

/**
 * 2026-11-23 까지의 `ADMIN` 이 하던 일 — 자산 담당자에 비용 · 계약 삭제를 더한 것. 07-permissions 의 "최고 관리자가
 * 그룹에서 삭제로 올리면 지금과 똑같아진다" 이다. 기능을 테스트하는 파일은 이 값으로 옛 관리자를 흉내 낸다.
 */
export const OLD_ADMIN: Perms = Object.freeze({ ...ASSET_MANAGER, cost: 3 })

/** 실제 권한을 준 사람. 일부 항목만 줄 때는 `{ cost: 1 }` 처럼 적는다. */
export function asCtx(userId: string, perms: Partial<Record<Area, Level>>, personId: string | null = null): Ctx {
  return { ...roleCtx(userId, 'USER'), personId, perms: Object.freeze({ ...NO_PERMS, ...perms }) }
}

/** 아무 권한도 없는 일반 사용자. */
export const asUser = (userId: string, personId: string | null = null): Ctx => ({ ...roleCtx(userId, 'USER'), personId })

/** 최고 관리자. */
export const asSuper = (userId: string, personId: string | null = null): Ctx => ({ ...roleCtx(userId, 'SUPERADMIN'), personId })

/** 정보 공개 범위의 저장값을 실은 ctx — 최고 관리자가 정보 공개 범위 탭에서 저장한 값처럼(단계 U-4). */
export const withVisibility = (ctx: Ctx, visibility: Ctx['visibility']): Ctx => ({ ...ctx, visibility })
