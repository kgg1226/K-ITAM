import { MAX_LEVEL, type Area, type Ctx, type Level } from './ctx'
import type { NotifyKind } from '../notify/kinds'
import type { FieldSpec } from './visibility'
import { CHECK_TASKS, CHECK_VIA_TASK, type CheckTask, type CheckVia } from '../periodic-check'
import { checkDefOf, checkFeatureOf, type CheckRole } from '../check-defs'
import { isFeatureOn } from '../features'

// 권한 기준은 docs/design/07-permissions.md 의 "권한 항목과 단계" · "동작이 어느 항목을 따르나" 표다.
// **역할(role) · 실제 권한(perms) · 공개 범위(visibility) · IP 제한 대상(ipRestricted) 은 이 파일에서만 읽는다**
// (tests/arch/policy.test.ts). 판정은 동기 함수다 — 실제 권한은 requireCtx() 가 요청마다 한 번 읽어 ctx 에 싣는다.
//
// 2026-11-24 단계 U-3 에서 **함수 안쪽만** 역할에서 항목 · 단계로 바꿨다. 이름과 호출 지점은 그대로다(step-U §3).

export const isSuperadmin = (ctx: Ctx) => ctx.role === 'SUPERADMIN'

/** 그 항목의 단계. 최고 관리자는 모든 항목의 최고 단계다. 최고 단계를 넘는 값은 깎는다. */
const level = (ctx: Ctx, a: Area): Level =>
  isSuperadmin(ctx) ? MAX_LEVEL[a] : (Math.min(ctx.perms[a] ?? 0, MAX_LEVEL[a]) as Level)
const canRead = (ctx: Ctx, a: Area) => level(ctx, a) >= 1
const canEdit = (ctx: Ctx, a: Area) => level(ctx, a) >= 2
const canDelete = (ctx: Ctx, a: Area) => level(ctx, a) >= 3
/** 관리 책임자 판정. 객체가 들고 있는 관리 책임자를 본다 — ctx 에 목록을 싣지 않는다(07-permissions "코드"). */
const manages = (ctx: Ctx, o: { managerId?: string | null }) =>
  ctx.personId !== null && o.managerId != null && o.managerId === ctx.personId

// ── 정보 공개 범위 (단계 U-4) ──────────────────────────

/**
 * 그 정보가 보이는가(07-permissions "정보 공개 범위"). 선언(f)은 그 정보를 가진 모듈이 `visibility.ts` 에 적는다.
 *
 * - 그 항목의 조회 권한이 있으면 늘 보인다. 최고 관리자도 같다. 조회 권한이 있는 사람에게도 숨긴 정보(`isHiddenFromReaders`)만 예외다.
 * - **본인 예외**(05-questions U4-3) — 객체의 사용자가 본인이면 보인다. 부르는 쪽은 `asset.holder` 를 판정할 때만
 *   `holderId` 를 넘긴다 — 일련번호 같은 다른 칸에는 넘기지 않는다.
 * - 그 객체의 관리 책임자는 관리 책임자 칸을, 그 밖은 일반 사용자 칸을 따른다. 저장값이 없으면 선언의 기본값이다.
 *   `managerId` 는 공용 계정만 지금 넘긴다(`sharedAccountResponsibleId`) — 자산 · 소프트웨어는 U-5 에서 붙는다(X-7).
 */
export const canSeeField = (
  ctx: Ctx,
  f: Pick<FieldSpec, 'key' | 'area' | 'defaults' | 'readersOnly'>,
  o?: { managerId?: string | null; holderId?: string | null },
) => {
  if (isHiddenFromReaders(ctx, f)) return false
  if (canRead(ctx, f.area)) return true
  if (o?.holderId != null && ctx.personId !== null && o.holderId === ctx.personId) return true
  const v = ctx.visibility[f.key] ?? f.defaults
  return o && manages(ctx, o) ? v.manager : v.general
}

/**
 * 항목 조회 권한이 있는 사람에게도 숨긴 정보인가(07-permissions "조회 권한이 있는 사람에게도 숨기는 정보"). 선언에 `readersOnly` 가 있고
 * 최고 관리자가 숨김으로 저장했을 때만 참이며, 참이면 최고 관리자만 본다. 저장값이 없으면 보임이다.
 */
export const isHiddenFromReaders = (ctx: Ctx, f: Pick<FieldSpec, 'key' | 'readersOnly'>) =>
  f.readersOnly === true && !isSuperadmin(ctx) && ctx.visibility[f.key]?.reader === false

// ── 분류 · 변경 이력 · 임직원 ─────────────────────────

/** 분류·속성 정의 조회는 전사 공개. 자산 등록 화면이 읽어야 한다. */
export const canReadClassification = (_ctx: Ctx) => true

/** 분류·속성 정의 편집 · 옮기기 — `classification` 수정. */
export const canManageClassification = (ctx: Ctx) => canEdit(ctx, 'classification')

/** 분류 · 속성 정의 지우기 — `classification` 삭제(05-questions U3-9). */
export const canDeleteClassification = (ctx: Ctx) => canDelete(ctx, 'classification')

/** 변경 이력 조회 · 내보내기 — `change_log` 조회. 설정 · 권한 변경 내역이 들어 있다. */
export const canReadChangeLog = (ctx: Ctx) => canRead(ctx, 'change_log')

/**
 * 변경 이력의 대상 이름을 그 상세로 가는 링크로 그려도 되는가(03-decisions 13-404 ④ · 리뷰 R-357, 04-ui "연결 이동").
 * 대상 종류와 그 상세 화면의 조회 권한의 대응은 이 한 곳이다 — 계약은 비용, 직무는 직무 및 보안 등급. 그 밖의 종류는
 * 상세 화면이 전사 공개다. 링크는 경로를 보여 줄 뿐이고 가는 쪽 화면이 객체 단위 인가를 다시 확인한다(절대 규칙 7)
 */
export function canOpenChangeTarget(ctx: Ctx, entity: string): boolean {
  switch (entity) {
    case 'contract': return canSeeCost(ctx)
    case 'job_role': return canReadJobGrade(ctx)
    case 'person': return canReadDirectory(ctx)
    case 'org': return canReadDirectory(ctx)
    case 'software': return canReadSoftware(ctx)
    case 'classification': return canReadClassification(ctx)
    default: return false
  }
}

/**
 * 자산 이력 전체를 볼 수 있는지 — `asset` 조회(05-questions U3-8). 그 밖의 사람은 최근 5건이다.
 * 자산 상세의 이력은 자산 정보의 일부다.
 */
export const canSeeFullAssetHistory = (ctx: Ctx) => canRead(ctx, 'asset')

/** 임직원·조직·직무 조회는 전사 공개. 자산 배정 화면이 사람 목록을 읽어야 한다. 칸은 정보 공개 범위가 거른다(U-4). */
export const canReadDirectory = (_ctx: Ctx) => true

/** 임직원 등록 · 수정, 조직 편집 — `directory` 수정. */
export const canManageDirectory = (ctx: Ctx) => canEdit(ctx, 'directory')

/** 조직 지우기 — `directory` 삭제(05-questions U3-9). */
export const canDeleteOrg = (ctx: Ctx) => canDelete(ctx, 'directory')

/**
 * 직무 및 보안 등급 화면과 직무별 보안 등급 · C · I · A 점수 · 물려받은 자산 수 · 기준 문구 — `job_grade` 조회(03-decisions
 * 13-171 ①, 07-permissions 항목 표 "직무와 CIA 점수"). 직무 **이름만** 쓰는 자리(임직원 직무 고르기 · 직무 필터)는
 * `canReadDirectory` 를 따른다 — 임직원의 직무 · 등급 칸은 정보 공개 범위(`person.job`)가 거른다.
 */
export const canReadJobGrade = (ctx: Ctx) => canRead(ctx, 'job_grade')

/** 직무 · CIA 점수 편집 — `job_grade` 수정(05-questions X-2 — `canManageDirectory` 에서 직무를 뗐다). */
export const canManageJobGrade = (ctx: Ctx) => canEdit(ctx, 'job_grade')

/** 직무 지우기 — `job_grade` 삭제(05-questions U3-9). */
export const canDeleteJobRole = (ctx: Ctx) => canDelete(ctx, 'job_grade')

/** 퇴사 처리 · 퇴사 되돌리기 · 파기는 최고 관리자만. 파기는 되돌릴 수 없다. */
export const canMarkPersonLeft = (ctx: Ctx) => isSuperadmin(ctx)

// ── 자산 ──────────────────────────────────────────────

/** 자산 조회는 전사 공개. 필드 제한은 dto 가 한다. 늘 true 라도 호출을 생략하지 않는다. */
export const canReadAsset = (_ctx: Ctx) => true

/** 자산 등록 · 목록의 등록 단추 — `asset` 수정(05-questions X-2 — 등록에는 넘길 자산이 없다). */
export const canRegisterAsset = (ctx: Ctx) => canEdit(ctx, 'asset')

/**
 * 자산 수정 · 번호 수정 · 할당 · 회수 · 초기화 완료 — `asset` 수정 **또는 그 자산의 관리 책임자**(07-permissions
 * "관리 책임자가 맡은 객체에 할 수 있는 것", 단계 U-5b). 객체가 들고 있는 `managerId` 를 본다 — 맡은 사람이 없는 객체
 * (`{ managerId: null }`)를 넘기면 권한만 본다.
 */
export const canWriteAsset = (ctx: Ctx, asset: { managerId?: string | null }) =>
  canEdit(ctx, 'asset') || manages(ctx, asset)

/** 폐기는 되돌릴 수 없으므로 최고 관리자만. */
export const canDisposeAsset = (ctx: Ctx) => isSuperadmin(ctx)

// ── 소프트웨어 · 계정 · 비용 ───────────────────────────

/** 소프트웨어·좌석 조회는 전사 공개. 금액 칸은 dto 가 canSeeCost 로 거른다. */
export const canReadSoftware = (_ctx: Ctx) => true

/** 소프트웨어 · 플랜 편집과 계정 할당 · 해제 — `software` 수정. */
export const canManageAccount = (ctx: Ctx) => canEdit(ctx, 'software')

/** 소프트웨어 · 플랜 지우기 — `software` 삭제(05-questions U3-9). */
export const canDeleteSoftware = (ctx: Ctx) => canDelete(ctx, 'software')

/**
 * **그 소프트웨어의** 계정 할당 · 해제 · 할당 · 해제 요청 처리 · 계정 표 보기 — `software` 수정 또는 그 소프트웨어의
 * 관리 책임자(07-permissions "관리 책임자가 맡은 객체에 할 수 있는 것", 단계 U-5). 판정은 객체의 `managerId` 로 한다.
 */
export const canManageAccountOf = (ctx: Ctx, sw: { managerId?: string | null }) =>
  canEdit(ctx, 'software') || manages(ctx, sw)

/** 관리 책임자 지정 · 이관 취소 — 최고 관리자만(03-decisions 8-3). 권한을 주는 일이라 나누지 않는다. */
export const canAssignManager = (ctx: Ctx) => isSuperadmin(ctx)

/** 관리 책임 이관 확인 · 거절 — 지정된 본인만(03-decisions 8-3). 권한 항목과 관계없다. */
export const canAcceptManager = (ctx: Ctx, o: { managerPendingId?: string | null }) =>
  ctx.personId !== null && o.managerPendingId != null && o.managerPendingId === ctx.personId

/** 할당 · 해제 요청 보내기와 자기 요청 취소 — 자기 것만(05-questions U5-8). 권한 항목과 관계없다 */
export const canRequestAccount = (ctx: Ctx, req: { personId: string }) =>
  ctx.personId !== null && req.personId === ctx.personId

/**
 * 남의 계정까지 볼 수 있는지 — `software` 조회. **그 밖의 사람은 자기 계정만 본다**(07-permissions).
 * 계정 식별자(`ops-root` 같은)와 관리자 여부는 공격 표면이다.
 */
export const canReadAllAccounts = (ctx: Ctx) => canRead(ctx, 'software')

/** 금액 · 계약 · 결제 · 월 환산 조회 — `cost` 조회. 다른 권한과 달리 **조회 자체를 제한한다**. */
export const canSeeCost = (ctx: Ctx) => canRead(ctx, 'cost')

/** 계약 · 결제 등록 · 수정 · 해지 — `cost` 수정. */
export const canManageCost = (ctx: Ctx) => canEdit(ctx, 'cost')

/** 계약 · 결제 지우기 — `cost` 삭제(05-questions X-2). */
export const canDeleteContract = (ctx: Ctx) => canDelete(ctx, 'cost')

/** 보안 지원 종료 조회는 전사 공개다. 자기 기기가 교체 대상인지 누구나 본다. */
export const canReadEol = (_ctx: Ctx) => true

/** 모델별 설치 가능한 최신 OS 등록 · 수정과 교체 판정 확인 — `asset` 수정. */
export const canManageEol = (ctx: Ctx) => canEdit(ctx, 'asset')

/** 첨부 조회 · 다운로드. 계약 첨부에는 금액이 적혀 있으므로 비용 권한을 따른다. */
export const canReadAttachment = (
  ctx: Ctx,
  attachment: { contractId: string | null },
) => (attachment.contractId ? canSeeCost(ctx) : true)

/**
 * 첨부 **올리기** — 자산 첨부는 `asset` 수정 또는 그 자산의 관리 책임자, 계약 첨부는 `cost` 수정
 * (07-permissions "내려받기 지점" 의 정책 표, 2026-11-24 단계 U-5). 자산을 넘기지 않으면 관리 책임자로 보지 않는다.
 */
export const canWriteAttachment = (
  ctx: Ctx,
  attachment: { contractId: string | null },
  asset?: { managerId?: string | null },
) => (attachment.contractId ? canManageCost(ctx) : canWriteAsset(ctx, asset ?? { managerId: null }))

/**
 * 첨부 **지우기** — 자산 첨부는 `asset` 삭제, 계약 첨부는 `cost` 삭제. 관리 책임자는 지우지 않는다 — 증적 첨부를
 * 맡은 사람이 지울 수 있으면 검토할 사람이 없어진다(05-questions U5-3, 07-permissions).
 */
export const canDeleteAttachment = (ctx: Ctx, attachment: { contractId: string | null }) =>
  attachment.contractId ? canDeleteContract(ctx) : canDelete(ctx, 'asset')

// ── 월간 내보내기 ──

/** 월간 묶음 목록과 메뉴 — `export` 조회(05-questions U3-9). */
export const canReadExports = (ctx: Ctx) => canRead(ctx, 'export')

/** 내려받기 · 수동 생성 — `export` 수정(07-permissions, 05-questions U3-9). 목록은 canReadExports. */
export const canExport = (ctx: Ctx) => canEdit(ctx, 'export')

/** 묶음 내려받기. 계약·비용 파일이 든 묶음이면 비용 조회도. */
export const canReadExport = (ctx: Ctx, snapshot: { hasCost: boolean }) =>
  canExport(ctx) && (snapshot.hasCost ? canSeeCost(ctx) : true)

// ── 접근 통제 ──

/** 로그인 이력 조회 — `login_log` 조회. */
export const canSeeLoginLog = (ctx: Ctx) => canRead(ctx, 'login_log')

// ── 접속 위치 기록(03-flows 30, 03-decisions 13-257 ⑤, 리뷰 R-195) ──

/** 켜기 · 끄기 · 공지 교체 · 근무지 목록 · 도시 판정 — 최고 관리자만(최고 관리자 설정 "접속 위치") */
export const canManageAccessLocation = (ctx: Ctx) => isSuperadmin(ctx)

/**
 * 접속 위치 조회 · 확인 · 가져오기 · 근무지 칸 · 구획 · 오늘 할 일 — 로그인 이력 조회 권한일 때만(13-257 ⑤). 본인에게도 따로 열지 않는다.
 * 켜져 있는지는 이 판정이 아니라 부르는 쪽이 본다.
 */
export const canSeeAccessLocation = (ctx: Ctx) => canSeeLoginLog(ctx)

/** 공지문 내려받기 — 최고 관리자 · 로그인 이력 조회 권한(R-195 완료 조건). 최고 관리자는 늘 로그인 이력을 본다 */
export const canReadAccessNotice = (ctx: Ctx) => isSuperadmin(ctx) || canSeeLoginLog(ctx)

// ── 정기 점검(03-flows 26 "누가", 03-decisions 13-249 ⑦) ──

/**
 * 정기 점검 줄 하나를 보고 기록할 수 있는가 — 조회와 저장이 같은 판정이다. 누가 기록하는지는 업무 정의의 `role`(`core/domain/check-defs.ts`):
 * 로그 점검은 로그인 이력 조회, 월간 내보내기 확인은 `export` 조회, 교육 이수 확인은 `directory` 수정, 도입 소프트웨어 재검토는 `software` 수정, 나머지는 최고 관리자.
 */
export const canCheckTask = (ctx: Ctx, task: CheckTask) => checkFeatureOn(ctx, task) && canCheckTaskRole(ctx, task)

/** 그 업무가 속한 기능이 켜져 있는가(03-flows 37 — 꺼진 기능의 점검 줄은 숨는다) */
const checkFeatureOn = (ctx: Ctx, task: CheckTask) => {
  const f = checkFeatureOf(task)
  return !f || isFeatureOn(ctx.features, f)
}

/** 업무 정의의 `role` 마다의 판정 — 교육 이수 확인은 이수 명단을 가져오는 사람(03-flows 34), 도입 소프트웨어 재검토는 소프트웨어를 관리하는 사람(03-flows 35) */
const CHECK_ROLE_CAN: Readonly<Record<CheckRole, (ctx: Ctx) => boolean>> = {
  LOGIN_LOG: (ctx) => canSeeLoginLog(ctx),
  EXPORTS: (ctx) => canReadExports(ctx),
  DIRECTORY: (ctx) => canManageDirectory(ctx),
  SOFTWARE: (ctx) => canManageAccount(ctx),
  SUPERADMIN: (ctx) => isSuperadmin(ctx),
}

const canCheckTaskRole = (ctx: Ctx, task: CheckTask) => CHECK_ROLE_CAN[checkDefOf(task).role](ctx)

/**
 * 자동 완료 기록을 남길 수 있는가(03-flows 26 "자동 완료", 13-385 ④). 회차 마감은 회차를 마감할 수 있는 사람(`asset` 수정)이면
 * 남긴다 — "누가" 의 예외이며 직접 [완료 기록] 권한(`canCheckTask`, 최고 관리자)은 그대로다. 나머지 둘은 그 업무를 기록할 수 있는 사람만.
 * 업무가 속한 기능이 꺼져 있으면 남기지 않는다
 */
export const canAutoCompleteCheck = (ctx: Ctx, via: CheckVia) => {
  const task = CHECK_VIA_TASK[via]
  return via === 'AUDIT' ? checkFeatureOn(ctx, task) && canRunAudit(ctx) : canCheckTask(ctx, task)
}

/** 주요 직무자 명단 내려받기(03-flows 26 "주요 직무자 재검토 줄", 13-301 · 리뷰 R-255) — 그 정기 점검 줄을 볼 수 있는 사람과 같다 */
export const canReadKeyRoleList = (ctx: Ctx) => canCheckTask(ctx, 'KEY_ROLE_REVIEW')

// ── 네트워크 구성도(03-flows 27, 03-decisions 13-253, 리뷰 R-191) ──

/** 네트워크 구성도 조회 · 새 판 올리기 · 내려받기 — 최고 관리자만. 아니면 사이드바 줄이 없고 주소는 404 */
export const canManageNetworkMap = (ctx: Ctx) => isSuperadmin(ctx)

/** 정기 점검 탭 · 오늘 할 일 — 볼 줄이 하나라도 있을 때만(묶음 메뉴 규칙) */
export const canSeePeriodicChecks = (ctx: Ctx) => CHECK_TASKS.some((t) => canCheckTask(ctx, t))

/**
 * IP 제한이 이 사용자에게 걸리는가. **최고 관리자는 늘, 그 밖에는 최고 관리자가 지정한 사람**(03-flows 2 · 03-decisions 7-8).
 */
export const isIpRestricted = (ctx: Ctx) => isSuperadmin(ctx) || ctx.ipRestricted

/** IP 제한 대상 지정 · 해제 — 최고 관리자 전용(03-decisions 7-8). 누구를 허용 IP 에 묶을지는 사람의 접근 통제다. */
export const canSetIpRestriction = (ctx: Ctx) => isSuperadmin(ctx)

/** 새 기기 로그인을 알릴 계정. 추가 확인 대신 알린다(03-flows 1). */
export const notifiesNewDevice = (ctx: Ctx) => isSuperadmin(ctx)

/** 허용 IP · 차단 목록 조회 — `access_security` 조회(03-decisions 8-1). */
export const canReadIpGuard = (ctx: Ctx) => canRead(ctx, 'access_security')

/** 허용 IP 추가 — `access_security` 수정. 추가로는 아무도 잠기지 않는다(03-decisions 8-1). */
export const canAddIpAllow = (ctx: Ctx) => canEdit(ctx, 'access_security')

/** 비밀번호 최소 길이 변경 — `access_security` 수정(03-decisions 13-338). 값을 보는 것은 접속 보안 탭을 여는 사람 누구나 */
export const canSetPasswordLength = (ctx: Ctx) => canEdit(ctx, 'access_security')

/** 허용 IP 고치기 · 지우기 · IP 제한 켜기 · 끄기 · 확인 — **최고 관리자 전용**(03-decisions 8-1). 목록을 줄이면 잠길 수 있다. */
export const canManageIpGuard = (ctx: Ctx) => isSuperadmin(ctx)

/** 자동 차단 해제와 영구 전환 — `access_security` 수정. 두 조치 모두 수행자와 시각이 남는다(03-flows 3). */
export const canReleaseBlock = (ctx: Ctx) => canEdit(ctx, 'access_security')

// ── 운영 기능 (단계 7) ──

/** 분실 신고. 자기가 쓰는 자산은 누구나, 아무 자산이나는 `asset` 수정. */
export const canReportLost = (ctx: Ctx, asset: { holderId: string | null }) =>
  canEdit(ctx, 'asset') || (ctx.personId !== null && asset.holderId === ctx.personId)

/** 분실 신고 목록과 메뉴 — `loss` 조회(05-questions U3-9). */
export const canReadLoss = (ctx: Ctx) => canRead(ctx, 'loss')

/** 분실 판정(확정 · 종결 · 되찾음) — `loss` 수정. */
export const canJudgeLoss = (ctx: Ctx) => canEdit(ctx, 'loss')

/** 실사 회차 · 결과와 메뉴 — `asset` 조회(05-questions U3-9). */
export const canReadAudit = (ctx: Ctx) => canRead(ctx, 'asset')

/** 실사 회차 열기 · 확인 · 마감 — `asset` 수정. */
export const canRunAudit = (ctx: Ctx) => canEdit(ctx, 'asset')

/** CSV 가져오기 — 올리기 · 미리보기 · 적용 · 버리기 — `asset` 수정. 운영 상태 "폐기" 행은 누구에게도 받지 않는다(03-decisions 13-10, R35-1 (가)). */
export const canImportAssets = (ctx: Ctx) => canEdit(ctx, 'asset')

/** 가져오기 되돌리기. 여러 자산을 한 번에 되돌리므로 최고 관리자만. */
export const canRevertImport = (ctx: Ctx) => isSuperadmin(ctx)

// ── 권한 관리 — 최고 관리자 전용(07-permissions "최고 관리자 전용") ──

/** 사용자별 권한 · 권한 그룹 · 권한 변경 기록 · 실제 권한 내보내기 · 로그인 계정 만들기 · 임시 비밀번호 다시 발급. */
export const canManagePermissions = (ctx: Ctx) => isSuperadmin(ctx)

/** 최고 관리자 지정 · 해제(03-decisions 8-2). 로그인할 수 있는 마지막 한 명은 해제할 수 없다 — service 가 센다(13-410). */
export const canSetSuperadmin = (ctx: Ctx) => isSuperadmin(ctx)

// ── 알림 (03-flows 17) ─────────────────

/**
 * 알림함 조회와 읽음 표시 · 우상단 종 버튼. **로그인한 누구나 연다**(2026-11-24, 05-questions X-5).
 * 알림함은 늘 자기 줄만 읽으므로 그것이 인가다.
 */
export const canReadInbox = (_ctx: Ctx) => true

/** 의견 보내기 — 로그인한 누구나(03-flows 24, 리뷰 R-46). 머리의 단추와 보내기 api 가 같은 판정을 쓴다. */
export const canSendFeedback = (_ctx: Ctx) => true

/** 의견함 — 보기 · 상태 · Git 작업 · 이슈 주소. 최고 관리자 전용(07-permissions, 03-decisions 13-71 · 13-114). */
export const canManageFeedback = (ctx: Ctx) => isSuperadmin(ctx)

/**
 * 알림 받는 계정 정하기 · 메신저 선택 · 메신저 발송 켜기 · 끄기 · 테스트 발송 — `notify` 수정
 * (07-permissions "알림 수신 계정 지정 · 메신저 · 메신저 발송 종류 · 테스트 발송").
 */
export const canAssignNotification = (ctx: Ctx) => canEdit(ctx, 'notify')

// ── 관리자 설정 (단계 U-6, screens.md "관리자 설정") ─────────────────

/** 관리자 설정 › 알림 · 메신저 탭 — `notify` 조회. 조회만이면 "조회" 꼬리표를 달고 저장 단추를 두지 않는다. */
export const canReadNotifySettings = (ctx: Ctx) => canRead(ctx, 'notify')

/** 관리자 설정 › 회사 정보 탭 — `company` 조회. */
export const canReadCompany = (ctx: Ctx) => canRead(ctx, 'company')

/** 회사명 · 자산번호 양식 저장 — `company` 수정(07-permissions). 아이콘은 단계 U 밖이다(05-questions U6-3). */
export const canEditCompany = (ctx: Ctx) => canEdit(ctx, 'company')

/**
 * 프로필 메뉴의 "관리자 설정" — **탭이 하나라도 열릴 때만**. 열 수 없는 메뉴는 올리지 않는다(rulebook 04-ui).
 * 탭은 회사 정보 · 알림 · 메신저 · 접속 보안 셋이다.
 */
export const canOpenAdminSettings = (ctx: Ctx) =>
  // 라이선스 탭(01-structure R-27) — 직무 기본 라이선스 자동 요청 켜기 · 끄기(`software` 수정, 05-questions U8-2 (나), 단계 U-8)
  canReadCompany(ctx) || canReadNotifySettings(ctx) || canReadIpGuard(ctx) || canManageAccount(ctx)

/**
 * 알림 종류마다 받는 사람을 고르는 규칙(03-flows 17 의 "받을 수 있는 권한" 칸).
 * - `{ area, level }` — 그 항목 · 단계 이상인 사람. 받는 계정을 정할 수 있다.
 * - `'SUPERADMIN'` — 최고 관리자 전용 동작을 따르는 종류. 받는 계정을 정할 수 있다.
 * - `{ manager: true, area, level }` — **그 객체의 관리 책임자**가 먼저 받고, 없으면 `{ area, level }` 과 같다(단계 U-5).
 * - `'ALL_SUPERADMINS'` — 받는 계정 설정과 관계없이 최고 관리자 전원. 끌 수 없다.
 * - `'TARGET'` — 지정된 사람만. 받는 계정을 정하지 않는다. 끌 수 없다.
 * - `'WRITER'` — 그 객체를 만든 **로그인 계정**(임직원이 아니라 `user.id` — 의견을 적은 사람, 03-decisions 13-113). 끌 수 없다.
 */
export type ReceiveRule =
  | { area: Area; level: 1 | 2 | 3 }
  | 'SUPERADMIN'
  | { manager: true; area: Area; level: 1 | 2 | 3 }
  | 'ALL_SUPERADMINS'
  | 'TARGET'
  | 'WRITER'

/**
 * 그 종류의 알림을 받을 수 있는가 — **그 알림을 볼 권한이 있는 사람만**(E-3). 종류마다 항목 하나와 단계 하나를 본다
 * (07-permissions "코드" 의 `canReceive`, 05-questions X-3 · X-6). 짝의 정본은 03-flows 17 의 표다.
 */
export const RECEIVE_AREA: Readonly<Record<NotifyKind, ReceiveRule>> = {
  LOST_REPORTED: { area: 'loss', level: 2 }, // 분실 판정
  WIPE_REQUIRED: { area: 'asset', level: 2 }, // 초기화 완료
  AUDIT_ESCALATED: { area: 'loss', level: 2 }, // 보안 사고 판정 — 이동하는 /incidents 에서 확정 · 종결한다(13-426 · 리뷰 R-383)
  IP_BLOCKED: { area: 'access_security', level: 2 }, // 차단 해제 · 영구 전환
  NEW_DEVICE: { area: 'login_log', level: 1 }, // 로그인 이력 조회
  EXPORT_FAILED: { area: 'export', level: 2 }, // 월간 내보내기 생성 · 내려받기
  EOL_SCHEMA: { area: 'asset', level: 2 }, // 모델별 설치 가능한 최신 OS 등록 · 수정
  EXPIRY_DAILY: { area: 'cost', level: 1 }, // 비용 조회 — 계약 갱신이 들어 있다
  EXPORT_READY: { area: 'export', level: 2 }, // 월간 내보내기 생성 · 내려받기
  PERSON_RETENTION: 'SUPERADMIN', // 퇴사 처리 · 파기
  ACCOUNT_REQUEST: { manager: true, area: 'software', level: 2 }, // 그 소프트웨어의 관리 책임자 → 계정 할당 · 해제
  MANAGER_ACTION: 'ALL_SUPERADMINS', // 권한 관리 — 관리 책임자가 한 일을 최고 관리자가 본다(03-decisions U-10)
  MANAGER_TRANSFER: 'TARGET', // 지정된 사람 한 명(03-decisions 8-3)
  FEEDBACK_NEW: 'SUPERADMIN', // 의견함 — 받는 계정을 정할 수 있고 기본은 최고 관리자 전원(03-decisions 13-112)
  FEEDBACK_SECURITY: 'ALL_SUPERADMINS', // 보안 의견 — 끌 수 없다(13-75 · 13-112)
  FEEDBACK_STATUS: 'WRITER', // 의견을 적은 로그인 계정 한 명(13-113)
  PRIVILEGE_RAISED: 'ALL_SUPERADMINS', // 이상 행위 알림 — 끌 수 없다(13-311)
  UNMASKED_EXPORT: 'ALL_SUPERADMINS', // 이상 행위 알림 — 끌 수 없다(13-311)
  LOGIN_SPRAY: 'ALL_SUPERADMINS', // 이상 행위 알림 — 끌 수 없다(13-311)
}

/** 받는 계정 정하기 화면에서 고를 수 있는 종류인가 — 최고 관리자 전원 · 지정된 사람은 고르지 않는다. */
export const isAssignableKind = (kind: NotifyKind) => {
  const need = RECEIVE_AREA[kind]
  return need !== 'ALL_SUPERADMINS' && need !== 'TARGET' && need !== 'WRITER'
}

/**
 * 받는 계정으로 고를 수 있는가(받는 계정 정하기 · 그 설정의 재검사). 지정된 사람에게만 가는 종류는 아무도 고르지 않는다 —
 * 객체가 받는 사람을 정한다.
 */
export const canReceive = (ctx: Ctx, kind: NotifyKind) => {
  const need = RECEIVE_AREA[kind]
  if (need === 'TARGET' || need === 'WRITER') return false
  if (need === 'SUPERADMIN' || need === 'ALL_SUPERADMINS') return isSuperadmin(ctx)
  return level(ctx, need.area) >= need.level
}
