# 02 데이터 모델 — 자산 · 점검 · 사고

> v1.6 · 2027-01-02 · 목록에서 선택한 OS 의 저장 형식(13-450). v1.5 · 2027-01-02 · `osDetail` · `osDetailAt`(13-444). v1.4 · 2027-01-01 · `repairAfterReturn`(13-435). v1.3 · 2026-12-31 · `osEdition` 의 값과 종료일이 발표되지 않은 릴리스의 저장을 정정(13-417) · `02-data-model.md` 에서 분리했다(03-decisions 13-382). 다른 절의 위치는 그 문서의 "문서 구성" 표에 있다.

### asset — 자산 · ISMS-P 2.1.3

| 컬럼 | 타입 | 비고 |
|---|---|---|
| id | uuid | PK. 모든 참조는 이것으로 |
| assetNo | string | 유일. 등록 때 양식대로 발급(양식은 설정에서 변경할 수 있다). **수정 가능** — 분류를 변경할 때 새 번호를 받거나 자산 담당자 이상이 직접 수정한다. 변경되기 전·후는 `asset_event`(`ASSET_NO_CHANGE`)에 남는다(2026-11-18, 03-decisions 6-1 · 03-flows "자산번호를 바꿀 때"). **`예시-` 로 시작하는 번호는 저장하지 않는다** — CSV 가져오기가 그 행을 예시 행으로 건너뛰므로, 진짜 자산이 그 번호를 가지면 경고 없이 누락된다(2026-11-25, 05-questions U9-2 (가), 03-flows 14 "예시 파일"). 양식은 자리표시자 외에 영문 · 숫자만 받아 발급 번호가 `예시-` 로 시작할 수 없다. **영구결번**(2026-11-27, 03-decisions 13-10) — 폐기한 자산의 번호는 다시 쓰지 않는다. 자산 행은 삭제하지 않고(`DISPOSED` 로 남는다) 유일 제약이 폐기 자산까지 적용되며, 일련번호(`assetNoSeq`)는 되돌리지 않는다. 직접 수정 · CSV 가져오기도 같다 |
| serial | string? | **부분 유니크** — 값이 있는 행에서만 유일 |
| name | string | |
| classId | uuid? | classification |
| installLocationLegacy | string(200)? | 설치 위치 목록을 만들 때 위치로 그룹화되지 않은 이전 자유 글(그 글을 쓴 자산이 한 대뿐 — 03-decisions 13-316 ③ 보완, 리뷰 R-268). 마이그레이션만 채운다. 설치 위치 값이 비어 있을 때 자산 상세 설치 위치 컬럼 `title` 로 보인다 |
| attrs | jsonb | 분류별 속성. GIN 인덱스 |
| opStatus | enum | IN_USE / WIPE_REQUIRED / IN_STOCK / REPAIR / DISPOSED |
| incidentStatus | enum | NONE / SUSPECT_LOST / INVESTIGATING / LOST |
| incidentKind | enum? | **사고 종류**(2026-12-20, 03-decisions 13-286 — 리뷰 R-240). LOSS / MALWARE / LEAK / CARRY / OTHER. 신고 때 채우고(실사 승격은 LOSS), 사고 상태가 NONE 으로 복귀하면 비운다. 이력의 전 · 후에 함께 남아 "올해 종류별 건수" 를 집계한다. 마이그레이션은 사고 상태가 NONE 이 아닌 자산을 LOSS 로 채운다. 컬럼이 없던 때의 이력은 분실로 읽는다 |
| auditUnchecked | boolean | 실사 미확인 |
| repairAfterReturn | boolean | **회수한 뒤 수리 중**(2027-01-01, 03-decisions 13-435 · 리뷰 R-394). 초기화 필요에서 수리 입고하면 참, 수리를 완료하면 거짓이다. 기본값은 거짓이고 수리 중이 아닌 자산에서는 참일 수 없다(DB 검사 제약). 수리 완료와 퇴사 처리의 판정은 `docs/flows/lifecycle.md` "회수한 기기의 수리" |
| warrantyUntil | date? | **무상 수리(보증) 만료** — 제조사 무상 A/S 가 끝나는 날(화면 이름, 2026-12-01 13-97). 상태가 아님. 지나도 사용 중 |
| eolUntil | date? | **내용연수 만료** — 회계상 쓰는 기간이 끝나는 날(13-97). 상태가 아님. 이름의 `eol` 은 보안 지원 종료(`eol` 모듈)와 다르다 — 코드 이름은 변경하지 않는다 |
| holderId | uuid? | person |
| sharedOrgId | uuid? | organization. **공용 자산의 사용 조직**(2026-12-24, 03-decisions 13-321 · 리뷰 R-273). 회의실 PC · 복합기처럼 여럿이 쓰는 기기를 사람 대신 "공용" 에 할당하면 `holderId` 를 비우고 이 컬럼에 사용 조직을 기재한다. **`holderId` 와 함께 찰 수 없다**(DB 검사 제약). 회수 접수 때는 그대로 두고 초기화 완료 · 폐기 때 비운다(03-flows 6 "공용 할당"). 공용 자산이 있는 조직은 삭제하지 못한다(`RESTRICT`, 조직 삭제가 "공용 자산이 n대 있어 삭제할 수 없습니다." 로 차단함 — 리뷰 385) |
| loanApproverId? · loanReason? · loanDueAt? | **지금 대여**(2026-12-17, 03-decisions 13-255 — 리뷰 R-193). 보조저장매체 표시 분류의 자산을 할당할 때 채우고(승인자 = `person.id`, 사유 200자, 반납 예정일 date) 회수할 때 비운다. 연장은 `loanDueAt` 만 변경하고 `asset_event` `LOAN_EXTEND` 에 남긴다. 연장 횟수는 지금 할당 뒤의 `LOAN_EXTEND` 수로 집계한다 |
| carryOutAt? · carryOutReason? · carryOutMemo? · carryOutApproverId? · carryInDueAt? | **지금 반출**(2026-12-17, 03-decisions 13-256 — 리뷰 R-194). 반출 기록 때 채우고(사유 `REPAIR` · `INSTALL` · `TRIP` · `OTHER`, `OTHER` 면 메모 필수 200자, 승인자 = `person.id`) 반입 기록 때 비운다. 연장은 `carryInDueAt` 만 변경하고 `CARRY_EXTEND` 에 남긴다. 운영 상태와 무관 |
| purchasePrice | bigint? | **개별 구매가**(원, 2026-11-24, 03-decisions 7-3). 이 자산을 참조하는 일회성 구매 계약이 **없을 때만** 쓴다. 계약을 연동하면 값은 그대로 두되 쓰지 않는다 — 연동을 해제하면 다시 쓰인다. 쓰고 수정하는 것은 `cost` 의 "구매 정보" 조각이며 `cost` 수정 권한이 있어야 한다(07-permissions). 변경하면 `asset_event`(`FIELD_CHANGE` — 03-flows 의 이력 종류 목록, 전 · 후에 자산 전체)에 남는다. 쓰기는 core 인터페이스 `core/app/asset/purchase.ts` 다(단계 U-7) |
| purchasedAt | date? | 개별 취득일(화면 · CSV 이름 "취득일", 2026-11-25). 위와 같다 |
| noReplace | boolean | **교체 안 함**(2026-12-04, 03-decisions 13-187). 켜면 내용연수가 끝나도 다시 사지 않을 자산 — 재무 "교체 예상가" 에서만 제외한다. 감가상각 · 잔존가는 그대로 집계한다. 기본 `false`. 변경하면 `asset_event`(수정) |
| managerId | uuid? | person. **관리 책임자**(2026-11-23, 03-decisions U-9). 담당자는 이 자산을 수정·할당·회수할 수 있다(07-permissions). 변경하면 `asset_event`(`MANAGER_CHANGE`)에 남는다. 담당자가 퇴사해도 **비우지 않는다** — 자산 목록의 "관리 책임자 재지정 필요" 필터에 올라온다(03-flows 10 "퇴사와 계정 회수" 와 같은 방식) |
| managerPendingId | uuid? | person. **이관을 기다리는 관리 책임자**(2026-11-24, 03-decisions 8-3). 최고 관리자가 지정하면 여기에 저장되고, 받는 사람이 "이관 확인" 을 클릭하면 `managerId` 로 옮기고 비운다. 그 전까지는 지금 관리 책임자가 그대로 담당한다(03-flows 21 "관리 책임자 지정과 이관 확인") |
| ciaC / ciaI / ciaA | int | 1~3 |
| ciaSource | enum | INHERITED / MANUAL. 직무 등급 변경 시 갱신 대상 판별. **할당은 MANUAL 도 덮어쓴다** (03-flows 6) |
| inheritedFrom | uuid? | 등급의 출처인 `job_role`. 재고가 되면 비움 |
| version | int | 낙관적 잠금. 저장할 때마다 1 올라감 |
| model | string? | 제조사 모델명. `hw_support` 조인 키 |
| osProduct | string? | macos / windows / ubuntu. `os_eol` 조인 키 |
| osRelease | string? | 26 / 11-25h2 |
| osEdition | string? | 목록에서 선택하면 `os_eol.edition` 의 값(`w` · `e` …), 직접 입력과 CSV 는 입력한 값 그대로(13-450 · R-420). 비교할 때 `os_eol.edition` 의 값으로 통일한다(`docs/flows/eol.md` "입력한 표기의 대조") |
| osDetail | string? | OS 상세 버전(빌드 번호) — `26100.10253` · `22.04.5`. 판정에는 사용하지 않는다(13-444 · R-414, 규칙은 `docs/flows/eol.md` "OS 상세 버전과 기록일") |
| osDetailAt | date? | 현재 상세 버전이 처음 기록된 날. `osDetail` 과 함께 있거나 함께 비어 있다(DB 검사 제약) |

OS 세 컬럼과 `model` 을 `attrs` 에 넣지 않고 고정 컬럼으로 둔 이유는 **`os_eol` · `hw_support` 와 조인해야 하기 때문**이다. `attrs` 의 키는 분류마다 사용자가 자유롭게 정하므로 고정 조인 키가 될 수 없다. PC 관리 프로그램 연동(13-278, `endpoint_status`)을 켠 설치처는 매일 수집이 OS 두 컬럼(`osProduct` · `osRelease`)을 덮어쓰고 자산 이력에 이전 → 새를 남긴다. 연동하지 않은 설치처와 수집 대상이 아닌 자산은 등록 때 직접 기재한다.

`EXPIRED` 상태는 없다. 보증·내용연수는 날짜일 뿐이다.

### asset_event — 자산 이력 · ISMS-P 2.9.7

| 컬럼 | 타입 | 비고 |
|---|---|---|
| id | uuid | PK |
| assetId | uuid | asset.id |
| type | string | ASSIGN / RETURN / WIPE_DONE / DISPOSE / LOST_REPORT / LOAN_EXTEND(13-255) / CARRY_OUT · CARRY_IN · CARRY_EXTEND(13-256) / RECOVERY_PLAN · RECOVERY_TEST(13-302) / SITE_WORK(13-324, 03-flows 45) / PUBLIC_EXPOSURE · PUBLIC_CANDIDATE(13-319, 03-flows 42) / INSPECT_CYCLE_DEFAULT(13-354, 마이그레이션만) 등 |
| before / after | jsonb | 변경 전후 전체 |
| actorId | string? | 수행자 |
| occurredAt | datetime | 트랜잭션 시작 시각이다(`CURRENT_TIMESTAMP`). 한 트랜잭션의 이벤트는 같은 값을 갖는다 |
| seq | bigint | 늘어나기만 하는 번호. **같은 시각 안의 순서**다. 단계 8 에서 추가했다 — 말일 시점을 복원할 때 한 트랜잭션에 남은 전이·컬럼 변경 중 마지막을 선택해야 하는데 `occurredAt` 이 같고 `after.version` 은 이벤트마다 저장 전·후 값이 섞여 있다(03-flows 15) |
| source | string | ui / csv / api / system |
| batchId | uuid? | CSV 가져오기 묶음(`import_batch.id`). 가져오기가 남긴 `REGISTER`·`IMPORT_UPDATE`·전이 이벤트와 그 묶음을 되돌린 `REVERT` 에만 있다. 단계 7 에서 추가했다 — 03-flows 14 가 "batchId 로 묶어 한 번에 되돌린다" 고 기재했는데 컬럼이 없었다. **외래 키를 설정하지 않는다** — 묶음은 3개월 뒤 삭제하고 이력은 3년 남는다 |
| note | string? | 사람이 입력한 사유. 분실 신고·판정에 쓴다(03-flows 8). 단계 7 에서 추가했다 — before/after 는 자산의 모양이라 사유를 저장할 컬럼이 없었다 |

append-only. 수정·삭제하지 않는다. **DB 권한으로 차단한다(13-268)** — 앱 역할은 이 테이블에 INSERT · SELECT 만 있고, 보관 기간 정리는 소유 역할의 정리 함수 `ledger_purge_log`(허용 목록 셋 · 기준일보다 이른 행만)로만 삭제한다 — 그 함수도 보관 기간 안의 행은 삭제하지 않는다(05-operations "DB 접속 역할"). 보관 3년.

### os_eol — OS 지원 종료일 · ISMS-P 2.10.8

id, product, release, **edition**, label, eolDate, policyLink?, fetchedAt

`endoflife.date` **v1** API(`/api/v1/products/{product}`)에서 월 1회 수집한다. 구 API(`/api/{product}.json`)는 `eol` 이 날짜와 boolean 으로 섞여 와 쓰지 않는다 — `"eol": false` 를 날짜로 읽으면 1970년이 되어 **최신 macOS 가 전부 지원 종료로 판정된다.**

| 컬럼 | v1 응답의 필드 | 비고 |
|---|---|---|
| product | 요청한 제품 | macos / windows / ubuntu |
| release | `releases[].name` 에서 에디션 접미사를 제외한 부분 | `11-24h2-e` → `11-24h2` |
| edition | 그 접미사 | `e` · `w` · `e-lts` · `iot-lts` · `iot` · 빈 값 |
| label | `releases[].label` | `11 24H2 (E)` — 화면 표시용 |
| eolDate | `releases[].eolFrom` | **보안 지원 종료일.** 라벨 문구는 제품마다 다르나 이 컬럼의 뜻은 같다(05-operations) |
| policyLink | `result.links.releasePolicy` | 제조사 문서. 교체 판정을 확인할 때 클릭한다 |

**`eolFrom` 이 null 인 릴리스는 `eolDate` 를 null 로 저장한다(13-417 ④ · 리뷰 R-373).** 종료일이 아직 발표되지 않은 것이며(macOS 26·27 등) 지원 중이므로 판정은 "조치 없음"이다. 저장하지 않으면 수집하지 못한 릴리스와 구분할 수 없어, 최신 macOS 자산이 "판정하지 못했습니다" 건수에 포함된다. 날짜가 발표되면 null 인 행만 채우고, 이미 저장된 날짜는 변경하지 않는다.

**쓰지 않는 필드.** `eoasFrom`(일반 지원 종료)과 `eoesFrom`(연장 보안 업데이트)은 저장하지 않는다. 판정은 보안 지원 종료 한 지점으로만 한다(03-flows 7).

**에디션은 API 가 주는 모양 그대로 저장한다.** `home`·`pro`·`enterprise` 로 변경하지 않는다 — 실제 데이터에 접미사가 없는 릴리스(`10-22h2`, `8.1`, `7-sp1` 등 11건)와 LTSC·IoT 변종(7건)이 있어 세 값으로는 표현되지 않는다. 변경하면 그 18건이 조인에서 누락되거나 다른 릴리스 날짜로 판정된다. `(E)` 는 Enterprise · Education 계열, `(W)` 는 Home · Pro 계열이다. API 문서에는 설명이 없으나, 실제 응답(2026-11-06)의 `11-26h2-w` 2028-10-10 · `11-26h2-e` 2029-10-09 가 Microsoft 의 [Windows 11 릴리스 정보](https://learn.microsoft.com/en-us/windows/release-health/windows11-release-information) 에 있는 26H2 의 두 종료일(Home · Pro 열, Enterprise · Education 열)과 일치한다(2026-12-31 확인).

### hw_support — 모델별 설치 가능한 최신 OS · ISMS-P 2.10.8 · 2.9.7

id, model, maxOs, updatedBy, updatedAt

담당자가 신규 OS 발표 시 수동 갱신. Windows 는 PC 관리 프로그램의 기기 값(`endpoint_status.upgradeEligibility`, 2026-12-26 03-decisions 13-366 ⑦ · 리뷰 R-302)이 앞서고, 기기 값이 없는 기기 · macOS 는 담당자가 기재한다. **등록·수정 화면을 함께 만든다** — 수동 갱신 테이블에 등록 경로를 제외하면 데이터를 입력할 방법이 없다(07-pitfalls 38).

### eol_review — 교체 판정 확인 · ISMS-P 2.10.8 · 2.11.2

id, assetId, verdict, osProduct, osRelease, osEdition, confirmedBy, confirmedAt, note?

**교체 판정은 예산에 영향을 주므로 제조사 문서로 한 번 확인한 기록을 남긴다**(03-flows 7). `verdict` 는 확인 시점의 판정(`UPGRADE` / `REPLACE`)이다.

OS 세 컬럼은 **확인 당시의 값을 스냅샷으로** 남긴다. 자산의 현재 OS 와 다르면 그 확인은 무효이며 화면에 "재확인 필요" 로 표시된다. OS 를 올려 판정이 변경된 뒤에도 이전 확인이 유효한 것처럼 보이면 교체 예산이 잘못 잡힌다.

자산당 여러 행이 누적된다. 판정에 쓰는 것은 현재 OS 와 일치하는 가장 최근 행 하나다.

### audit_round — 실사 회차 · ISMS-P 2.1.3

| 컬럼 | 비고 |
|---|---|
| id | uuid |
| name | 예: `2026 연간 실사` |
| status | `OPEN` / `CLOSED`. **열린 회차는 하나뿐**(부분 유니크) |
| openedBy, openedAt | 시점은 담당자가 정한다 |
| closedBy?, closedAt? | 마감하면 확인하지 못한 항목이 미확인이 되고 유예가 시작된다 |
| version | |

확인 수는 저장하지 않고 읽을 때 집계한다 — 저장하면 확인할 때마다 회차 행을 수정하게 되어 이력이 따로 생긴다.

### audit_item — 실사 항목 · ISMS-P 2.1.3

| 컬럼 | 비고 |
|---|---|
| id | uuid |
| roundId, assetId | 같은 회차에 같은 자산은 한 행 (유니크) |
| status | `PENDING` / `CHECKED` / `MISSING` / `ESCALATED` |
| checkedBy?, checkedAt? | 유예 중에 확인해도 여기 기재한다. 자동으로 확인한 항목은 `checkedBy` 가 비어 있다 |
| autoProvider?, autoSeenAt? | 자동 확인의 근거(2027-01-02, 03-decisions 13-469 · 리뷰 R-435) — 공급자(`INTUNE` · `JAMF`)와 확인 당시의 마지막 접속 시각. 둘은 함께 저장하며, 사람이 확인한 항목은 비어 있다 |
| graceUntil? | 마감 시각 + 1개월. `MISSING` 일 때만 |
| escalatedAt? | 유예가 지나 조사 대상이 된 시각 |

회차를 열 때 **폐기되지 않은 모든 자산**을 항목으로 만든다. 미확인 자산은 1개월 유예 후 **조사 대상으로 승격**되며(`asset.incidentStatus = INVESTIGATING`), 자동으로 분실 확정하지 않는다.

### recovery_plan — 핵심 자산 복구 계획 · ISMS-P 2.12.1 (2026-12-23, 03-decisions 13-302 · 리뷰 R-256)

| 컬럼 | 비고 |
|---|---|
| assetId | `asset.id`, **PK** — 자산당 한 행. 처음 저장할 때 만든다 |
| rto | 복구 목표 시간 `H4`(4시간) · `D1`(1일) · `D3`(3일) · `W1`(1주). 저장할 때 필수 |
| rpo? | 데이터 손실 허용 `H1` · `D1` · `W1` · `NONE`(해당 없음). 비어도 된다 |
| alternative? | 대체 수단 한 행 200자 |
| ownerId? | 복구 담당 `person.id`. 비면 자산 관리 책임자(`asset.managerId`)를 보인다 — 따라가게 저장하지 않는다 |
| attachmentId? | 절차 문서 — 같은 자산의 `attachment.id`. 첨부를 삭제하면 비운다(`SetNull`) |
| version | 낙관적 잠금 |
| updatedBy · updatedAt | 마지막 저장 |

### recovery_test — 핵심 자산 복구 테스트 기록 · ISMS-P 2.12.2 (2026-12-23, 03-decisions 13-302 · 리뷰 R-256)

| 컬럼 | 비고 |
|---|---|
| id | uuid |
| assetId | `asset.id` |
| testedOn | 테스트일(한국 날짜). 미래 날짜는 받지 않는다 |
| minutes | 복구에 걸린 시간(분, 0 ~ 72시간 50분, 10분 단위) |
| note? | 개선 사항 200자. 걸린 시간이 그때의 복구 목표 시간을 넘으면 필수 |
| createdBy | 기록한 로그인 계정(`user.id`) |
| createdAt | 기록 시각 |

두 테이블 모두 lifecycle 의 테이블이다(`asset` 옆, 자산과 같은 위치). 핵심 자산(가용성 3 · 폐기 아님)인지는 저장하지 않고 자산 점수에서 읽는다(보안 등급을 저장하지 않는 7-2 와 같은 원칙). 목표 안 · 밖도 저장하지 않고 `minutes` 와 지금의 `rto` 로 계산한다. 테스트 기록은 수정하거나 삭제하지 않는다. 자산 이력 `RECOVERY_PLAN` · `RECOVERY_TEST` 와 같은 트랜잭션(03-flows 40). 자산을 삭제하는 기능은 없다(폐기는 자산을 남긴다) — 두 테이블도 남는다.

### site_work — 서버 · 네트워크 작업 기록 · ISMS-P 2.4.5 (2026-12-24, 03-decisions 13-324 · 리뷰 R-276)

| 컬럼 | 비고 |
|---|---|
| id | uuid |
| assetId | `asset.id` — 서버 · 네트워크 자산만(03-flows 45 "대상", service 가 확인) |
| workedOn | 작업일(한국 날짜). 미래 날짜는 받지 않는다 |
| kind | `INSPECT`(점검) · `PART`(부품 교체) · `CONFIG`(설정 변경) · `INSTALL`(설치) · `OTHER`(기타) |
| workerId? | 작업한 임직원(`person.id`) |
| vendor? | 작업한 외부 업체 이름 100자 — 기재한 글자 그대로. **`workerId` 와 `vendor` 중 정확히 하나**(DB 검사 제약) |
| approverId | 승인한 임직원(`person.id`), 필수 — 기록하는 본인 · 작업자와 다른 사람(service 가 확인) |
| content? | 내용 200자 |
| batchId? | 일괄 기록 묶음 — 목록에서 여러 대를 한 번에 기록하면 같은 값. 한 대면 비운다 |
| createdBy | 기록한 로그인 계정(`user.id`) |
| createdAt | 기록 시각 |

lifecycle 의 테이블이다(`asset` 옆, `recovery_test` 와 같은 위치). 수정하거나 삭제하지 않는다. 자산 이력 `SITE_WORK` · 변경 이력 `SITE_WORK` 와 같은 트랜잭션(03-flows 45). 사람 컬럼 둘은 `person` 을 Restrict 로 참조한다 — 반출 승인자(`asset.carryOutApproverId`)와 같다. 분기 검토(03-flows 26)는 `workedOn` 으로 집계한다 — 색인 (`workedOn`).

### incident_drill — 사고 대응 모의훈련 · ISMS-P 2.11.4 (2026-12-25, 03-decisions 13-343 · 리뷰 R-289)

| 컬럼 | 비고 |
|---|---|
| id | uuid |
| kind | 사고 종류 — `asset.incidentKind` 와 같은 다섯(03-flows 8) |
| assetId? | 선택해 둔 자산(`asset.id`). 비워도 된다. 자산을 삭제하면 비운다(SetNull) — 훈련 기록은 남는다 |
| reportNote | 신고 사유 200자 |
| reportedBy | 신고한 로그인 계정(`user.id`) |
| reportedAt | 신고 시각 |
| result? | `CONFIRMED`(확정 · 조치 완료) · `DISMISSED`(종결) — 비면 판정 대기 |
| judgeNote? | 판정 사유 200자 |
| judgedBy? | 판정한 로그인 계정 |
| judgedAt? | 판정 시각 — 걸린 시간 = 판정 시각 − 신고 시각 |
| checksDone? | 판정 때 체크한 확인 항목 수 |
| checksTotal? | 판정 때 그 종류의 확인 항목 수(뒤에 항목이 변경되어도 그때 값이 남는다) |
| switchedAt? | 판정 전에 "실제 사고로 변경" 한 시각(03-flows 8 "훈련 ↔ 실제 변경의 처리", 13-368 ⑤). 차면 판정 대기 테이블 · 연 1회 점검 표에서 제외된다. 행은 삭제하지 않는다 |
| version | 판정 · 변경 때 함께 보내 그 사이 변경된 행을 판정하지 않게 한다 |

loss 의 테이블이다. 자산 컬럼 · 자산 이력은 변경하지 않는다 — 실제 사고 집계(올해 건수 · 판정 대기 원)는 자산을 집계하므로 훈련이 자동으로 제외된다. 신고 · 판정은 같은 트랜잭션에서 change_log `INCIDENT_DRILL_REPORT` · `INCIDENT_DRILL_JUDGE`, 훈련 ↔ 실제 변경은 `INCIDENT_DRILL_TO_REAL` · `INCIDENT_DRILL_FROM_REAL`(대상 `incident_drill`). 삭제하지 않는다 — 연 1회 점검(03-flows 26)이 지난 행을 집계한다. 색인 (`reportedAt`).

### violation_case — 보안 위반 조치 · ISMS-P 2.2.6 (2026-12-25, 03-decisions 13-325 · 리뷰 R-277)

| 컬럼 | 비고 |
|---|---|
| id | uuid |
| kind | `ENDPOINT`(PC 보안 미준수) · `CARRY_OVERDUE`(반입 예정일 지남) · `LOAN_OVERDUE`(매체 반납 지남) · `PLEDGE_TRAINING`(서약 · 교육 미이수) — 03-flows 46 "위반 종류" |
| assetId? | 위반한 자산(`asset.id`) — 앞 세 종류 |
| personId? | 위반한 임직원(`person.id`) — `PLEDGE_TRAINING`. **`assetId` 와 `personId` 중 정확히 하나**(DB 검사 제약) |
| openKey? | 열린 행의 키 `종류:대상 id` — 고유. 닫으면 비운다(한 대상 · 한 종류에 열린 행은 하나) |
| detectedOn | 탐지일(한국 날짜, 03-flows 46 "탐지일") |
| resolvedAt? | 위반이 해소된 것을 수집 작업이 본 시각. 비면 열린 행 |
| action? | `NOTICE`(안내) · `EXPLAINED`(소명 받음) · `HR_NOTIFIED`(인사 통보) · `NOT_APPLICABLE`(해당 없음) — 마지막 조치 |
| actionOn? | 조치일(한국 날짜) — 탐지일과 같거나 뒤, 미래는 받지 않음 |
| memo? | 메모 200자 — `NOT_APPLICABLE` 이면 필수(service 가 확인) |
| actedBy? | 조치를 기록한 로그인 계정(`user.id`) |
| actedAt? | 조치를 기록한 시각 |
| createdAt | 행을 만든 시각 |

loss 의 테이블이다. 작업 `violation-sync`(05-operations)가 만들고 닫으며, 사람은 조치 컬럼 넷만 변경한다(change_log `VIOLATION_ACTION`, 같은 트랜잭션). 삭제하지 않는다 — 반기 검토(03-flows 26)가 지난 행을 집계한다. 대상 컬럼 둘은 `asset` · `person` 을 Cascade 로 참조한다(대상을 삭제하는 것은 보관 기간 정리뿐이다). 색인 (`detectedOn`), (`resolvedAt`).

### network_map_version — 네트워크 구성도 버전 · ISMS-P 2.6.1 (2026-12-17, 03-decisions 13-253 · 리뷰 R-191)

| 컬럼 | 비고 |
|---|---|
| id | uuid |
| version | 1 부터 하나씩 늘어나는 정수. **유일** — 가장 큰 값이 현재 버전 |
| fileKey | `FileStore` 의 키(PNG · PDF · draw.io 원본) — 지금은 `stored_file`, 나중에 S3. 첨부(`attachment.fileKey`)와 같은 형식(2026-12-17 리뷰 R-191 — `FileStore` 인터페이스가 키만 알아 `stored_file.id` 대신 키를 기재한다) |
| filename | 올린 파일 이름(경로를 제외한 것, 200자). 확장자로 형식을 구분하고 화면 · 다운로드 이름에 쓴다 |
| size | 바이트 수 |
| note | 변경된 점 한 행. 200자까지, 비울 수 없다 |
| drawing? | jsonb. 화면에서 그린 버전의 그림 값 — `nodes`(장비: 종류 · 좌표 · 이름 · 보조 · `assetId`) · `zones`(구역) · `links`(연결). 업로드한 버전은 null. `assetId` 는 외래 키가 아니다 — 자산이 파기되어도 지난 버전의 그림은 유지한다(2026-12-29, 03-decisions 13-388 · 리뷰 R-325, 03-flows 48) |
| uploadedBy | 올린 로그인 계정(`user.id`). 외래 키 없음 — `log_review.reviewedBy` 와 같은 이유 |
| uploadedAt | 저장 시각 |

`asset-map` 모듈의 테이블이다. 수정하거나 삭제하지 않는다(버전 이력이 증적). 저장은 `change_log` `NETWORK_MAP_UPLOAD` 와 같은 트랜잭션(03-flows 27).

### install_location — 설치 위치 목록 (2026-12-24, 03-decisions 13-316 · 리뷰 R-268 — ISMS-P 2.4.3)

lifecycle 의 테이블. 속성 `install_location` 의 값(위치 이름)을 선택하는 목록(03-flows 26 "설치 위치 목록").

| 컬럼 | 내용 |
|---|---|
| id | uuid |
| name | 60자, 비울 수 없음, 겹칠 수 없음. 자산 `attrs.install_location` 에 이 글이 그대로 저장된다 — 이름을 변경하면 같은 트랜잭션에서 그 자산들의 값도 변경한다 |
| protectedZone? | boolean. 보호구역(2.4.1)인가. 비어 있으면 "확인 필요"(마이그레이션이 기존 값에서 만든 위치) |
| version | 낙관적 잠금 |
| createdAt | |

자산이 그 이름을 쓰면 삭제할 수 없다.

### work_location — 근무지 목록 (2026-12-17, 03-decisions 13-257 · 리뷰 R-195)

| 컬럼 | 비고 |
|---|---|
| id | uuid |
| name | 화면 이름(예 "사무실" · "재택 · 서울"). 40자까지, **유일** |
| country | ISO 3166-1 alpha-2(예 `KR`) |
| city? | 도시 이름. 도시 판정을 켰을 때만 쓴다 |
| archivedAt? | 숨김. 쓰는 사람이 있으면 삭제하지 않고 숨긴다 |

`directory` 모듈의 테이블이다(`person.workLocationId` 가 가리킴). 최고 관리자 설정 "접속 위치" 에서 관리하고 `change_log` `SETTING_UPDATE` 에 남긴다.

### endpoint_status — PC 보안 상태 · ISMS-P 2.10.6 (2026-12-20, 03-decisions 13-278 · 리뷰 R-231)

| 컬럼 | 비고 |
|---|---|
| assetId | `asset.id`, **PK** — 자산당 최신 값 한 행. 자산이 삭제되면 함께 삭제한다(자산은 삭제하지 않으므로 사실상 남는다) |
| provider | 받은 곳 `INTUNE` · `JAMF` |
| osName? · osVersion? | 관리 프로그램이 준 그대로(예 `Windows` · `10.0.26100.2605`, `macOS` · `15.2`). 원장 OS 컬럼은 이 값을 변경해 기재한다(03-flows 7) |
| encrypted? | 디스크 암호화. 모르면 비움 |
| compliant? | 관리 프로그램의 준수 판정. Jamf Pro 처럼 판정이 없으면 비움 |
| lastSeenAt? | 기기가 관리 프로그램에 마지막으로 보고한 시각. 90일 지나면 화면이 "확인 90일 지남" |
| collectedAt | K-ITAM 이 이 값을 받은 시각 |
| upgradeEligibility? | 상위 버전 업그레이드 가능 여부(2026-12-26, 13-366 ① · 리뷰 R-302). Intune 의 `upgradeEligibility` 그대로 `capable` · `notCapable` · `unknown` · `upgraded`. 받지 못했거나 그 기기 값이 없으면(Jamf Pro · 엔드포인트 분석 미수집) 비움 |
| upgradeFailed | 업그레이드 불가 항목 — Intune 의 `…CheckFailed` 가운데 참인 것의 이름(`ramCheckFailed` 등) 목록. 없으면 빈 목록 |
| upgradeAt? | 업그레이드 가능 여부를 받은 시각 — 화면 출처 title "PC 관리 프로그램 · yyyy/mm/dd" 의 날짜 |

일련번호(`asset.serial`)로 대조한다. 업그레이드 세 컬럼은 같은 수집이 `metricDevices`(엔드포인트 분석 — 13-366 ①)에서 받아 덮어쓴다. 그 요청만 실패한 날은 세 컬럼을 그대로 둔다(판정 그대로). 매일 수집이 덮어쓴다 — 지난 값은 보관하지 않고, OS · 암호화가 변경되면 자산 이력(`asset_event` `ENDPOINT_SYNC`, `source = system`)에 이전 → 새를 남긴다. `core` 의 테이블이다 — 자산과 같은 위치.

### domain_check — 도메인 · 인증서 자동 확인 상태 (2026-12-20, 03-decisions 13-283 · 리뷰 R-237)

| 컬럼 | 비고 |
|---|---|
| assetId | `asset.id`, **PK** — 자산당 한 행. 행이 없으면 켜짐으로 본다(매일 확인이 처음 실행될 때 만든다) |
| auto | 자동 확인 켜짐(기본 `true`). 등록 · 수정 양식의 체크 컬럼 |
| rdap? | 최상위 도메인의 RDAP 서버가 있는가. 없음(`false`)이면 도메인 만료일은 직접 입력. 모르면 비움 |
| checkedAt? | 마지막으로 확인을 시도한 시각 — 상세 머리 행 "자동 확인 · yyyy/mm/dd" |
| okAt? | 마지막으로 모두 읽은 시각 |
| failSince? | 연속된 실패의 첫날 시각 — 하루라도 모두 성공하면 비움. 사흘 이상이면 "확인 실패 · n일" |
| failReason? | 마지막 실패 사유 코드 `NAME` · `PRIVATE` · `DNS` · `TLS` · `RDAP` · `PARSE` — 주소 · 응답은 기재하지 않는다 |

날짜 값은 이 테이블이 아니라 자산 속성(`ssl_expires` · `domain_expires`)에 있다 — 곧 만료 · 상세 · CSV 가 같은 값을 본다. 변경되면 자산 이력 `DOMAIN_CHECK`. `core` 의 테이블이다 — 자산과 같은 위치. 자산당 한 줄이라 삭제하지 않는다.

### endpoint_collect_run — PC 보안 상태 수집 실행 (2026-12-20, 03-decisions 13-278 · 리뷰 R-231)

| 컬럼 | 비고 |
|---|---|
| id | uuid |
| provider | `INTUNE` · `JAMF` |
| startedAt | 실행 시각 |
| ok | 성공 여부 |
| devices · matched · changed · noncompliant · unmatched | 받은 기기 수 · 원장과 일치한 수 · OS 나 암호화가 변경된 수 · 미준수 수 · 원장에 없는 기기 수. 원장에 없는 기기는 **건수만** 남긴다(일련번호 · 이름을 기재하지 않는다) |
| failReason? | 실패 이유 코드 `CONFIG` · `AUTH` · `HTTP` · `NETWORK` · `PARSE` — 응답 본문 · 주소 · 자격은 기재하지 않는다(절대 규칙 9) |

`core` 의 테이블이다. 외부 연동 줄의 "마지막 수집 시각 · 수집 실패 · n일" 이 읽는다. 1년 뒤 삭제한다(하루 한 행).
