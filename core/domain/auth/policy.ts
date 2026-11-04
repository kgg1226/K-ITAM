import type { Ctx } from './ctx'

// 역할 기준은 docs/design/07-permissions.md 의 표다. 여기서만 읽는다.

export function isAdmin(ctx: Ctx): boolean {
  return ctx.role === 'ADMIN' || ctx.role === 'SUPERADMIN'
}

/** 분류·속성 정의 변경. USER 는 불가, ADMIN 이상만 가능. */
export function canManageClassification(ctx: Ctx): boolean {
  return isAdmin(ctx)
}

/** 분류·속성 조회는 전사 공개다. 자산 등록 화면이 이걸 읽어야 한다. */
export function canReadClassification(_ctx: Ctx): boolean {
  return true
}
