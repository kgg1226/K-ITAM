import type { Ctx } from './ctx'

// 역할 기준은 docs/design/07-permissions.md 의 표다. 여기서만 읽는다.

const ADMIN = ['ADMIN', 'SUPERADMIN'] as const

export const isAdmin = (ctx: Ctx) => ADMIN.includes(ctx.role as never)
export const isSuper = (ctx: Ctx) => ctx.role === 'SUPERADMIN'

/** 분류·속성 정의 조회는 전사 공개. 자산 등록 화면이 읽어야 한다. */
export const canReadClassification = (_ctx: Ctx) => true

/** 분류·속성 정의 변경은 ADMIN 이상. */
export const canManageClassification = (ctx: Ctx) => isAdmin(ctx)
