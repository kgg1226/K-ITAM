# 07 권한 — 코드

> v1.2 · 2027-01-02 · `isHiddenFromReaders`(13-460). v1.1 · 2026-12-29 · 문체 정리(03-decisions 13-384) · `07-permissions.md` 에서 분리했다(03-decisions 13-382). 다른 절의 위치는 그 문서의 "문서 구성" 표에 있다.

## 코드

2026-11-23 에 **함수 안쪽만** 변경했다. 이름과 호출 지점은 그대로다 — "앞으로" 절이 약속한 대로다.

```ts
// core/domain/auth/ctx.ts — 순수 타입
export type Area =
  | 'asset' | 'loss' | 'software' | 'cost' | 'export' | 'directory' | 'job_grade'
  | 'classification' | 'change_log' | 'login_log' | 'company' | 'notify' | 'access_security'
export type Level = 0 | 1 | 2 | 3 // 없음 · 조회 · 수정 · 삭제 — 위 단계가 아래를 포함한다

export type Ctx = {
  userId: string
  personId: string | null
  role: 'USER' | 'SUPERADMIN'
  /** 실제 권한. 그룹과 개별 추가를 항목마다 최댓값으로 합친 것. requireCtx 가 요청마다 한 번 읽는다 */
  perms: Readonly<Record<Area, Level>>
  /** 정보 공개 범위의 저장값. 줄이 없으면 모듈이 선언한 기본값을 쓴다 */
  visibility: Readonly<Record<string, { general: boolean; manager: boolean; reader?: boolean }>>
  /** IP 제한 대상으로 지정되었는가(ip_restricted_user). 최고 관리자는 이 값과 관계없이 대상이다 — 03-decisions 7-8 */
  ipRestricted: boolean
}
```

```ts
// core/domain/auth/policy.ts — 순수 함수. DB 를 모른다.
export const isSuperadmin = (ctx: Ctx) => ctx.role === 'SUPERADMIN'
const level = (ctx: Ctx, a: Area): Level => (isSuperadmin(ctx) ? MAX_LEVEL[a] : ctx.perms[a] ?? 0)
const canRead = (ctx: Ctx, a: Area) => level(ctx, a) >= 1
const canEdit = (ctx: Ctx, a: Area) => level(ctx, a) >= 2
const canDelete = (ctx: Ctx, a: Area) => level(ctx, a) >= 3
/** 관리 책임자 판정. 객체가 들고 있는 managerId 를 본다 — ctx 에 목록을 싣지 않는다 */
const manages = (ctx: Ctx, o: { managerId: string | null }) =>
  ctx.personId !== null && o.managerId === ctx.personId

export const canSeeCost = (ctx: Ctx) => canRead(ctx, 'cost')
export const canManageCost = (ctx: Ctx) => canEdit(ctx, 'cost')
export const canDeleteContract = (ctx: Ctx) => canDelete(ctx, 'cost')
export const canRegisterAsset = (ctx: Ctx) => canEdit(ctx, 'asset') // 등록 — 넘길 자산이 없다
export const canWriteAsset = (ctx: Ctx, asset: { managerId: string | null }) =>
  canEdit(ctx, 'asset') || manages(ctx, asset)
export const canWriteAttachment = (ctx: Ctx, asset: { managerId: string | null }) =>
  canWriteAsset(ctx, asset) // 올리기. 계약 첨부면 canManageCost
export const canDeleteAttachment = (ctx: Ctx) => canDelete(ctx, 'asset') // 관리 책임자는 지우지 않는다
export const canManageDirectory = (ctx: Ctx) => canEdit(ctx, 'directory')
export const canManageJobGrade = (ctx: Ctx) => canEdit(ctx, 'job_grade')
export const canReadIpGuard = (ctx: Ctx) => canRead(ctx, 'access_security')
export const canAddIpAllow = (ctx: Ctx) => canEdit(ctx, 'access_security') // 추가로는 아무도 잠기지 않는다
export const canManageIpGuard = (ctx: Ctx) => isSuperadmin(ctx) // 고치기 · 지우기 · 전체 끄기(03-decisions 8-1)
export const canSetSuperadmin = (ctx: Ctx) => isSuperadmin(ctx) // 지정 · 해제(03-decisions 8-2)
export const canAssignManager = (ctx: Ctx) => isSuperadmin(ctx) // 관리 책임자 지정 · 취소(03-decisions 8-3)
/** 관리 책임 이관 확인 · 거절 — 지정된 본인만 */
export const canAcceptManager = (ctx: Ctx, o: { managerPendingId: string | null }) =>
  ctx.personId !== null && o.managerPendingId === ctx.personId
export const canReleaseBlock = (ctx: Ctx) => canEdit(ctx, 'access_security')
export const canReadCompany = (ctx: Ctx) => canRead(ctx, 'company') // 관리자 설정 › 회사 정보 탭(조회 꼬리표)
export const canEditCompany = (ctx: Ctx) => canEdit(ctx, 'company') // 회사명 · 자산번호 양식 저장
export const canReadNotifySettings = (ctx: Ctx) => canRead(ctx, 'notify') // 알림 · 메신저 탭. 수신 계정 지정 · 메신저 선택 · 메신저 발송 · 테스트 발송은 canAssignNotification(notify 수정)
/** 프로필 메뉴의 "관리자 설정" — 탭이 하나라도 열릴 때만(열 수 없는 메뉴는 올리지 않는다) */
export const canOpenAdminSettings = (ctx: Ctx) =>
  canReadCompany(ctx) || canReadNotifySettings(ctx) || canReadIpGuard(ctx) || canManageAccount(ctx) // 라이선스 탭(U-8, 리뷰 34)
export const canReadInbox = (_ctx: Ctx) => true // 알림함은 늘 자기 줄만 읽는다(05-questions X-5)
export const canSendFeedback = (_ctx: Ctx) => true // 의견 보내기 — 로그인한 누구나(03-flows 24, 리뷰 R-46)
export const canManageFeedback = (ctx: Ctx) => isSuperadmin(ctx) // 의견함 — 최고 관리자 전용(13-71 · 13-114)
/** 할당 · 해제 요청 보내기와 자기 요청 취소 — 자기 것만(05-questions U5-8). 권한 항목과 관계없다 */
export const canRequestAccount = (ctx: Ctx, req: { personId: string }) =>
  ctx.personId !== null && req.personId === ctx.personId
// 조회 · 삭제 단계의 판정(2026-11-24, 05-questions U3-9) — 목록은 조회로, 쓰기는 수정으로, 지우기는 삭제로 막는다
export const canDeleteSoftware = (ctx: Ctx) => canDelete(ctx, 'software') // 소프트웨어 · 플랜 지우기
export const canDeleteOrg = (ctx: Ctx) => canDelete(ctx, 'directory')
export const canDeleteJobRole = (ctx: Ctx) => canDelete(ctx, 'job_grade')
export const canDeleteClassification = (ctx: Ctx) => canDelete(ctx, 'classification') // 분류 · 속성 정의 지우기
export const canReadLoss = (ctx: Ctx) => canRead(ctx, 'loss') // 신고 목록 · 메뉴
export const canReadAudit = (ctx: Ctx) => canRead(ctx, 'asset') // 실사 회차 · 결과 · 메뉴
export const canReadExports = (ctx: Ctx) => canRead(ctx, 'export') // 묶음 목록 · 메뉴. canExport 는 내려받기 · 수동 생성(export 수정)만
/** 알림 수신 판정 하나. 종류마다 03-flows 17 의 "따르는 항목" 을 본다(X-3 · X-6) */
export const canReceive = (ctx: Ctx, kind: NotificationKind) => level(ctx, RECEIVE_AREA[kind].area) >= RECEIVE_AREA[kind].level
export const canDisposeAsset = (ctx: Ctx, _asset: unknown) => isSuperadmin(ctx)
export const canManageAccountOf = (ctx: Ctx, sw: { managerId: string | null }) =>
  canEdit(ctx, 'software') || manages(ctx, sw)
export const canManagePermissions = (ctx: Ctx) => isSuperadmin(ctx)

/**
 * 정보 공개 범위. 필드 설명(f)은 그 정보를 가진 모듈이 선언한다.
 * 권한이 있는 사람은 늘 보고, 관리 책임자와 일반 사용자는 설정값(없으면 기본값)을 따른다.
 * 예외는 조회 권한이 있는 사람에게도 숨긴 정보다 — 최고 관리자만 본다.
 */
export const canSeeField = (ctx: Ctx, f: FieldSpec, o?: { managerId: string | null }) => {
  if (isHiddenFromReaders(ctx, f)) return false
  if (canRead(ctx, f.area)) return true
  const v = ctx.visibility[f.key] ?? f.defaults
  return o && manages(ctx, o) ? v.manager : v.general
}

/** 조회 권한이 있는 사람에게도 숨긴 정보인가(07-permissions-users, 2027-01-02). 선언에 `readersOnly` 가 있는 정보만 */
export const isHiddenFromReaders = (ctx: Ctx, f: FieldSpec) =>
  f.readersOnly === true && !isSuperadmin(ctx) && ctx.visibility[f.key]?.reader === false
```

- **이름 예외**(2026-11-24, 05-questions X-2). 아래는 "이름과 호출 지점은 그대로" 의 예외로 새로 두거나 나눈다 — `canRegisterAsset`(객체 없는 등록 · 목록 버튼), `canDeleteAttachment`(올리기와 삭제를 가름), `canManageJobGrade`(`canManageDirectory` 에서 직무를 뗌), `canReadIpGuard` · `canAddIpAllow`(8-1), `canSetSuperadmin`(8-2), `canAssignManager` · `canAcceptManager`(8-3), `canReceive`(역할 대신 항목으로 받는 사람을 선택함), `canDeleteSoftware` · `canDeleteOrg` · `canDeleteJobRole` · `canDeleteClassification` · `canReadLoss` · `canReadAudit` · `canReadExports`(U3-9 — 조회 · 삭제 단계), `canRequestAccount`(U5-8 — 요청 보내기 · 자기 요청 취소), `canReadCompany` · `canEditCompany` · `canReadNotifySettings` · `canOpenAdminSettings`(2026-11-24, U-6 — 관리자 설정의 탭과 "조회" 태그. 테스트 발송 · Slack 발송 켜기는 `canAssignNotification` 그대로). 다른 이름을 지어내지 않는다.
- **`can*` 은 동기 그대로다.** 실제 권한과 공개 범위는 `requireCtx()` 가 세션을 읽을 때 함께 읽어 `Ctx` 에 포함한다(core 표 넷 + `app_setting` 한 줄). 판정은 메모리에서 끝난다.
- **관리 책임자 목록을 `Ctx` 에 포함하지 않는다.** 소프트웨어의 `managerId` 는 `account` 의 표라 core 가 읽으면 core 가 모듈을 알게 된다. 대신 판정 함수가 **객체를 받아** 그 객체의 `managerId` 를 본다 — `canReportLost` 가 `asset.holderId` 를 보던 것과 같다(절대 규칙 7).
- 지금 객체를 받지 않는 함수(`canWriteAsset` 등)는 인자를 늘린다. 호출 지점은 이미 전부 남아 있으므로(아래 줄) 그 위치에 객체를 전달하면 된다.
- `ctx.role` 은 `USER` · `SUPERADMIN` 둘만 남는다. **`policy.ts` 밖에서 `role` · `perms` · `visibility` 를 읽지 않는다** — "지금부터 지킬 세 가지" 1 을 `tests/arch/policy.test.ts` 가 검사한다. `perms` · `visibility` 를 검사 대상에 추가한다. `isAdminOrSuperadmin` 은 제거한다 — 판정 기준이 "관리 권한이 있나" 가 아니라 "이 항목에 이 단계가 있나" 로 변경되었다(06-glossary).

2026-11-19 까지의 코드(역할로 판정하던 것)는 아래에 남긴다. 함수 이름과 주석이 각 판정의 뜻을 설명한다.

```ts
// (2026-11-19 까지) core/domain/auth/policy.ts

import type { Ctx } from './ctx'
import type { Asset } from '../asset/types'

const ADMIN = ['ADMIN', 'SUPERADMIN'] as const

export const isAdminOrSuperadmin = (ctx: Ctx) => ADMIN.includes(ctx.role as never)
export const isSuperadmin = (ctx: Ctx) => ctx.role === 'SUPERADMIN'

/** 자산 조회는 전사 공개. 필드 제한은 dto 가 한다. */
export const canReadAsset = (_ctx: Ctx, _asset: Asset) => true

export const canWriteAsset = (ctx: Ctx, _asset: Asset) => isAdminOrSuperadmin(ctx)

export const canDisposeAsset = (ctx: Ctx, _asset: Asset) => isSuperadmin(ctx)

/** 일반 사용자는 자기가 들고 있는 자산만 신고할 수 있다. */
export const canReportLost = (ctx: Ctx, asset: Asset) =>
  isAdminOrSuperadmin(ctx) || asset.holderId === ctx.personId

export const canSeeCost = (ctx: Ctx) => isAdminOrSuperadmin(ctx)

/**
 * 첨부는 붙은 대상에 따라 판단이 다르다.
 * 계약 첨부에는 금액이 적혀 있으므로 비용 권한을 따른다.
 */
export const canReadAttachment = (
  ctx: Ctx,
  a: { assetId: string | null; contractId: string | null },
) => (a.contractId ? canSeeCost(ctx) : true)
export const canSeeLoginLog = (ctx: Ctx) => isSuperadmin(ctx)

// ── 운영 기능 (단계 7) ──

/** 분실 판정(확정·종결). 신고는 위의 canReportLost. */
export const canJudgeLoss = (ctx: Ctx) => isAdminOrSuperadmin(ctx)

/** 실사 회차 열기·확인·마감. */
export const canRunAudit = (ctx: Ctx) => isAdminOrSuperadmin(ctx)

/** CSV 가져오기 — 올리기·미리보기·적용·버리기. 폐기 행은 누구에게도 받지 않는다(13-10 — 폐기는 자산 상세에서 한 대씩). */
export const canImportAssets = (ctx: Ctx) => isAdminOrSuperadmin(ctx)

/** 가져오기 취소. 여러 자산을 한 번에 되돌리므로 최고 관리자만(07-permissions-users "최고 관리자 전용"). */
export const canRevertImport = (ctx: Ctx) => isSuperadmin(ctx)

/** IP 제한이 이 사용자에게 걸리는가. 최고 관리자는 늘, 그 밖에는 최고 관리자가 지정한 사람(03-flows 2 · 03-decisions 7-8). */
export const isIpRestricted = (ctx: Ctx) => isSuperadmin(ctx) || ctx.ipRestricted

/** IP 제한 대상 지정 · 해제. 최고 관리자 전용. */
export const canSetIpRestriction = (ctx: Ctx) => isSuperadmin(ctx)

/** 새 기기 로그인을 알릴 계정. 추가 확인 대신 알린다(03-flows 1). */
export const notifiesNewDevice = (ctx: Ctx) => isSuperadmin(ctx)

/** IP 제한 설정(허용 목록·켜기·끄기·확인). 최고 관리자만 — IP 제한이 최고 관리자에게만 걸린다. */
export const canManageIpGuard = (ctx: Ctx) => isSuperadmin(ctx)

/** 자동 차단 해제와 영구 전환. 두 조치 모두 수행자와 시각이 남는다(03-flows 3). */
export const canReleaseBlock = (ctx: Ctx) => isSuperadmin(ctx)

/** 소프트웨어·시트 조회는 전사 공개. 금액 칸은 dto 가 canSeeCost 로 거른다. */
export const canReadSoftware = (_ctx: Ctx) => true

/**
 * 남의 계정까지 볼 수 있는지. USER 는 자기 계정만 본다.
 * 시트 숫자를 보여주는 일과 계정 식별자를 보여주는 일은 다른 결정이다 —
 * 관리자 계정 식별자와 관리자 여부는 공격 표면이다.
 */
export const canReadAllAccounts = (ctx: Ctx) => isAdminOrSuperadmin(ctx)

/** 계약·결제·월 환산 편집은 ADMIN 이상. 조회는 canSeeCost 가 가린다. */
export const canManageCost = (ctx: Ctx) => isAdminOrSuperadmin(ctx)

/** 소프트웨어·플랜 편집과 계정 할당·해제는 ADMIN 이상. */
export const canManageAccount = (ctx: Ctx) => isAdminOrSuperadmin(ctx)

// ── 모듈이 늘면 그 모듈의 행을 07-permissions-users "동작이 어느 항목을 따르나" 표에 적고 함수를 여기에 더한다 ──

/** 분류·속성 정의 조회는 전사 공개. 자산 등록 화면이 읽어야 한다. */
export const canReadClassification = (_ctx: Ctx) => true

/** 분류·속성 정의 변경은 ADMIN 이상. 07-permissions-users "동작이 어느 항목을 따르나" 표의 "분류·속성 정의" 행이다. */
export const canManageClassification = (ctx: Ctx) => isAdminOrSuperadmin(ctx)

/** 자산 밖의 변경 이력은 ADMIN 이상만 본다. 설정·권한 변경 내역이 들어 있다. */
export const canReadChangeLog = (ctx: Ctx) => isAdminOrSuperadmin(ctx)

/** 임직원·조직·직무 조회는 전사 공개. 자산 할당 화면이 사람 목록을 읽어야 한다. */
export const canReadDirectory = (_ctx: Ctx) => true

/** 임직원 등록·수정, 조직·직무 편집은 ADMIN 이상. */
export const canManageDirectory = (ctx: Ctx) => isAdminOrSuperadmin(ctx)

/** 퇴사 처리 · 퇴사 취소 · 파기는 최고 관리자만. 파기는 되돌릴 수 없다. */
export const canMarkPersonLeft = (ctx: Ctx) => isSuperadmin(ctx)
```

> 위 블록의 `canReadAsset` · `canDisposeAsset` 는 자산을 인자로 받지 않는 형태로 구현되어 있다. 자산 조회 · 폐기 권한이 객체와 관계없기 때문이다. **`canWriteAsset` 은 2026-11-24 단계 U-5b 에서 자산을 받는다** — 그 자산의 관리 책임자(`asset.managerId`)도 수정 때문이다(위 "코드"). 담당자가 없는 자산(`{ managerId: null }`)을 넘기면 `asset` 수정만 본다.

`canReadAsset` 이 항상 `true` 라고 해서 **호출을 생략하지 않는다.** 정책이 변경되면 이 함수 하나만 수정하면 되도록 호출 지점을 전부 남긴다.
