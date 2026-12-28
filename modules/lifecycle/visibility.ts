// 이 모듈이 가진 정보의 공개 범위 선언(07-permissions "정보 공개 범위" 기본값 표, 단계 U-4).
// 자산 번호 · 모델 · 상태는 목록 그 자체라 이 표에 없다 — 숨길 수 없다(05-questions U4-2).
import type { Ctx } from '@/core/domain/auth/ctx'
import { canSeeField } from '@/core/domain/auth/policy'
import type { FieldSpec } from '@/core/domain/auth/visibility'

export const fields = {
  /** 본인 자산은 늘 보인다. 숨기면 사용자 id 도 뺀다(05-questions U4-3) — 판정할 때 `holderId` 를 넘긴다. */
  holder: {
    key: 'asset.holder', area: 'asset', label: '사용자 이름', group: '하드웨어 자산', order: 1,
    description: '본인 자산의 사용자 이름은 항상 보입니다. 임직원 목록의 보유 자산 수도 따릅니다',
    defaults: { general: false, manager: true },
  },
  serial: {
    key: 'asset.serial', area: 'asset', label: '일련번호', group: '하드웨어 자산', order: 2,
    defaults: { general: false, manager: true },
  },
  attrs: {
    key: 'asset.attrs', area: 'asset', label: '상세 정보(분류별 속성)', group: '하드웨어 자산', order: 4,
    defaults: { general: true, manager: true },
  },
} as const satisfies Record<string, FieldSpec>

// ── 자산 사용자를 dto 에 싣는 한 곳 — service 와 reads 가 같은 규칙을 쓴다 ──

/**
 * 사용자 id · 이름. 숨김이면 빈 객체 — 펼쳐 넣으면 칸이 생기지 않는다. 그 자산의 관리 책임자는 "관리 책임자" 열을 따른다
 * — `managerId` 를 함께 넘긴다(05-questions X-7, 단계 U-5b).
 */
export function holderOf(
  ctx: Ctx,
  r: { holderId: string | null; holder?: { name: string } | null; managerId?: string | null },
): { holderId?: string | null; holderName?: string | null } {
  return canSeeField(ctx, fields.holder, { holderId: r.holderId, managerId: r.managerId ?? null })
    ? { holderId: r.holderId, holderName: r.holder?.name ?? null }
    : {}
}

/** 이름만 싣는 자리(목록 · 지원 종료 · 실사) — id 는 화면에 쓰지 않으므로 보내지 않는다. */
export function pickName(h: { holderName?: string | null }): { holderName?: string | null } {
  return 'holderName' in h ? { holderName: h.holderName } : {}
}

// ── 자산의 관리 책임자를 dto 에 싣는 한 곳 — 상세 머리와 목록 열이 같은 판정을 쓴다(리뷰 R-53) ──

/** 관리 책임자 · 이관 대기를 읽을 때 함께 가져오는 칸 */
export const MANAGER_INCLUDE = {
  manager: { select: { name: true, status: true, org: { select: { name: true } } } },
  managerPending: { select: { name: true } },
} as const

/**
 * 관리 책임자와 이관 대기(03-flows 21). **이름은 공개 범위 표에 없어 늘 보인다**(07-permissions "정보 공개 범위") — 목록 그 자체처럼.
 * 자산 상세 머리와 자산 목록의 "관리 책임자" 열이 이 하나를 쓴다(03-decisions 13-98).
 */
export function managerOf(r: {
  managerId: string | null
  managerPendingId: string | null
  manager?: { name: string; status: string; org?: { name: string } | null } | null
  managerPending?: { name: string } | null
}): {
  manager: { id: string; name: string; orgName: string | null; left: boolean } | null
  managerPending: { id: string; name: string } | null
} {
  return {
    manager: r.manager && r.managerId
      ? { id: r.managerId, name: r.manager.name, orgName: r.manager.org?.name ?? null, left: r.manager.status === 'LEFT' }
      : null,
    // 확인 전까지 "이관 대기 — {이름}" 을 함께 보인다(screens.md "소프트웨어 상세" — 자산 상세 · 목록도 같다)
    // id 는 수정 칸의 고르기에서 지금 대기 중인 사람을 빼는 데 쓴다(리뷰 R-53) — 관리 책임자 id 와 같은 공개다
    managerPending: r.managerPending && r.managerPendingId ? { id: r.managerPendingId, name: r.managerPending.name } : null,
  }
}
