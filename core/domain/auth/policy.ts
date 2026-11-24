import type { Ctx, Role } from './ctx'
import type { NotifyKind } from '../notify/kinds'

// 역할 기준은 docs/design/07-permissions.md 의 표다. 여기서만 읽는다.

const ADMIN = ['ADMIN', 'SUPERADMIN'] as const

export const isAdminOrSuperadmin = (ctx: Ctx) => ADMIN.includes(ctx.role as never)
export const isSuperadmin = (ctx: Ctx) => ctx.role === 'SUPERADMIN'

/** 분류·속성 정의 조회는 전사 공개. 자산 등록 화면이 읽어야 한다. */
export const canReadClassification = (_ctx: Ctx) => true

/** 분류·속성 정의 변경은 ADMIN 이상. */
export const canManageClassification = (ctx: Ctx) => isAdminOrSuperadmin(ctx)

/** 자산 밖의 변경 이력은 ADMIN 이상만 본다. 설정·권한 변경 내역이 들어 있다. */
export const canReadChangeLog = (ctx: Ctx) => isAdminOrSuperadmin(ctx)

/**
 * 자산 이력 전체를 볼 수 있는지. 07-permissions.md 의 dto 표 —
 * USER 는 최근 5건, ADMIN 이상은 전체다.
 */
export const canSeeFullAssetHistory = (ctx: Ctx) => isAdminOrSuperadmin(ctx)

/** 임직원·조직·직무 조회는 전사 공개. 자산 배정 화면이 사람 목록을 읽어야 한다. */
export const canReadDirectory = (_ctx: Ctx) => true

/** 임직원 등록·수정, 조직·직무 편집은 ADMIN 이상. */
export const canManageDirectory = (ctx: Ctx) => isAdminOrSuperadmin(ctx)

/** 퇴사 처리 · 퇴사 되돌리기 · 파기는 시스템 운영자만. 파기는 되돌릴 수 없다. */
export const canMarkPersonLeft = (ctx: Ctx) => isSuperadmin(ctx)

// ── 자산 ──────────────────────────────────────────────
// 07-permissions 의 표: 조회는 전사, 등록·수정·배정·회수·초기화는 ADMIN,
// 폐기는 SUPERADMIN 전용이다.

/** 자산 조회는 전사 공개. 필드 제한은 dto 가 한다. 늘 true 라도 호출을 생략하지 않는다. */
export const canReadAsset = (_ctx: Ctx) => true

export const canWriteAsset = (ctx: Ctx) => isAdminOrSuperadmin(ctx)

/** 폐기는 되돌릴 수 없으므로 시스템 운영자만. */
export const canDisposeAsset = (ctx: Ctx) => isSuperadmin(ctx)

// ── 소프트웨어 · 계정 · 비용 ───────────────────────────
// 07-permissions 의 표: 소프트웨어·좌석 조회는 전사, 계정 할당·해제와 계약 편집은
// ADMIN, 비용 조회는 ADMIN 이상이다. 금액은 조회 자체를 제한한다.

/** 소프트웨어·좌석 조회는 전사 공개. 금액 칸은 dto 가 canSeeCost 로 거른다. */
export const canReadSoftware = (_ctx: Ctx) => true

/** 소프트웨어·플랜 편집과 계정 할당·해제는 ADMIN 이상. */
export const canManageAccount = (ctx: Ctx) => isAdminOrSuperadmin(ctx)

/**
 * 남의 계정까지 볼 수 있는지. **USER 는 자기 계정만 본다** — 07-permissions.
 *
 * 좌석 숫자를 보여주는 일과 계정 식별자를 보여주는 일은 다른 결정이다.
 * 계정 식별자(`ops-root` 같은)와 관리자 여부는 공격 표면이다.
 */
export const canReadAllAccounts = (ctx: Ctx) => isAdminOrSuperadmin(ctx)

/**
 * 금액을 볼 수 있는지. 구매가·계약 금액·플랜 단가가 모두 여기 걸린다.
 * 다른 권한과 달리 **조회 자체를 제한한다** — dto 에서 필드를 뺀다.
 */
export const canSeeCost = (ctx: Ctx) => isAdminOrSuperadmin(ctx)

/** 보안 지원 종료 조회는 전사 공개다. 자기 기기가 교체 대상인지 누구나 본다(07-permissions). */
export const canReadEol = (_ctx: Ctx) => true

/** 하드웨어 상위 OS 등록과 교체 판정 확인은 관리자만. 예산이 걸린 기록이다. */
export const canManageEol = (ctx: Ctx) => isAdminOrSuperadmin(ctx)

/** 계약·결제·월 환산 편집은 ADMIN 이상. 조회는 canSeeCost 가 가린다. */
export const canManageCost = (ctx: Ctx) => isAdminOrSuperadmin(ctx)

/**
 * 첨부는 붙은 대상에 따라 판단이 다르다.
 * 계약 첨부에는 금액이 적혀 있으므로 비용 권한을 따른다 — 07-permissions.
 */
export const canReadAttachment = (
  ctx: Ctx,
  attachment: { contractId: string | null },
) => (attachment.contractId ? canSeeCost(ctx) : true)

/** 첨부 올리기·지우기. ADMIN 이상, 계약 첨부면 비용 권한도(07-permissions). */
export const canWriteAttachment = (
  ctx: Ctx,
  attachment: { contractId: string | null },
) => isAdminOrSuperadmin(ctx) && (attachment.contractId ? canSeeCost(ctx) : true)

// ── 월간 내보내기 (단계 8) ──

/** 내보내기 목록과 수동 생성. ADMIN 이상(07-permissions). */
export const canExport = (ctx: Ctx) => isAdminOrSuperadmin(ctx)

/** 묶음 내려받기. 계약·비용 파일이 든 묶음이면 비용 권한도 — 지금은 같은 역할이라 갈리지 않는다. */
export const canReadExport = (ctx: Ctx, snapshot: { hasCost: boolean }) =>
  canExport(ctx) && (snapshot.hasCost ? canSeeCost(ctx) : true)

// ── 접근 통제 (단계 6) — 셋 다 시스템 운영자만(07-permissions) ──

/** 로그인 이력과 차단 목록 조회. 비용처럼 조회도 제한한다. */
export const canSeeLoginLog = (ctx: Ctx) => isSuperadmin(ctx)

/**
 * IP 제한이 이 사용자에게 걸리는가. **시스템 운영자만**(`ip_setting.scope = 'SUPERADMIN'`, 03-flows 2).
 * 직원은 어디서든 접속한다.
 */
export const isIpRestricted = (ctx: Ctx) => isSuperadmin(ctx)

/** 새 기기 로그인을 알릴 계정. 추가 확인 대신 알린다(03-flows 1, 2026-11-07). */
export const notifiesNewDevice = (ctx: Ctx) => isSuperadmin(ctx)

/** IP 제한 설정(허용 목록·켜기·끄기·확인). IP 제한이 시스템 운영자에게만 걸린다(03-flows 2). */
export const canManageIpGuard = (ctx: Ctx) => isSuperadmin(ctx)

/** 자동 차단 해제와 영구 전환. 두 조치 모두 수행자와 시각이 남는다(03-flows 3). */
export const canReleaseBlock = (ctx: Ctx) => isSuperadmin(ctx)

// ── 운영 기능 (단계 7) — 07-permissions ──

/** 분실 신고. 일반 사용자는 자기가 쓰는 자산만, 관리자는 아무 자산이나. */
export const canReportLost = (ctx: Ctx, asset: { holderId: string | null }) =>
  isAdminOrSuperadmin(ctx) || (ctx.personId !== null && asset.holderId === ctx.personId)

/** 분실 판정(확정·종결·되찾음). */
export const canJudgeLoss = (ctx: Ctx) => isAdminOrSuperadmin(ctx)

/** 실사 회차 열기·확인·마감. */
export const canRunAudit = (ctx: Ctx) => isAdminOrSuperadmin(ctx)

/** CSV 가져오기 — 올리기·미리보기·적용·버리기. 폐기 행은 따로 canDisposeAsset 을 본다. */
export const canImportAssets = (ctx: Ctx) => isAdminOrSuperadmin(ctx)

/** 가져오기 되돌리기. 여러 자산을 한 번에 되돌리므로 시스템 운영자만. */
export const canRevertImport = (ctx: Ctx) => isSuperadmin(ctx)

// ── 알림 (03-flows 17, 2026-11-19 03-decisions E-3 · E-6) ─────────────────

/**
 * 우상단 프로필에 적을 역할(06-glossary "사람과 조직" 의 말로 화면이 바꾼다). 판정이 아니라 표시다.
 * 역할을 읽는 곳을 이 파일 하나로 두려고 함수로 연다 — U-3 에서 권한 그룹으로 바뀌면 이 안쪽만 바꾼다.
 */
export const displayRoleOf = (ctx: Ctx): Role => ctx.role

/**
 * 알림함 조회와 읽음 표시 · 우상단 종 버튼. **로그인한 누구나 연다**(2026-11-24, 05-questions X-5).
 * 알림함은 늘 자기 줄만 읽으므로 그것이 인가다 — 관리 책임자는 권한 그룹이 없어도 알림을 받는다.
 */
export const canReadInbox = (_ctx: Ctx) => true

/** 알림 받는 계정 정하기. 시스템 운영자만(E-6). */
export const canAssignNotification = (ctx: Ctx) => isSuperadmin(ctx)

/**
 * 그 종류의 알림을 받을 수 있는가 — **그 알림을 볼 권한이 있는 역할만**(E-3). 종류마다 07-permissions 의
 * 한 행을 따른다. 알림이 권한 밖의 정보(IP · 퇴사자 이름 등)를 보여 주지 않게. 짝의 정본은 03-flows 17 의 표다.
 */
const RECEIVE_BY: Record<NotifyKind, (ctx: Ctx) => boolean> = {
  LOST_REPORTED: canJudgeLoss, // 분실 판정
  WIPE_REQUIRED: canWriteAsset, // 초기화 완료
  AUDIT_ESCALATED: canRunAudit, // 실사 진행
  IP_BLOCKED: canManageIpGuard, // IP 제한 설정
  NEW_DEVICE: canSeeLoginLog, // 로그인 이력 조회
  EXPORT_FAILED: canExport, // 월간 내보내기 조회·생성·내려받기
  EOL_SCHEMA: canManageEol, // 하드웨어 상위 OS 등록·수정
  EXPIRY_DAILY: canSeeCost, // 비용 조회 — 계약 갱신이 들어 있다
  EXPORT_READY: canExport, // 월간 내보내기 조회·생성·내려받기
  PERSON_RETENTION: canMarkPersonLeft, // 퇴사 처리·파기
}

export const canReceiveNotification = (ctx: Ctx, kind: NotifyKind) => RECEIVE_BY[kind](ctx)
