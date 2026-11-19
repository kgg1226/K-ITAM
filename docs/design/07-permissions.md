# 07 권한

## 기준

**조회는 전사 공개, 변경은 관리자.** 수십 명 규모에서 본인 자산만 보이게 하면 자산 목록·조직 필터·일괄 선택이 쓸모없어진다.

**다만 계정은 예외다.** 소프트웨어와 좌석 수는 전사 공개하되 **계정 목록은 자기 것만** 본다. 일반 직원이 남의 계정을 목록으로 볼 일이 없고, 계정 식별자(`ops-root` 같은)와 관리자 여부는 공격 표면이기 때문이다. 공용계정 접근자 명단과 퇴사자 회수 대기는 담당자만 본다.

다만 **비용과 로그인 이력은 조회도 제한한다.** 역할에 따라 dto 에서 필드를 빼는 방식으로 처리한다.

**조회가 막힌 사람에게는 쓰기도 404 로 답한다.** 비용 조회를 404 로 숨겼는데 등록 요청에 403 을 주면, 찔러 보기만 해도 비용 기능이 있다는 것이 드러나 숨긴 뜻이 없어진다.

**비용 권한이 없는 사람에게는 화면이 비용을 묻지 않는다.** 소프트웨어 목록 자체는 전사 공개지만 그 화면의 월 비용 열은 `cost` 모듈에서 온다. USER 가 그 열을 요청하면 404 가 돌아와 화면 전체가 비는 길이 열린다. 화면이 `canSeeCost` 로 **호출 자체를 건너뛰고** 열을 렌더하지 않는다 — 금액을 0 으로 채우거나 빈 칸으로 보여주지 않는다. 4-D 에서 이 순서를 지킨다.

실제로 **`403` 은 어디에서도 나가지 않는다.** `core/http/respond.ts` 가 `Forbidden` 을 404 로 바꾼다(룰북 03 의 상태 코드 표). service 가 `Forbidden` 을 던지는 것은 "권한 없음" 이라는 뜻을 코드에 남기기 위한 것이고, 바깥으로 나가는 답은 404 다. 조회는 되는데 쓰기만 막힌 역할을 두게 되면 그때 이 규칙을 다시 본다 — 지금은 비용 조회와 비용 관리가 같은 역할이라 갈릴 일이 없다.

## 역할 세 가지

| 역할 | 누구 |
|---|---|
| `USER` | 일반 임직원. SSO 로 들어옴 |
| `ADMIN` | 자산 담당자 |
| `SUPERADMIN` | 시스템 운영자. 1명 |

## 동작별 권한

| 동작 | USER | ADMIN | SUPERADMIN |
|---|---|---|---|
| 자산 조회 | 전체 | 전체 | 전체 |
| 자산 등록·수정 | — | O | O |
| 자산번호 직접 수정 · 분류를 바꿀 때 새 번호 받기 | — | O | O |
| 배정·회수 | — | O | O |
| 초기화 완료 | — | O | O |
| 폐기 | — | — | O |
| 분실 신고 | **자기 자산만** | O | O |
| 분실 판정 | — | O | O |
| 자산 첨부 조회·다운로드 | 전체 | 전체 | 전체 |
| **계약 첨부 조회·다운로드** | **—** | O | O |
| 첨부 업로드·삭제 | — | O | O (계약 첨부는 비용 권한도) |
| 소프트웨어·좌석 조회 | 전체 | 전체 | 전체 |
| **계정 조회** | **자기 계정만** | 전체 | 전체 |
| **공용계정 접근자 명단 조회** | **—** | O | O |
| **회수 대기 조회** | **—** | O | O |
| 계정 할당·해제 (여러 명 · 직무로 고르기 · 한 사람에게 여러 개 포함) | — | O | O |
| **비용 조회** | **—** | O | O |
| **소프트웨어 현황의 비용 열** | **—** | O | O |
| 계약 등록·수정 | — | O | O |
| 임직원 조회 | 전체 | 전체 | 전체 |
| 임직원 등록·수정 | — | O | O |
| 퇴사 처리·퇴사 되돌리기·파기 (퇴사 때 같은 이메일의 로그인 계정을 막고, 되돌리면 풀고, 파기 때 함께 가린다. 되돌리기는 파기 전에만 — 03-flows 18) | — | — | O |
| 조직·직무 편집 | — | O | O |
| 분류·속성 정의 (분류 옮기기 포함 — 03-flows 20) | — | O | O |
| 변경 이력 조회·내보내기 | — | O | O |
| 보안 지원 종료 조회 | 전체 | 전체 | 전체 |
| 하드웨어 상위 OS 등록·수정 | — | O | O |
| 교체 판정 확인 | — | O | O |
| 실사 진행 | — | O | O |
| CSV 가져오기 | — | O | O (폐기 행은 시스템 운영자만) |
| 되돌리기 | — | — | O |
| 월간 내보내기 조회·생성·내려받기 | — | O | O (계약·비용 파일이 든 묶음은 비용 권한도) |
| **로그인 이력 조회** | **—** | **—** | O |
| IP 제한 설정 | — | — | O |
| 차단 해제·영구 전환 | — | — | O |
| 권한 변경 | — | — | O |
| **알림함 조회 · 읽음 표시** | **—** | **자기에게 온 것만** | **자기에게 온 것만** |
| 알림 받는 계정 정하기 | — | — | O |
| 일반 설정 | — | O | O |
| 회사명·아이콘 | — | — | O |

## 계정은 어디서 생기나 (2026-11-19, 03-decisions S-1)

**가입으로는 계정이 생기지 않는다.** 로그인 라이브러리(Better Auth)는 이메일 · 비밀번호 로그인을 켜면 가입 주소(`/api/auth/sign-up/email`)도 함께 연다. 그대로 두면 서버에 닿는 누구나 일반 임직원 계정을 만들어 전사 공개 정보(임직원 이름 · 이메일, 자산 목록)를 읽는다. 그래서 가입을 끈다(`emailAndPassword.disableSignUp`).

| 계정 | 어디서 생기나 |
|---|---|
| 시스템 운영자 | 최초 설치 때 시드(`prisma/seed.ts`)가 만든다. 시드는 따로 만든 인증 인스턴스를 쓰므로 가입을 꺼도 만들어진다 |
| 자산 담당자 · 일반 임직원 | **지금은 만들 길이 없다.** 일반 임직원은 SSO 로 들어온다(위 역할 표). 계정 만들기 · 권한 변경 화면은 따로 설계한다 |

**알림을 받을 수 있는 역할은 알림 종류마다 위 표의 한 행을 따른다**(2026-11-19, 03-decisions E-3). 분실 신고는 "분실 판정", 새 기기 로그인은 "로그인 이력 조회" 처럼 — 알림이 권한 밖의 정보를 보여 주지 않게. 종류와 행의 짝은 03-flows 17 의 표가 정본이고, 코드는 그 행의 정책 함수를 부른다(`canReceiveNotification`). 일반 임직원은 어떤 알림도 받지 않으므로 알림함 메뉴가 없다. 받는 계정을 아무도 정하지 않은 종류는 시스템 운영자가 받는다(E-4).

## 객체 단위 인가 — 네 지점 (절대 규칙 7)

조회·수정·첨부 다운로드·내보내기 네 지점에서 **그 객체를 놓고** 정책을 묻는다. 역할만 보는 정책이라도 호출을 남긴다 — 정책이 바뀌면 `policy.ts` 한 곳만 고치면 되도록(아래 "코드"). 단계 8 에서 네 지점이 모두 생겼고 `tests/arch/authz.test.ts` 가 본다.

| 지점 | 무엇을 보나 |
|---|---|
| 조회·수정 | 경로에 id 가 있는 화면·api(`[id]`)가 부르는 service 함수가 정책 함수(`policy.ts`)를 부른다 — 직접이든 같은 파일의 조각을 거쳐서든 |
| 첨부 다운로드·내보내기 | 파일로 내려주는 응답(`content-disposition`)은 아래 표에 있는 것뿐이다. 표의 함수는 표의 정책을 부르고, 객체가 있으면 **객체를 넘겨, 파일을 읽기 전에** 부른다 |

**가드가 보는 것과 못 보는 것**(리뷰 01 R-11 의 답). 진입점이 service 를 들여오는 문을 **모두** 읽고, 들여온 함수 중 부른 것마다 정책으로 막는지 본다. 별칭(`as`)은 내보낸 이름으로 되돌려 센다. 이름을 셀 수 없는 모양 — `import * as`·기본 import·service 재수출·동적 import·함수를 부르지 않고 값으로 넘기기 — 은 판정할 수 없으므로 **위반**이다. 못 보는 것은 service 함수 **안**에서 부르는 다른 모듈의 함수와 진입점이 service 를 거치지 않고 core 를 직접 부르는 길이다 — 앞의 것은 그 모듈 진입점의 검사가, 뒤의 것은 층 가드(화면과 api 는 Prisma 를 직접 쓰지 않는다)가 맡는다.

### 내려받기 지점

| 경로 | 함수 | 정책 | 객체 |
|---|---|---|---|
| `/api/attachments/[id]` | `getAttachmentFile` | `canReadAttachment` | 첨부 행 |
| `/api/exports/[id]` | `getExportFile` | `canReadExport` | 묶음 행 |
| `/api/change-log/export` | `exportChangesCsv` | `canReadChangeLog` | — (목록) |

**이 표에 없는 내려받기를 만들면 가드가 빨개진다.** 새 내려받기는 여기 먼저 적는다.

객체가 있는 내려받기에서 정책을 파일보다 먼저 묻는 이유 — 파일을 읽은 뒤 묻는 코드는 결과가 같아 보여도, 묻는 줄이 오류 처리 밖으로 빠지거나 조건문 안으로 들어가는 순간 파일이 먼저 나간다. 순서를 가드로 고정한다.

| 정책 | 판단 |
|---|---|
| `canReadAttachment(ctx, a)` | 계약 첨부(`contractId` 있음)면 비용 권한, 자산 첨부면 전사 |
| `canWriteAttachment(ctx, a)` | ADMIN 이상. 계약 첨부면 비용 권한도 |
| `canExport(ctx)` | 내보내기 목록·수동 생성. ADMIN 이상 |
| `canReadExport(ctx, s)` | `canExport` 이고, 계약·비용 파일이 든 묶음(`hasCost`)이면 비용 권한도 |

## 코드

```ts
// core/domain/auth/policy.ts — 순수 함수. DB 를 모른다.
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

/** CSV 가져오기 — 올리기·미리보기·적용·버리기. 폐기 행은 따로 canDisposeAsset 을 본다. */
export const canImportAssets = (ctx: Ctx) => isAdminOrSuperadmin(ctx)

/** 가져오기 되돌리기. 여러 자산을 한 번에 되돌리므로 시스템 운영자만(위 표). */
export const canRevertImport = (ctx: Ctx) => isSuperadmin(ctx)

/** IP 제한이 이 사용자에게 걸리는가. 시스템 운영자만(ip_setting.scope = 'SUPERADMIN', 03-flows 2). */
export const isIpRestricted = (ctx: Ctx) => isSuperadmin(ctx)

/** 새 기기 로그인을 알릴 계정. 추가 확인 대신 알린다(03-flows 1). */
export const notifiesNewDevice = (ctx: Ctx) => isSuperadmin(ctx)

/** IP 제한 설정(허용 목록·켜기·끄기·확인). 시스템 운영자만 — IP 제한이 시스템 운영자에게만 걸린다. */
export const canManageIpGuard = (ctx: Ctx) => isSuperadmin(ctx)

/** 자동 차단 해제와 영구 전환. 두 조치 모두 수행자와 시각이 남는다(03-flows 3). */
export const canReleaseBlock = (ctx: Ctx) => isSuperadmin(ctx)

/** 소프트웨어·좌석 조회는 전사 공개. 금액 칸은 dto 가 canSeeCost 로 거른다. */
export const canReadSoftware = (_ctx: Ctx) => true

/**
 * 남의 계정까지 볼 수 있는지. USER 는 자기 계정만 본다.
 * 좌석 숫자를 보여주는 일과 계정 식별자를 보여주는 일은 다른 결정이다 —
 * 관리자 계정 식별자와 관리자 여부는 공격 표면이다.
 */
export const canReadAllAccounts = (ctx: Ctx) => isAdminOrSuperadmin(ctx)

/** 계약·결제·월 환산 편집은 ADMIN 이상. 조회는 canSeeCost 가 가린다. */
export const canManageCost = (ctx: Ctx) => isAdminOrSuperadmin(ctx)

/** 소프트웨어·플랜 편집과 계정 할당·해제는 ADMIN 이상. */
export const canManageAccount = (ctx: Ctx) => isAdminOrSuperadmin(ctx)

// ── 모듈이 늘면 그 모듈의 행을 위 표에 적고 함수를 여기에 더한다 ──

/** 분류·속성 정의 조회는 전사 공개. 자산 등록 화면이 읽어야 한다. */
export const canReadClassification = (_ctx: Ctx) => true

/** 분류·속성 정의 변경은 ADMIN 이상. 위 표의 "분류·속성 정의" 행이다. */
export const canManageClassification = (ctx: Ctx) => isAdminOrSuperadmin(ctx)

/** 자산 밖의 변경 이력은 ADMIN 이상만 본다. 설정·권한 변경 내역이 들어 있다. */
export const canReadChangeLog = (ctx: Ctx) => isAdminOrSuperadmin(ctx)

/** 임직원·조직·직무 조회는 전사 공개. 자산 배정 화면이 사람 목록을 읽어야 한다. */
export const canReadDirectory = (_ctx: Ctx) => true

/** 임직원 등록·수정, 조직·직무 편집은 ADMIN 이상. */
export const canManageDirectory = (ctx: Ctx) => isAdminOrSuperadmin(ctx)

/** 퇴사 처리 · 퇴사 되돌리기 · 파기는 시스템 운영자만. 파기는 되돌릴 수 없다. */
export const canMarkPersonLeft = (ctx: Ctx) => isSuperadmin(ctx)
```

> 위 블록의 `canReadAsset` · `canWriteAsset` · `canDisposeAsset` 는 자산을 인자로 받지 않는 형태로 구현되어 있다. 자산 조회·수정 권한이 지금은 역할만으로 갈리기 때문이다. 건별 판단이 필요해지면(예: 본인 자산만 수정) 인자를 늘리고 호출 지점을 고친다 — 호출 지점은 이미 전부 남아 있다.

`canReadAsset` 이 항상 `true` 라고 해서 **호출을 생략하지 않는다.** 정책이 바뀌면 이 함수 하나만 고치면 되도록 호출 지점을 전부 남긴다.

## dto 가 거르는 것

같은 자산이라도 역할에 따라 내려보내는 필드가 다르다.

| 필드 | USER | ADMIN 이상 |
|---|---|---|
| 자산 기본 정보 | O | O |
| 사용자 이름 | O | O |
| 구매가·계약 금액 | **—** | O |
| 자산 첨부 목록 | O | O |
| 계약 첨부 목록 | — | O |
| 변경 이력 | 최근 5건 | 전체 |

```ts
export function toAssetDto(ctx: Ctx, a: Asset): AssetDto {
  return {
    id: a.id, assetNo: a.assetNo, name: a.name,
    opStatus: a.opStatus, incidentStatus: a.incidentStatus,
    holderName: a.holder?.name ?? null,
    ...(canSeeCost(ctx) ? { purchaseAmount: a.purchaseAmount } : {}),
  }
}
```

## 테스트로 못 박을 것

```ts
it('일반 사용자는 남의 자산을 신고할 수 없다', ...)
it('일반 사용자 dto 에 금액이 들어가지 않는다', ...)
it('관리자도 폐기는 못 한다', ...)
it('일반 사용자는 로그인 이력을 볼 수 없다', ...)
```

## 세션 정책

| 항목 | 값 | 근거 |
|---|---|---|
| 세션 만료 | 8시간 | 업무 시간 한 번 |
| 유휴 타임아웃 | 30분 | 자리를 비운 채 열려 있지 않게 |
| 갱신 | 활동이 있으면 유휴 시간만 초기화. 8시간은 연장하지 않음 | |
| 동시 세션 | 허용. 다만 기기 목록에서 개별 종료 가능 | |
| 비밀번호 변경 시 | 다른 세션 전부 종료 (`revokeOtherSessions: true`) | |
| 권한 변경 시 | 그 사용자의 세션 전부 종료 | 바뀐 권한이 즉시 적용되어야 함 |
| 퇴사 처리 시 | 그 사용자의 세션 전부 종료 | |

Better Auth 설정에 넣는다.

```ts
session: {
  expiresIn: 60 * 60 * 8,
  updateAge: 60 * 30,
},
```

## ISMS-P 관점

2.6 접근통제에서 요구하는 것은 **권한 부여 기준이 문서로 있고, 그대로 적용되며, 변경이 기록되는 것**이다. 이 문서가 기준이고, `core/domain/auth/policy.ts` 가 적용이며, `permission_change` 테이블이 기록이다.

역할을 바꿀 때마다 `permission_change` 에 누가·언제·무엇을·왜 바꿨는지 남긴다. 보관 5년.

## 앞으로 — 커스텀 권한과 다중 그룹

역할 세 개(`USER` / `ADMIN` / `SUPERADMIN`)는 지금 규모에 맞는 선택이다. 조회·수정·삭제를 자리마다 켜고 끄는 **커스텀 권한**과, 권한 묶음을 여러 사람에게 **한 번에 주는 그룹**은 나중에 만든다. 그때 이 절을 먼저 읽는다.

### 지금 구조가 그 길을 막지 않는다

권한 판정이 들어가는 **40군데가 전부 `core/domain/auth/policy.ts` 의 `can*` 함수를 거친다.** service·api·화면에서 `ctx.role` 을 직접 보는 곳은 없다.

| | 커스텀 권한으로 갈 때 |
|---|---|
| `policy.ts` 안쪽 | 바뀐다 — `isAdminOrSuperadmin(ctx)` 대신 "권한 집합에 `cost:read` 가 있나" |
| 호출부 40군데 | **안 바뀐다** — `canSeeCost(ctx)` 그대로 |
| `Role` 타입 | 없어지거나 기본 템플릿 이름으로 남는다 |

함수 이름이 사실상 권한 코드다. `canSeeCost` → `cost:read`, `canManageCost` → `cost:write` 로 그대로 옮겨진다.

### 지금부터 지킬 세 가지

**1. `ctx.role` 은 `policy.ts` 에서만 읽는다.** 한 군데라도 새면 나중에 그 코드만 역할 체계에 남아 따로 고쳐야 한다. `tests/arch/policy.test.ts` 가 이것을 센다.

**2. `can*` 은 동기 함수로 유지한다.** 커스텀 권한은 사용자의 권한 집합을 DB 에서 읽어야 하는데, `can*` 을 비동기로 바꾸면 호출부 40군데가 전부 `await` 가 되고 호출 모양이 깨진다. 대신 `requireCtx()` 가 세션을 읽을 때 권한 집합을 함께 읽어 `Ctx` 에 담는다. 판정은 메모리에서 끝난다.

**3. 범위는 권한과 다른 축이다.** "비용을 볼 수 있다" 는 권한이고 "본인에게 할당된 것만" 은 범위다. 범위는 service 가 질의에서 좁힌다(`listAccounts` 가 `personId` 로 `where` 를 좁히는 방식). 권한 이름에 범위를 섞으면 조합이 폭발한다 — `cost:read:own` `cost:read:team` `cost:read:all` 로 늘어나는 길을 막는다.

### 어려울 곳

**권한 검토(2.5.5)가 어려워진다.** 역할 세 개일 때는 "누가 무엇을 할 수 있나" 가 표 한 장이다. 다중 그룹에 개별 예외가 붙으면 아무도 모르는 상태가 된다. 그래서 **유효 권한 미리보기**가 편의 기능이 아니라 필수다 — 그 사람이 지금 실제로 할 수 있는 것을 합집합으로 계산해 보여주고, 그 화면을 연 1회 검토 증적으로 내보낸다.

**다중 그룹의 충돌 규칙.** 한 그룹은 허용, 다른 그룹은 금지일 때 **금지가 이긴다.** 그러면 UX 가 "어느 그룹이 막고 있는지" 를 짚어줘야 한다 — 이유를 못 보면 운영자가 추적할 수 없고, 결국 모두에게 전체 권한을 주는 쪽으로 흐른다.

**구조 그림은 실제로 설계할 때 그린다.** 지금 그리면 아직 정해지지 않은 것까지 그림이 확정해버린다.
