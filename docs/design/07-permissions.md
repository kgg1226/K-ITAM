# 07 권한

## 문서 구성

| 문서 | 절 |
|---|---|
| 이 문서 | 기준 · 계정은 어디서 생기나 · 객체 단위 인가 — 네 지점 (절대 규칙 7) · dto 가 필터링하는 것 · 테스트로 고정할 것 · ISMS-P 관점 · 앞으로 — 기계용 접근 · 앞으로 — 커스텀 권한과 다중 그룹 · 보안 요구사항 추적표 |
| `07-permissions-users.md` | 사용자 종류 |
| `07-permissions-code.md` | 코드 |
| `07-permissions-session.md` | 로그인 · 비밀번호 규칙 · 세션 정책 |

## 기준

> **2026-11-23 — 역할이 권한 그룹으로, 고정 공개 규칙이 "정보 공개 범위" 설정으로 변경되었다**(03-decisions U-7 · U-11). 아래 네 문단의 원칙(조회는 넓게, 계정은 자기 것만, 비용·로그인 이력은 제한, 조회가 차단되면 쓰기도 404)은 그대로이며 이제 **기본값**으로 포함된다.

**조회는 전사 공개, 변경은 관리자.** 수십 명 규모에서 본인 자산만 보이게 하면 자산 목록·조직 필터·일괄 선택이 쓸모없어진다.

**다만 계정은 예외다.** 소프트웨어와 시트 수는 전사 공개하되 **계정 목록은 자기 것만** 본다. 일반 직원이 타인의 계정을 목록으로 볼 일이 없고, 계정 식별자(`ops-root` 같은)와 관리자 여부는 공격 표면이기 때문이다. 공용 계정 접근 가능자 명단과 퇴사자 회수 대기는 담당자만 본다.

다만 **비용과 로그인 이력은 조회도 제한한다.** 역할에 따라 dto 에서 필드를 제외하는 방식으로 처리한다.

**조회가 차단된 사람에게는 쓰기도 404 로 답한다.** 비용 조회를 404 로 숨겼는데 등록 요청에 403 을 주면, 찔러 보기만 해도 비용 기능이 있다는 것이 드러나 숨긴 뜻이 없어진다.

**비용 권한이 없는 사람에게는 화면이 비용을 요청하지 않는다.** 소프트웨어 목록 자체는 전사 공개지만 그 화면의 월간 비용 열은 `cost` 모듈에서 온다. USER 가 그 열을 요청하면 404 가 반환되어 화면 전체가 비게 된다. 화면이 `canSeeCost` 로 **호출 자체를 건너뛰고** 열을 렌더하지 않는다 — 금액을 0 으로 채우거나 빈 칸으로 보여주지 않는다. 4-D 에서 이 순서를 지킨다.

실제로 **`403` 은 어디에서도 나가지 않는다.** `core/http/respond.ts` 가 `Forbidden` 을 404 로 변경한다(룰북 03 의 상태 코드 표). service 가 `Forbidden` 을 던지는 것은 "권한 없음" 이라는 뜻을 코드에 남기기 위한 것이고, 외부로 나가는 답은 404 다. 조회는 되는데 쓰기만 차단된 역할을 두게 되면 그때 이 규칙을 다시 본다 — 지금은 비용 조회와 비용 관리가 같은 역할이라 갈릴 일이 없다.

## 계정은 어디서 생기나 (2026-11-19, 03-decisions S-1)

**가입으로는 계정이 생기지 않는다.** 로그인 라이브러리(Better Auth)는 이메일 · 비밀번호 로그인을 켜면 가입 주소(`/api/auth/sign-up/email`)도 함께 연다. 그대로 두면 서버에 닿는 누구나 일반 임직원 계정을 만들어 전사 공개 정보(임직원 이름 · 이메일, 자산 목록)를 읽는다. 그래서 가입을 끈다(`emailAndPassword.disableSignUp`).

| 계정 | 생성 경로 |
|---|---|
| 기본 계정 (최고 관리자) | 최초 설치 때 시드(`prisma/seed.ts`)가 만든다. 시드는 따로 만든 인증 인스턴스를 쓰므로 가입을 꺼도 만들어진다. **설치한 사람이 이 계정으로 로그인해 임직원의 계정에 최고 관리자를 이관한다**(2026-11-24, 03-decisions 8-2 · 2026-12-31, 13-416 · 03-flows 4). 최고 관리자는 여러 명을 둘 수 있고, 다른 최고 관리자를 지정해도 기본 계정은 차단되지 않는다(2026-12-31, 13-458). 개인별 계정 원칙(ISMS-P 2.5.1)은 이관한 뒤 기본 계정을 [삭제]하는 절차로 충족한다(03-flows 22 "계정 삭제"). 비밀번호 비상 명령은 그대로 둔다 |
| 시연 계정 (검증 환경만) | `DEMO_MODE=1` 인 Vercel 검증 환경에서만, 빌드의 시드가 `DEMO_ADMIN_EMAIL` · `DEMO_ADMIN_PASSWORD` 로 만든다(2026-11-30, 03-decisions 13-76). 최고 관리자 · 사람과 연결하지 않음 · 12자 예외는 이 계정 하나. 규정은 05-operations "검증 환경 — 예외 시연 계정" |
| 그 밖의 계정 | **최고 관리자가 만든다**(2026-11-23, U-7). 왼쪽 메뉴 계정(`/admin/users`)의 [계정 생성]에서 임직원을 선택하면 임시 비밀번호로 계정을 만들고 첫 로그인 때 변경하게 한다(`mustChangePassword`). 임시 비밀번호는 만든 화면에 **한 번만** 보이고 저장하지 않는다. SSO 로 전환하면 이 경로는 SSO 첫 로그인으로 변경된다 — 설치처가 회사 계정 로그인을 켜면 첫날부터 이 경로를 사용하고, 명단 재직자만 첫 로그인 때 계정이 생긴다(2026-12-20, 03-decisions 13-282 · 03-flows 32) |
| 회사 계정 첫 로그인 (회사 계정을 켠 설치처) | 공급자가 알려 준 이메일이 임직원 명단에 **재직**으로 있을 때만 일반 사용자 계정이 생긴다. 명단 밖 · 휴직 · 퇴사는 거절하고 사유는 로그인 이력에만 남긴다. 같은 이메일의 계정이 있으면 새로 만들지 않고 연결한다 — 계정 생성은 이때 비밀번호 없이 계정만 만들어 권한 그룹을 미리 할당하게 한다. 이 경로는 회사 계정 공급자 하나만 믿고, 공급자가 확인했다고 한 이메일(`email_verified` 참)만 쓴다. 최고 관리자 계정에는 연결하지 않는다 — 비밀번호 로그인은 최고 관리자만 남는다(비상용, 2026-12-20 리뷰 296) |

**알림을 받을 수 있는 사람은 알림 종류마다 `07-permissions-users.md` "동작이 어느 항목을 따르나" 표의 한 행을 따른다**(2026-11-19, 03-decisions E-3 — 2026-11-23 에 역할을 권한 항목으로 변경했다). 보안 사고 신고는 "보안 사고 판정", 새 기기 로그인은 "로그인 이력 조회" 처럼 — 알림이 권한 밖의 정보를 보여 주지 않게. 종류와 행의 짝은 03-flows 17 의 표가 정본이고, 코드는 그 행의 정책 함수를 호출한다(`core/domain/auth/policy.ts` 의 `canReceive`). 할당·해제 요청 알림은 예외로 **그 소프트웨어의 관리 책임자**가 받는다(03-flows 21). 받을 알림이 하나도 없는 사람에게는 알림함이 없다. 수신 계정을 아무도 정하지 않은 종류는 최고 관리자가 받는다(E-4).

## 객체 단위 인가 — 네 지점 (절대 규칙 7)

조회·수정·첨부 다운로드·내보내기 네 지점에서 **그 객체로** 정책을 확인한다. 역할만 보는 정책이라도 호출을 남긴다 — 정책이 변경되면 `policy.ts` 한 곳만 수정하면 되도록(`07-permissions-code.md` "코드"). 단계 8 에서 네 지점이 모두 생겼고 `tests/arch/authz.test.ts` 가 본다.

| 지점 | 확인 항목 |
|---|---|
| 조회·수정 | 경로에 id 가 있는 화면·api(`[id]`)가 호출하는 service 함수가 정책 함수(`policy.ts`)를 호출한다 — 직접이든 같은 파일의 조각을 거쳐서든 |
| 첨부 다운로드·내보내기 | 파일로 내려주는 응답(`content-disposition`)은 아래 표에 있는 것뿐이다. 표의 함수는 표의 정책을 호출하고, 객체가 있으면 **객체를 전달해, 파일을 읽기 전에** 호출한다 |

**가드가 보는 것과 못 보는 것**(리뷰 01 R-11 의 답). 진입점이 service 를 들여오는 문을 **모두** 읽고, 들여온 함수 중 호출한 것마다 정책으로 차단하는지 확인한다. 별칭(`as`)은 내보낸 이름으로 되돌려 집계한다. 이름을 집계할 수 없는 모양 — `import * as`·기본 import·service 재수출·동적 import·함수를 호출하지 않고 값으로 전달하기 — 은 판정할 수 없으므로 **위반**이다. 못 보는 것은 service 함수 **안**에서 호출하는 다른 모듈의 함수와 진입점이 service 를 거치지 않고 core 를 직접 호출하는 길이다 — 앞의 것은 그 모듈 진입점의 검사가, 뒤의 것은 층 가드(화면과 api 는 Prisma 를 직접 쓰지 않는다)가 담당한다.

### 내려받기 지점

| 경로 | 함수 | 정책 | 객체 |
|---|---|---|---|
| `/api/attachments/[id]` | `getAttachmentFile` | `canReadAttachment` | 첨부 행 |
| `/api/exports/[id]` | `getExportFile` | `canReadExport` | 묶음 행 |
| `/api/exports/range` | `getExportRangeFile` | `canReadExport` | 묶음 행(기간 안의 행마다 — 권한이 없는 묶음은 빼고, 담을 묶음이 없으면 404. 2026-12-29, 03-decisions 13-390 ② · 리뷰 R-331) |
| `/api/import/template` | `getImportTemplate` | `canImportAssets` | — (CSV 예시 파일. 선택한 분류의 속성 정의와 예시 값만 담고 자산 값은 없다 — 2026-11-25 단계 U-9) |
| `/api/cost/purchase-import/template` | `getPurchaseImportTemplate` | `canManageCost` | — (구매 정보 가져오기 예시 CSV. 구매가와 취득일이 둘 다 빈 자산의 자산번호 · 이름만 포함한다. 자산마다 `canWritePurchase`(관리 책임자)로 필터링해 쓸 수 없는 자산과 계약 연결 자산은 넣지 않는다 — 2026-12-17 리뷰 R-192, 03-flows 14-2) |
| `/api/directory/people/import/template` | `getPeopleImportTemplate` | `canManageDirectory` | — (임직원 가져오기 예시 CSV. 열 다섯 개와 지어낸 예시 두 줄만, 원장 값은 없다 — 2026-12-16 리뷰 R-176, 03-flows 14-1) |
| `/api/directory/people/[id]/pledges/[pledgeId]` | `getPledgeFile` | `canManageDirectory` | — (서약서. 정책은 사람마다 다르지 않다 — 대신 서약 행의 사람이 주소의 사람 id 와 같아야 하고, 아니면 404. 2026-12-20, 03-decisions 13-284 · 리뷰 R-238) |
| `/api/account/software/[id]/reviews/[reviewId]` | `getSoftwareReviewFile` | `canReadSoftware` | — (보안 검토 문서. 소프트웨어 조회는 누구나라 정책이 소프트웨어마다 다르지 않다 — 대신 검토 행의 소프트웨어가 주소의 소프트웨어 id 와 같아야 하고, 아니면 404. 2026-12-20, 03-decisions 13-285 · 리뷰 R-239) |
| `/api/cost/contracts/[id]/security/[recordId]` | `getContractSecurityFile` | `canSeeCost` | — (계약 보안 조항 협약서, 2026-12-24 리뷰 R-275. 정책은 계약마다 다르지 않다 — 대신 기록 행이 주소의 계약 또는 그 갱신 사슬 이전 계약의 것인지 확인한 뒤에 파일을 읽는다. 기능 `vendor-security` 가 꺼져 있으면 404) |
| `/api/directory/key-roles` | `getKeyRoleListFile` | `canReadKeyRoleList` | — (주요 직무자 명단 CSV — 이름 · 조직 · 직책 · 직무 · 보안 등급 · 상태. 정기 점검 "주요 직무자 재검토" 줄을 볼 수 있는 사람(최고 관리자 · 기능 `key-roles` 켜짐)만, 정책이 사람마다 다르지 않다. 이메일은 포함하지 않는다. 다운로드할 때마다 개인정보 접속기록 한 줄(03-flows 26 "주요 직무자 재검토 줄") — 2026-12-23, 03-decisions 13-301 · 리뷰 R-255) |
| `/api/directory/people-sync-setup/file` | `getPeopleSyncPreviewFile` | `isSuperadmin` | — (임직원 자동 반영을 처음 켤 때의 등록 예정 목록 CSV — 이름 · 이메일 · 조직. 아직 원장에 없는 사람이라 대상 객체가 없다 — 기능 켜고 끄기와 같은 최고 관리자만. 저장하지 않고 공급자 목록을 요청 시점에 조회해 만든다. 다운로드할 때마다 개인정보 접속기록 한 줄 — 2026-12-25, 03-flows 14-3 · 03-decisions 13-357 · 리뷰 R-300) |
| `/api/directory/training-import/template` | `getTrainingImportTemplate` | `canManageDirectory` | — (교육 이수 가져오기 예시 CSV. 열 둘과 지어낸 예시 두 줄(example.com)만, 원장 값은 없다 — 리뷰 R-238) |
| `/api/ip-guard/access-location/import/template` | `getAccessImportTemplate` | `canSeeAccessLocation` | — (원격 접속 기록 가져오기 예시 CSV. 열 넷과 지어낸 예시 두 줄(example.com · 문서용 IP)만, 기록 값은 없다 — 2026-12-20 리뷰 R-235, 03-flows 30) |
| `/api/network-map/[id]` | `getNetworkMapFile` | `canManageNetworkMap` | — (네트워크 구성도 버전 파일. 버전마다 다른 판정이 없어 최고 관리자 여부만 보고, 버전 행 · 파일보다 먼저 확인한다. `?view=1` 은 PNG · PDF 미리보기 — 2026-12-17 리뷰 R-191, 03-flows 27) |
| `/api/ip-guard/access-location/notice` | `getAccessNoticeFile` | `canReadAccessNotice` | — (접속 위치 기록을 켤 때 첨부한 임직원 공지문 한 장. 최고 관리자 또는 로그인 이력 조회 권한 — 기록을 보는 사람이 그 근거도 본다. 설정 행 · 파일보다 먼저 확인한다 — 2026-12-17 리뷰 R-195, 03-flows 30) |
| `/api/exports/instant` | `createInstantExport` | `canExport` | — (즉시 내보내기 — 선택한 대상의 CSV 묶음을 만들어 곧바로 내려준다. 서버에 남기지 않고 생성 기록만 남긴다 — 2026-11-29 단계 U-12i, 03-flows 15 "즉시 내보내기". 변경 이력 화면의 바로 받기(`/api/change-log/export`)는 이리로 합쳐 삭제했다 — 13-32) |

> 2026-12-29 03-decisions 13-390 — 실제 권한 CSV(`/api/admin/permissions/export`)는 R-329 가 삭제했다. 실제 권한은 `/api/exports/instant` 의 대상 "K-ITAM 사용자 · 권한" 으로 내보낸다(가림 · 사유 · 변경 이력 · 개인정보 접속기록이 함께 걸린다). 월별 묶음의 기간 다운로드 행은 R-331 이 추가했다(정책 `canReadExport`, 객체는 묶음 행마다).

**이 표에 없는 다운로드를 만들면 가드가 실패한다.** 새 다운로드는 여기 먼저 기재한다.

객체가 있는 다운로드에서 정책을 파일보다 먼저 확인하는 이유 — 파일을 읽은 뒤 확인하는 코드는 결과가 같아 보여도, 확인하는 줄이 오류 처리 범위에서 제외되거나 조건문 안으로 이동하는 순간 파일이 먼저 나간다. 순서를 가드로 고정한다.

| 정책 | 판정 |
|---|---|
| `canReadAttachment(ctx, a)` | 계약 첨부(`contractId` 있음)면 비용 권한, 자산 첨부면 전사 |
| `canWriteAttachment(ctx, a, asset?)` | **올리기.** 자산 첨부는 `asset` 수정 또는 그 자산의 관리 책임자(`asset.managerId`), 계약 첨부는 `cost` 수정(2026-11-24 단계 U-5) |
| `canDeleteAttachment(ctx, a)` | **삭제.** 자산 첨부는 `asset` 삭제, 계약 첨부는 `cost` 삭제 — 관리 책임자는 삭제하지 않는다(2026-11-24 단계 U-5, 05-questions U5-3) |
| `canExport(ctx)` | 내보내기 목록·수동 생성 · 다운로드 · 즉시 내보내기. `export` 수정(2026-11-24 단계 U-3, 즉시 내보내기는 2026-11-29 U-12i) |
| `canReadExport(ctx, s)` | `canExport` 이고, 계약·비용 파일이 든 묶음(`hasCost`)이면 비용 권한도 |

### 단계 U 에서 더한 내려받기와 바뀐 판단

`/api/import/template` 은 U-9 에서, 정책 표의 `canWriteAttachment` · `canDeleteAttachment` 는 U-5 에서 위 표로 옮겼다(2026-11-24 · 2026-11-25). `/api/exports/instant` 는 U-12i 에서 추가했다(2026-11-29) — `export` 수정에 더해 **대상마다 그 원장을 가진 모듈의 조회 권한**을 본다(자산 목록 — 자산 조회는 전체, 계정 목록 — `software` 조회(계정 전체), 변경 이력 — `change_log` 조회(`canReadChangeLog`, core 의 변경 이력 인터페이스), 로그인 이력 — `login_log` 조회(`canSeeLoginLog`), 자산 실사 결과 — `asset` 조회(`canReadAudit`), 핵심 자산 복구 계획 — 자산 목록과 같다(2026-12-23 리뷰 R-256, 기능 `recovery-plan` 이 켜졌을 때만 줄이 있다), 위험 평가 자료 — 자산 목록과 같고 사고(1년) 칸만 `loss` 조회가 없으면 제외한다(2026-12-25 리뷰 R-279, 기능 `risk-export` 가 켜졌을 때만 줄이 있다)). 그 원장을 가진 쪽의 읽기가 같은 판정을 하고, 없으면 대상 줄이 잠긴다(로그인 이력은 줄이 없다 — 13-30) — 월간 묶음의 계약 · 비용이 `cost` 조회를 보는 것과 같은 형식이다. 기본 역할에서는 `export` 수정이 있으면 셋 다 있다. 정보 공개 범위로는 필터링하지 않는다("내보내기는 공개 범위 밖"). 로그인 이력 · 변경 이력 대상의 권한은 03-decisions 13-30 · 13-31 로 정했다(2026-11-29). 로그인 이력의 입력한 아이디 원문(`attemptedId`)은 내보내기 파일에 넣지 않는다 — 로그인 이력 모듈이 내보내기에는 가린 값만 내준다(03-flows 15 "가림"). 로그인 이력 **화면**도 등록되지 않은 아이디를 가린 값으로만 내린다(2026-11-29, 03-decisions 13-42) — dto 에 원문 칸이 없다. 화면 머리의 "내보내기" 버튼은 다운로드 지점이 아니라 내보내기 화면으로 가는 링크이고, `export` 수정 + `login_log` 조회가 있을 때만 그린다(13-39).

## dto 가 거르는 것

2026-11-23 부터 **`07-permissions-users.md` "정보 공개 범위" 가 정본이다.** 역할마다 고정했던 표는 그 기본값으로 옮겼다.

```ts
// modules/lifecycle/visibility.ts — 이 모듈이 가진 정보의 선언. slot.ts 가 core 에 넘긴다
export const fields = {
  holder: { key: 'asset.holder', area: 'asset', label: '사용자 이름', group: '하드웨어 자산',
            defaults: { general: false, manager: true } },
} satisfies Record<string, FieldSpec>

// modules/lifecycle/dto.ts
export function toAssetDto(ctx: Ctx, a: Asset): AssetDto {
  return {
    id: a.id, assetNo: a.assetNo, name: a.name,
    opStatus: a.opStatus, incidentStatus: a.incidentStatus,
    ...(canSeeField(ctx, fields.holder, a) ? { holderName: a.holder?.name ?? null } : {}),
  }
}
```

금액은 `cost` 가 자기 dto 에서 같은 방식으로 필터링한다. 변경 이력을 일반 사용자에게 최근 5건만 보이는 규칙은 그대로다.

## 테스트로 못 박을 것

보안 요구사항(절대 규칙 · 객체 단위 인가 · dto · 로그인 · 세션 · 같은 출처)과 그 테스트 파일은 끝의 "보안 요구사항 추적표" 가 정본이다(2026-12-26 13-293). 아래는 그 표의 줄 밖에서 권한 동작으로 고정할 예시다.

```ts
it('일반 사용자는 남의 자산을 신고할 수 없다', ...)
it('관리자도 폐기는 못 한다', ...)
it('일반 사용자는 로그인 이력을 볼 수 없다', ...)
it('그룹 둘의 권한은 항목마다 높은 쪽을 따른다', ...)
it('관리 책임자는 맡은 소프트웨어만 할당·해제한다', ...)
it('비용 정보는 저장값이 없으면 숨긴다', ...)
it('숨긴 정보로 거르는 질의는 필터가 무시된다', ...)
```

## ISMS-P 관점

2.6 접근통제에서 요구하는 것은 **권한 부여 기준이 문서로 있고, 그대로 적용되며, 변경이 기록되는 것**이다. 이 문서가 기준이고, `core/domain/auth/policy.ts` 가 적용이며, `permission_change` 테이블이 기록이다.

권한을 변경할 때마다 `permission_change` 에 누가·언제·무엇을·왜 변경했는지 남긴다 — 최고 관리자 지정, 그룹 소속, 그룹 구성, 개별 권한, 정보 공개 범위 모두. **사유는 필수**다. 보관 5년.

**권한 검토 증적(2.5.5).** 내보내기의 대상 "K-ITAM 사용자 · 권한" 이 로그인 계정마다 실제 권한과 그 근거(권한 그룹 · 개별 추가 · 관리 책임자)를 CSV 로 제공한다(2026-12-29, 03-decisions 13-390 ③). 기록 › 권한 변경 기록의 "실제 권한 내보내기" 는 이 대상이 선택된 화면을 연다. 최고 관리자만 다운로드할 수 있고, 다운로드는 변경 이력에 기록되며 마스킹을 해제하면 사유 · 개인정보 접속기록 · 최고 관리자 알림이 추가된다. 연 1회 검토 때 이 파일을 증적으로 남긴다.

## 앞으로 — 기계용 접근 (2026-12-22, 03-decisions 13-330)

> **지금은 열지 않는다.** 다른 시스템이 자료를 읽는 방법은 사람이 다운로드하는 즉시 내보내기 · 월간 묶음뿐이다. 운영 설치처의 실제 요구가 생기면 이 절의 규칙대로 설계하고 결정 보드에 올린다.

| 규칙 | 내용 | 이유 |
|---|---|---|
| 읽기 전용 | 토큰으로는 조회만 한다. 변경 api 는 지금처럼 세션 · 같은 출처 요청만 받는다 | 변경까지 열면 위조 요청 방어(13-46)를 다시 설계해야 한다 |
| 발급자 | 최고 관리자만 발급 · 폐기한다. 권한 항목으로 나눠 주지 않는다 | 토큰은 사람이 아니라 계정 관리(2.5.x) 대상이 늘어나는 것이다 |
| 대상 한정 | 토큰마다 읽을 대상(자산 · 계정 등)을 정한다. 전체 읽기 토큰은 두지 않는다 | 유출되어도 피해 범위를 제한한다 |
| 만료 필수 | 만료일 없는 토큰은 없다. 최대 1년, 정기 점검에 만료 확인 줄 | 잊힌 토큰이 남지 않게 |
| 원문 한 번 | 원문은 발급 때 한 번만 보이고 DB 에는 해시만 둔다 | 비밀번호와 같은 기준(절대 규칙 9) |
| 사용 기록 | 사용마다 토큰 · 대상 · 건수 · 출처 IP 를 남기고 변경 이력과 같은 기간 보관한다 | 2.9.4 접속기록 |
| 객체 단위 인가 | 조회 · 수정 · 첨부 다운로드 · 내보내기 네 지점에 **다섯째 지점**으로 추가한다 | 절대 규칙 7 |
| 공개 범위 | 개인정보 칸은 정보 공개 범위 규칙을 그대로 따른다. 토큰은 사람보다 넓게 보지 않는다 | dto 규칙(절대 규칙 2) |

## 앞으로 — 커스텀 권한과 다중 그룹

> **2026-11-23 에 적용했다**(03-decisions U-7). `07-permissions-users.md` "사용자 종류" 가 그 결과다. 금지 규칙을 두지 않아 아래 "다중 그룹의 충돌 규칙" 은 필요 없어졌다 — 권한은 추가만 한다. 아래 글은 설계 근거로 남긴다.

역할 세 개(`USER` / `ADMIN` / `SUPERADMIN`)는 지금 규모에 맞는 선택이다. 조회·수정·삭제를 항목마다 켜고 끄는 **커스텀 권한**과, 권한 묶음을 여러 사람에게 **한 번에 주는 그룹**은 나중에 만든다. 그때 이 절을 먼저 읽는다.

### 지금 구조가 그 길을 막지 않는다

권한 판정이 들어가는 **40군데가 전부 `core/domain/auth/policy.ts` 의 `can*` 함수를 거친다.** service·api·화면에서 `ctx.role` 을 직접 보는 곳은 없다.

| | 커스텀 권한으로 갈 때 |
|---|---|
| `policy.ts` 안쪽 | 변경된다 — `isAdminOrSuperadmin(ctx)` 대신 "권한 집합에 `cost:read` 가 있나" |
| 호출부 40군데 | **안 변경된다** — `canSeeCost(ctx)` 그대로 |
| `Role` 타입 | 없어지거나 기본 템플릿 이름으로 남는다 |

함수 이름이 사실상 권한 코드다. `canSeeCost` → `cost:read`, `canManageCost` → `cost:write` 로 그대로 옮겨진다.

### 지금부터 지킬 세 가지

**1. `ctx.role` 은 `policy.ts` 에서만 읽는다.** 한 군데라도 새면 나중에 그 코드만 역할 체계에 남아 따로 수정해야 한다. `tests/arch/policy.test.ts` 가 이것을 집계한다.

**2. `can*` 은 동기 함수로 유지한다.** 커스텀 권한은 사용자의 권한 집합을 DB 에서 읽어야 하는데, `can*` 을 비동기로 변경하면 호출부 40군데가 전부 `await` 가 되고 호출 형식이 변경된다. 대신 `requireCtx()` 가 세션을 읽을 때 권한 집합을 함께 읽어 `Ctx` 에 저장한다. 판정은 메모리에서 끝난다.

**3. 범위는 권한과 다른 축이다.** "비용을 볼 수 있다" 는 권한이고 "본인에게 할당된 것만" 은 범위다. 범위는 service 가 질의에서 좁힌다(`listAccounts` 가 `personId` 로 `where` 를 좁히는 방식). 권한 이름에 범위를 섞으면 조합 수가 급증한다 — `cost:read:own` `cost:read:team` `cost:read:all` 로 늘어나는 것을 방지한다.

### 어려울 곳

**권한 검토(2.5.5)가 어려워진다.** 역할 세 개일 때는 "누가 무엇을 할 수 있나" 가 표 한 장이다. 다중 그룹에 개별 예외가 추가되면 아무도 모르는 상태가 된다. 그래서 **유효 권한 미리보기**가 편의 기능이 아니라 필수다 — 그 사람이 지금 실제로 할 수 있는 것을 합집합으로 계산해 보여주고, 그 화면을 연 1회 검토 증적으로 내보낸다.

**다중 그룹의 충돌 규칙.** 한 그룹은 허용, 다른 그룹은 금지일 때 **금지가 이긴다.** 그러면 UX 가 "어느 그룹이 막고 있는지" 를 짚어줘야 한다 — 이유를 못 보면 운영자가 추적할 수 없고, 결국 모두에게 전체 권한을 주는 쪽으로 흐른다.

**구조 그림은 실제로 설계할 때 그린다.** 지금 그리면 아직 정해지지 않은 것까지 그림이 확정해버린다.

## 보안 요구사항 추적표 (2026-12-26, 03-decisions 13-293 · review R-247)

보안 요구사항마다 **어디서 정했고 · 어디서 지키고 · 어느 테스트가 지키는지** 를 한 장으로 확인하는 표다(ISMS-P 2.8.2 보안 요구사항 검토 및 테스트 [불확실 — 번호 · 이름은 2차 자료 기준] 증적). 값은 여기에 중복 기재하지 않고 "정의 위치" 만 참조한다. 줄마다 테스트 파일이 하나 이상이며, 테스트(`tests/arch/security-trace.test.ts`)가 백틱으로 기재한 경로가 모두 저장소에 있는지와 절대 규칙 1 ~ 10 이 모두 줄로 있는지 확인한다 — 파일을 옮기거나 삭제하면 이 표도 수정해야 한다.

| 요구사항 | 정의 위치 | 구현 위치 | 테스트 파일 |
|---|---|---|---|
| 절대 규칙 1 — 화면과 api 는 Prisma 를 직접 호출하지 않고 service 를 거친다 | `CLAUDE.md` · `docs/design/04-architecture.md` | `modules/index.ts` · `modules/lifecycle/service.ts`(모듈마다 같은 형식) | `tests/arch/layer.test.ts` · `tests/arch/authz.test.ts` |
| 절대 규칙 2 — 서버가 화면으로 보내는 값은 dto 에 기재한 필드만 | `CLAUDE.md` · 이 문서 "dto 가 거르는 것" · "정보 공개 범위" | `modules/lifecycle/dto.ts` · `modules/lifecycle/visibility.ts` · `core/domain/auth/visibility.ts` | `tests/arch/visibility.test.ts` · `tests/app/visibility.db.test.ts` · `core/domain/auth/visibility.test.ts` |
| 절대 규칙 3 — 모듈은 낮은 층만, 상대 모듈은 reads.ts · ui.ts 로만 | `CLAUDE.md` · `docs/rulebook/01-structure.md` | `modules/index.ts` | `tests/arch/layer.test.ts` · `tests/arch/dead-files.test.ts` |
| 절대 규칙 4 — core 는 modules/index.ts 외에 모듈을 import 하지 않는다 | `CLAUDE.md` · `docs/rulebook/01-structure.md` | `modules/index.ts` | `tests/arch/layer.test.ts` |
| 절대 규칙 5 — core/domain 은 외부 라이브러리를 import 하지 않는다 | `CLAUDE.md` · `docs/design/04-architecture.md` | `core/domain/auth/session.ts` · `core/domain/auth/origin.ts` | `tests/arch/layer.test.ts` |
| 절대 규칙 6 — service 함수 하나가 트랜잭션 하나, 상태 변경과 이력을 같은 경계에 | `CLAUDE.md` · `docs/rulebook/03-service.md` | `modules/lifecycle/service.ts`(모듈마다 같은 형식) · `core/infra/db.ts` | `tests/arch/service.test.ts` |
| 절대 규칙 7 — 조회 · 수정 · 첨부 다운로드 · 내보내기 네 지점의 객체 단위 인가 | `CLAUDE.md` · 이 문서 "객체 단위 인가 — 네 지점" · "내려받기 지점" | `core/domain/auth/policy.ts` | `tests/arch/authz.test.ts` · `tests/arch/policy.test.ts` · `tests/arch/route.test.ts` · `core/domain/auth/policy.test.ts` |
| 절대 규칙 8 — 출처 IP 는 nginx 가 덮어쓴 X-Real-IP 만 | `CLAUDE.md` · `docs/design/05-operations.md` "nginx 설정에서 중요한 줄" | `core/http/client-ip.ts` · `deploy/nginx/templates/default.conf.template` | `tests/arch/ip.test.ts` · `tests/arch/deploy.test.ts` |
| 절대 규칙 9 — 애플리케이션 로그에 세션 토큰 원문 · 비밀번호 · 이름 · 이메일을 남기지 않는다(`login_log.attemptedId` 는 1년 뒤 삭제) | `CLAUDE.md` · `docs/rulebook/03-service.md` "로그" | `core/infra/log.ts` | `core/infra/log.test.ts` · `tests/arch/jobs.test.ts` |
| 절대 규칙 10 — 스키마를 변경하면 마이그레이션을 만들고 DB 에 직접 SQL 을 치지 않는다 | `CLAUDE.md` · `docs/rulebook/02-data.md` | `prisma/schema` · `prisma/migrations` | `tests/arch/migration.test.ts` · `tests/arch/supply-chain.test.ts` |
| 객체 단위 인가 — 다운로드 지점(첨부 · 내보내기) | 이 문서 "내려받기 지점" | `core/domain/auth/policy.ts` | `tests/arch/authz.test.ts` |
| 정보 공개 범위 — 숨긴 정보는 dto · 필터에서 제외된다 | 이 문서 "정보 공개 범위" · "dto 가 거르는 것" | `core/domain/auth/visibility.ts` · `modules/lifecycle/visibility.ts` | `tests/arch/visibility.test.ts` · `tests/app/visibility.db.test.ts` |
| 로그인 · 비밀번호 규칙 | 이 문서 "로그인 · 비밀번호 규칙" | `lib/auth.ts` · `core/domain/access/password.ts` | `tests/arch/auth-policy.test.ts` · `core/domain/access/password.test.ts` |
| 세션 정책 — 유휴 30분 · 최대 8시간 · 동시 세션 | 이 문서 "세션 정책" | `core/domain/auth/session.ts` · `lib/auth.ts` · `proxy.ts` | `core/domain/auth/session.test.ts` · `tests/app/session.db.test.ts` · `tests/app/multi-device.db.test.ts` |
| 변경 api 는 같은 출처만 | 이 문서 "변경 api 는 같은 출처만" | `core/domain/auth/origin.ts` · `proxy.ts` | `core/domain/auth/origin.test.ts` |

- **결과 기록.** 테스트 결과는 지금처럼 PR 리뷰 본문의 검증 표(CI · 충돌)가 남긴다. GitHub Actions 실행 기록이 얼마 동안 보관되는지는 이 저장소 설정에서 확인하지 않았다 [불확실 — 저장소 설정 화면에서 확인 필요].
- **운영과 같은 환경의 취약점 점검**은 이 표가 아니라 03-decisions 13-308(운영 전 · 매년 전체 점검 · 변경마다 자동 웹 점검)이 담당한다.
- 새 보안 요구사항을 정하면 이 표에 줄을 추가하고 테스트 파일을 함께 기재한다. 테스트가 없는 줄은 두지 않는다(13-293 ②).
