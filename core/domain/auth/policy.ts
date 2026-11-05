import type { Ctx } from './ctx'

// 역할 기준은 docs/design/07-permissions.md 의 표다. 여기서만 읽는다.

const ADMIN = ['ADMIN', 'SUPERADMIN'] as const

export const isAdmin = (ctx: Ctx) => ADMIN.includes(ctx.role as never)
export const isSuper = (ctx: Ctx) => ctx.role === 'SUPERADMIN'

/** 분류·속성 정의 조회는 전사 공개. 자산 등록 화면이 읽어야 한다. */
export const canReadClassification = (_ctx: Ctx) => true

/** 분류·속성 정의 변경은 ADMIN 이상. */
export const canManageClassification = (ctx: Ctx) => isAdmin(ctx)

/** 자산 밖의 변경 이력은 ADMIN 이상만 본다. 설정·권한 변경 내역이 들어 있다. */
export const canReadChangeLog = (ctx: Ctx) => isAdmin(ctx)

/** 임직원·조직·직무 조회는 전사 공개. 자산 배정 화면이 사람 목록을 읽어야 한다. */
export const canReadDirectory = (_ctx: Ctx) => true

/** 임직원 등록·수정, 조직·직무 편집은 ADMIN 이상. */
export const canManageDirectory = (ctx: Ctx) => isAdmin(ctx)

/** 퇴사 처리와 파기는 최고관리자만. 되돌릴 수 없는 처리다. */
export const canMarkPersonLeft = (ctx: Ctx) => isSuper(ctx)
