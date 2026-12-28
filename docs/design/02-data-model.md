# 02 데이터 모델

테이블 **102개**(2026-12-26 13-359 의 `unlisted_app` · `unlisted_app_run` 을 리뷰 R-301 에서 만든다. 2026-12-25 13-357 ⑦ 의 `people_sync_hidden` 을 리뷰 411 에서 만들었다 — 그때 이 숫자를 수정하지 않아 함께 바로잡는다. 2026-12-25 13-357 의 `people_sync_seen` · `people_sync_excluded` · `people_sync_check` · `people_sync_run` 을 리뷰 R-300 에서 만든다 — `person` 에 컬럼 `syncCreatedAt`(자동 등록 시각)을 더한다. 2026-12-25 13-343 의 `incident_drill` 을 리뷰 R-289 에서 만든다 — 이때 `prisma/schema` 의 모델 수(Better Auth 의 `session` · `account` · `verification` · `passkey` 를 제외한 수)로 다시 집계했다. 앞 버전의 90 은 그 뒤 만든 표(`violation_case` 등)를 누락했다. 2026-12-24 13-313 의 `cloud_link_dismiss` 를 리뷰 R-265 에서 만든다. 같은 날 13-350 의 `cloud_map` 을 리뷰 R-294 에서 만든다. 같은 날 13-319 의 `cloud_exposure` · `public_candidate` 를 리뷰 R-271 에서 만들었다 — 그때 이 숫자를 수정하지 않아 함께 바로잡는다. 2026-12-23 13-349 의 `seat_sync_connection` · `seat_sync_run` · `seat_sync_sku` · `seat_sync_email_link` · `seat_sync_unmatched` 를 리뷰 R-293 에서 만든다. 같은 날 13-348 의 `device_key` · `device_code` 를 리뷰 R-292 에서 만든다 — Better Auth 패스키 플러그인의 `passkey` 는 `session` · `account` 처럼 따로 집계한다. 이때 `prisma/schema` 의 모델 수로 다시 집계했다 — 앞 버전의 73 은 몇 버전의 테이블을 누락했다. 2026-12-23 13-290 의 `training_sync_run` · `training_sync_unknown` 을 리뷰 R-244 에서 만든다. 같은 날 13-346 의 `periodic_check_target` 을 리뷰 R-278 에서 만든다. 같은 날 13-342 의 `cloud_bill` · `cloud_account` · `cloud_credential` 을 리뷰 R-288 에서 만든다. 같은 날 13-289 의 `pi_access_log` 를 리뷰 R-243 에서 만든다. 2026-12-22 13-315 의 `release_check` 를 리뷰 R-267 에서 만든다. 같은 날 13-312 의 `os_update_record` 를 리뷰 R-264 에서 만든다. 같은 날 13-304 의 `deploy_record` 를 리뷰 R-258 에서 만든다. 2026-12-20 13-283 의 `domain_check` 를 리뷰 R-237 에서 만든다. 같은 날 13-280 의 `cloud_resource` · `cloud_missing` · `cloud_sync_run` 을 리뷰 R-233 에서 만든다. 같은 날 13-278 의 `endpoint_status` · `endpoint_collect_run` 을 리뷰 R-231 에서 만든다. 2026-12-17 13-257 의 `work_location` · `access_location` 을 리뷰 R-195 에서 만든다. 같은 날 13-253 의 `network_map_version` 을 리뷰 R-191 에서 만든다. 같은 날 13-249 의 `periodic_check` 는 리뷰 R-188. 그 앞 2026-12-16 13-241 의 `log_review` 는 리뷰 R-177). Better Auth 가 만드는 `session` `account` `verification` 은 따로 집계하고, `user` 는 우리가 필드를 더하므로 51개 안에 포함한다. 단계 8 까지 다 만든 37개에 묶음 E 의 알림함 둘과 묶음 F 의 `login_lock`(2026-11-19), 단계 U 의 아홉(2026-11-23 · 24), 리뷰 R-46 의 `feedback` · 리뷰 R-38 의 `plan_seat_month`(2026-12-01) · 13-189 의 `cpi_rate`(2026-12-04)를 더한 숫자이며, 단계별 내역은 이 문서 끝의 표에 있다.

> **테이블 제목 끝의 "ISMS-P 2.x.x" 는 그 테이블이 증적이 되는 인증기준 번호다**(2026-11-25 운영자, 03-decisions 2-1 — 2023 개정 기준). 번호가 없는 테이블은 업무상 필요하거나 인증과 무관하다. 테이블을 새로 만들면 2-1 표에 행을 더하고 여기 제목에 번호를 기재한다.

> **이름 충돌 주의.** Better Auth 가 `account` 테이블을 만든다. 소프트웨어 계정 테이블은 `software_account` 로 둔다. 모듈 이름은 `account` 로 쓰되 테이블만 다르게 한다.

## 설계 원칙 네 가지

| 원칙 | 내용 |
|---|---|
| 불변 내부 ID | 모든 참조는 `id`(uuid)로 한다. 자산번호·시리얼은 변경될 수 있어 키로 쓰지 않는다 |
| 상태 축 분리 | 운영·사고·점검을 각각 다른 컬럼에 둔다. "사용 중이면서 실사 미확인"이 동시에 성립한다 |
| 계약 분리 | 계약은 자산 외부에 있다. 계약 하나가 자산 여러 대를 덮는다 |
| 비용 이중 기록 | 실제 지출(`payment`)과 관리용 월간 비용(`cost_accrual`)은 다른 숫자다 |

---

## 기반 (11) — 처음부터 만든다

### asset — 자산 · ISMS-P 2.1.3

| 컬럼 | 타입 | 비고 |
|---|---|---|
| id | uuid | PK. 모든 참조는 이것으로 |
| assetNo | string | 유일. 등록 때 양식대로 발급(양식은 설정에서 변경할 수 있다). **수정 가능** — 분류를 변경할 때 새 번호를 받거나 자산 담당자 이상이 직접 수정한다. 변경되기 전·후는 `asset_event`(`ASSET_NO_CHANGE`)에 남는다(2026-11-18, 03-decisions 6-1 · 03-flows "자산번호를 바꿀 때"). **`예시-` 로 시작하는 번호는 저장하지 않는다** — CSV 가져오기가 그 행을 예시 행으로 건너뛰므로, 진짜 자산이 그 번호를 가지면 조용히 빠진다(2026-11-25, 05-questions U9-2 (가), 03-flows 14 "예시 파일"). 양식은 자리 밖에 영문 · 숫자만 받아 발급 번호가 `예시-` 로 시작할 수 없다. **영구결번**(2026-11-27, 03-decisions 13-10) — 폐기한 자산의 번호는 다시 쓰지 않는다. 자산 행은 삭제하지 않고(`DISPOSED` 로 남는다) 유일 제약이 폐기 자산까지 걸리며, 일련번호(`assetNoSeq`)는 되돌리지 않는다. 직접 수정 · CSV 가져오기도 같다 |
| serial | string? | **부분 유니크** — 값이 있는 행에서만 유일 |
| name | string | |
| classId | uuid? | classification |
| installLocationLegacy | string(200)? | 설치 위치 목록을 만들 때 위치로 묶이지 않은 이전 자유 글(그 글을 쓴 자산이 한 대뿐 — 03-decisions 13-316 ③ 보완, 리뷰 R-268). 마이그레이션만 채운다. 설치 위치 값이 비어 있을 때 자산 상세 설치 위치 컬럼 `title` 로 보인다 |
| attrs | jsonb | 분류별 속성. GIN 인덱스 |
| opStatus | enum | IN_USE / WIPE_REQUIRED / IN_STOCK / REPAIR / DISPOSED |
| incidentStatus | enum | NONE / SUSPECT_LOST / INVESTIGATING / LOST |
| incidentKind | enum? | **사고 종류**(2026-12-20, 03-decisions 13-286 — 리뷰 R-240). LOSS / MALWARE / LEAK / CARRY / OTHER. 신고 때 채우고(실사 승격은 LOSS), 사고 상태가 NONE 으로 돌아가면 비운다. 이력의 전 · 후에 함께 남아 "올해 종류별 건수" 를 집계한다. 마이그레이션은 사고 상태가 NONE 이 아닌 자산을 LOSS 로 채운다. 컬럼이 없던 때의 이력은 분실로 읽는다 |
| auditUnchecked | boolean | 실사 미확인 |
| warrantyUntil | date? | **무상 수리(보증) 만료** — 제조사 무상 A/S 가 끝나는 날(화면 이름, 2026-12-01 13-97). 상태가 아님. 지나도 사용 중 |
| eolUntil | date? | **내용연수 만료** — 회계상 쓰는 기간이 끝나는 날(13-97). 상태가 아님. 이름의 `eol` 은 보안 지원 종료(`eol` 모듈)와 다르다 — 코드 이름은 변경하지 않는다 |
| holderId | uuid? | person |
| sharedOrgId | uuid? | organization. **공용 자산의 사용 조직**(2026-12-24, 03-decisions 13-321 · 리뷰 R-273). 회의실 PC · 복합기처럼 여럿이 쓰는 기기를 사람 대신 "공용" 에 배정하면 `holderId` 를 비우고 이 컬럼에 사용 조직을 기재한다. **`holderId` 와 함께 찰 수 없다**(DB 검사 제약). 회수 접수 때는 그대로 두고 초기화 완료 · 폐기 때 비운다(03-flows 6 "공용 배정"). 공용 자산이 있는 조직은 삭제하지 못한다(`RESTRICT`, 조직 삭제가 "공용 자산이 n대 있어 지울 수 없습니다." 로 차단함 — 리뷰 385) |
| loanApproverId? · loanReason? · loanDueAt? | **지금 대여**(2026-12-17, 03-decisions 13-255 — 리뷰 R-193). 보조저장매체 표시 분류의 자산을 배정할 때 채우고(승인자 = `person.id`, 사유 200자, 반납 예정일 date) 회수할 때 비운다. 연장은 `loanDueAt` 만 변경하고 `asset_event` `LOAN_EXTEND` 에 남긴다. 연장 횟수는 지금 배정 뒤의 `LOAN_EXTEND` 수로 집계한다 |
| carryOutAt? · carryOutReason? · carryOutMemo? · carryOutApproverId? · carryInDueAt? | **지금 반출**(2026-12-17, 03-decisions 13-256 — 리뷰 R-194). 반출 기록 때 채우고(사유 `REPAIR` · `INSTALL` · `TRIP` · `OTHER`, `OTHER` 면 메모 필수 200자, 승인자 = `person.id`) 반입 기록 때 비운다. 연장은 `carryInDueAt` 만 변경하고 `CARRY_EXTEND` 에 남긴다. 운영 상태와 무관 |
| purchasePrice | bigint? | **개별 구매가**(원, 2026-11-24, 03-decisions 7-3). 이 자산을 가리키는 일회성 구매 계약이 **없을 때만** 쓴다. 계약을 연동하면 값은 그대로 두되 쓰지 않는다 — 연동을 풀면 다시 쓰인다. 쓰고 수정하는 것은 `cost` 의 "구매 정보" 조각이며 `cost` 수정 권한이 있어야 한다(07-permissions). 변경하면 `asset_event`(`FIELD_CHANGE` — 03-flows 의 이력 종류 목록, 전 · 후에 자산 전체)에 남는다. 쓰기는 core 인터페이스 `core/app/asset/purchase.ts` 다(단계 U-7) |
| purchasedAt | date? | 개별 취득일(화면 · CSV 이름 "취득일", 2026-11-25). 위와 같다 |
| noReplace | boolean | **교체 안 함**(2026-12-04, 03-decisions 13-187). 켜면 내용연수가 끝나도 다시 사지 않을 자산 — 재무 "교체 예상가" 에서만 제외한다. 감가상각 · 잔존가는 그대로 집계한다. 기본 `false`. 변경하면 `asset_event`(수정) |
| managerId | uuid? | person. **관리 책임자**(2026-11-23, 03-decisions U-9). 맡은 사람은 이 자산을 수정·할당·회수할 수 있다(07-permissions). 변경하면 `asset_event`(`MANAGER_CHANGE`)에 남는다. 맡은 사람이 퇴사해도 **비우지 않는다** — 자산 목록의 "관리 책임자 재지정 필요" 필터에 올라온다(03-flows 10 "퇴사와 계정 회수" 와 같은 방식) |
| managerPendingId | uuid? | person. **이관을 기다리는 관리 책임자**(2026-11-24, 03-decisions 8-3). 최고 관리자가 지정하면 여기에 들어가고, 받는 사람이 "이관 확인" 을 클릭하면 `managerId` 로 옮기고 비운다. 그 전까지는 지금 관리 책임자가 그대로 맡는다(03-flows 21 "관리 책임자 지정과 이관 확인") |
| ciaC / ciaI / ciaA | int | 1~3 |
| ciaSource | enum | INHERITED / MANUAL. 직무 등급 변경 시 갱신 대상 판별. **배정은 MANUAL 도 덮는다** (03-flows 6) |
| inheritedFrom | uuid? | 등급을 물려준 `job_role`. 재고가 되면 비움 |
| version | int | 낙관적 잠금. 저장할 때마다 1 올라감 |
| model | string? | 제조사 모델명. `hw_support` 조인 키 |
| osProduct | string? | macos / windows / ubuntu. `os_eol` 조인 키 |
| osRelease | string? | 26 / 11-25h2 |
| osEdition | string? | home / pro / enterprise |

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
| seq | bigint | 늘어나기만 하는 번호. **같은 시각 안의 순서**다. 단계 8 에서 더했다 — 말일 시점을 되살릴 때 한 트랜잭션에 남은 전이·컬럼 변경 중 마지막을 선택해야 하는데 `occurredAt` 이 같고 `after.version` 은 이벤트마다 저장 전·후 값이 섞여 있다(03-flows 15) |
| source | string | ui / csv / api / system |
| batchId | uuid? | CSV 가져오기 묶음(`import_batch.id`). 가져오기가 남긴 `REGISTER`·`IMPORT_UPDATE`·전이 이벤트와 그 묶음을 되돌린 `REVERT` 에만 있다. 단계 7 에서 더했다 — 03-flows 14 가 "batchId 로 묶어 한 번에 되돌린다" 고 기재했는데 컬럼이 없었다. **외래키를 걸지 않는다** — 묶음은 3개월 뒤 삭제하고 이력은 3년 남는다 |
| note | string? | 사람이 적은 사유. 분실 신고·판정에 쓴다(03-flows 8). 단계 7 에서 더했다 — before/after 는 자산의 모양이라 사유를 담을 자리가 없었다 |

append-only. 수정·삭제하지 않는다. **DB 권한으로 차단한다(13-268)** — 앱 역할은 이 테이블에 INSERT · SELECT 만 있고, 보관 기간 정리는 소유 역할의 정리 함수 `ledger_purge_log`(허용 목록 셋 · 기준일보다 이른 행만)로만 삭제한다 — 그 함수도 보관 기간 안의 행은 삭제하지 않는다(05-operations "DB 접속 역할"). 보관 3년.

### person — 임직원

| 컬럼 | 타입 | 비고 |
|---|---|---|
| id | uuid | PK |
| email | string | 유일 |
| name | string | |
| orgId | uuid? | org |
| jobRoleId | uuid? | job_role. 페이즈 0 에서 관계 추가 |
| title | string? | **직책**(2026-12-01, 03-decisions 13-99 · 리뷰 R-54) — 회사 안의 직위 · 맡은 자리, 자유 입력, 비워도 됨, **40자까지**(앞뒤 공백을 제외하고 비면 null). 이름 옆 보조 글 "조직 · 직책" 으로 같은 이름의 사람을 구분한다. **직무(`jobRoleId`)와 다르다** — 직무는 보안 등급과 연결되고 공개 범위로 가려지지만 직책은 공개 범위를 두지 않는다. 애플리케이션 로그에 남기지 않는다. 파기 때 비운다(13-136) |
| workLocationId | uuid? | **근무지**(2026-12-17, 03-decisions 13-257 — 리뷰 R-195). `work_location`. 접속 위치 판정의 기준. 접속 위치 기록이 꺼져 있으면 화면에 그리지 않는다. 변경하면 `change_log` 에 전후. 파기 때 비운다 |
| employment | enum | **고용 형태**(2026-12-23, 03-decisions 13-300 · 리뷰 R-254). `EMPLOYEE`(임직원, 기본) / `EXTERNAL`(외부 인력 — 협력사 · 파견 · 용역). 변경하면 `change_log` 에 전후. 외부 인력의 종료 예정일이 30일 안이거나 지나면 대시보드 "곧 만료" · 오늘 할 일에 오른다(03-flows 39) |
| vendor | string? | **소속 업체**(13-300). 외부 인력일 때만 둔다 — `EMPLOYEE` 로 변경하면 같은 저장에서 비운다. 60자까지(앞뒤 공백을 제외하고 비면 null). 공개 범위를 두지 않는다(직책과 같음). 파기 때 비운다 |
| endsOn | date? | **종료 예정일**(13-300). 외부 인력일 때만 둔다 — `EMPLOYEE` 로 변경하면 비운다. 비워도 된다(그때는 곧 만료 · 오늘 할 일에 오르지 않는다). 퇴사 처리와 별개 — 날짜가 지나도 상태를 변경하지 않고 알리기만 한다 |
| jobAssignedAt | timestamptz? | `jobRoleId` 를 정하거나 변경한 시각(2026-11-24, 03-decisions 7-9). `directory` 가 등록 · 수정과 같은 트랜잭션에서 기재한다. 마이그레이션은 직무가 있는 사람에게 `createdAt` 을 넣는다. 직무 기본 라이선스 요청(03-flows 21)이 읽는다 |
| syncCreatedAt | timestamptz? | **임직원 자동 반영으로 등록한 시각**(2026-12-25, 03-flows 14-3 · 03-decisions 13-357 · 리뷰 R-300). 사람이 넣었으면 비어 있다. 상세 머리 회색 "자동" 태그 · 목록 행 title · 확인 필요 "조직 없음" 이 읽는다 |
| status | enum | ACTIVE / ON_LEAVE / LEFT |
| retainUntil | date? | 파기 예정일 |
| version | int | 낙관적 잠금 |
| createdAt / updatedAt | | |

### org — 조직

id, parentId(자기참조), name, sortOrder, headId, version, createdAt, updatedAt. 상·하위 구조이며 조직 수와 이름 모두 편집 가능. **같은 상위(최상위끼리 포함) 아래 같은 이름을 둘 수 없다**(2026-12-04 운영자, 03-decisions 13-178) — 앞뒤 공백을 제외한 이름으로, 대소문자는 구분한다. 이미 겹쳐 있는 행이 있을 수 있어 DB 유일 인덱스가 아니라 service 가 만들기 · 이름 변경 · 상위 옮기기에서 같은 트랜잭션 안에 확인한다. 상위가 다르면 같은 이름을 허용한다.

| 컬럼 | 타입 | 비고 |
|---|---|---|
| headId | uuid? | **조직장**(2026-11-29, 03-decisions 13-43). `person.id`. 비울 수 있다(화면은 "—"). 조직 "수정" 에서 **그 조직에 바로 속한 재직자** 가운데 선택하고, 이력은 `ORG_UPDATE` 다(전 · 후 값에 함께 남는다). 조직장이 **퇴사하거나 다른 조직으로 옮기면 같은 트랜잭션에서 비운다**(03-flows 6 "임직원의 조직이 바뀔 때" · 18). 휴직은 비우지 않는다. 보이기만 한다 — 권한 · 알림을 변경하지 않는다. 외래키는 `ON DELETE SET NULL` — 사람 행은 삭제하지 않지만(파기도 가리기만 한다) 끊어진 참조가 남지 않게 둔다 |

조직의 숫자(인원 · 보유 자산)는 컬럼으로 두지 않고 읽을 때 집계한다(03-flows 6 "조직과 분류의 숫자").

### user — 시스템 계정 (Better Auth 생성)

Better Auth 가 만들고 `additionalFields` 로 아래를 더한다.

| 추가 컬럼 | 비고 |
|---|---|
| role | USER / SUPERADMIN. **`ADMIN` 은 2026-11-23 에 없앴다** — 그 계정들은 마이그레이션이 기본 권한 그룹 "자산 담당자" 에 넣는다(07-permissions "사용자 종류") |
| mustChangePassword | 최초 로그인 시 강제 변경 |
| personId | person 연결. 없을 수 있음 |

`person` 과 `user` 는 다르다. 모든 임직원이 사용자는 아니고, 퇴사자의 로그인 이력은 남아야 한다.

### login_log — 로그인 이력 · ISMS-P 2.9.4 · 2.9.5

id, userId?, attemptedId?, ip, userAgent?, **sessionHash?**, result(SUCCESS/FAIL/BLOCKED/ENDED), failReason?, **deviceId?**, **newDevice**, **deviceKeyId?**, at

토큰 원문을 남기지 않는다. 해상도·언어·지문도 수집하지 않는다. 수정·삭제하지 않는다. **DB 권한으로 차단한다(13-268)** — 앱 역할은 이 테이블에 INSERT · SELECT 만 있고, 보관 기간 정리는 소유 역할의 정리 함수 `ledger_purge_log`(허용 목록 셋 · 기준일보다 이른 행만)로만 삭제한다 — 그 함수도 보관 기간 안의 행은 삭제하지 않는다(05-operations "DB 접속 역할"). 보관 1년.

`deviceId`·`newDevice` 는 단계 6 에서 더했다. 성공한 로그인이 어느 기기(`device_cookie`)에서 왔는지, 그 로그인으로 처음 등록된 기기인지를 기재한다. 실패·거부는 기기를 등록하지 않으므로 비어 있다. `failReason` 은 Better Auth 의 오류 코드(`INVALID_EMAIL_OR_PASSWORD` 등)나 거부 사유(`IP_BLOCKED` · `IP_NOT_ALLOWED`)다.

**2026-12-23(13-348 · 리뷰 R-292)** — 결과에 **`ENDED`**(앱이 세션을 끝냄)를 더하고 **`deviceKeyId?`** 를 더했다. `ENDED` 행의 `sessionHash` 는 끝난 세션이고 `failReason` 은 끝낸 이유다 — `SIGNED_IN_ELSEWHERE`(같은 사람이 다른 곳 · 같은 등록 기기에서 새로 로그인) · `DEVICE_REVOKED`(등록 기기 해제) · `ACCOUNT_LOCKED`(사용 중지 · 퇴사). 이 테이블은 수정하지 않으므로(INSERT 만) 끝낸 사실은 새 행으로 남는다 — 심사 때 "강제 종료 기록" 이 이 행이다. 끝난 쪽 브라우저가 다시 오면 `proxy.ts` 가 쿠키의 세션 해시로 이 행을 찾아 로그인 화면의 안내 줄을 선택한다. `deviceKeyId` 는 멀티 디바이스로 들어온 성공 로그인의 `device_key.id` 다 — 같은 기기의 이전 세션 · 해제한 기기의 세션을 이 컬럼으로 찾는다.

### permission_change — 권한 변경 이력 · ISMS-P 2.5.1 · 2.5.6

id, **kind**, targetUserId?, targetGroupId?, **before**, **after**, **reason**, changedBy?, **source**(USER / SYSTEM), at — 보관 5년. `changedBy` 는 `source = SYSTEM` 일 때만 비운다(마이그레이션 · 스케줄 작업 — 05-questions U3-4).

2026-11-23 에 넓혔다(03-decisions U-7 · U-11). 역할 한 컬럼(`beforeRole`·`afterRole`)으로는 그룹 소속·그룹 구성·개별 권한·정보 공개 범위의 변경을 담을 수 없다. 기존 행은 `kind = ROLE` 로 옮기고 `before`·`after` 에 `{ "role": … }` 를 넣는다.

| `kind` | 변경 내용 | 대상 |
|---|---|---|
| `ROLE` | 최고 관리자 지정·해제 | `targetUserId` |
| `GROUP_MEMBER` | 사람을 권한 그룹에 넣거나 제외 | `targetUserId` · `targetGroupId` |
| `GROUP_GRANT` | 권한 그룹의 이름·설명·항목별 단계 | `targetGroupId` |
| `USER_GRANT` | 개별 추가 권한 | `targetUserId` |
| `VISIBILITY` | 정보 공개 범위 | — |
| `IP_RESTRICT` | IP 제한 대상 지정 · 해제 (2026-11-24, 03-decisions 7-8) | `targetUserId` |
| `SUPERADMIN` | 최고 관리자 지정 · 해제 (2026-11-24, 03-decisions 8-2) | `targetUserId` |
| `MANAGER` | 관리 책임자 지정 요청 · 이관 확인 · 거절 · 취소 (2026-11-24, 03-decisions 8-3). `before` · `after` 에 객체 종류 · id · 사람 id 와 단계(요청 / 확인 / 거절 / 취소)를 기재한다. 확인 · 거절은 받는 사람이 하므로 `changedBy` 가 그 사람이다 | — |

`before`·`after` 는 변경된 부분의 전·후 전체(jsonb)다. **`reason` 은 비울 수 없다**(화면의 "변경 사유 (필수)"). 그룹 구성을 변경하면 행은 하나이고, 그로써 실제 권한이 변경된 사람의 목록을 `after.affected` 에 함께 기재한다 — "그 변경으로 누가 무엇을 얻었나" 를 나중에 다시 계산하지 않아도 되게.

### attachment — 첨부 파일

id, assetId?, contractId?, **fileKey**, filename, size, uploadedBy, at

파일 본체는 `FileStore` 에 둔다 — 지금은 DB(`stored_file`), 나중에 S3. 다운로드는 첨부 행으로 정책(`canReadAttachment`)을 물은 **뒤에** 파일을 읽는다(절대 규칙 7, 03-flows 16). S3 로 옮기면 짧은 만료의 서명 URL 로 변경한다.

단계 8 에서 `s3Key` 를 `fileKey` 로 변경했다 — S3 가 아직 없고 키는 `FileStore` 의 것이다(2026-11-08). 형식(`contentType`)은 두지 않는다. 다운로드는 항상 `application/octet-stream` 이다.

### notification_log — 알림 발송 이력

id, kind, targetId?, channel, **title, body**, **dedupeKey?**, **nextTryAt?**, sentAt?, result, retryCount, **fallback**, **href?**, **resolvedAt?**, createdAt

"만료 30일 전에 통지했음"을 증명하는 기록. 외부 발송 실패도 남긴다.

**본문을 함께 저장한다.** `kind` 와 `targetId` 만 두고 화면에서 다시 조립하면, 알린 **그때의 내용**이 남지 않는다 — 계약이 해지되거나 자산이 폐기된 뒤에는 조립할 거리가 사라진다. 증적은 보낸 문장 그대로여야 한다.

| 컬럼 | 설명 |
|---|---|
| `title` | 한 줄 제목. 알림함 목록에 그대로 나간다 |
| `body` | 본문. 메일로도 이 글이 나간다 |
| `dedupeKey` | 같은 알림을 두 번 만들지 않기 위한 키. `expiry:2026-11-06` 처럼 **작업과 날짜**로 만든다 |
| `nextTryAt` | 다음 발송 시각. 1분 → 5분 → 30분으로 늘린다 |
| `href` | **클릭하면 갈 앱 안 경로**(2026-11-29, 03-decisions 13-29). 알림을 만드는 곳(모듈 · core)이 `notify()` 에 기재한다 — 그 화면을 가진 곳이 주소를 가장 잘 안다. 언어 앞머리 없는 경로(`/software/{id}` · `/incidents` 처럼, 화면이 `/{locale}` 을 붙인다). **`/` 로 시작하고 `//` · `\` · `:` · `@` · 빈칸 · `..` 이 없는 것만**(`core/domain/notify/href.ts` 의 `isAppPath`) — 도메인 · 다른 앱으로 나가는 주소와 이메일 같은 개인정보를 담지 못한다. `notify()` 가 저장할 때, 알림함이 링크로 그릴 때 **두 번** 필터링한다. 저장할 때 걸리면 주소만 버리고 알림은 남긴다(로그에 종류만 — 알림을 잃지 않는 쪽을 선택한다. 그 알림은 아래 `resolvedAt` 의 "예전 알림" 처럼 보이므로, 주소는 코드가 상수 경로와 id 로만 만들고 테스트가 모든 만드는 곳의 주소를 필터링한다). 이동한 화면이 객체 단위 인가를 다시 하므로(절대 규칙 7) 주소가 볼 수 있는 범위를 넓히지 않는다. **이 컬럼이 생기기 전 알림은 비어 있다** — 지금처럼 펼쳐 읽는다 |
| `resolvedAt` | **그 알림의 일이 끝난 시각**(2026-11-29, 03-decisions 13-28). **할 일이 있는 6종만** 채운다 — 그 일을 끝낸 service 가 **같은 트랜잭션에서** core 의 `resolveNotices(kind, targetId)` 로(절대 규칙 6, 03-flows 17 "처리 완료와 누르면 가는 곳"). 알리기만 하는 7종은 비워 두고 **읽으면 처리 완료**로 본다. 알림 한 건에 하나다 — 일은 받는 사람마다가 아니라 한 번 끝난다. `href` 가 비어 있는 할 일 알림(이 컬럼들이 생기기 전 알림)은 끝났는지 모르므로 **읽었으면 처리 완료**로 본다. 화면 표시라 `change_log` 에 남기지 않는다 — 일 자체(판정 · 처리 · 파기)가 이미 그 모듈의 이력에 남는다 |
| `fallback` | 최고 관리자가 **대신 받았는지**(2026-11-24, 05-questions U6-1). `NONE` — 정해진 길로 받았다 · `NO_RECEIVER` — 받을 수 있는 사람이 없었다(받는 계정을 정하지 않았거나 모두 권한이 줄었다, 지정된 사람의 계정이 없다) · `ALL_MUTED` — 받을 수 있는 사람이 1명 이상 남았고 그 전원이 끄고 있었다. 한 알림의 수신자는 모두 같은 이유로 받으므로 알림 한 행에 둔다. 알림함이 `ALL_MUTED` 는 "받는 사람이 모두 꺼서 대신 받음", `NO_RECEIVER` 는 "받을 사람이 없어 대신 받음" 으로 기재한다(03-flows 17) |

`dedupeKey` 에 부분 유니크를 건다(`notification_dedupe`). 스케줄러가 두 번 돌거나 배포 중 두 컨테이너가 겹쳐도 알림이 한 번만 간다 — **잠금이 풀린 틈을 DB 가 차단한다.**

`result` 는 `PENDING` / `SENT` / `FAILED` 셋이다. 네 번 실패하면 `FAILED` 로 두고 더 보내지 않는다. 화면에는 그대로 남아, 메일이 못 갔어도 **로그인하면 보인다**(05-operations).

`channel` 은 `SYSTEM` 과 `SLACK` 둘이다(2026-11-19, 03-flows 17). `SLACK` 은 "메신저 발송" 을 뜻한다 — 값 이름은 메신저 선택 이전 그대로 둔다(13-281 · 리뷰 R-234). 만들 때 그 종류가 `app_setting.notifyChannels.slack` 에 있고 메신저가 사용 안 함이 아니면 `SLACK`, 아니면 `SYSTEM` 이다. `SYSTEM` 은 보낼 곳이 없어 기록으로 끝나고, `SLACK` 은 1분 작업이 종류별로 묶어 Slack 에 **종류·건수·알림함 주소만** 보낸다. `title` · `body` 는 Slack 으로 가지 않는다.

### notification_receiver — 알림 받는 계정 (2026-11-19, 03-decisions E-3 · E-4 · E-6)

kind, userId, assignedBy?, createdAt. **기본 키는 (kind, userId)** — 같은 계정을 한 종류에 두 번 넣지 않는다.

`notify` 관리 권한이 있는 사람이 알림 종류마다 정한 받는 계정이다(2026-11-23 — 화면이 관리자 설정 › 알림 · Slack(지금 "알림 · 메신저")으로 옮겼다). 그 종류를 **볼 권한이 있는** 계정만 넣을 수 있다(03-flows 17 의 테이블). 한 종류에 한 행도 없으면 최고 관리자 전원이 받는다. 변경하면 그 종류의 행을 삭제하고 새로 넣고, 변경 전과 뒤를 `change_log`(`NOTIFICATION_RECEIVER_CHANGE`)에 남긴다.

| 컬럼 | 설명 |
|---|---|
| `kind` | 알림 종류. `LOST_REPORTED` 처럼 `notification_log.kind` 와 같은 값 |
| `userId` | 받는 계정(`user.id`). **외래 키를 걸지 않는다** — `user` 는 Better Auth 가 다시 만드는 표라 손대지 않는다(`change_log.actorId` · `user.personId` 와 같다). 없어진 계정은 받는 사람을 선택할 때 건너뛴다 |
| `assignedBy` | 정한 최고 관리자의 `user.id`. 기록용이라 외래 키를 걸지 않는다 |

### notification_inbox — 알림함 (2026-11-19, 03-decisions E-2 · E-5)

id, notificationId, userId, readAt?, createdAt. **(notificationId, userId) 유일.**

받는 계정마다 한 행이다. 알림 한 건(`notification_log`)이 생길 때 **같은 트랜잭션**에서 그때의 받는 계정마다 한 줄씩 만든다. 받는 계정을 나중에 변경해도 이미 만든 행은 그대로다(E-5).

| 컬럼 | 설명 |
|---|---|
| `notificationId` | 어느 알림인지. 알림이 1년 뒤 삭제되면 함께 삭제한다(`ON DELETE CASCADE`) |
| `userId` | 받은 계정(`user.id`). 위와 같은 이유로 외래 키를 걸지 않는다 |
| `readAt` | 읽은 시각. 비어 있으면 **안 읽음**. 읽음은 그 사람의 표시라 `change_log` 에 남기지 않는다 |

목록은 항상 `userId` 로 좁혀 읽는다 — 다른 사람의 알림함 행은 읽지도 수정하지도 못한다(절대 규칙 7). 색인은 (userId, readAt, createdAt).

### app_setting — 전역 설정

| 컬럼 | 비고 |
|---|---|
| id | 고정 1. upsert 로만 다룬다 |
| companyName | 로그인 화면 제목 아래에 표시(2026-11-24, 05-questions U6-3). 왼쪽 위 이름은 "K-ITAM"(13-132) 고정이다. 1~60자. 변경하는 길과 기록은 아래 `assetNoFormat` 과 같다 |
| logoS3Key? | 아이콘. **단계 U 밖이다** — 올리고 내려주는 길을 만들지 않았다(05-questions U6-3) |
| assetNoFormat | 예: `{분류}-{YYYY}-{seq:4}`. `{YYYY}` 는 **한국 달력 연도**다 (05-operations 시각 규정). 쓸 수 있는 자리는 `{분류}` · `{YYYY}` · `{seq:N}`(N 은 1~9) 뿐이고 **`{seq:N}` 은 정확히 하나**다 — 없으면 두 번째 등록부터 번호가 겹친다. 저장 전에 다음 번호를 미리 보이고, 변경해도 일련번호는 처음부터 집계하지 않고 이어진다(2026-11-24, 05-questions U6-3). `company` 수정 권한으로 변경하고 `change_log`(`SETTING_UPDATE`)에 전후를 같은 트랜잭션으로 남긴다 |
| assetNoSeq | 일련번호 카운터 |
| notifyChannels | jsonb. 채널별로 보낼 알림 종류. 지금은 `{"slack": [...]}` 하나다 — **메신저로도 보낼 종류의 목록이 여기 한 곳에 있다**(5-2, 키 이름 `slack` 은 메신저 선택 이전 그대로 — 리뷰 R-234). 기본값은 5-2 의 기본 5종이고 마이그레이션이 넣는다. 코드는 이 값을 읽고, 목록을 따로 기재하지 않는다. 수정하는 화면은 관리자 설정 › 알림 · 메신저다(2026-11-23, U-22) |
| messenger | `Messenger` enum(`NONE` · `SLACK` · `TEAMS` · `GOOGLE_CHAT`), 기본 `SLACK`. 알림을 보낼 메신저(2026-12-20, 03-decisions 13-281 · 리뷰 R-234). `NONE` 이면 새 알림은 `SYSTEM` 으로만 만든다. 변경하면 웹훅 주소를 함께 삭제한다(03-flows 17) |
| messengerWebhookUrl | text, 빈 값 허용. 열 이름은 `slack_webhook_url` 그대로(이름 변경 마이그레이션은 두 버전으로 나눠야 해 운영 전에는 하지 않는다 — tests/arch/migration). 관리자 설정 › 알림 · 메신저의 "웹훅 주소" 입력란에 넣은 주소(2026-12-02 운영자, 03-decisions 13-147 · 13-281). 선택한 메신저가 만드는 형식만 받는다(03-flows 17). **서버 설정 `MESSENGER_WEBHOOK_URL`(이전 이름 `SLACK_WEBHOOK_URL`)이 있으면 그것이 먼저다.** 화면 · dto · 로그 · 변경 이력에 값을 싣지 않는다(끝 네 자리만 화면에) |
| visibility | jsonb. **정보 공개 범위**(2026-11-23, U-11). `{ "software.holder": { "general": false, "manager": true }, … }`(키 이름 2026-11-24 — 05-questions U4-6). 키가 없으면 그 정보를 가진 모듈이 선언한 기본값을 쓴다. 변경하면 `permission_change`(`VISIBILITY`)에 남는다 |
| jobDefaultRequestsFrom | timestamptz? (2026-11-25, 05-questions U8-2 (나)). 직무 기본 라이선스 자동 요청을 켠 시각. **비면 꺼짐**(기본). `jobAssignedAt` 이 이 시각 이후인 사람만 대상이다(03-flows 21). `account` 가 `software` 수정 권한으로 관리자 설정 › 라이선스에서 켜고 끄며, `change_log`(`SETTING_UPDATE`)에 전후를 같은 트랜잭션으로 남긴다 |
| mediaReviewCycle | `QUARTER` · `HALF` · `YEAR`, 기본 `HALF`(2026-12-17, 03-decisions 13-255). 정기 점검 "보조저장매체 실태 점검" 주기. 최고 관리자 설정에서 변경하고 `change_log` `SETTING_UPDATE` 에 남는다 |
| accessLocationEnabledAt? · accessLocationNoticeFileKey? · accessLocationNoticeFilename? · accessLocationNoticeDate? · accessLocationNoticeMethod? · accessLocationCityCheck | **접속 위치 기록**(2026-12-17, 03-decisions 13-257 — 리뷰 R-195). `accessLocationEnabledAt` 이 비면 꺼짐(기본). 켜려면 공지문(FileStore 키 `accessLocationNoticeFileKey` + 올린 파일 이름 `accessLocationNoticeFilename` — `stored_file` 과 연결하지 않음) · 공지일 · 공지 방법(`NOTICE` · `MAIL` · `SIGNED` · `OTHER`)이 모두 있어야 한다. `accessLocationCityCheck` 기본 false. 최고 관리자가 변경하고 `change_log` `SETTING_UPDATE` 에 전후를 같은 트랜잭션으로 남긴다(03-flows 30) |
| featuresOn | text[], 기본 운영 묶음 다섯(`monthly-export` · `inventory-audit` · `eol` · `network-map` · `feedback`) — 운영 묶음이지만 처음 설치 때 끄는 `seat-sync`(13-349 ⑦ · 리뷰 R-293)는 넣지 않는다(2026-12-23, 03-decisions 13-339 · 13-341 · 리뷰 R-287). **켠 기능 중 끌 수 있는 것**(운영 · 보안과 심사)의 목록 — 기본 묶음은 기재하지 않는다(항상 켬). 기능 이름 · 묶음은 코드 한 곳(`core/domain/features.ts`). 목록에 없는 기능은 꺼짐이다. 관리자 설정 › 기능에서 최고 관리자가 변경하고, 변경 사유와 함께 `change_log` `SETTING_UPDATE` 에 이전 → 이후가 남는다. **업데이트 설치처의 처음 값**(13-341 ⑥)은 마이그레이션이 정한다 — 이 열이 생길 때 끌 수 있는 기능은 모두 운영 묶음이라 기본값(모두 켬)이 "기록이 있는 기능은 켬" 과 같다. 보안과 심사 기능을 더하는 PR 은 자기 마이그레이션에서 그 기능의 기록이 하나라도 있으면 이 목록에 더한다 |
| passwordMinLength | int, 기본 15, 8 ~ 64(DB 검사 제약 `app_setting_password_min_length_check`)(2026-12-22, 03-decisions 13-338 · 리뷰 R-285). 비밀번호를 새로 정하거나 변경할 때의 최소 길이. 관리자 설정 › 접속 보안에서 `access_security` 수정 권한으로 변경하고, 변경 사유와 함께 `change_log` `SETTING_UPDATE` 에 이전 → 이후가 남는다. 기존 비밀번호는 다음 변경 때부터 적용된다. 로그인 길이는 이 값이 아니라 하한 8자다(03-flows 1) |
| multiDevice | bool, 기본 false(2026-12-23, 03-decisions 13-348 · 리뷰 R-292). 켜면 패스키 + 기기 등록 키가 모두 맞아야 로그인된다(03-flows 1 "멀티 디바이스"). 꺼져 있으면 한 사람 한 세션. 관리자 설정 › 접속 보안에서 `access_security` 수정 권한으로 변경하고, 변경 사유와 함께 `change_log` `SETTING_UPDATE` 에 이전 → 이후가 남는다. 켤 때는 켜는 사람의 지금 기기가 등록돼 있어야 한다. 잠겼을 때는 서버 명령 `npm run multi-device:off` 로 끈다(05-operations) |
| internetControlKeyRoles | bool, 기본 false(2026-12-24, 03-decisions 13-322 · 리뷰 R-274). 인터넷 접속 통제 대상 기준 "1등급 직무" — 켜면 1등급 직무의 재직 · 휴직자(13-301 과 같은 범위)가 대상자다(03-flows 26 "인터넷 접속 통제 확인 줄"). 관리자 설정 › 접속 보안에서 `access_security` 수정 권한으로 변경하고, 변경 사유와 함께 `change_log` `SETTING_UPDATE` 에 이전 → 이후가 남는다 |
| internetControlExporters | bool, 기본 false(2026-12-24, 13-322 · 리뷰 R-274). 대상 기준 "마스킹 없는 내보내기 권한자" — 켜면 즉시 내보내기를 가림 없이 만들 수 있는 계정(`export` 수정 또는 최고 관리자, 로그인이 차단된 계정 제외)에 연결된 재직 · 휴직 임직원이 대상자다. 변경하는 권한 · 기록은 위 행과 같다. 두 컬럼이 모두 false 면 대상자가 없다 |
| ciaCriteria | jsonb? (2026-11-24, 03-decisions 7-7). CIA 점수 기준 문구. `{ "c": { "meaning": …, "3": …, "2": …, "1": … }, "i": …, "a": … }`. 비어 있거나 컬럼이 없으면 `directory` 의 기본 문구(`screens.md` 직무 및 보안 등급의 테이블)를 쓴다. `directory` 가 `job_grade` 수정 권한으로 쓰고, `change_log`(`SETTING_UPDATE`)에 전후를 같은 트랜잭션으로 남긴다. 직무의 점수는 변경하지 않는다 |
| updatedAt | |

`ip_setting` 과 별개다. 저것은 접근 통제 전용이고 이것은 일반 설정이다.

### change_log — 자산 밖의 모든 변경 이력 · ISMS-P 2.9.4 · 2.9.5

`asset_event` 는 자산 전용이다. 분류·속성 정의·설정처럼 **자산이 아닌 것의 변경은 여기에 남는다.** 둘을 합치지 않는 이유는 자산 쪽 이력 어휘(`ASSIGN` · `WIPE_DONE` 등)와 섞이고, 보유 이력 조회가 무거워지기 때문이다.

| 컬럼 | 비고 |
|---|---|
| id | PK |
| entity | 어느 테이블인지. `classification` / `attr_def` / `app_setting` … |
| entityId | 어느 행인지. uuid 가 아닌 키도 있어 문자열 |
| type | 이벤트 이름. 목록에 그대로 보여줌 |
| label | 목록에 보여줄 **최소 식별 정보**. 자산번호, 분류 이름(코드) 등 |
| action | CREATE / UPDATE / DELETE |
| before / after | 변경 전후 전체 (jsonb). 목록에서는 보여주지 않음 |
| actorId | 수행자 |
| at | |
| source | ui / csv / api / system / **seed** — `seed` 는 시드(`prisma/seed.ts`)가 남긴 행이다(2026-11-28, 03-decisions 13-26). 수행자가 없고 화면은 "시스템(초기 자료)" 로 보인다. 문자열 컬럼이라 값을 더해도 마이그레이션은 없다 |

append-only. 수정·삭제하지 않는다. **DB 권한으로 차단한다(13-268)** — 앱 역할은 이 테이블에 INSERT · SELECT 만 있고, 보관 기간 정리는 소유 역할의 정리 함수 `ledger_purge_log`(허용 목록 셋 · 기준일보다 이른 행만)로만 삭제한다 — 그 함수도 보관 기간 안의 행은 삭제하지 않는다(05-operations "DB 접속 역할"). 보관 3년 — `asset_event` 와 같다. 정리 함수가 `_PURGE` 행을 남긴다. **3년이 지나면 삭제하되 보관 기간 정리 기록(`type` 이 `_PURGE` 로 끝나는 행)은 남긴다**(2026-11-19, 03-decisions 5-4 (다)) — "언제 무엇을 지웠는가" 를 보이기 위해서다. 삭제하는 작업은 `change-log-cleanup`(05-operations)이다. 퇴사자의 이름 · 이메일이 라벨과 전 · 후 값에 남아도 늦어도 3년 안에 사라진다(5-3 (가)).

**`label` 이 있는 이유.** 목록에서 `before`·`after` 를 펼쳐 읽게 하면 한 건을 확인할 때마다 jsonb 를 눈으로 비교해야 한다. 목록은 "무엇이 언제 바뀌었는지" 까지만 보여주고, 상세와 내보내기에서 전후 값을 준다.

**변경 내용 한 행 · 항목별 전 · 후 표**(2026-11-28, 03-decisions 13-25 — step-U U-12g). 화면에 보일 때 **core 가** `before` · `after` 의 윗단 컬럼을 비교해 만든다 — 기록하는 모듈은 변경되지 않고, 예전 기록도 같은 모양이다. 컬럼 이름(화면의 말)은 06-glossary "변경 이력의 작업명" 의 "항목 이름" 테이블 한 곳이고, 기술 컬럼(`id` · `version` · `createdAt` …)은 보이지 않는다. 사람 · 객체를 가리키는 `…Id` · `…By` 컬럼은 값 대신 "바뀜"(같은 기록에 그 이름이 함께 기재되어 있으면 이름)이다 — id 를 지금 이름으로 변경해 읽지 않는다(파기한 이름이 되살아나지 않게). 상태 · 사용자 종류 같은 **열거값**은 06-glossary "열거값의 축" 표(대상 · 컬럼 → 축)로 "상태값" 테이블의 화면 말이 된다(03-decisions 13-27) — 테이블에 없는 컬럼은 값 그대로. 내보내기는 지금처럼 전 · 후 전체(원값)를 준다.

### person_disposal — 파기 이력 · ISMS-P 3.4.1 · 3.4.2

id, personId, retainedUntil, disposedAt, disposedBy, method

퇴사자를 `status` 만 변경하고 영구 보관하면 보유기간 초과다.

**파기는 행을 삭제하지 않고 가린다**(2026-11-19, 03-decisions 5-3 (가), 03-flows 18). 사람 행의 이름은 `파기됨`, 이메일은 `disposed-<사람 id>@disposed.invalid` 로 변경하고 여기에 한 행 남긴다. `method` 는 지금 `MASK` 하나다. 이 테이블은 삭제하지 않는다 — 파기했다는 증거다. 한 사람에 한 행이다(두 번 파기하지 않는다).

### login_lock — 로그인을 막은 계정 (2026-11-19, 03-decisions F-1)

userId, personId?, reason, lockedAt, lockedBy?. **기본 키는 userId** — 한 계정에 한 행.

퇴사 처리 때 같은 이메일의 로그인 계정을 차단한다(03-flows 18). 행이 있으면 비밀번호가 맞아도 로그인이 거부된다. 퇴사를 되돌릴 때(파기 전, 01-structure R-23)만 삭제한다.

| 컬럼 | 설명 |
|---|---|
| `userId` | 차단한 로그인 계정(`user.id`). 외래 키를 걸지 않는다 — `user` 는 Better Auth 가 다시 만드는 테이블이다(`notification_receiver` 와 같다) |
| `personId` | 막게 된 사람(`person.id`). 기록용 |
| `reason` | `PERSON_LEFT`(퇴사 처리) · `DEFAULT_ACCOUNT`(사람의 최고 관리자가 생겨 설치 때의 기본 계정을 차단함 — 03-flows 22, 03-decisions 8-2, 2026-11-24 단계 U-3) |
| `lockedBy` | 차단한 최고 관리자의 `user.id` |

`user` 테이블에 컬럼을 더하지 않는 이유는 `auth.prisma` 머리의 "손으로 고치지 않는다" 다. 로그인 거부는 로그인 뒤처리(`core/app/access/sign-in.ts`)가 이 테이블을 보고 한다.

### 권한 그룹 넷 (2026-11-23, 03-decisions U-7) · ISMS-P 2.5.1 · 2.5.6

권한은 core 의 테이블에 둔다. **`requireCtx()` 가 요청마다 이 표들을 읽어 실제 권한을 `Ctx` 에 싣기 때문이다** — 접근 통제 테이블을 core 에 둔 것과 같은 이유다(아래 "접근 통제 표는 core 에 둔다"). 파일은 `prisma/schema/core-auth.prisma` 다.

| 테이블 | 컬럼 | 설명 |
|---|---|---|
| `perm_group` | id, name(유일), description?, builtIn, version, createdAt, updatedAt | 권한 그룹. `builtIn` 은 마이그레이션이 만든 "자산 담당자" 표시일 뿐 — 이름·구성 모두 변경할 수 있다(U-7) |
| `perm_group_grant` | groupId, area, level | 그룹이 항목마다 주는 단계. 기본 키 (groupId, area). `level` 은 1(조회) · 2(수정) · 3(삭제)이고 위 단계가 아래를 포함한다(03-decisions 7-1). 없음은 행을 두지 않는다. 그 항목의 최고 단계보다 높은 값은 CHECK 가 아니라 service 가 차단한다 — 최고 단계는 core 의 항목 목록에 있다 |
| `user_perm_group` | userId, groupId, assignedBy, assignedAt | 사람의 그룹 소속. 기본 키 (userId, groupId) |
| `user_perm_grant` | userId, area, level, grantedBy, grantedAt | 개별 추가 권한. 기본 키 (userId, area). **더하기만 한다** — 그룹보다 낮은 값은 뜻이 없으므로 service 가 받지 않는다 |

- `area` 는 07-permissions "권한 항목" 의 코드 열셋 가운데 하나다. CHECK 로 차단한다 — 철자가 틀린 항목은 아무 판정에도 걸리지 않아 조용히 권한이 사라진다.
- `userId` · `assignedBy` · `grantedBy` 에 외래 키를 걸지 않는다 — `user` 는 Better Auth 가 다시 만드는 테이블이다(`notification_receiver` 와 같다).
- **소속 인원이 있는 그룹은 삭제할 수 없다**(화면의 "그룹 삭제" 가 차단된다). 그룹을 삭제하면 사람의 권한이 경고 없이 줄어든다.
- 모든 변경은 같은 트랜잭션에서 `permission_change` 에 한 행을 남긴다(절대 규칙 6).

### user_pref — 개인 설정 (2026-11-23, U-23)

userId(기본 키), dismissedGuides(text[]), updatedAt. 닫아 둔 화면 안내의 목록이다. 일반 설정의 "모두 다시 보기" 가 비운다. **대시보드의 IP 제한 안내 띠를 닫으면 `ip-restriction` 이 여기 들어간다**(2026-11-25, 03-decisions ⑩ S-14 — 새 컬럼 없음). 그 키는 일반 설정 › 화면 안내의 스위치가 따로 켜고 끄므로 "모두 다시 보기" 가 삭제하지 않는다. 화면 테마는 지금처럼 쿠키에 둔다(기기마다 다를 수 있다). 개인의 표시라 `change_log` 에 남기지 않는다.

### notification_mute — 끈 알림 (2026-11-23, U-19 · 03-decisions 7-4)

userId, kind, createdAt. 기본 키 (userId, kind). 일반 설정의 "받을 알림" 에서 끈 종류다. **수신 계정으로 지정되어 받는 종류만 끌 수 있다** — 관리 책임자 · 최고 관리자 · 지정된 사람으로 받는 길에는 이 테이블을 보지 않는다. 알림을 만들 때(03-flows 17) 받는 계정에서 이 행이 있는 사람을 제외한다. 개인의 표시라 `change_log` 에 남기지 않는다 — 모두 꺼도 최고 관리자가 대신 받고 알림에 그 사실(`notification_log.fallback`)이 남으므로 알림이 사라지지 않는다. **자유롭게 끌 수 있다**(2026-11-24, 03-decisions 7-4). 받는 사람이 모두 끄면 그 종류는 최고 관리자 전원에게 간다 — 03-flows 17. 관리 책임자로서 받는 알림과 최고 관리자에게 고정된 알림은 끌 수 없다 — 화면이 "끌 수 없음" 으로 잠근다.

---

## 페이즈 0 (3)

### classification — 분류 · ISMS-P 2.1.3

| 컬럼 | 비고 |
|---|---|
| id | PK |
| parentId? | 상위 분류 |
| level | 1 대 / 2 중 / 3 소 |
| name | 화면 표시 이름 |
| code | 자산번호 양식의 `{분류}` 자리에 들어감. 영문 대문자 2~4자 |
| order | 같은 부모 안에서의 표시 순서. `docs/screens.md` 의 순서 변경에 용도 |
| removableMedia | boolean, 기본 false. **보조저장매체 표시**(2026-12-17, 03-decisions 13-255). 켜면 이 분류와 하위 분류의 자산을 배정할 때 승인자 · 사유 · 반납 예정일을 받는다(03-flows 6). 하위는 위의 값을 물려받는다 |
| securitySystem | boolean, 기본 false. **보안시스템 표시**(2026-12-24, 03-decisions 13-314 · 리뷰 R-266). 켜면 이 분류와 하위 분류의 폐기하지 않은 자산이 정기 점검 "보안시스템 정책 검토"(03-flows 26)의 대상이다. 하위는 위의 값을 물려받는다. 기능 `security-systems` 가 꺼져도 값은 삭제하지 않는다 |
| usefulLifeYears? | **내용연수(년)**(2026-12-04, 03-decisions 13-187). 1 ~ 20 정수. 비우면 상위의 값을 물려받고, 하위에 값이 있으면 하위가 이긴다(속성 상속과 같은 방향). 자산 등록 때 `eolUntil` 을 취득일 + 연수로 미리 채우고, 재무의 감가상각이 쓴다. 변경해도 이미 있는 자산의 `eolUntil` 은 수정하지 않는다 — 감가상각은 자산의 `eolUntil` 을 먼저 본다 |
| version | 낙관적 잠금 |
| createdAt / updatedAt | |

`code` 는 **트리 전체에서 유일**하다. 자산번호 양식(`{분류}-{YYYY}-{seq:4}`)에 들어가는 것은 말단 분류의 코드 하나뿐이고, **그 코드만 보고 어느 분류인지 알 수 있어야 한다.** 말단만 유일하게 하면 대분류 `NB` 와 말단 `NB` 가 공존할 수 있어 `NB-2026-0001` 이 어느 쪽인지 모호해진다.

조합 수는 문제가 아니다 — 2글자 676, 3글자 17,576, 4글자 456,976 개다. 실제로 겹치는 것은 뜻이 통하는 2글자뿐이므로, 그 경우 3글자로 늘린다.

대/중/소 3단계다.

**`asset.classId` 는 최하위 분류(소분류가 있으면 소분류)만 가리킨다.** 속성은 **상위에서 상속된다** — 중분류에 정의한 속성은 그 아래 모든 소분류의 자산에 나타난다. 같은 `key` 가 상위와 하위에 있으면 하위가 이긴다.

**상위는 변경할 수 있다 — 옮기기**(2026-11-19, 03-decisions 6-3, 03-flows 20). 분류를 다른 상위 아래로 옮기면 `parentId` 가 변경되고, 그 분류와 **하위 분류 전체의 `level`** 이 같은 만큼 변경된다. 옮긴 뒤 3단계를 넘거나, 새 상위가 자산이 붙은 말단이면 차단한다. `code` 는 변경되지 않으므로 자산번호도 변경되지 않는다. `level` 은 상위 관계에서 계산되는 값이지만 컬럼으로 둔다 — 목록 정렬과 3단계 검사가 매번 체인을 따라가지 않게 하려는 것이고, 옮기기가 하위까지 한 트랜잭션에서 함께 수정한다.

### attr_def — 분류별 속성 정의 · ISMS-P 2.1.3

id, classId, key, label, **type**, required, options?, order, version, createdAt, updatedAt

`type` 허용값은 아래 다섯 개뿐이다. 다른 값을 쓰지 않는다.

| type | 저장 형태 | 검증 |
|---|---|---|
| `text` | string | 길이 상한 500 |
| `number` | number | 숫자 여부 |
| `select` | string | `options` 배열 안의 값인지 |
| `date` | string (YYYY-MM-DD) | 형식과 유효 날짜 |
| `boolean` | boolean | |

`options` 는 `select` 일 때만 쓰며 `["값1","값2"]` 형태의 문자열 배열이다.

**정의를 수정할 때**(2026-11-30, 03-decisions 13-60 · 13-69 · 13-95, 리뷰 R-43). 검사는 **적용 범위**의 자산만 집계한다 — 정의가 놓인 분류와 그 하위 분류에 붙은 자산이고, 하위 분류가 같은 키를 따로 정의했으면 그 하위는 빠진다(그 자산에는 하위의 정의가 이긴다). "빈 값" 은 키가 없거나 `null` · 빈 글자 · 공백만인 글자다 — `boolean` 의 `false` 는 값이다.

| 고치는 것 | 규칙 | 폐기 자산(`opStatus = 'DISPOSED'`) |
|---|---|---|
| `key` | 변경하지 않는다 — 가져오기 · 내보내기의 열 이름이다 | — |
| `type` | 적용 범위에 값이 있는 자산이 **없을 때만** 변경한다. `select` 로 변경하면 `options` 를 함께 받고, `select` 에서 다른 타입으로 변경하면 `options` 를 비운다 | 넣어 집계한다 |
| `options` | 제외하는 값을 쓰는 자산이 있으면 차단한다. 이름 변경은 제외하고 더하는 것과 같다. 선택지는 빈 글자 · 겹침 없이 하나 이상 | 넣어 집계한다 |
| `required` | 필수로 변경할 때 값이 빈 자산이 있으면 차단한다 | 제외한다 — 폐기 자산은 수정할 수 없다(13-10) |
| `label` · `order` | 언제나 수정한다(라벨은 위 예약 라벨 검사) | — |

**표시 순서는 상위 단계부터다.** 대분류의 정의가 먼저, 그다음 중분류, 그다음 소분류이고, 같은 단계 안에서는 `order` 순이다. `order` 는 분류마다 0 부터 매겨지므로 단계를 먼저 보지 않으면 상위에서 물려받은 컬럼이 하위 컬럼 사이에 끼어든다. 이 순서가 등록 화면의 입력칸·목록 열·내보내기 칼럼 세 곳에 그대로 쓰인다.

분류를 변경하거나 분류를 다른 상위 아래로 옮겨(03-flows 20) 기존 `attrs` 에 고아 키가 생기면 **삭제하지 않고 그대로 둔다.** 화면에는 표시하지 않고 이력에는 남는다. 분류를 되돌렸을 때 값이 살아나야 하기 때문이다.

값은 `asset.attrs` jsonb 에 들어간다. 이 테이블은 **등록 화면·목록 열·내보내기 칼럼·검증·CSV 예시 파일** 다섯 곳을 한꺼번에 만든다.

**자산의 고정 컬럼과 같은 키·라벨을 쓰지 않는다**(2026-11-23, 2026-11-25 05-questions U9-1 (가)). 같은 값이 두 곳에 기재되면 CSV 의 열 이름이 겹치고, 어느 쪽이 정본인지 알 수 없다 — 시안 초안에 "보증 만료일" 이 속성으로 들어가 있었다. 구매가도 속성으로 두지 않는다 — 계약 연동과 `asset.purchasePrice` 가 있다(아래 "contract", 03-decisions 7-3).

| 차단 대상 | 목록 | 비교 |
|---|---|---|
| 예약 키 | `assetNo` · `serial` · `name` · `classId` · `model` · `osProduct` · `osRelease` · `osEdition` · `warrantyUntil` · `eolUntil` · `opStatus` · `holderId` · `managerId` · `managerPendingId` · `incidentStatus` · `auditUnchecked` · `ciaC` · `ciaI` · `ciaA` · `ciaSource` · `purchasePrice` · `purchasedAt` | `_` 를 제외하고 소문자로 맞춘 뒤 비교한다 — 속성 키 규칙(영소문자 snake_case)으로 기재하는 `asset_no` · `warranty_until` · `purchase_price` 가 여기서 걸린다 |
| 예약 라벨 | 자산번호 · 시리얼 · 이름 · 분류 · 모델 · OS 제품 · OS 릴리스 · OS 에디션 · 무상 수리 만료 · 무상 수리(보증) 만료 · 보안 지원 종료 · 내용연수 만료 · 보증 만료일 · 내용연수 만료일 · 운영 상태 · 사용자 · 관리 책임자 · 구매가 · 취득일 · 구매일 · 사고 상태 · 실사 미확인 · CIA 점수 · 기밀성 · 무결성 · 가용성 · 보안 등급 | 공백을 모두 제외하고 소문자로 맞춘 뒤 비교한다 — "보증만료일" · "os 제품" 도 걸린다 "구매일" 은 취득일의 예전 CSV 머리다 — 같은 컬럼으로 알아본다(2026-11-25 ⑩, 06-glossary) "보증 만료일" · "내용연수 만료일" 은 무상 수리 만료 · 내용연수 만료의 예전 이름이자 예전 CSV 머리다 — 같은 컬럼으로 받으므로 속성 라벨로도 차단한다(2026-12-01, 13-97 · 리뷰 R-52) |

- 예약 라벨은 **CSV 가져오기의 열 이름(가져오는 칸 · 제외하는 칸) 전부**를 담는다. `tests/arch/import-columns.test.ts` 가 03-flows 14 의 두 테이블과 이 목록을 맞춰 본다.
- 속성을 **만들 때**(키 · 라벨)와 **라벨을 수정할 때** 차단한다. 이미 저장된 정의는 삭제하지 않는다 — 라벨을 수정 전까지 그대로 쓴다.
- 기본 속성 템플릿(03-flows 23, 단계 U-11)의 키도 같은 목록으로 검사한다.

> jsonb 는 DB 가 타입을 검사하지 않는다. `type` 에 따른 검증을 반드시 service 에서 한다.

### job_role — 직무

> **보안 등급은 저장하지 않는다**(2026-11-24, 03-decisions 7-2). `ciaC + ciaI + ciaA` 가 7~9 면 1등급, 5~6 이면 2등급, 3~4 면 3등급이다. 계산은 `core/domain` 의 순수 함수 `securityGrade` 하나가 한다 — 자산(`asset.cia*`)과 직무에 같은 함수를 쓴다. 화면에는 등급만 보이고 합계는 보이지 않는다.

id, name(유일), ciaC, ciaI, ciaA, order, version, createdAt, updatedAt. 자산 배정 시 이 등급이 자산으로 복사된다.

**계정을 여러 명에게 한 번에 할당·해제할 때 묶음으로도 쓴다**(2026-11-19, 04-usage-feedback 17). 그룹 테이블을 따로 두지 않는다 — 직무를 선택하면 그 직무의 재직자가 선택된다(03-flows 10 "여러 건을 한 번에").

등급을 변경하면 `ciaSource = INHERITED` 이고 `inheritedFrom` 이 그 직무인 자산만 갱신한다 — `docs/design/03-flows.md` 의 절차를 따른다. **임직원의 직무가 변경될 때도 같은 절차로 그 사람의 보유 자산을 갱신한다.**

등급을 물려받은 자산이 남아 있는 직무는 **삭제할 수 없다.** 삭제하면 `inheritedFrom` 이 없는 직무를 가리켜 그 자산의 등급을 더는 갱신할 수 없다.

---

## 페이즈 1 (12)

### software — 소프트웨어

id, name, vendor, type(saas / internal / package), note?, **managerId?**, **managerPendingId?**, **companyWide**, **expectedRaisePct?**, version

| 컬럼 | 설명 |
|---|---|
| `managerId` | person. **관리 책임자**(2026-11-23, U-9). 그 소프트웨어의 할당·해제와 요청 처리를 한다(07-permissions). 변경하면 `change_log` 에 남는다. 맡은 사람이 퇴사해도 **비우지 않는다** — 소프트웨어 목록 '관리 책임자 재지정 필요' 에 나온다(U5-7 · 13-167) |
| `managerPendingId` | person. 이관을 기다리는 관리 책임자(2026-11-24, 03-decisions 8-3). 자산의 같은 컬럼과 같다 |
| `companyWide` | **전사 공통** 표시. 켜면 직무와 상관없이 모든 재직자의 기본 라이선스로 본다(임직원 상세의 "부여 근거 · 전사 공통"). 기본 `false` |
| `expectedRaisePct` | **관리자가 적은 내년 예상 인상률(%)**(2026-12-04, 03-decisions 13-189). 소수 한 자리, −50 ~ 100. 있으면 재무 "내년 예상" 이 갱신 기록 · 회사 평균 · 소비자물가 대신 이 값을 쓴다. 변경하면 `change_log`. 소유 모듈은 account 지만 화면은 `cost.amount` 가 있을 때만 보인다 |

내부 시스템도 포함한다. 좌석 수는 없어도 관리자/사용자 계정이 나뉘기 때문이다.

**계약을 가리키는 컬럼을 두지 않는다.** 소프트웨어 ↔ 계약은 `contract_target` **하나로만** 연결한다. 양쪽에 기재하면 한쪽만 수정됐을 때 어느 짝이 맞는지 알 수 없다 — 연간에서 월간으로 새 계약을 맺으면서 `software.contractId` 만 변경하고 `contract_target` 을 그대로 두는 식이다. 한 소프트웨어에 계약이 여러 개일 수 있고(월간 계약 + 좌석 추가 계약) 한 계약이 여러 대상을 덮을 수도 있으므로 관계표가 맞는 모양이다.

"지금 유효한 계약" 은 `contract_target` 을 타고 `contract.endDate` 로 선택한다. 컬럼으로 보유하고 있지 않는다.

### software_review — 도입 소프트웨어 보안 검토 기록 · ISMS-P 2.8.1 (2026-12-20, 03-decisions 13-285 · 리뷰 R-239)

| 컬럼 | 비고 |
|---|---|
| id | uuid |
| softwareId | `software.id` |
| reviewedOn | 검토일(한국 날짜). 미래 날짜는 받지 않는다 |
| result | `APPROVED`(승인) · `CONDITIONAL`(조건부) · `ON_HOLD`(보류) |
| fileKey? · filename? · size? | 검토 문서(FileStore 키 `software-reviews/<id>`, 10MB 까지). 없으면 날짜 · 결론만. 조건 내용은 문서에 둔다(13-285 ①) |
| createdBy | 기록한 로그인 계정(`user.id`) |
| createdAt | 기록 시각 |

`account` 모듈의 테이블이다(`software` 옆). 다시 검토하면 새 행을 더하고 지난 행은 남는다 — 화면은 검토일이 가장 늦은 행(같은 날이면 늦게 기록한 행)을 보인다. 소프트웨어를 삭제하면 행과 파일을 함께 삭제한다. 저장은 `change_log` `SW_REVIEW` 와 같은 트랜잭션(03-flows 35). 첨부(`attachment`)는 lifecycle 의 표이고 lifecycle 은 account 와 같은 층 1 이라(같은 층끼리 참조 금지) 쓸 수 없어 서약서(`security_pledge`)와 같이 `FileStore` 에 직접 둔다.

### license_plan — 라이선스 플랜

id, softwareId, name, seatTotal, unitPrice, unitPriceMonths, currency, order, **isDefault**, version

Sketchline 의 보기 전용·개발·Professional, Docuworks 의 Standard·Premium 처럼 한 소프트웨어 아래 플랜이 여럿일 때 쓴다.

**"등급" 이라 하지 않는다.** 이 시스템에는 이미 CIA 등급이 있어 섞인다 — 룰북 06 의 용어를 따라 화면·문서·테이블 모두 "플랜" 이다.

`seatTotal` 이 **null 이면 좌석 상한이 없다**(뷰어처럼 무제한·무료). `0` 은 "좌석을 다 뺐다" 로 뜻이 다르다. 상한이 없으면 화면에 바를 그리지 않고 이용자 수만 기재한다.

`(id, softwareId)` 에 유니크를 둔다. 계정이 **같은 소프트웨어의** 플랜만 가리키도록 복합 외래키를 받쳐 주기 위한 것이다.

**`isDefault` — 기본 플랜**(2026-12-01, 03-decisions 13-123 · 리뷰 R-38). 플랜을 따로 두지 않는 소프트웨어도 좌석 상한 · 좌석당 단가를 가지도록, 소프트웨어마다 **하나**의 기본 플랜을 둔다(부분 유니크 `license_plan_one_default` — `isDefault` 인 행은 소프트웨어마다 하나). 소프트웨어를 만들 때 저절로 생기고(`name` 컬럼이 비지 않으므로 "기본 플랜" 으로 기재한다. **기본 플랜 하나뿐이면 플랜 이름을 어디에도 보이지 않는다**(13-127) — 소프트웨어 상세의 플랜 요약 테이블 · 플랜 칩 · 계정 목록의 플랜 열, 소프트웨어 목록 · 계정 관리 목록 · 임직원 상세 라이선스의 플랜 컬럼은 비우고, 할당 묶음 · 임직원 상세 부여는 플랜을 선택하지 않고 기본 플랜으로 넣으며, 내보내기의 플랜 열은 빈 칸이다. 좌석 · 월간 비용은 소프트웨어 상세 요약 줄에, 상한 · 단가 · 단가 기준은 소프트웨어 등록 · 수정 컬럼에 보인다. 다른 플랜과 함께 남아 있으면 — 옮기지 않은 계정이 있을 때 — 어디서나 "기본 플랜" 으로 보인다), 소프트웨어를 삭제할 때 계정이 없으면 함께 삭제한다. 다른 플랜을 처음 더하면 기본 플랜의 계정을 그 플랜으로 옮길지 묻는다. 옮긴 뒤 기본 플랜이 비고 지난 달 비용 기록(`plan_seat_month`)이 없으면 기본 플랜을 삭제한다(`PLAN_DELETE`). 다만 아래 셋 중 하나가 가리키면 삭제하지 않고 남긴다 — 직무 기본 라이선스(`job_default_plan`) · 라이선스 요청(`account_request`) · **업무 도구 연동 라이선스(`seat_sync_sku.planId`, 2026-12-23 03-decisions 13-351 ③ · 리뷰 R-295 — 플랜을 처음 더해도 연결은 기본 플랜에 남는다)**. 남은 기본 플랜은 다른 플랜과 함께 있으므로 "기본 플랜" 으로 보인다(13-127). 마이그레이션(`20261201120000_plan_seat_month`)이 플랜 없는 소프트웨어마다 기본 플랜을 만들고 그 소프트웨어의 플랜 없는 계정을 이어 좌석을 켠다 — 상한 · 단가가 없어 비용은 변경되지 않는다. 플랜이 이미 있는 소프트웨어의 플랜 없는 계정(관리 전용)은 변경하지 않는다.

### plan_seat_month — 플랜의 달별 좌석 · 단가 (2026-12-01, 03-decisions 13-121 · 13-125 · 13-126, 리뷰 R-38)

id, planId, softwareId, period(YYYY-MM), seatCap?, seatsUsed, unitPrice?, unitPriceMonths?, currency?, createdAt, updatedAt

단가 플랜의 **지난 달 비용이 오늘의 할당으로 변경되지 않게** 달마다 그 달의 좌석 상한 · 쓰는 좌석(`consumesSeat` 인 활성 계정 수) · 단가 · 단가 기준 · 통화를 남긴다(`cost_accrual` 과 같은 생각). **소유 모듈은 account**(`TABLE_OWNER` `planSeatMonth: 'account'`) — 좌석 · 단가 · 상한을 변경하는 account 의 service 함수가 **같은 트랜잭션에서** 그 달 행을 수정해 쓴다(절대 규칙 6, 13-121 ①). 변화 없는 달의 행은 account 의 작업 `plan-seat-month`(매일 00:10, 이 달 행이 없는 단가 플랜에 지난 달 행을 옮겨 만듦 — 지난 행이 없으면 지금 값, 13-126)가 만든다.

- `(planId, period)` 유니크. 단가가 있는 플랜(또는 이 달 행이 이미 있는 플랜)만 행을 가진다 — 단가가 없는 달의 비용은 계약으로 집계한다.
- **원화를 기재하지 않는다**(13-125). cost 가 읽을 때 그 달 1일 기준 환율(계약과 같은 `findFxRate` · `toKrw`, 7일 넘은 고시만 있으면 "환율 없음")로 집계한다 — 고시는 수정하거나 삭제하지 않으므로 같은 달은 항상 같은 원화다.
- **삭제하지 않는다**(13-121 ③). 플랜을 삭제할 때 **지난 달 행이 있으면 차단한다**(`plan_seat_month` → `license_plan` 외래 키 Restrict, 메시지 "달별 비용 기록이 있어 지울 수 없습니다") — 이미 센 비용이 사라지지 않게. 이 달 행만 있으면(만든 달에 삭제) 함께 삭제한다.
- 셀 좌석 = 상한이 있으면 `max(상한, 사용)`, 없으면 사용(13-74). 월간 비용 = 월 단가(13-66) × 셀 좌석 — 계산은 `core/domain/plan-cost.ts` 한 곳이다.

`unitPriceMonths` 는 **단가 기준 — 그 단가가 몇 달 치인가**다(2026-11-30, 03-decisions 13-66 · 리뷰 R-37). 월 1 · 분기 3 · 반기 6 · 연 12 · 2년 ~ 10년은 24 ~ 120(12 의 배수) 가운데 하나다(CHECK `license_plan_unit_price_months_valid`). **월 단가 = `unitPrice ÷ unitPriceMonths`** — 계산은 `core/domain/plan-price.ts` 한 곳이다. 단가와 짝이다 — 단가가 비면 함께 비우고, 단가가 있으면 반드시 있다(CHECK `license_plan_unit_price_months_paired`). 월 · 연 · 기타를 글자로 두지 않고 개월 수로 둔다 — 계산할 때마다 다시 변경하지 않게. 이미 있던 플랜의 단가는 기준 없는 참고값이었으므로 마이그레이션(`20261130090000_plan_unit_price_months`)이 **월(1)** 로 채웠다. 이 값으로 비용을 집계하는 것은 R-38 이다(03-decisions 13-74) — 그 전까지 비용은 계약 금액만 집계한다.

### software_account — 계정 · ISMS-P 2.5.1 · 2.5.6 · 2.2.5

| 컬럼 | 비고 |
|---|---|
| id, softwareId, personId? | 공용계정이면 personId 없음 |
| planId? | license_plan. `(planId, softwareId)` 복합 외래키 |
| **isAdmin** | 권한 |
| **consumesSeat** | 좌석 소비 여부 |
| isShared | 공용계정 |
| sharedAccountResponsibleId? | 공용계정 책임자. 컬럼은 `shared_account_responsible_id` |
| sharedAccountResponsiblePendingId? | 이관을 기다리는 공용계정 책임자(2026-11-24, 03-decisions 8-3). 컬럼은 `shared_account_responsible_pending_id`. 자산의 `managerPendingId` 와 같다 |
| status | ACTIVE / SUSPENDED / RELEASED |
| autoProvider? · autoSyncedAt? · autoOff · autoMissingAt? | 업무 도구 시트 자동 반영(2026-12-23, 03-flows 41 · 03-decisions 13-349 · 리뷰 R-293). `autoProvider` 는 이 할당을 넣은 공급자(`GOOGLE` · `MICROSOFT`, 비면 직접 넣음) — 화면의 회색 "자동" 태그. `autoSyncedAt` 은 마지막으로 공급자 배정과 맞은 수집 시각(태그 title). `autoOff` 는 사람이 자동 할당을 직접 수정했는가 — 켜지면 태그가 사라지고 수집이 덮지도 해제하지도 않는다. `autoMissingAt` 은 공급자 배정에 없는데 자동 해제 대상이 아니라 확인 필요 "연동에 없음" 에 업로드 시각(다시 보이면 · 해제되면 비운다) |

`status` 는 **계정 자체의 상태**다. "회수 대기" 는 여기에 넣지 않는다 — `personId` 가 가리키는 사람이 `LEFT` 인데 계정이 `ACTIVE` 면 그것이 회수 대기이므로, 컬럼을 따로 두면 두 값이 불일치할 자리가 생긴다. 상태는 **파생**으로 본다.

`isAdmin` 과 `consumesSeat` 는 별개 축이다. 관리자이면서 좌석을 쓰지 않는 계정이 실제로 있다(라이선스 없는 그룹웨어 최고 관리자 계정). 좌석 집계는 `consumesSeat` 만 집계한다.

DB 가 차단하는 것 넷. 전부 service 규율에 맡기면 한 곳만 누락해도 조용히 불일치한다.

| 차단 대상 | 이유 |
|---|---|
| 다른 소프트웨어의 플랜을 가리킴 | 좌석 집계가 엉뚱한 소프트웨어에 붙는다 |
| `consumesSeat` 인데 `planId` 가 없음 | 묶을 플랜이 없어 **어느 좌석 바에도 나타나지 않는다.** 10석을 다 썼다고 보이는데 실제로는 11명이 쓴다 |
| 공용계정에 책임자가 없음 / 개인 계정에 책임자가 있음 | 03-flows 11 의 "책임자 1명 상시 유지" |
| 같은 사람이 같은 플랜을 두 번 | 라이선스 수량을 한 사람이 둘 차지한다. 다른 플랜 둘(풀 + 뷰어)은 허용한다 |

### seat_sync_connection — 업무 도구 연결 정보 (2026-12-23, 03-flows 41 · 03-decisions 13-349 ③ · 리뷰 R-293)

| 컬럼 | 비고 |
|---|---|
| provider | 기본키. `GOOGLE` · `MICROSOFT` |
| sealed | 연결 정보(Google 서비스 계정 키 · 대리 관리자 · 고객 ID, Microsoft 테넌트 · 클라이언트 ID · 클라이언트 암호)의 AES-256-GCM 암호문(`core/infra/secret-box`). 평문은 어느 컬럼에도 없다 |
| hint | 끝 4자리 — Google 키 ID · Microsoft 클라이언트 ID. 화면 · 변경 이력에 보이는 것은 이것뿐 |
| savedAt · savedBy? | 저장 시각 · 저장한 계정 id |
| missing | 저장 때 확인에서 권한이 없던 이름(예 `LicenseAssignment.Read.All`) |

최고 관리자만 쓰고 삭제한다. **소유 모듈은 core**(`core/app/workspace`, 2026-12-25 03-decisions 13-357 ④ · 리뷰 R-300) — 업무 도구 시트 자동 반영(account, 층 1)과 임직원 자동 반영(directory, 층 0)이 함께 읽는다. 테이블 이름 · 컬럼은 그대로다(처음에는 account 가 주인이었다).

### seat_sync_run — 업무 도구 시트 수집 실행 (2026-12-23, 리뷰 R-293)

| 컬럼 | 비고 |
|---|---|
| id · provider · startedAt · finishedAt? | |
| ok | 성공 여부 |
| users · assigned · released · kept · unmatched · missing · over | 받은 배정 수 · 자동 할당 · 자동 해제 · 그대로 · 확인 필요(사람 없음 · 이메일 중복) · 연동에 없음 · 상한 넘긴 플랜 수 |
| failReason? | `CONFIG` · `AUTH` · `HTTP` · `NETWORK` · `PARSE` — 응답 본문 · 주소 · 자격 · 이메일은 기재하지 않는다(절대 규칙 9) |

외부 연동 줄의 마지막 수집 · 실패 일수가 읽는다. 1년 뒤 삭제한다.

### seat_sync_sku — 공급자 라이선스(SKU)와 플랜 연결 (2026-12-23, 리뷰 R-293)

| 컬럼 | 비고 |
|---|---|
| provider · skuKey | 묶음 기본키. Google `Google-Apps/<skuId>`, Microsoft `skuId`(GUID) |
| name | 표시 이름(Google `skuName`, Microsoft `skuPartNumber`) |
| assigned · purchased? | 배정 수 · 구매 수(Microsoft `prepaidUnits.enabled` 만) |
| lastSeenAt | 마지막으로 응답에 보인 시각 |
| planId? | 연결한 플랜(유일 — 한 플랜은 한 SKU 에만). 사람이 정하고 수집은 변경하지 않는다. 플랜을 삭제하면 비운다 |

### seat_sync_email_link — 연결을 기억한 이메일 (2026-12-23, 13-349 ⑤ · 리뷰 R-293)

email(기본키, 소문자) · personId · linkedBy? · linkedAt. 확인 필요 줄에서 사람을 연결하면 남는다 — 같은 이메일은 다시 묻지 않는다. 사람을 파기하면 다음 수집이 삭제한다(층 0 의 파기가 층 1 의 테이블을 쓰지 않는다).

### seat_sync_unmatched — 확인 필요 공급자 배정 (2026-12-23, 13-349 ⑤ · 리뷰 R-293)

provider · email · skuKey(묶음 기본키) · reason(`NO_PERSON` · `DUPLICATE`) · firstSeenAt. 실행마다 그 공급자 몫을 다시 쓴다(처음 보인 시각은 이어받는다). 연결 안 된 SKU 의 배정은 넣지 않는다.

### unlisted_app — 원장에 없는 업무 도구 (2026-12-26, 03-flows 47 · 03-decisions 13-359 · 리뷰 R-301)

provider(`MICROSOFT` — Google 은 13-359 ⑥ 뒤) · appKey(공급자의 앱 키 — Microsoft 서비스 주체 id) — 묶음 기본키. name(앱 이름, 200자) · userCount(사용자 수, 목록에서 내리면 0) · allUsers(관리자 전체 동의 — 화면 "전체") · firstSeenAt · lastSeenAt · softwareId?(이어진 소프트웨어, 삭제하면 `SetNull` — 행이 다시 보인다) · linkedAt?(연결한 시각 — 자동으로 이었으면 linkedBy 없음) · linkedBy? · excludedAt?(대상 아님) · excludedBy?. 판정 = 이어짐 · 대상 아님 · 판정 안 함(둘 다 없음). 행은 삭제하지 않는다(판정 기억). 소유 모듈은 account.

### unlisted_app_run — 원장에 없는 업무 도구 수집 실행 (2026-12-26, 리뷰 R-301)

id · at · provider · ok · reason?(`CONFIG` · `AUTH` · `HTTP` · `NETWORK` · `PARSE` — 실패만) · apps(받은 앱 수 — 가려낸 뒤) · linked(그날 자동으로 연결한 수). 끝까지 받지 못한 날도 한 행. 1년 뒤 삭제한다(보관 기간 정리). 소유 모듈은 account.

### people_sync_seen — 공급자 사용자를 마지막으로 본 시각 (2026-12-25, 03-flows 14-3 · 03-decisions 13-357 · 리뷰 R-300)

provider(`GOOGLE` · `MICROSOFT`) · email(소문자, 기본 이메일과 별칭 모두 행 하나씩) — 묶음 기본키. active(마지막으로 볼 때 활성) · firstSeenAt · lastSeenAt. "목록에 없음 · 전에 보인 적 있음" 판정에 쓴다. 목록을 끝까지 받은 실행만 쓴다. 사람을 파기하면 그 사람의 이메일 행을 같은 트랜잭션에서 삭제한다. 소유 모듈은 directory.

### people_sync_excluded — 대상 아님 이메일 (2026-12-25, 리뷰 R-300)

email(기본키, 소문자) · name(삭제할 때의 이름 — 복원 창에 보인다) · excludedAt · excludedBy?. 수집이 다시 등록하지 않는다. [복원]은 행을 삭제한다. 소유 모듈은 directory.

### people_sync_check — 임직원 확인 필요 (2026-12-25, 리뷰 R-300)

personId(기본키) · reason(`SUSPENDED` 공급자에서 정지 · `LEFT_ACTIVE` 퇴사자 계정 활성) · provider? (한 공급자만 보고 정한 행) · since(처음 표시된 시각, 실행마다 이어받는다). 실행마다 목록을 끝까지 받은 공급자 몫을 다시 쓴다. "조직 없음" 은 행을 두지 않고 계산한다(`person.syncCreatedAt` 있음 · 조직 없음 · 퇴사 아님). 소유 모듈은 directory.

### people_sync_hidden — 숨긴 확인 필요 줄 (2026-12-25, 13-357 ⑦ · 리뷰 411)

personId · reason(`SUSPENDED` · `LEFT_ACTIVE` · `NO_ORG`) — 묶음 기본키. hiddenAt · hiddenBy?. [대상 아님] 을 클릭했지만 삭제할 수 없는 사람(직접 등록했거나 기록이 있음)의 그 이유 확인 행을 다시 실행하지 않는다 — 수집은 이 (사람 · 이유)의 `people_sync_check` 행을 만들지 않고, "조직 없음" 계산도 제외한다. [복원]은 행을 삭제한다. 사람을 삭제하면 함께 삭제되고(`ON DELETE CASCADE`), 파기하면 같은 트랜잭션에서 삭제한다. 소유 모듈은 directory.

### people_sync_run — 임직원 자동 반영 실행 (2026-12-25, 리뷰 R-300)

id · provider · startedAt · finishedAt? · ok · users(받은 활성 사용자 수) · created(등록) · flagged(확인 필요 — 공급자에서 정지 · 퇴사자 계정 활성) · failReason?(`CONFIG` · `AUTH` · `HTTP` · `NETWORK` · `PARSE` 만 — 이메일 · 응답 본문 없음). 1년 뒤 삭제한다(`people-sync-run-cleanup`). 소유 모듈은 directory.

### account_request — 할당·해제 요청 (2026-11-23, U-10)

id, softwareId, planId?, personId, kind(ASSIGN / RELEASE), **source(SELF / JOB_DEFAULT)**, **jobRoleId?**, reason?, status(PENDING / DONE / REJECTED / CANCELLED), requestedBy?, requestedAt, handledBy?, handledAt?, handleNote?

임직원이 자기 라이선스를 요청하거나 반납을 요청한 행이다(03-flows 21). `account` 의 테이블이다.

- `handleNote` 는 처리한 사람이 그 요청의 당사자일 때(자기 요청) **비울 수 없다**(2026-11-24, 03-decisions 8-4). service 가 검사한다.
- **요청은 자기 것만** 만든다 — `personId` 가 요청한 사람의 `personId` 와 같아야 한다(07-permissions). 이것은 `source = SELF` 에만 해당한다.
- **`source = JOB_DEFAULT` 는 시스템이 만든다**(2026-11-24, 03-decisions 7-9). `requestedBy` 가 비고, `jobRoleId` 에 그때의 직무를, `planId` 에 `job_default_plan` 의 플랜을 기재한다. **(personId, softwareId, jobRoleId) 에 `JOB_DEFAULT` 행은 취소(`CANCELLED`)가 아닌 것 하나만** 둔다(부분 유니크, 2026-11-25 05-questions U8-2 (가) — 처음엔 "상태와 관계없이" 였다) — 거절하거나 처리한 뒤 같은 직무로 다시 만들지 않고, 퇴사 되돌리기 · 직무 되돌림으로 취소된 뒤에는 다시 만든다. `jobRoleId` 는 직무를 삭제하면 비운다(`SET NULL`). 만드는 규칙은 03-flows 21.
- **활성 계정이 생기면 대기 할당 요청을 취소한다**(2026-11-25, 05-questions U8-2 (가)) — 계정을 만드는 트랜잭션에서 그 사람 · 소프트웨어의 `PENDING` `ASSIGN` 가운데 `JOB_DEFAULT` 는 모두, `SELF` 는 플랜이 없거나 같은 것. 처리 중인 요청 자신은 제외하고 `DONE` 이 된다.
- 같은 사람 · 같은 소프트웨어 · 같은 종류의 `PENDING` 은 하나만 둔다(부분 유니크). 두 번 클릭하면 이미 있다고 알린다.
- 처리하면 `status` · `handledBy` · `handledAt` 을 채우고, 할당·해제 자체는 기존 `assignAccount` · `releaseAccount` 가 **같은 트랜잭션**에서 한다.
- **퇴사자의 회수는 요청 행을 만들지 않는다.** 회수 대기는 지금처럼 파생(`personId` 가 `LEFT` 인 활성 계정)이고, 화면이 요청 목록과 나란히 보여 준다. 같은 일을 두 곳에 기재하지 않는다.
- 보관 3년 — `change_log` 와 같다.

### job_default_plan — 직무 기본 라이선스 (2026-11-23, U-17)

jobRoleId, softwareId, planId?, createdAt. 기본 키 (jobRoleId, softwareId).

직무마다 기본으로 주는 라이선스다. **`account` 의 테이블이다** — 소프트웨어·플랜을 가리키므로 층 1 이 갖는다. `directory`(층 0)의 `job_role` 을 가리키는 것은 하위 층을 보는 것이라 괜찮다.

- `(planId, softwareId)` 는 `license_plan(id, softwareId)` 를 가리키는 복합 외래 키다(`software_account` 와 같다). 플랜을 비우면 그 소프트웨어의 첫 플랜을 고르게 둔다. "첫 플랜" 은 `order` 오름 → `createdAt` → id 순이다(2026-12-04, 13-176 ② — 플랜을 더해도 기본으로 붙는 플랜이 변경되지 않게).
- 직무를 삭제하면 함께 삭제한다(`ON DELETE CASCADE`). 소프트웨어를 삭제하려면 이 줄부터 제외해야 한다(Restrict).
- **자동으로 할당하지 않고 할당 요청을 만든다**(2026-11-24, 03-decisions 7-9 — 3안). 입사하거나 직무가 변경된 사람에게 이 행마다 `account_request`(`JOB_DEFAULT`)가 생긴다(03-flows 21). 임직원 상세의 라이선스 부여 묶음도 이 행으로 미리 선택해 둔다.

### shared_account_access — 공용계정 접근자 · ISMS-P 2.5.1 · 2.5.6 · 2.2.5

id, accountId, personId, recordedAt, recordedBy

**시점마다 행이 쌓인다.** 현재 명단을 덮어쓰지 않는다. 연 1회 실사와 책임자 변경 때 기록한다.

### contract — 계약

id, name, vendor, cycle(ANNUAL/MONTHLY/ONETIME), amount, currency, startDate, endDate, **months**, renewDate, autoRenew, **terminatedAt?**, **archivedAt?**, **fxRate?**, **fxSource?**, **previousId?**(이 계약이 이어 받은 앞 계약 — 갱신 사슬, 2026-12-03 13-166. 같은 대상(대상 행 하나 이상 같음, 소프트웨어는 플랜까지)의 앞 계약만, 자기 자신 · 사슬 고리 금지, 앞 계약을 삭제해도 이 컬럼만 빈다), version

**계약은 업체와의 약속이다.**(2026-12-01 13-74 · 13-121 ~ 13-125 로 비용의 기준이 변경됨 — **단가가 있는 플랜은 월 단가 × 셀 좌석이 비용**이고, 그 플랜을 덮는 계약은 비용에 넣지 않고 "청구서와 차이" 비교에만 쓴다(13-122). 아래 "참고값" 은 단가가 없는 플랜에만 맞다.) 라이선스 이름·수량·단가는 `license_plan` 에 있고, 계약서 파일은 `attachment` 에 붙는다. 보통은 단가 × 좌석 × 기간이 계약 금액과 같아야 하지만 할인·협상·중간 좌석 추가 때문에 다르다 — **돈의 정본은 계약 금액이고 플랜 단가는 참고값**이다.

**기간은 저장하지 않는다**(2026-12-01, 03-decisions 13-56 · 13-67 · 13-96, 리뷰 R-39). 계약 화면의 "기간"(1개월 · 1년 · 기타 — 분기 · 반기 · 2년 ~ 10년 · 직접)은 시작일 · 종료일 · `months` 로 **되짚는다** — 종료일이 "시작일 + `months` 개월" 로 센 날과 같고 `months` 가 선택할 수 있는 개월 수(1 · 3 · 6 · 12 · 24 ~ 120, 플랜 단가 기준과 같은 테이블)면 그 기간, 아니면 "직접". 같은 뜻을 두 컬럼에 두면 불일치할 수 있기 때문이다. 종료일 계산과 되짚기는 `core/domain/contract-term.ts` 의 같은 함수를 지난다. **말일 규칙**(13-96) — 종료일 = (시작일 − 1일)에 n개월을 더한 날, 그 날이 그 달 말일이면 더한 달의 말일(1/31 1개월 → 2/28, 3/1 1개월 → 3/31, 2024/2/29 1년 → 2025/2/28 — 기간 이름은 13-217).

**`months` — 계약 개월 수**(2026-11-27, 03-decisions 13-1). 월간 비용은 계약 금액을 이 수로 나눈다. 라이선스마다 끝나는 날이 다르다 — 전날까지 · 같은 날까지 · 유예 기간 포함. 날짜만으로 달 수를 집계하면 1년 계약이 13개월로 나뉜다(2026/12/01 ~ 2027/12/01 → ₩10,868,000 ÷ 13 = ₩836,000, 맞는 값은 ÷ 12 = ₩905,666). 그래서 **종료일은 실제로 끝나는 날(유예 포함)을 그대로 적고, 나눌 달 수는 따로 기재한다.**

| 항목 | 규칙 |
|---|---|
| 자동으로 채우는 값 | 시작일부터 **종료일 다음 날**까지 꽉 찬 달 수(내림), 적어도 1. 2026/12/01 ~ 2027/11/30 · 12/01 · 12/15 · 12/20 은 모두 12 |
| 수정할 수 있는 범위 | 1 이상, 날짜가 걸친 달 수(시작 달부터 종료일이 속한 달까지) 이하. 넘으면 저장을 차단한다. CHECK `contract_months_positive`(1 이상) |
| 월간 계약 | 월 금액을 그대로 넣는 달의 수다 |
| 화면 | 계약 화면의 종료일 옆에 "계약 개월 수" 입력란. 날짜를 변경하면 다시 채우고, 사람이 수정한 값은 날짜를 다시 변경할 때까지 그대로 둔다. 자동값과 다르면 "날짜로 계산한 값 13 과 다름" 을 함께 보인다 |
| 이미 있는 계약 | 마이그레이션이 위 자동값으로 채운다. 예전 규칙(시작 달 ~ 종료 달)과 달라진 계약은 월간 비용을 다시 만든다 — 03-flows 12 "다시 만드는 때" 와 같은 규칙(결제가 붙은 달은 남긴다) |

**중도 해지는 삭제가 아니라 `terminatedAt` 이다.** 해지일을 기재하면 결제 기록과 해지 전 월간 비용은 그대로 남고, **다음 달부터 월간 비용이 0 이 된다.** 해지일이 달 중간이면 그 달까지는 그대로 두고 다음 달부터 0 으로 한다 — 일할 계산은 하지 않는다.

**외화 계약에는 기준 환율을 함께 기재한다.** 월간 비용은 원화 컬럼이므로 환율 없이는 만들 수 없다. 환율 고정 시점은 계약 종류마다 다르고(아래 `payment` 테이블), 연간 계약은 **갱신일** 기준이다. 계약을 저장할 때 `fx_rate` 에서 그 날짜의 환율을 찾아 자동으로 채우고, 사람이 수정할 수 있다. 원화 계약이면 비워 둔다(1 로 계산한다).

`fxAuto` 가 그 선택을 담는다. 켜면 저장할 때 고시를 가져오고 끄면 사람이 기재한 값을 쓴다. **환율과 통화는 짝이다** — 원화면 환율이 비어 있어야 하고 외화면 채워져 있어야 한다. CHECK `contract_fx_pairs_currency` 가 양쪽을 차단한다. 한쪽만 보던 CHECK 로는 통화만 외화로 변경해 환율 없이 저장되는 길이 열려 있었고, 그 계약의 월간 비용은 외화 숫자를 그대로 원화로 기재했다. 원화 계약에 자동 적용을 켜 두는 것도 뜻이 없으므로 `contract_krw_no_fx_auto` 로 차단한다 — 그래서 `fx_auto` 의 DB 기본값은 `false` 이고, 켜는 쪽을 service 가 정한다.

자동 적용은 **7일 안의 고시만** 쓴다. 공시는 영업일에만 나오므로 직전 영업일 행을 쓰는 것은 정상이지만, 상한이 없으면 수집이 멈췄을 때 1년 전 환율로 조용히 환산한다.

**보관은 해지와 다르다.** `archivedAt` 은 목록에서 치우기만 하고 **비용 숫자를 변경하지 않는다** — 치웠다고 나간 돈이 없어지지 않는다. 비용에서 제외하려면 해지일을 기재한다. 누가 왜 치웠는지는 `change_log` 에 남으므로 이유 컬럼을 두지 않는다.

계약을 **삭제할 수 있는 것은 결제가 하나도 없을 때뿐이다.** 결제가 한 건이라도 있으면 DB 가 차단한다(`payment.contractId` 가 Restrict). 결제가 없을 때의 월간 비용은 전부 결제가 안 붙은 행이므로 계약과 함께 삭제해도 잃을 숫자가 없다.

### contract_security — 외부 계약 보안 조항 확인 기록 · ISMS-P 2.3.2 (2026-12-24, 03-decisions 13-323 · 리뷰 R-275)

| 컬럼 | 비고 |
|---|---|
| id | uuid |
| contractId | `contract.id` — 월 결제 · 연 결제 계약만(일회성은 service 가 받지 않는다) |
| checkedOn | 확인일(한국 날짜). 미래 날짜는 받지 않는다 |
| result | `INCLUDED`(포함) · `GENERAL`(일반 조항만) · `NONE`(없음) · `NOT_NEEDED`(해당 없음) |
| memo? | 사유 — `NOT_NEEDED` 이면 비울 수 없다, 200자까지. 다른 결과에도 적을 수 있다 |
| fileKey? · filename? · size? | 협약서(FileStore 키 `contract-security/<id>`, 10MB 까지, 첨부와 같은 형식 판정 — 03-flows 16). 없으면 결과 · 날짜만 |
| createdBy | 기록한 로그인 계정(`user.id`) |
| createdAt | 기록 시각 |

`cost` 모듈의 테이블이다(`contract` 옆). 소프트웨어 도입 보안 검토(`software_review`)와 같은 형식 — 다시 기록하면 새 행을 더하고 지난 행은 남는다. 화면은 확인일이 가장 늦은 행(같은 날이면 늦게 기록한 행)을 보인다. **갱신 계약은 행을 복사하지 않는다** — 자기 행이 없으면 갱신 사슬(`previousId`)을 거슬러 가장 가까운 앞 계약의 최근 행을 "이어받은" 값으로 읽는다(확인일 · 결과 · 협약서 그대로, 03-flows 44). 계약을 삭제하면 그 계약의 행과 파일을 함께 삭제한다. 저장은 `change_log` `CONTRACT_SECURITY` 와 같은 트랜잭션(03-flows 44). 협약서를 계약 첨부(`attachment`)로 두지 않는 것은 결과 행과 문서를 한 행으로 묶어 버전(다시 기록)마다 남기기 위해서다.

### contract_target — 계약 대상

id, contractId, **assetId?**, **softwareId?**, **planId?**

CHECK 제약으로 둘 중 정확히 하나만 채운다. 폴리모픽 FK 를 쓰지 않는 이유는 외래키 제약과 Prisma relation 을 잃기 때문이다.

**`planId` — 그 소프트웨어의 한 플랜만 덮는 계약**(2026-11-18, 04-usage-feedback 13 · 03-decisions 리뷰 권고). 비우면 지금처럼 소프트웨어 전체의 계약이다.

- **같은 소프트웨어의 플랜만** 가리킨다 — `(planId, softwareId)` 가 `license_plan(id, softwareId)` 를 가리키는 복합 외래키(`license_plan` 의 그 유니크는 이미 있다). 다른 소프트웨어의 플랜을 기재하면 DB 가 차단한다.
- `planId` 가 있으면 `softwareId` 도 있어야 한다 — CHECK. 복합 외래키는 컬럼 하나가 비면 검사하지 않으므로 이것이 없으면 소프트웨어 없이 플랜만 기재된 행이 들어간다.
- 외래키는 Restrict 다. **그 플랜을 가리키는 계약이 있으면 플랜을 삭제할 수 없다** — 계약에서 플랜을 먼저 제외한다. `account`(층 1)는 `contract_target`(층 2 `cost` 의 테이블)을 집계할 수 없으므로 외래키가 차단하고 `account` 는 그 거절을 문구로 변경한다.
- 한 계약이 한 소프트웨어를 덮는 행은 하나다(`(contractId, softwareId)` 유니크 그대로). 한 계약으로 같은 소프트웨어의 플랜 둘을 따로 덮지 않는다 — 그런 계약은 소프트웨어 전체의 계약이다.
- **`license_plan` 은 변경되지 않는다.** 갱신일은 업체와의 약속이므로 계약에 있다. 플랜에 갱신일 컬럼을 두면 "비면 계약을 따른다" 를 `account`(층 1)가 `cost`(층 2)를 읽어 계산해야 해 층 규칙이 깨진다(04-usage-feedback 13).

### payment — 실제 결제

id, contractId, paidAt, amountForeign, currency, **fxRate**, **fxSource**, amountKrw, note

`amountKrw` 는 `Decimal(14,0)` 이다 — 원에 소수점이 없다. 2자리를 두면 `83,333.33` 같은 값이 저장되어 월간 비용 12행 합계가 계약 금액과 불일치한다.

**환불은 음수 결제 행으로 남긴다.** 회계 전표와 행이 1:1 로 맞는다. 그래서 금액에 음수 CHECK 를 걸지 않는다. 외화를 기재했으면 통화와 환율도 기재해야 한다(CHECK) — 비면 그 금액이 어떻게 나왔는지 소명할 길이 없다.

`(id, contractId)` 에 유니크를 둔다. 월간 비용이 **같은 계약의** 결제만 가리키도록 복합 외래키를 받쳐 주기 위한 것이다. 그 외래키는 Restrict 이므로 **월간 비용이 물고 있는 결제는 삭제되지 않는다** — "이 행은 남긴다" 는 표시가 조용히 풀리지 않는다.

**하드웨어 구매가는 구매 계약에 연동하고, 계약이 없으면 자산에 개별로 기재한다**(2026-11-24, 03-decisions 7-3). 연동은 `cycle = ONETIME` 계약의 `contract_target.assetId` 다. 한 계약이 여러 대를 덮으면 **대수로 똑같이 나눈 값**이 한 대의 구매가다(원 단위 내림, 나머지는 첫 자산). 연동한 계약이 없을 때만 `asset.purchasePrice` · `purchasedAt` 을 쓴다. **둘 다 있으면 계약이 이긴다** — 화면은 어느 값을 썼는지("계약 연동" · "개별 입력")를 항상 함께 보인다. 대시보드의 하드웨어 비용과 자산 상세의 "구매 정보" 가 이 값을 쓴다(03-flows 13).

환율 고정 시점이 자산 종류마다 다르다.

| 종류 | 고정 시점 |
|---|---|
| IT 자산 | 취득일 |
| 연간 계약 | 갱신일 |
| 월간 자동 결제 | 결제일 |

### fx_rate — 환율 고시

id, date, currency, rate, source, collectedAt

**한국수출입은행 공시 매매기준율**을 날마다 모아 둔다. 유니크 `(date, currency)`.

| 컬럼 | 비고 |
|---|---|
| date | 고시 일자 |
| currency | ISO 4217 세 자리 |
| rate | **매매기준율.** 전신환 매도·매입과 다르다 — 회계 환산에 쓰는 값이다 |
| source | 예: `koreaexim` |
| collectedAt | 수집 시각. 화면에 함께 보여준다 |

주말·공휴일에는 고시가 없다. 그 날짜의 행이 없으면 **직전 영업일 행**을 쓴다.

자동 수집이 끊겨도 이전 수집분이 남아 있으므로 계약 저장은 차단되지 않는다 — 환율 컬럼을 사람이 기재하면 된다. 외부 연동이 끊길 때의 처리는 `docs/design/05-operations.md` 의 외부 연동 테이블을 따른다.

### cpi_rate — 소비자물가 상승률 (2026-12-04, 03-decisions 13-189)

id, period(YYYY-MM), rate, source, collectedAt

한국은행 경제통계시스템(ECOS)의 **소비자물가 전년 동월 대비 상승률(%)**을 달마다 한 행 둔다. 유니크 `period`. 소유 모듈은 cost. 재무 "내년 예상" 이 갱신 기록도 회사 평균도 없을 때 **가장 최근 행**을 쓴다. 수집이 끊기면 마지막 행을 그대로 쓰고 화면에 그 달을 기재한다. 삭제하지 않는다(달마다 한 줄이라 쌓여도 작다).

**연동 계정 `contract.cloudAccountId`**(2026-12-23, 03-flows 38 · 03-decisions 13-344 · 리뷰 R-288) — AWS 계정 ID 12자리, 비면 연동 없음. 월 단위(`MONTHLY`) 계약만 받고, 유일 제약으로 한 계정은 한 계약에만(검사 제약 `contract_cloud_account_id` — 12자리 숫자). 이 컬럼이 있는 계약의 달별 금액을 매일 `cloud_bill` 의 확정 금액으로 채운다(`cost_accrual.autoAt`).

### cost_accrual — 관리용 월간 비용

id, contractId, paymentId?, period(YYYY-MM), amountKrw, note?, autoAt?, autoOff

`autoAt` · `autoOff`(2026-12-23, 03-flows 38 · 리뷰 R-288) — 클라우드 사용료 자동 수집이 그 달 금액을 넣은 시각(화면의 회색 "자동" 태그)과, 사람이 그 자동 금액을 수정했는가. 사람이 수정하면 `autoAt` 을 비우고 `autoOff` 를 켠다 — 다음 수집이 그 달을 덮지 않는다. 계약 금액 · 기간을 변경해 월간 비용을 다시 만들면 결제가 없는 행을 새로 만들므로 두 컬럼도 처음으로 돌아가고, 다음 날 수집이 다시 채운다.

dto 에는 `offRule` 을 하나 더 얹어 보낸다 — 이 행의 금액이 규칙이 만든 값이 아닌 이유다(`NONE` / `AFTER_TERMINATION` / `OUTSIDE_PERIOD`). 저장하지 않고 계약의 기간·해지일과 비교해 계산한다.

원화 금액은 `amount × fxRate`(원화 계약이면 `amount`)를 **계약 개월 수(`contract.months`)** 로 나눈다. 행은 시작 달부터 `months` 개의 달에 하나씩 만든다(2026-11-27, 03-decisions 13-1 — 예전에는 시작 달부터 종료일이 속한 달까지였다). **나누어떨어지지 않는 나머지는 마지막 달에 몰아준다** — 그래야 12행 합계가 계약 금액과 정확히 맞는다. 원에 소수점이 없으므로 달마다 1원씩 불일치하게 둘 수 없다.

| 주기 | 달마다 넣는 값 |
|---|---|
| `MONTHLY` | 월 금액 그대로 |
| `ANNUAL` | 전체 ÷ 계약 개월 수 |
| `ONETIME` | 전체 ÷ 계약 개월 수. **화면에서 색과 필터로 구분해 본다** — 매달 나가는 돈이 아니다 |

일회성 계약을 그 달에 몰지 않는 이유는 월평균이 그 달만 튀어 예산을 읽을 수 없게 되기 때문이다. 대신 **"매달 나가는 돈" 과 섞이지 않게 화면에서 구분한다.**

**계약을 저장할 때 계약 기간 전체를 한 번에 만든다.** 스케줄 작업으로 매월 한 행씩 쌓지 않는다 — 스케줄이 멈추면 별표가 비고, 무엇보다 **내년 예산이 보이지 않는다.** 계약을 수정해 저장하면 그 계약의 기간 행을 다시 만든다. 다만 **금액·기간·계약 개월 수·주기·환율이 변경된 때만** 실행된다 — 항상 실행되면 수동으로 보정한 달이 이름만 수정해도 규칙값으로 돌아간다. 할인·중도 정산 같은 월별 보정은 행을 직접 수정하고 `note` 에 이유를 기재한다.

다시 만들 때 이미 `payment` 가 붙은 행은 남기고, **그 금액을 총액에서 제외한 잔액을 나머지 달에 쪼갠다.** 제외하지 않으면 그만큼 합계가 계약 금액을 넘는다 — 396만원 계약의 1월에 33만원이 붙은 채 120만원으로 수정하면 합계가 143만원이 됐다. 기간이 변경되어 새 기간 밖으로 나간 행은 금액을 그대로 두고 `note` 에 "계약 기간 밖" 을 기재한다. 나간 돈을 장부에서 삭제하지 않는다(03-flows 12).

연 396만원을 3월에 결제하면 `payment` 는 3월에 396만, `cost_accrual` 은 매월 33만이다. 합계는 같지만 달별 값이 다르다. 화면에서 "월간 비용"이라고만 기재하지 않는다.

**단가 플랜을 덮는 계약의 행**(2026-12-01, 03-decisions 13-122 · 13-128 · 리뷰 R-38)은 삭제하지 않고 그대로 둔다 — 비용 계산에서만 제외하고 비교에 쓴다. 계약이 자산이나 다른 소프트웨어를 함께 덮으면 행 금액을 대상 배분대로 나눠 단가 플랜이 있는 소프트웨어의 몫만 제외한다(13-128). 단가를 삭제하면 다시 계약으로 집계한다.

### os_eol — OS 지원 종료일 · ISMS-P 2.10.8

id, product, release, **edition**, label, eolDate, policyLink?, fetchedAt

`endoflife.date` **v1** API(`/api/v1/products/{product}`)에서 월 1회 수집한다. 구 API(`/api/{product}.json`)는 `eol` 이 날짜와 boolean 으로 섞여 와 쓰지 않는다 — `"eol": false` 를 날짜로 읽으면 1970년이 되어 **최신 macOS 가 전부 지원 종료로 판정된다.**

| 컬럼 | v1 응답의 필드 | 비고 |
|---|---|---|
| product | 요청한 제품 | macos / windows / ubuntu |
| release | `releases[].name` 에서 에디션 접미사를 뗀 부분 | `11-24h2-e` → `11-24h2` |
| edition | 그 접미사 | `e` · `w` · `e-lts` · `iot-lts` · `iot` · 빈 값 |
| label | `releases[].label` | `11 24H2 (E)` — 화면 표시용 |
| eolDate | `releases[].eolFrom` | **보안 지원 종료일.** 라벨 문구는 제품마다 다르나 이 컬럼의 뜻은 같다(05-operations) |
| policyLink | `result.links.releasePolicy` | 벤더 문서. 교체 판정을 확인할 때 클릭한다 |

**`eolFrom` 이 null 인 릴리스는 저장하지 않는다.** 종료일이 아직 발표되지 않은 것이며(macOS 26·27 등), 빈 값을 넣으면 "종료일 미정"과 "종료일 없음"을 구분할 수 없다. 없는 행은 판정에서 "조치 없음"으로 떨어진다.

**쓰지 않는 필드.** `eoasFrom`(일반 지원 종료)과 `eoesFrom`(연장 보안 업데이트)은 저장하지 않는다. 판정은 보안 지원 종료 한 지점으로만 한다(03-flows 7).

**에디션은 API 가 주는 모양 그대로 둔다.** `home`·`pro`·`enterprise` 로 변경하지 않는다 — 실제 데이터에 접미사가 없는 릴리스(`10-22h2`, `8.1`, `7-sp1` 등 11건)와 LTSC·IoT 변종(7건)이 있어 세 값으로는 표현되지 않는다. 변경하면 그 18건이 조인에서 빠지거나 다른 릴리스 날짜로 판정된다. `(E)`·`(W)` 가 무엇의 약자인지는 API 문서에 없으므로 `[불확실]`, 화면 라벨도 "(E) 기업용 계열" 처럼 단정하지 않고 기재한다.

### hw_support — 하드웨어 상위 OS 지원 · ISMS-P 2.10.8 · 2.9.7

id, model, maxOs, updatedBy, updatedAt

담당자가 신규 OS 발표 시 수동 갱신. Windows 는 PC 관리 프로그램의 기기 값(`endpoint_status.upgradeEligibility`, 2026-12-26 03-decisions 13-366 ⑦ · 리뷰 R-302)이 앞서고, 기기 값이 없는 기기 · macOS 는 담당자가 기재한다. **등록·수정 화면을 함께 만든다** — 수동 갱신 테이블에 등록 경로를 제외하면 데이터가 들어갈 길이 없다(07-pitfalls 38).

### eol_review — 교체 판정 확인 · ISMS-P 2.10.8 · 2.11.2

id, assetId, verdict, osProduct, osRelease, osEdition, confirmedBy, confirmedAt, note?

**교체 판정은 예산이 걸리므로 벤더 문서로 한 번 확인한 기록을 남긴다**(03-flows 7). `verdict` 는 확인 시점의 판정(`UPGRADE` / `REPLACE`)이다.

OS 세 컬럼은 **확인 당시의 값을 스냅샷으로** 남긴다. 자산의 현재 OS 와 다르면 그 확인은 무효이며 화면에 "재확인 필요" 로 뜬다. OS 를 올려 판정이 변경된 뒤에도 이전 확인이 유효한 것처럼 보이면 교체 예산이 잘못 잡힌다.

자산당 여러 행이 쌓인다. 판정에 쓰는 것은 현재 OS 와 일치하는 가장 최근 행 하나다.

---

## 페이즈 2 (8)

### ip_allowlist — 허용 IP · ISMS-P 2.6.1 · 2.6.2 · 2.5.5

id, cidr, note?, createdBy, createdAt. IPv4 만.

### ip_setting — IP 제한 설정 · ISMS-P 2.6.1 · 2.6.2 · 2.5.5

id(고정 1), enabled, scope, **pendingUntil**, **confirmedAt**, noticeMutedAt, version

`noticeMutedAt` 은 **더 쓰지 않는다**(2026-11-27, 단계 U-12b) — 설정 권유의 "30일 동안 보지 않기" 를 모두가 함께 쓰던 컬럼이다. 03-decisions ⑩ S-14 로 끄기가 사람마다(`user_pref.dismissedGuides`)가 되었다. 컬럼을 삭제하는 것은 앞으로만 가는 마이그레이션 규칙(rulebook 02-data "앞으로만 가는 마이그레이션")대로 따로 한다. → 운영 DB 가 생기기 전이라 한 번에 삭제한다(2026-12-14, 03-decisions 13-237 · 리뷰 R-170).

`pendingUntil` 과 `confirmedAt` 이 15분 유예와 자동 롤백을 담당한다. 잘못 설정해 스스로 잠기는 사고를 차단하는 장치다. **설정이나 목록을 수정할 때마다 `confirmedAt` 을 비우고 `pendingUntil` 을 다시 세운다.** 한 번 확인했다고 영구히 풀리면 장치가 1회용이 된다.

`scope` 는 `SUPERADMIN` 하나다 — 최고 관리자에게 항상 적용하고, **그 밖의 대상은 `ip_restricted_user` 로 더한다**(2026-11-24, 03-decisions 7-8). 대상을 늘리는 길은 이 명단 하나다 — `scope` 에 값을 더하지 않는다. 검사는 지금처럼 비밀번호가 맞은 뒤에 한다. 로그인 전 검사로는 역할을 알 수 없다.

`version` 은 단계 6 에서 더했다. 사람이 수정하는 표이고, 자동 롤백이 같은 행을 수정하므로 둘이 엇갈려도 뒤에 쓴 쪽이 조용히 이기지 않게 한다.

### ip_restricted_user — IP 제한 대상 (2026-11-24, 03-decisions 7-8) · ISMS-P 2.6.1 · 2.6.2 · 2.5.5

userId(기본 키), addedBy, addedAt

최고 관리자가 IP 제한을 더 건 사용자다. 최고 관리자 계정은 이 테이블에 넣지 않는다 — 항상 대상이다. `requireCtx()` 가 `Ctx.ipRestricted` 를 채울 때와 로그인 훅이 읽으므로 **core(`core-auth.prisma`)에 둔다**. 지정 · 해제는 `permission_change`(`IP_RESTRICT`, 사유 필수)와 같은 트랜잭션이다. 계정을 삭제하면 함께 삭제한다(`ON DELETE CASCADE`).

### block — 자동 차단

id, ip, userId?, reason, blockedAt, **permanent**, releasedBy?, **releasedAt?**, version

시간이 지나도 저절로 풀리지 않는다. 사람이 해제하거나 영구로 올린다. `releasedAt` 이 비어 있으면 살아 있는 차단이다. **IP 당 살아 있는 차단은 하나** — 부분 유니크 `(ip) WHERE released_at IS NULL`.

**IP 만 차단한다.** `userId` 는 시도가 겨눈 계정을 기재해 두는 컬럼이고 그 계정을 차단하지 않는다(03-flows 3). `releasedAt` 은 단계 6 에서 더했다 — 03-flows 3 이 "수행자와 시각" 을 요구하는데 시각 컬럼이 없었다.

### device_cookie — 신뢰된 기기

id, userId, tokenHash, label, registeredAt, lastSeenAt

쿠키에는 무작위 토큰을 넣고 표에는 **SHA-256 만** 남긴다(`tokenHash` 유니크). `label` 은 User-Agent 에서 뽑은 브라우저·OS 이름이다. 지문은 수집하지 않는다.

### passkey — 패스키 (Better Auth 패스키 플러그인, 2026-12-23, 03-decisions 13-348 · 리뷰 R-292) · ISMS-P 2.5.3

id, name?, publicKey, userId, credentialID, counter, deviceType, backedUp, transports?, createdAt?, aaguid?

`@better-auth/passkey` 가 요구하는 테이블이다(`prisma/schema/auth.prisma`, 컬럼 이름은 플러그인 그대로). 서명 검증은 플러그인(SimpleWebAuthn)이 한다. `deviceType` · `backedUp` 은 iCloud · Google 동기화 여부로, 저장만 하고 거절 조건으로 쓰지 않는다(화면의 "동기화" 태그). 패스키만으로는 들어올 수 없다 — 기기 등록 키가 함께 맞아야 한다(03-flows 1).

### device_key — 등록 기기 (2026-12-23, 03-decisions 13-348 · 리뷰 R-292) · ISMS-P 2.5.3 · 2.6.3

| 컬럼 | 비고 |
|---|---|
| id | 문자열. **공개키의 JWK 지문**(RFC 7638, SHA-256 · base64url) — 브라우저도 같은 값을 계산하므로 따로 알려 주지 않는다 |
| userId | 등록한 계정. 외래 키 없이 `user.id`(login_lock 과 같은 이유). **계정에 묶는다** — 자산과 연결하지 않는다 |
| publicKey | ECDSA P-256 공개키(JWK 문자열). 비밀키는 브라우저 IndexedDB 에 **추출 불가**(`extractable: false`)로만 있다 |
| label | User-Agent 에서 뽑은 브라우저 · OS 이름(`device_cookie.label` 과 같은 함수). 수정하는 컬럼이 없다 |
| passkeyId | 같은 등록에서 만든 `passkey.id`. 해제할 때 그 패스키도 삭제한다(다른 등록 기기가 같은 패스키를 쓰지 않을 때만) |
| createdAt · lastUsedAt? | 등록 · 마지막 로그인 |
| revokedAt? · revokedBy? | 해제. 삭제하지 않는다 — 해제한 기기는 다시 쓸 수 없고, 같은 브라우저는 새로 등록한다 |

### device_code — 기기 등록 코드 (2026-12-23, 03-decisions 13-348 · 리뷰 R-292) · ISMS-P 2.5.3

id, userId, **codeHash**(SHA-256, 유니크), expiresAt(발급 + 15분), usedAt?, createdBy, createdAt

원문은 저장하지 않는다 — 발급 창에 한 번만 보이고 로그 · 변경 이력에도 남기지 않는다(절대 규칙 9). 한 계정에만 쓰이고 한 번 쓰면 `usedAt` 이 찬다. 같은 계정에 새로 발급하면 그 계정의 쓰지 않은 코드는 모두 만료시킨다. Better Auth 의 `verification` 은 쓰지 않는다 — 그 테이블은 라이브러리가 만들고 삭제하는 값이라 발급자 · 사용 시각을 남길 자리가 없다. 비밀번호 단계를 통과한 표시는 테이블이 아니라 **서명한 쿠키**(`ledger_step`, 10분)다(03-flows 1).

### 접근 통제 표는 core 에 둔다

`ip_allowlist` · `ip_setting` · `ip_restricted_user` · `block` · `device_cookie` · `device_key` · `device_code` 는 `prisma/schema/core-auth.prisma` 에 있다. **`proxy.ts` 와 로그인 훅이 이 표들을 읽기 때문이다** — 단계 1 에서 앞의 둘을 core 에 둔 것과 같은 이유다. `ip-guard` 모듈은 화면과 설정·해제 service 를 갖고, 테이블의 집행(차단·검사·기록)은 `core/app/access` 가 한다. 모듈을 삭제해도 집행은 남는다.

### import_batch — CSV 가져오기

| 컬럼 | 비고 |
|---|---|
| id | uuid |
| filename | 올린 파일 이름 |
| **fileKey** | 원본의 저장 키(`imports/<id>.csv`). 저장소는 `stored_file` 아래 참조. 원본을 삭제하면 null |
| status | `READY`(미리보기) / `APPLIED` / `DISCARDED` / `REVERTED` |
| uploadedBy, uploadedAt | |
| appliedBy?, appliedAt? | |
| rowCount | 데이터 행 수 (머리글 제외) |
| createdCount, updatedCount, unchangedCount, conflictCount, errorCount | 적용 때 확정한 수. 미리보기에서는 비어 있다 |
| revertedBy?, revertedAt? | |
| version | 적용·버림·되돌리기가 겹치지 않게 |

**원본은 1개월, 묶음 행은 3개월 둔다**(단계 7 에서 수정). 원래 "import_batch 와 원본 1개월" 이었는데 되돌리기는 3개월이라, 1개월이 지나면 되돌리기의 입구(가져오기 이력)가 사라졌다.

`s3Key` 를 `fileKey` 로 변경했다 — 원본을 지금은 DB 에 두고(2026-11-07 결정) 나중에 S3 로 옮긴다. 키는 저장소와 무관하게 같다.

### import_conflict — 충돌 기록

id, batchId, **rowNo**, **matchType**, **field**, oldValue, newValue, action

| 컬럼 | 값 |
|---|---|
| matchType | `ASSET_NO_ONLY`(자산번호만 맞음) / `SERIAL_ONLY`(시리얼만 맞음) / `DIFFERENT_ASSETS`(둘이 서로 다른 자산을 가리킴) |
| field | 불일치한 컬럼 — `serial` 또는 `assetNo` |
| action | `SKIPPED` 하나다. **한쪽만 일치는 건너뛰기만**(2026-11-07 결정) |

자산번호와 시리얼을 모두 대조한다. 어느 필드가 불일치했는지까지 보여줘야 사용자가 원인을 찾는다. 충돌은 적용할 때 확정해 남긴다. 형식 오류(없는 분류, 틀린 날짜 등)는 기록하지 않고 미리보기에서만 보인다 — 원본이 있으니 다시 계산할 수 있다.

### stored_file — 파일 저장소 (core)

id, **key**(유일), contentType, size, bytes, createdAt

`core/domain/storage` 의 `FileStore` 인터페이스를 DB 로 구현한 것이다. CSV 원본(단계 7), 첨부·월간 내보내기(단계 8)가 쓴다. **S3 로 옮길 때 이 테이블 대신 S3 구현을 끼우면 되고 호출하는 쪽은 변경되지 않는다**(2026-11-07 결정). 첨부 파일도 같은 인터페이스를 쓴다.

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
| checkedBy?, checkedAt? | 유예 중에 확인해도 여기 기재한다 |
| graceUntil? | 마감 시각 + 1개월. `MISSING` 일 때만 |
| escalatedAt? | 유예가 지나 조사 대상이 된 시각 |

회차를 열 때 **폐기되지 않은 모든 자산**을 항목으로 만든다. 미확인 자산은 1개월 유예 후 **조사 대상으로 승격**되며(`asset.incidentStatus = INVESTIGATING`), 자동으로 분실 확정하지 않는다.

---

## 페이즈 3 (1)

### export_snapshot — 월간 내보내기 · ISMS-P 2.9.4

| 컬럼 | 비고 |
|---|---|
| id | uuid |
| period | `YYYY-MM`. **유일** — 한 달에 한 묶음이다. 있으면 다시 만들지 않는다 |
| fileKey | `FileStore` 의 키. zip 하나 |
| sha256 | zip 전체의 해시. 받은 파일이 그때 만든 것과 같은지 확인한다 |
| size | 바이트 |
| files | jsonb. `[{ name, rows, sha256 }]` — 화면이 zip 을 열지 않고 목록을 보여 준다 |
| hasCost | 계약·비용 파일이 들었는지. 다운로드 정책이 본다(07-permissions) |
| origin | `SCHEDULE` / `CATCH_UP` / `MANUAL` |
| generatedBy? | 수동 생성한 사람. 자동이면 비어 있다 |
| generatedAt | |

매월 1일 09시에 전월 말일 기준으로 묶음 하나를 만든다(03-flows 15). 보관 5년.

**파일마다가 아니라 달마다 한 행이다**(2026-11-08). 처음에는 `kind(current/change/disposed)` 와 `s3Key` 로 파일마다 행을 두었으나, 받는 단위가 묶음이고 파일마다 두면 한 달이 반쯤만 있는 상태가 생긴다. 수정하지 않으므로 `version` 이 없다.

---

## 운영자 화면 점검 뒤 (1)

### feedback — 의견 (2026-12-01, 리뷰 R-46 · 03-decisions 13-71 · 13-75 · 13-111 ~ 13-115)

| 컬럼 | 비고 |
|---|---|
| id | uuid |
| no | 정수, **유일**, 1부터 늘어난다(시퀀스). GitHub 이슈 제목의 `[의견 #n]` 과 알림의 번호다 |
| kind | `BUG` · `DEFECT` · `FEATURE` · `SECURITY`(버그 · 결함 · 기능 요청 · 보안, 13-75) |
| title | 120자까지 |
| happened | 현상(화면 칸 이름, 13-154). 2,000자까지 |
| expected? | 기대 결과(화면 칸 이름, 13-154). 2,000자까지, 비울 수 있다 |
| screenPath? | 발생 화면(화면 칸 이름, 13-154) — 창을 연 화면의 경로(언어 앞머리 · 질의 문자열 · `#` 뒤를 뗀 앱 안 경로, 200자까지). 비울 수 있다 |
| status | `RECEIVED` · `REVIEWING` · `GIT_REGISTERED` · `DONE` · `REJECTED`(접수 · 검토 중 · Git 작업 등록 · 완료 · 반려) |
| rejectReason? | 반려 사유. **반려로 변경할 때 비울 수 없다**(200자까지, 13-113). 다른 상태로 변경하면 비운다 — 지난 사유는 변경 이력에 남는다 |
| issueUrl? | 붙여 넣은 GitHub 이슈 주소. `https://github.com/<FEEDBACK_REPO>/issues/<번호>` 형식만 받는다. 보안 의견에는 두지 않는다 |
| writerUserId | 기재한 로그인 계정(`user.id`). 외래 키를 걸지 않는다 — `notification_inbox` 와 같은 이유(계정을 삭제해도 의견은 남는다) |
| writerJob? | **기재한 때의** 직무 이름. 그때 값을 남긴다 — 나중에 직무가 변경되어도 이슈 본문의 "적은 사람 직무" 가 같다. 직무가 없으면 비고 화면은 "직무 없음" |
| version | 낙관적 잠금 |
| createdAt · updatedAt | |

로그인한 누구나 머리의 "의견 보내기" 창으로 한 행을 만들고, 최고 관리자가 의견함에서 상태를 변경한다(03-flows 24). **`feedback` 모듈(층 1)의 테이블이다** — 기재한 사람의 직무를 `directory`(층 0)의 reads 로 읽는다. 첨부는 두지 않는다.

- 만들기 · 상태 바꾸기 · 이슈 주소 붙이기는 각각 `change_log`(entity `feedback`)에 같은 트랜잭션으로 남긴다 — `FEEDBACK_SUBMITTED` · `FEEDBACK_STATUS_CHANGED` · `FEEDBACK_ISSUE_LINKED`(03-flows 24). 변경 이력의 라벨은 `의견 #n` 이다 — 제목은 기재한 사람의 글이라 라벨에 싣지 않는다.
- **이슈 본문은 저장하지 않는다.** Git 작업 미리보기 · 새 창 주소는 그때마다 이 줄에서 만들고 필터링한다(13-111). 원문은 원장 안에만 있다.
- `GIT_REGISTERED` 인데 `issueUrl` 이 비면 의견함 목록에 "이슈 주소 없음"(13-71). 공개 뒤 자동 조회가 붙일 이슈 번호 · 연결된 PR · 머지 여부는 R-46b 가 컬럼을 더한다(13-115).
- **보관 — 닫힌 의견(완료 · 반려)은 마지막으로 변경된 날(`updatedAt`)로부터 3년이 지나면 삭제한다**(2026-12-01, 03-decisions 13-116). 접수 · 검토 중 · Git 작업 등록은 처리 중이라 삭제하지 않는다. 삭제한 사실은 `change_log` `FEEDBACK_PURGE` 한 행(건수 · 기준일). 작업은 `feedback-cleanup`(05-operations "보관 기간 정리 작업").

---

## 2026-12 결정 뒤 (10)

### log_review — 로그 점검 기록 · ISMS-P 2.9.5 (2026-12-16, 03-decisions 13-241 · 리뷰 R-177)

| 컬럼 | 비고 |
|---|---|
| id | uuid |
| month | `YYYY-MM`(한국 달), **유일** — 점검한 대상 달 |
| result | `OK` · `ISSUE`(이상 없음 · 이상 있음) |
| memo? | 500자까지. `ISSUE` 이면 비울 수 없다 |
| reviewedBy | 저장한 로그인 계정(`user.id`). 외래 키를 걸지 않는다 — `feedback.writerUserId` 와 같은 이유(계정을 삭제해도 기록은 남는다) |
| reviewedAt | 저장 시각 |

`core` 의 테이블이다 — `login_log` 와 같은 자리(로그인 이력 화면 · 권한). 수정하거나 삭제하지 않는다. 저장은 `change_log` `LOG_REVIEW` 와 같은 트랜잭션(03-flows 25).

### pi_access_log — 개인정보 접속기록 · ISMS-P 2.9.4 (2026-12-23, 03-decisions 13-289 · 리뷰 R-243)

| 컬럼 | 비고 |
|---|---|
| id | uuid |
| at | 열람 · 내보낸 시각 |
| userId | 접속자(로그인 계정). 외래 키를 걸지 않는다 — `log_review.reviewedBy` 와 같은 이유 |
| kind | `PEOPLE_LIST`(임직원 목록 열람) · `PERSON_DETAIL`(임직원 상세 열람) · `EXPORT`(가림 끈 즉시 내보내기) |
| personId? | 상세 열람의 대상 사람. 외래 키를 걸지 않는다 — 사람을 삭제하지 않지만(파기는 가림) 기록이 원장에 묶이지 않게 |
| scope? | 200자까지. 목록이면 필터 범위 글, 내보내기면 대상 글. 이름 · 이메일은 넣지 않는다 |
| reason? | `PiExportReason` — `AUDIT`(심사 제출) · `HR`(인사 요청) · `ASSET_AUDIT`(자산 실사) · `OTHER`(기타). 내보내기만 |
| memo? | 500자까지. `OTHER` 이면 비울 수 없다 |
| changeLogId? | 내보내기의 `EXPORT_GENERATED` 행 id(같은 트랜잭션) |

`core` 의 테이블이다. **수정 · 삭제하지 않는다 — DB 권한으로 차단한다**(13-268, `login_log` 와 같다). 보관 1년, 정리 함수 `ledger_purge_log` 로만 삭제한다. 색인 `(at)` · `(userId, kind, at)`(10분 안 다시 열기 판정). 규칙은 03-flows 36.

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

두 테이블 모두 lifecycle 의 테이블이다(`asset` 옆, 자산과 같은 자리). 핵심 자산(가용성 3 · 폐기 아님)인지는 저장하지 않고 자산 점수에서 읽는다(보안 등급을 저장하지 않는 7-2 와 같은 원칙). 목표 안 · 밖도 저장하지 않고 `minutes` 와 지금의 `rto` 로 계산한다. 테스트 기록은 수정하거나 삭제하지 않는다. 자산 이력 `RECOVERY_PLAN` · `RECOVERY_TEST` 와 같은 트랜잭션(03-flows 40). 자산을 삭제하는 길은 없다(폐기는 자산을 남긴다) — 두 테이블도 남는다.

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

lifecycle 의 테이블이다(`asset` 옆, `recovery_test` 와 같은 자리). 수정하거나 삭제하지 않는다. 자산 이력 `SITE_WORK` · 변경 이력 `SITE_WORK` 와 같은 트랜잭션(03-flows 45). 사람 컬럼 둘은 `person` 을 Restrict 로 가리킨다 — 반출 승인자(`asset.carryOutApproverId`)와 같다. 분기 검토(03-flows 26)는 `workedOn` 으로 집계한다 — 색인 (`workedOn`).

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
| switchedAt? | 판정 전에 "실제 사고로 변경" 한 시각(03-flows 8 "훈련 ↔ 실제 변경의 처리", 13-368 ⑤). 차면 판정 대기 테이블 · 연 1회 점검 표에서 빠진다. 행은 삭제하지 않는다 |
| version | 판정 · 변경 때 함께 보내 그 사이 변경된 행을 판정하지 않게 한다 |

loss 의 테이블이다. 자산 컬럼 · 자산 이력은 변경하지 않는다 — 실제 사고 집계(올해 건수 · 판정 대기 원)는 자산을 집계하므로 훈련이 저절로 빠진다. 신고 · 판정은 같은 트랜잭션에서 change_log `INCIDENT_DRILL_REPORT` · `INCIDENT_DRILL_JUDGE`, 훈련 ↔ 실제 변경은 `INCIDENT_DRILL_TO_REAL` · `INCIDENT_DRILL_FROM_REAL`(대상 `incident_drill`). 삭제하지 않는다 — 연 1회 점검(03-flows 26)이 지난 행을 집계한다. 색인 (`reportedAt`).

### violation_case — 보안 위반 조치 · ISMS-P 2.2.6 (2026-12-25, 03-decisions 13-325 · 리뷰 R-277)

| 컬럼 | 비고 |
|---|---|
| id | uuid |
| kind | `ENDPOINT`(PC 보안 미준수) · `CARRY_OVERDUE`(반입 예정일 지남) · `LOAN_OVERDUE`(매체 반납 지남) · `PLEDGE_TRAINING`(서약 · 교육 미이수) — 03-flows 46 "위반 종류" |
| assetId? | 위반한 자산(`asset.id`) — 앞 세 종류 |
| personId? | 위반한 임직원(`person.id`) — `PLEDGE_TRAINING`. **`assetId` 와 `personId` 중 정확히 하나**(DB 검사 제약) |
| openKey? | 열린 행의 키 `종류:대상 id` — 고유. 닫으면 비운다(한 대상 · 한 종류에 열린 행은 하나) |
| detectedOn | 탐지일(한국 날짜, 03-flows 46 "탐지일") |
| resolvedAt? | 위반이 풀린 것을 수집 작업이 본 시각. 비면 열린 행 |
| action? | `NOTICE`(안내) · `EXPLAINED`(소명 받음) · `HR_NOTIFIED`(인사 통보) · `NOT_APPLICABLE`(해당 없음) — 마지막 조치 |
| actionOn? | 조치일(한국 날짜) — 탐지일과 같거나 뒤, 미래는 받지 않음 |
| memo? | 메모 200자 — `NOT_APPLICABLE` 이면 필수(service 가 확인) |
| actedBy? | 조치를 기록한 로그인 계정(`user.id`) |
| actedAt? | 조치를 기록한 시각 |
| createdAt | 행을 만든 시각 |

loss 의 테이블이다. 작업 `violation-sync`(05-operations)가 만들고 닫으며, 사람은 조치 컬럼 넷만 변경한다(change_log `VIOLATION_ACTION`, 같은 트랜잭션). 삭제하지 않는다 — 반기 검토(03-flows 26)가 지난 행을 집계한다. 대상 컬럼 둘은 `asset` · `person` 을 Cascade 로 가리킨다(대상을 삭제하는 것은 보관 기간 정리뿐이다). 색인 (`detectedOn`), (`resolvedAt`).

### periodic_check — 정기 점검 기록 · ISMS-P 2.9.3 · 2.10.2 · 2.5.5 · 2.1.3 (2026-12-17, 03-decisions 13-249 · 리뷰 R-188)

| 컬럼 | 비고 |
|---|---|
| id | uuid |
| task | `MONTHLY_EXPORT` · `RESTORE_REHEARSAL` · `CLOUD_REVIEW` · `ASSET_AUDIT` · `PERMISSION_REVIEW` · `SECRET_ROTATION` · `NETWORK_MAP_REVIEW`(13-253) · `REMOVABLE_MEDIA_REVIEW`(13-255) · `ACCOUNT_REVIEW`(13-259) · `CARRY_REVIEW`(13-256) · `OPS_ACCESS_REVIEW`(13-274) · `TRAINING_REVIEW`(13-284) · `SOFTWARE_REVIEW`(13-285) · `SERVER_OS_UPDATE`(13-312) · `KEY_ROLE_REVIEW`(13-301) · `DR_TEST`(13-302) · `PUBLIC_SERVER_REVIEW`(13-319) · `SECURITY_SYSTEM_REVIEW`(13-314) · `INSTALL_LOCATION_REVIEW`(13-316) · `PROTECTIVE_EQUIPMENT_REVIEW`(13-317) · `SEGREGATION_REVIEW`(13-318) · `WIRELESS_REVIEW`(13-320) · `WORKPLACE_REVIEW`(13-321) · `INTERNET_CONTROL_REVIEW`(13-322) · `VENDOR_SECURITY_REVIEW`(13-323 · 리뷰 R-275) · `SITE_WORK_REVIEW`(13-324 · 리뷰 R-276) · `VIOLATION_REVIEW`(13-325 · 리뷰 R-277)(로그 점검은 `log_review`) |
| period | `YYYY-MM` · `YYYY-Qn` · `YYYY-Hn`(반기, 13-255) · `YYYY`(업무 주기에 맞는 형식). **(task, period) 유일** |
| result | `OK` · `ISSUE` |
| memo? | 500자까지. `ISSUE` 이면 비울 수 없다 |
| counts? | `ACCOUNT_REVIEW`(13-259) — 저장 시점 `{accounts, adminOnly, needsCheck}` 숫자 셋, `TRAINING_REVIEW`(13-284) — 저장 시점 재직자의 올해 `{completed, missing}` 숫자 둘, `SOFTWARE_REVIEW`(13-285) — 저장 시점 `{software, noReview, conditional}` 숫자 셋, `KEY_ROLE_REVIEW`(13-301 · 리뷰 R-255) — 저장 시점 주요 직무자(1등급 직무의 재직 · 휴직자) 수 · 1등급 직무 수 `{people, roles}` 숫자 둘, `DR_TEST`(13-302 · 리뷰 R-256) — 저장 시점 핵심 자산 · 복구 계획 없음 · 테스트 기록 없음 · 테스트 1년 지남 · 목표 밖 수 `{core, none, untested, stale, over}` 숫자 다섯, `PUBLIC_SERVER_REVIEW`(13-319 · 리뷰 R-271) — 저장 시점 외부 공개 자산 · 관리 포트 열림 수 `{servers, wide}` 숫자 둘, `INSTALL_LOCATION_REVIEW`(13-316 · 리뷰 R-268) — 저장 시점 위치별 대수 `{locations: [{name, protectedZone, count}], unassigned}`(이름 순, `protectedZone` 은 true · false · null), `WIRELESS_REVIEW`(13-320 · 리뷰 R-272) — 저장 시점 무선 AP · 약한 설정 수와 용도별 수 `{aps, weak, workAps, workWeak, guestAps, guestWeak}` 숫자 여섯(json), `WORKPLACE_REVIEW`(13-321 · 리뷰 R-273) — 저장 시점 공용 기기 대수와 공용 PC 의 보안 상태 `{devices, pcs, printers, others, uncollected, noncompliant}`(json — 뒤 둘은 PC 관리 프로그램 연동이 없으면 null). 다른 업무는 비운다 `SEGREGATION_REVIEW`(13-318 · 리뷰 R-270) — 저장 시점에 그 반기를 센 `{superadmins, kinds, byActor}` — 지금 최고 관리자 수, 종류마다의 건수 `kinds = {DISPOSE, PERMISSION, LEFT, PURGE, IMPORT_REVERT, SELF_REQUEST}`, 처리자(`user.id`, 없으면 null)마다의 건수 `byActor = [{kind, actor, count}]`(1건 이상만). `INTERNET_CONTROL_REVIEW`(13-322 · 리뷰 R-274) — 저장 시점 대상자 수 · 대상 단말(PC) 수 · 배정된 PC 가 없는 대상자 수 `{people, devices, noDevice}` 숫자 셋. · `VENDOR_SECURITY_REVIEW`(13-323 · 리뷰 R-275) — 저장 시점 유효 계약 수 · 일회 구매 수 · 결과별 수 · 확인 1년 지남 수 `{contracts, onetime, included, general, notNeeded, none, unrecorded, stale}` 숫자 여덟 · `SITE_WORK_REVIEW`(13-324 · 리뷰 R-276) — 저장 시점에 그 분기를 센 작업 수 · 외부 업체 작업 수 · 종류마다의 수 `{works, vendor, byKind: {INSPECT, PART, CONFIG, INSTALL, OTHER: {count, vendor}}}` · `VIOLATION_REVIEW`(13-325 · 리뷰 R-277) — 저장 시점에 그 반기를 센 종류마다의 탐지 · 조치 수 `{violations: {ENDPOINT, CARRY_OVERDUE, LOAN_OVERDUE, PLEDGE_TRAINING: {detected, acted}}}`(03-flows 26 "보안 위반 조치 검토 줄") |
| items? | `SECURITY_SYSTEM_REVIEW`(13-314 · 리뷰 R-266) · `PROTECTIVE_EQUIPMENT_REVIEW`(13-317 · 리뷰 R-269) · `INTERNET_CONTROL_REVIEW`(13-322 · 리뷰 R-274)만 — 인터넷 접속 통제 확인은 행마다 그 시점 대상 이유("1등급 직무" · "내보내기 권한")를 `kind` 에 더한다 — 완료 창에 보인 사용자 이름은 남기지 않는다(개인정보는 원장에만). 저장 시점 대상 자산마다 `{assetId, assetNo, name, result, memo}` 의 배열(json). 보호설비 점검은 행마다 그 시점 종류 `kind` 를 더한다. `result` 는 `OK` · `ISSUE`, `memo` 는 `ISSUE` 이면 비울 수 없고 500자까지. 자산번호 · 이름은 그 시점 값을 그대로 남긴다(뒤에 변경되어도 기록은 그대로). 다른 업무는 비운다 |
| reviewerId? | `SEGREGATION_REVIEW`(13-318 · 리뷰 R-270)만 — 검토한 사람(`person.id`). 외래 키 없음(아래 checkedBy 와 같은 이유 — 기록은 사람이 파기돼도 그대로 남는다). 다른 업무는 비운다 |
| via? | 자동 완료의 출처 `AUDIT`(실사 회차 마감) · `NETWORK_MAP`(구성도 새 버전 저장) · `TRAINING_IMPORT`(교육 이수 가져오기). 직접 기록은 비운다(2026-12-29, 13-385 · 리뷰 R-317). 마이그레이션이 기존 교육 이수 자동 기록을 `change_log` 의 `after.via = "import"` 로 식별해 채운다 |
| checkedBy | 저장한 로그인 계정(`user.id`). 외래 키 없음 — `log_review.reviewedBy` 와 같은 이유 |
| checkedAt | 저장 시각 |

`core` 의 테이블이다 — `log_review` 옆. 수정하거나 삭제하지 않는다. 저장은 `change_log` `PERIODIC_CHECK` 와 같은 트랜잭션(03-flows 26).

### periodic_check_target — 정기 점검 대상 판정 기록 (2026-12-23, 03-decisions 13-346 · 리뷰 R-278)

| 컬럼 | 비고 |
|---|---|
| task | 기본 키. `TARGETED_CHECKS`(core/slots.ts) 가운데 하나 |
| lastAbsentAt | 대상이 없다고 마지막으로 확인한 시각. 매일 00:05(KST) 작업 `check-targets` 가 대상이 없을 때만 덮어쓴다 |

`core` 의 테이블이다 — `periodic_check` 옆. 업무 수만큼의 행이고 삭제하지 않는다. 판정 보조 기록이라 `change_log` 를 남기지 않는다. 대상 기간 P 의 행은 지금 대상이 있고 `lastAbsentAt` 이 없거나 P 의 시작보다 앞일 때만 보통 행으로 그린다(13-326 ① "다음 기간부터").

### network_map_version — 네트워크 구성도 버전 · ISMS-P 2.6.1 (2026-12-17, 03-decisions 13-253 · 리뷰 R-191)

| 컬럼 | 비고 |
|---|---|
| id | uuid |
| version | 1 부터 하나씩 늘어나는 정수. **유일** — 가장 큰 값이 현재 버전 |
| fileKey | `FileStore` 의 키(PNG · PDF · draw.io 원본) — 지금은 `stored_file`, 나중에 S3. 첨부(`attachment.fileKey`)와 같은 형식(2026-12-17 리뷰 R-191 — `FileStore` 인터페이스가 키만 알아 `stored_file.id` 대신 키를 기재한다) |
| filename | 올린 파일 이름(경로를 뗀 것, 200자). 확장자로 형식을 구분하고 화면 · 다운로드 이름에 쓴다 |
| size | 바이트 수 |
| note | 변경된 점 한 행. 200자까지, 비울 수 없다 |
| uploadedBy | 올린 로그인 계정(`user.id`). 외래 키 없음 — `log_review.reviewedBy` 와 같은 이유 |
| uploadedAt | 저장 시각 |

`asset-map` 모듈의 테이블이다. 수정하거나 삭제하지 않는다(버전 이력이 증적). 저장은 `change_log` `NETWORK_MAP_UPLOAD` 와 같은 트랜잭션(03-flows 27).


### install_location — 설치 위치 목록 (2026-12-24, 03-decisions 13-316 · 리뷰 R-268 — ISMS-P 2.4.3)

lifecycle 의 테이블. 속성 `install_location` 의 값(위치 이름)을 선택하는 목록(03-flows 26 "설치 위치 목록").

| 컬럼 | 내용 |
|---|---|
| id | uuid |
| name | 60자, 비울 수 없음, 겹칠 수 없음. 자산 `attrs.install_location` 에 이 글이 그대로 들어간다 — 이름을 변경하면 같은 트랜잭션에서 그 자산들의 값도 변경한다 |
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

### security_pledge — 보안 서약 기록 · ISMS-P 2.2.3 (2026-12-20, 03-decisions 13-284 · 리뷰 R-238)

| 컬럼 | 비고 |
|---|---|
| id | uuid |
| personId | `person.id` |
| signedOn | 서약일(한국 날짜). 미래 날짜는 받지 않는다 |
| fileKey? · filename? · size? | 서약서 파일(FileStore 키 `pledges/<id>`, 10MB 까지). 없으면 날짜만. 자동 수집은 서명본(10MB 를 넘으면 날짜만) |
| source | 출처 `MANUAL`(정보 수정에서 기록 · 첨부) · `SYNC`(자동 수집, 13-290 · 리뷰 R-244). 기본 `MANUAL` — 화면은 서약일의 title 에만 기재한다(03-flows 34) |
| provider? · externalId? | 자동 수집 행만 — 공급자 `DOCUSIGN` · 공급자 쪽 식별자(봉투 id `:` 서명자 id, 80자). **(provider, externalId) 유일** — 같은 서명을 두 번 넣지 않는다 |
| createdBy | 기록한 로그인 계정(`user.id`). 자동 수집 행은 `system` |
| createdAt | 기록 시각 |

`directory` 모듈의 테이블이다. 서약할 때마다 한 행을 더하고(다시 서약해도 지난 행은 남는다) 화면은 서약일이 가장 늦은 행을 보인다. 사람을 파기하면 행과 파일을 함께 삭제한다(03-flows 9). 저장은 `change_log` `PERSON_PLEDGE` 와 같은 트랜잭션.

### training_completion — 보안 교육 이수 기록 · ISMS-P 2.2.4 (2026-12-20, 03-decisions 13-284 · 리뷰 R-238)

| 컬럼 | 비고 |
|---|---|
| id | uuid |
| personId | `person.id` |
| completedOn | 이수일(한국 날짜). **(personId, completedOn) 유일** — 같은 행을 두 번 가져와도 한 행 |
| source | 출처 `IMPORT`(이수 명단 가져오기) · `SYNC`(자동 수집, 13-290 · 리뷰 R-244). 기본 `IMPORT`. 같은 (사람, 이수일) 행이 이미 있으면 먼저 넣은 출처가 남는다 |
| provider? | 자동 수집 행만 — 공급자 `XAPI` |
| createdBy | 가져온 로그인 계정(`user.id`). 자동 수집 행은 `system` |
| createdAt | 가져온 시각 |

`directory` 모듈의 테이블이다. 해마다 행이 쌓여 연도별 이수 이력이 남는다(사람 컬럼 하나로 두면 지난해 기록이 덮인다). "올해 미이수" 는 이수일이 한국 날짜 올해인 행이 없다는 뜻이다. 사람을 파기하면 함께 삭제한다. 가져오기는 `change_log` `TRAINING_IMPORT`(건수만) 한 행.

### training_sync_run — 보안 교육 이수 · 서약 자동 수집 실행 (2026-12-23, 03-decisions 13-290 · 리뷰 R-244)

| 컬럼 | 비고 |
|---|---|
| id | uuid |
| kind | `TRAINING`(보안 교육 이수) · `PLEDGE`(보안 서약) |
| provider | `XAPI` · `DOCUSIGN` |
| startedAt | 실행 시각 |
| ok | 성공 여부 |
| received · matched · added · unknown | 받은 기록 수 · 원장 사람과 맞춘 수 · 새로 넣은 행 수 · 등록되지 않은 이메일 수(서로 다른 이메일). **건수만** 남긴다 |
| failReason? | 실패 이유 코드 `CONFIG` · `AUTH` · `HTTP` · `NETWORK` · `PARSE` — 응답 본문 · 주소 · 자격은 기재하지 않는다(절대 규칙 9) |

`directory` 모듈의 테이블이다. 외부 연동 줄 "보안 교육 이수" · "보안 서약" 의 "마지막 수집 · 수집 실패 · n일" 이 읽는다. 1년 뒤 삭제한다(종류마다 하루 한 행).

### training_sync_unknown — 자동 수집에서 등록되지 않은 이메일 (2026-12-23, 03-decisions 13-290 ④ · 리뷰 R-244)

| 컬럼 | 비고 |
|---|---|
| id | uuid |
| kind | `TRAINING` · `PLEDGE` |
| email | 공급자가 준 이메일(소문자, 320자). **(kind, email) 유일** |
| firstSeenAt | 처음 보인 실행 시각 — 30일이 넘으면 매월 로그 점검 줄 건수에 더한다(13-249) |
| count | 마지막 실행에서 그 이메일의 기록 수 |

`directory` 모듈의 테이블이다. 수집이 성공할 때마다 **같은 트랜잭션에서 그 종류의 목록을 다시 쓴다** — 이번 실행에 다시 보인 이메일은 `firstSeenAt` 을 두고 `count` 만 변경하고, 보이지 않은 이메일(원장에 추가됐거나 기간 밖)은 삭제한다. 그래서 따로 삭제하는 작업이 없다. 화면은 외부 연동 줄을 보는 최고 관리자에게만 가린 이메일로 보이고 원문은 title 에만 둔다(13-290 ④).

### access_location — 접속 위치 기록 (2026-12-17, 03-decisions 13-257 · 리뷰 R-195)

| 컬럼 | 비고 |
|---|---|
| id | uuid |
| at | 접속 일시(원격 접속 기록 CSV 의 값, 한국 시각으로 저장) |
| personId | `person.id` |
| assetId? | `asset.id` — CSV 에 자산번호 · 기기 이름이 있고 찾았을 때만 |
| ip | 출발지 공인 IP(문자열). 1년 뒤 행 단위로 삭제한다 |
| country? · city? | IP 위치 DB 로 변경한 값. 판정 불가면 비움 |
| workLocationId? | 그 일시의 근무지(가져올 때 복사 — 나중에 근무지를 변경해도 판정이 흔들리지 않게) |
| abroad | 해외 여부(기본 false). 가져올 때 `country` 를 그 일시 근무지의 나라와 비교해 정한다 — 근무지가 없으면 `KR` 기준. 기록 탭 "해외" 필터와 가져오기 건수 행의 기준 |
| status | `OK` · `UNCONFIRMED` · `UNKNOWN`(판정 불가) · `REVIEWED` |
| reviewResult? · reviewMemo? · reviewedBy? · reviewedAt? | 확인. 결과 `APPROVED` · `ISSUE`, `ISSUE` 면 메모 필수(500자). `reviewedBy` 는 `user.id`, 외래 키 없음 |
| source | `RemoteAccessSource` — `VPN` · `SECURE_ACCESS`(보안 접속 서비스). 원격 접속 기록을 내보낸 제품의 종류(2026-12-20, 03-decisions 13-281 · 리뷰 R-235). 가져오기 첫 단계에서 선택하고 그 파일의 모든 행에 같은 값. 기본 `VPN` — 출처를 두기 전 기록은 모두 VPN 기록이었다 |
| importBatchId | 적용마다 만든 묶음 값(uuid). `import_batch` 와 연결하지 않는다 — 13-240 임직원 가져오기와 같이 파일을 남기지 않는다 |

(personId, at, ip) 유일. `ip-guard` 모듈(층 2 — 자산 · 임직원을 함께 읽음)의 테이블이다. `work_location` 은 `directory`(층 0). 화면 조각은 임직원 상세(`person.detail`) · 자산 상세에 끼운다.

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

일련번호(`asset.serial`)로 짝을 맞춘다. 업그레이드 세 컬럼은 같은 수집이 `metricDevices`(엔드포인트 분석 — 13-366 ①)에서 받아 덮어쓴다. 그 요청만 실패한 날은 세 컬럼을 그대로 둔다(판정 그대로). 매일 수집이 덮어쓴다 — 지난 값은 남기지 않고, OS · 암호화가 변경되면 자산 이력(`asset_event` `ENDPOINT_SYNC`, `source = system`)에 이전 → 새를 남긴다. `core` 의 테이블이다 — 자산과 같은 자리.

### domain_check — 도메인 · 인증서 자동 확인 상태 (2026-12-20, 03-decisions 13-283 · 리뷰 R-237)

| 컬럼 | 비고 |
|---|---|
| assetId | `asset.id`, **PK** — 자산당 한 행. 행이 없으면 켜짐으로 본다(매일 확인이 처음 실행될 때 만든다) |
| auto | 자동 확인 켜짐(기본 `true`). 등록 · 수정 양식의 체크 컬럼 |
| rdap? | 최상위 도메인의 RDAP 서버가 있는가. 없음(`false`)이면 도메인 만료일은 직접 입력. 모르면 비움 |
| checkedAt? | 마지막으로 확인을 시도한 시각 — 상세 머리 행 "자동 확인 · yyyy/mm/dd" |
| okAt? | 마지막으로 모두 읽은 시각 |
| failSince? | 이어진 실패의 첫날 시각 — 하루라도 모두 성공하면 비움. 사흘 이상이면 "확인 실패 · n일" |
| failReason? | 마지막 실패 사유 코드 `NAME` · `PRIVATE` · `DNS` · `TLS` · `RDAP` · `PARSE` — 주소 · 응답은 기재하지 않는다 |

날짜 값은 이 테이블이 아니라 자산 속성(`ssl_expires` · `domain_expires`)에 있다 — 곧 만료 · 상세 · CSV 가 같은 값을 본다. 변경되면 자산 이력 `DOMAIN_CHECK`. `core` 의 테이블이다 — 자산과 같은 자리. 자산당 한 줄이라 삭제하지 않는다.

### endpoint_collect_run — PC 보안 상태 수집 실행 (2026-12-20, 03-decisions 13-278 · 리뷰 R-231)

| 컬럼 | 비고 |
|---|---|
| id | uuid |
| provider | `INTUNE` · `JAMF` |
| startedAt | 실행 시각 |
| ok | 성공 여부 |
| devices · matched · changed · noncompliant · unmatched | 받은 기기 수 · 원장과 맞춘 수 · OS 나 암호화가 변경된 수 · 미준수 수 · 원장에 없는 기기 수. 원장에 없는 기기는 **건수만** 남긴다(일련번호 · 이름을 기재하지 않는다) |
| failReason? | 실패 이유 코드 `CONFIG` · `AUTH` · `HTTP` · `NETWORK` · `PARSE` — 응답 본문 · 주소 · 자격은 기재하지 않는다(절대 규칙 9) |

`core` 의 테이블이다. 외부 연동 줄의 "마지막 수집 시각 · 수집 실패 · n일" 이 읽는다. 1년 뒤 삭제한다(하루 한 행).

### cloud_resource — 클라우드 자원 목록 · ISMS-P 2.1.3 (2026-12-20, 03-decisions 13-280 · 리뷰 R-233)

| 컬럼 | 비고 |
|---|---|
| provider · resourceId | **PK** 함께. 공급자 `AWS` 와 자원 ID(ARN 의 마지막 컬럼 — 예 `i-0a1b2c3d4e5f`, 버킷 이름) |
| arn | 공급자가 준 전체 식별자 |
| resourceType | 공급자가 준 종류 그대로(예 `ec2:instance` · `s3:bucket`). 화면은 앞부분을 "서버 · 저장소 · DB …" 로 변경해 기재한다 |
| region | 리전. 리전이 없는 자원은 `global` |
| accountId | 자원이 속한 계정 번호 |
| tags | 태그 `{ 키: 값 }`. 결과 표의 태그 칸과 일괄 등록의 이름(`Name` 태그)이 읽는다 |
| firstSeenAt · lastSeenAt | 처음 · 마지막으로 목록에 보인 시각 |

매일 대조가 성공하면 그날 목록으로 **변경해 쓴다** — 목록에서 사라진 자원은 삭제한다(지난 목록은 남기지 않는다. 대조 결과는 `cloud_sync_run` 건수로 남는다). 원장 자산과의 짝은 클라우드 분류 템플릿의 속성 `resource_id`(자원 ID, 03-flows 23)로 맞춘다 — 짝이 없는 행이 결과 화면의 "새로 생김" 이다. `core` 의 테이블이다.

### cloud_missing — 목록에 없음 표시 (2026-12-20, 03-decisions 13-280 · 리뷰 R-233)

| 컬럼 | 비고 |
|---|---|
| assetId | `asset.id`, **PK**. 자산을 삭제하면 함께 삭제한다 |
| since | 처음 "목록에 없음" 이 된 대조 시각 |

속성 `resource_id` 가 있고 폐기하지 않은 자산 중 그날 목록에 그 자원 ID 가 없는 자산 한 행. 매일 대조가 다시 계산해 변경해 쓴다 — 다음 대조에서 다시 보이면 삭제한다(태그가 사라진다). 자동 폐기는 하지 않는다(기존 폐기 흐름). `core` 의 테이블이다 — 자산 목록 태그 · 필터 · 상세 머리가 읽는다.

### cloud_link_dismiss — 연결 후보에서 뺀 짝 (2026-12-24, 03-flows 31 · 03-decisions 13-313 · 리뷰 R-265)

| 컬럼 | 비고 |
|---|---|
| resourceId | 자원 ID. (resourceId, assetId) **PK** |
| assetId | `asset.id`. 자산을 삭제하면 함께 삭제한다 |
| at | 제외한 시각 |

클라우드 목록 대조 결과의 연결 후보 확인 창에서 "다른 자원" 을 클릭한 짝 한 행 — 그 자산을 그 자원의 후보로 다시 보이지 않는다. 다른 자산은 여전히 후보가 될 수 있다. 화면 표시만 변경하는 값이라 이력은 남기지 않는다. `core` 의 테이블이다 — 자산과 같은 자리. 행이 자원 하나 · 자산 하나라 삭제하지 않는다.

### cloud_sync_run — 클라우드 목록 대조 실행 (2026-12-20, 03-decisions 13-280 · 리뷰 R-233)

| 컬럼 | 비고 |
|---|---|
| id | uuid |
| provider | `AWS` |
| startedAt | 실행 시각 |
| ok | 성공 여부 |
| resources · added · missing · same · errors | 받은 자원 수 · 새로 생김 · 목록에 없음 · 그대로 · 오류 건수. 오류는 자원 ID 를 읽지 못한 자원과 같은 자원 ID 를 둘 이상의 자산이 가진 경우 |
| failReason? | 실패 이유 코드 `CONFIG` · `AUTH` · `HTTP` · `NETWORK` · `PARSE` — 응답 본문 · 주소 · 자격 · 역할 ARN 은 기재하지 않는다(절대 규칙 9) |
| kind | `RESOURCES`(목록 대조) · `BILL`(사용료 수집, 리뷰 R-288) · `BACKUP`(백업 시각 수집, 리뷰 R-291) · `EXPOSURE`(외부 공개 판정, 리뷰 R-271 — `resources` 에 판정한 자원 수, `added` 에 외부 공개 수) · `MAP`(구성도 수집, 리뷰 R-294 — `resources` 에 그린 자원 수, `missing` 에 넣지 못한 자원 수, `errors` 에 읽지 못한 행). 검사 제약. 사용료 수집 행은 `resources` 에 받은 행 수, `added` 에 계정 수 |

`core` 의 테이블이다. 결과 화면 머리의 "yyyy/mm/dd HH:mm 자동 대조" · 건수와 외부 연동 줄이 읽는다. 1년 뒤 삭제한다(하루 한 행).

### cloud_map — 클라우드 네트워크 구성도 (2026-12-24, 03-flows 43 · 03-decisions 13-350 · 리뷰 R-294)

| 컬럼 | 비고 |
|---|---|
| provider | 기본키. `AWS` |
| collectedAt | 마지막으로 성공한 수집 시각 |
| map | jsonb — 그리는 데 쓰는 컬럼만 정리한 자원 목록(버전 번호 `v: 1`). VPC(ID · 대역 · 이름) · 서브넷(ID · VPC · 대역 · 가용 영역 · 이름 · 공개 여부) · 인터넷 게이트웨이 · NAT 게이트웨이 · 피어링(두 VPC) · 서버(인스턴스 ID · 이름 · 서브넷 · 사설 IP · 공인 IP 유무 · 보안 그룹) · 로드 밸런서(자원 ID · 이름 · 인터넷 연결 · 서브넷 · 보안 그룹 · 대상 서버) · DB(자원 ID · 이름 · 공개 접속 · 서브넷 · 보안 그룹) · 보안 그룹(ID · VPC · 이름 · 인바운드 규칙의 출발 — 보안 그룹 ID 또는 주소 대역 · 포트). 이름은 태그 `Name` 하나만, 120자. 응답 본문 · 다른 태그는 담지 않는다 |
| unplaced | jsonb — 그림에 넣지 못한 자원(자원 ID · 종류 · 이유 `UNSUPPORTED` · `NO_PLACE` · `DENIED`) |

매일 `cloud-map` 이 그날 자원 목록의 리전마다 읽어 **변경해 쓴다**(실패하면 그대로 두고 `cloud_sync_run` kind `MAP` 에 이유 코드). 배치 · 화살표 · 묶음은 저장하지 않고 화면을 그릴 때 계산한다 — 같은 저장분은 언제 그려도 같은 그림이다. jsonb 는 DB 가 형식을 검사하지 않으므로 쓰기 전 service 가 형식을 확인한다(rulebook 02-data). 자산과는 속성 `resource_id` 로 맞춘다(그릴 때). `core` 의 테이블이다. 매일 변경해 쓰므로 따로 삭제하지 않는다.

### cloud_backup — 클라우드 자원의 마지막 백업 (2026-12-23, 03-flows 40 · 03-decisions 13-302 보완 · 리뷰 R-291)

| 컬럼 | 비고 |
|---|---|
| provider · resourceArn | 묶음 기본키. AWS Backup `ListProtectedResources` 의 `ResourceArn` |
| lastBackupAt | `LastBackupTime`(UTC) |
| fetchedAt | 받은 시각 |

매일 `cloud-backup` 이 `cloud_resource` 에 있는 리전마다 받아 그날 것으로 **변경해 쓴다**(실패하면 그대로 두고 `cloud_sync_run` kind `BACKUP` 에 이유 코드). 자산과는 `cloud_resource.arn` 으로 맞춘다 — 핵심 자산 복구 계획 구획의 "마지막 백업" 행이 읽는다. `core` 의 테이블이다. 매일 변경해 쓰므로 따로 삭제하지 않는다.

### cloud_exposure — 클라우드 자원의 외부 공개 판정 (2026-12-24, 03-flows 42 · 03-decisions 13-319 · 리뷰 R-271)

| 컬럼 | 비고 |
|---|---|
| provider · resourceId | 묶음 기본키. 자원 ID — EC2 는 인스턴스 ID, 로드 밸런서 · RDS 는 ARN 의 마지막 컬럼(31 의 대조 키와 같다) |
| kind | `EC2` · `LB` · `RDS`. 검사 제약 |
| address? | 공인 IP(EC2, 여럿이면 앞 하나) 또는 접속 끝점 이름(로드 밸런서 · RDS). 255자 |
| openPorts | text[] — 모든 주소에 열린 포트 "443" · "8000-8100" · "*"(모든 포트). 정렬 · 중복 없음 |
| exposed | 외부 공개 판정(03-flows 42 규칙). 거짓이면 근거 줄 "공인 IP" 만 |
| wide | 관리 · DB 포트가 모든 주소에 열렸는가(주황) |
| checkedAt | 판정한 시각 |

매일 `cloud-exposure` 가 그날 자원 목록의 리전마다 읽어 **변경해 쓴다**(공인 IP 도 공개 접속도 없는 자원은 행이 없다. 실패하면 그대로 두고 `cloud_sync_run` kind `EXPOSURE` 에 이유 코드). 자산과는 속성 `resource_id` 로 맞춘다. 같은 트랜잭션에서 판정이 생기거나 풀린 자산에 `asset_event` `PUBLIC_EXPOSURE`. `core` 의 테이블이다. 매일 변경해 쓰므로 따로 삭제하지 않는다.

### public_candidate — 클라우드 밖 서버의 외부 공개 후보 (2026-12-24, 03-flows 42 · 03-decisions 13-319 ② · 리뷰 R-271)

| 컬럼 | 비고 |
|---|---|
| assetId · ip | 묶음 기본키. 자산을 삭제하면 함께 삭제한다(`ON DELETE CASCADE`) |
| state | `PENDING`(후보) · `CONFIRMED`(확인) · `DISMISSED`(아님). 검사 제약 |
| foundAt | 처음 업로드 시각 |
| decidedAt? · decidedBy? | 확인 · 아님을 클릭한 시각 · 사용자(`user.id`) |

도메인 확인(`domain-check`)이 이름을 풀어 얻은 공인 IP 를 자산 속성 `mgmt_ip` 와 맞춰 올린다. `DISMISSED` 행은 남겨 같은 후보를 다시 올리지 않는다. 확인 · 아님은 같은 트랜잭션에 `asset_event` `PUBLIC_CANDIDATE`. `core` 의 테이블이다 — 자산과 같은 자리.

### cloud_bill — 클라우드 계정별 달 금액 (2026-12-23, 03-flows 38 · 03-decisions 13-342 · 리뷰 R-288)

| 컬럼 | 비고 |
|---|---|
| provider · accountId · period | 묶음 기본키. 계정 ID 는 12자리 숫자(검사 제약), period 는 `YYYY-MM`(UTC 달 — Cost Explorer 달력) |
| amount | `Decimal(14,2)` — 공급자 통화 그대로(세금 · 크레딧 · 환불 포함 합계) |
| currency | 세 글자 통화 |
| estimated | 그 달이 아직 추정인가(`Estimated`). 참이면 계약 달별 금액에 넣지 않는다 |
| fetchedAt | 받은 시각 |

`core` 의 테이블이다. 매일 수집이 최근 13개월 범위를 **변경해 쓴다**(그보다 오래된 달은 남긴다). cost 모듈은 읽기 인터페이스(`cloudBillsOf`)로만 읽는다.

### cloud_account — 클라우드 계정 (2026-12-23, 리뷰 R-288)

| 컬럼 | 비고 |
|---|---|
| provider · accountId | 묶음 기본키. 12자리 숫자 |
| alias? | 조직 계정 이름(`ListAccounts`, 관리 계정 자격일 때만). 못 읽은 날은 전에 읽은 값을 남긴다 |
| firstSeenAt · lastSeenAt | 처음 · 마지막으로 청구에 보인 시각 |

계약 등록 · 수정의 "연동 계정" 선택 컬럼과 "연결할 계약 없음 · 계정 n개" 한 행이 읽는다. `core` 의 테이블이다.

### cloud_credential — 읽기 연결 접근 키 (2026-12-23, 03-decisions 13-342 ③ ④ · 리뷰 R-288)

| 컬럼 | 비고 |
|---|---|
| provider | 기본키. 공급자 하나에 한 행 |
| sealed | 접근 키 ID · 비밀 접근 키의 AES-256-GCM 암호문(`v1.<키 지문>.<iv>.<태그>.<본문>`, `core/infra/secret-box`). 평문은 어느 컬럼에도 없다 |
| keyIdTail | 접근 키 ID 끝 4자리 — 화면 · 변경 이력에 보이는 것은 이것뿐 |
| savedAt · savedBy? | 저장 시각 · 저장한 계정 id |
| missing | 저장 때 연결 확인에서 권한이 없던 동작 이름(예 `ce:GetCostAndUsage`) |

AWS 밖 설치처만 쓴다(인스턴스 역할이 있으면 저장을 받지 않는다). 최고 관리자만 쓰고 삭제한다. `core` 의 테이블이다.

### deploy_record — 운영 배포 기록 · ISMS-P 2.8.6 · 2.9.1 (2026-12-22, 03-decisions 13-304 · 리뷰 R-258)

| 컬럼 | 비고 |
|---|---|
| id | uuid |
| at | 기록 시각 — 배포가 끝난(성공 또는 실패가 정해진) 시각 |
| commit | 배포한 커밋. 소문자 16진수 7 ~ 40자 — 이미지 태그(CI 는 커밋 전체 40자)와 같다 |
| pr? | 그 커밋을 main 에 넣은 PR 번호. CI 가 병합 커밋 제목("Merge pull request #n …")에서 읽는다. 병합 커밋이 아니면(직접 푸시 · 수동으로 실행한 배포) 비운다 |
| result | `OK` · `FAIL` |
| restored | 이전 버전으로 자동 복귀했나. 요청을 새 컨테이너로 넘겼다가 nginx 를 거친 헬스체크가 실패해 이전 컨테이너로 되돌렸을 때만 참이다. 넘기기 전에 멈춘 실패(역할 · 마이그레이션 · 새 컨테이너 헬스체크)는 이전 컨테이너가 그대로 받았으므로 거짓 |
| stage? | 실패한 단계 `ROLES` · `MIGRATE` · `HEALTH` · `NGINX`(05-operations "배포 기록과 성공 알림"). 성공이면 비운다 |
| version? | 기록을 남긴 컨테이너의 앱 버전(`package.json` version, 예 `0.2.0`). 성공이면 새로 실행한 버전, 실패면 그대로 요청을 받는 버전이다. 이 컬럼이 생기기 전(2026-12-22 리뷰 R-267) 행은 비어 있다 |

`core` 의 테이블이다. `deploy.sh` 가 배포 끝에 요청을 받는 컨테이너에서 서버 명령(`npm run deploy:record`)으로 한 행 넣고, 같은 트랜잭션에서 `change_log` `DEPLOY`(대상 종류 `deploy`, `source = deploy`, 수행자 없음 → 화면 "자동 배포")를 남긴다(03-flows 6). 수정하거나 삭제하지 않는다 — **기록 표**다(앱 역할은 INSERT · SELECT 만, 13-268 · `deploy/ops/db-roles.sh`). 변경 이력과 같이 3년 뒤 변경 이력 정리 작업이 정리 함수로 함께 삭제한다. 월간 내보내기의 `배포 기록.csv` 가 읽는다(03-flows 15). 관리자 설정 머리의 "v0.2.0 · 2026/12/20 설치" 는 지금 버전의 **가장 이른 성공 행**의 시각이다(13-315 ③ · 리뷰 R-267) — 같은 버전을 다시 배포해도 설치일은 처음 날이다.

### os_update_record — 운영 서버 OS 업데이트 적용 기록 · ISMS-P 2.10.8 (2026-12-22, 03-decisions 13-312 · 리뷰 R-264)

| 컬럼 | 비고 |
|---|---|
| id | uuid |
| at | 기록 시각 — 적용 명령이 끝난 시각 |
| fromVersion | 적용 전 서버 OS 버전(예 `2023.9.20260901`). 영숫자 · 점 · 하이픈 · 밑줄 1 ~ 64자 |
| toVersion | 적용 후 버전. 실패면 적용하려던 버전. 이미 최신이었으면 `fromVersion` 과 같다 |
| result | `OK` · `FAIL` |

`core` 의 테이블이다. 호스트의 `ops/os-update.sh` 가 적용 명령 끝에 요청을 받는 컨테이너에서 서버 명령(`npm run os:record`)으로 한 행 넣는다. 사람 정보는 없다. 정기 점검 "서버 OS 업데이트" 행이 읽는다(03-flows 26). 수정하거나 삭제하지 않는다 — **기록 표**다(앱 역할은 INSERT · SELECT 만, `deploy/ops/db-roles.sh`). 한 해 열 몇 줄이라 정리하지 않는다.

### release_check — 공개 버전 목록 확인 상태 (2026-12-22, 03-decisions 13-315 ④ · 리뷰 R-267)

| 컬럼 | 비고 |
|---|---|
| id | 항상 `1` — 행은 하나다(`app_setting` 과 같은 형식) |
| checkedAt | 마지막으로 확인한 시각(성공 · 실패 모두) |
| okAt? | 마지막으로 성공한 시각. 아직 성공한 적이 없으면 비운다 |
| failSince? | 실패가 이어진 첫 시각. 성공하면 비운다 — 외부 연동 줄의 "확인 실패 · n일" 이 이것으로 집계한다 |
| releases | 마지막 성공 때 받은 공개 버전 목록 JSON `[{ "version": "0.2.0", "publishedAt": "…Z", "security": true }]`. 정식 버전(`주.부.수`)만, 최대 30개. 본문 · 작성자는 담지 않는다 |

`core` 의 테이블이다. 매일 작업 `release-check`(05-operations "스케줄 작업")가 공개 버전 목록을 한 번 조회해 이 행을 변경해 쓴다. 보내는 값은 없다(05-operations "외부 연동"). 설치 버전과의 비교(새 버전 · 7일 넘은 보안 수정)는 읽을 때 앱 버전으로 한다 — 배포하면 그 자리에서 변경된다. 상태 줄이라 보관 기간이 없다.

---

## 보관 기간 정리

> 2026-12-17 현행화(기획 후보 P-21) — 표마다 흩어져 있던 보관 문장을 이 테이블에 모았다. 삭제하는 작업의 이름 · 처리는 05-operations "보관 기간 정리 작업" 이 정본이다.

| 대상 | 기간 |
|---|---|
| 자산 이력 | 3년 |
| 변경 이력(`change_log`) | 3년 — 보관 기간 정리 행(`*_PURGE`)은 남긴다 |
| 운영 배포 기록(`deploy_record`) | 3년 — 변경 이력과 같다. 변경 이력 정리 작업이 함께 삭제한다(13-304 ②) |
| 원장에 없는 업무 도구 수집 실행(`unlisted_app_run`) | 1년 — 작업 `unlisted-apps-run-cleanup`(리뷰 R-301). 모인 앱 행(`unlisted_app`)은 판정 기억이라 삭제하지 않는다 |
| 업무 도구 시트 수집 실행(`seat_sync_run`) | 1년 — 작업 `seat-sync-run-cleanup`(리뷰 R-293). 확인 필요 줄(`seat_sync_unmatched`)은 실행마다 다시 쓴다 |
| 클라우드 계정별 달 금액(`cloud_bill`) · 계정(`cloud_account`) | **삭제하지 않는다** — 계정 하나에 한 해 12행. 계약 달별 금액의 "자동" 근거(리뷰 R-288). 사용료 수집 실행 행(`cloud_sync_run` kind `BILL`)은 위 대조 실행과 함께 1년 |
| 서버 OS 업데이트 적용 기록(`os_update_record`) | **삭제하지 않는다** — 한 해 열 몇 행, 정기 점검 기록과 같은 증적(13-312) |
| 권한 변경 (그룹·개별 권한·공개 범위 포함) | 5년 |
| 할당·해제 요청 | 3년 |
| 의견(닫힌 것 — 완료 · 반려, 마지막으로 변경된 날부터) | 3년 |
| 로그인 이력 | 1년 |
| 알림 기록(`notification_log`) | 1년 |
| 접속 위치 기록(`access_location`) | 1년 (13-257) |
| PC 보안 상태 수집 실행(`endpoint_collect_run`) | 1년 (13-278). `endpoint_status` 는 자산당 한 줄이라 삭제하지 않는다 |
| 클라우드 목록 대조 실행(`cloud_sync_run`) | 1년 (13-280). `cloud_resource` · `cloud_missing` · `cloud_map`(13-350) 은 매일 변경해 쓰므로 따로 삭제하지 않는다 |
| 보안 교육 이수 · 서약 자동 수집 실행(`training_sync_run`) | 1년 (13-290). `training_sync_unknown` 은 수집마다 다시 쓰므로 따로 삭제하지 않는다 |
| 월간 내보내기 | 5년 |
| 원본 CSV | 1개월 (지금은 DB `stored_file`, 나중에 S3) |
| 가져오기 묶음·충돌 기록 | 적용 뒤 3개월 — 되돌리기 기간과 같다. 적용하지 않은 묶음은 올린 뒤 3개월 |
| 되돌리기 | 3개월 · 최대 3개 버전 |
| 로그 점검 · 정기 점검 기록(`log_review` · `periodic_check`) | **삭제하지 않는다** — 한 해 약 40행, 심사 때 지난 해 점검 기록을 보여야 한다(13-241 · 13-249) |
| 네트워크 구성도 버전(`network_map_version`) | **삭제하지 않는다** — 버전 이력이 증적(13-253) |
| 플랜의 달별 좌석 · 단가(`plan_seat_month`) | **삭제하지 않는다** — 관리용 월간 비용(`cost_accrual`)과 같다(2026-12-01, 03-decisions 13-121 ③) |

## 언제 무엇을 스키마에 넣나

**단계별로 추가한다.** 미리 만들어 두지 않는다. Prisma 는 나중 테이블 추가 비용이 거의 없고, 쓰지 않을 테이블을 미리 만들면 마이그레이션 이력만 복잡해진다.

| 단계 | 추가할 테이블 | 누적 |
|---|---|---|
| 1 골격 | asset, asset_event, person, org, login_log, permission_change, ip_allowlist, ip_setting, attachment, notification_log, person_disposal, app_setting (12) | 12 |
| 2 첫 모듈 | classification, attr_def (2) | 14 |
| 3 자산 기본 | job_role, change_log (2) | 16 |
| 4 소프트웨어·비용 | software, license_plan, software_account, shared_account_access, contract, contract_target, payment, cost_accrual, fx_rate (9) | 25 |
| 5 지원 종료 | os_eol, hw_support, eol_review (3) | 28 |
| 6 접근 통제 | block, device_cookie (2) | 30 |
| 7 운영 기능 | audit_round, audit_item, import_batch, import_conflict, stored_file (5) | 35 |
| 8 증적 | export_snapshot (1) | 36 |
| 묶음 E 알림함 | notification_receiver, notification_inbox (2) | 38 |
| 묶음 F 파기 | login_lock (1) | 39 |
| 단계 U 화면 개편 | perm_group, perm_group_grant, user_perm_group, user_perm_grant, user_pref, notification_mute, account_request, job_default_plan, ip_restricted_user (9) | 48 |
| 리뷰 R-46 의견 보내기 | feedback (1) | 49 |
| 리뷰 R-38 플랜 단가 기준 비용 | plan_seat_month (1) | 50 |
| 13-189 물가 상승률 | cpi_rate (1) | 51 |
| 13-241 로그 점검 (리뷰 R-177) | log_review (1) | 52 |
| 13-249 정기 점검 (리뷰 R-188) | periodic_check (1) | 53 |
| 13-253 네트워크 구성도 (리뷰 R-191) | network_map_version (1) | 54 |
| 13-257 접속 위치 기록 (리뷰 R-195) | work_location, access_location (2) | 56 |
| 13-278 PC 보안 상태 (리뷰 R-231) | endpoint_status, endpoint_collect_run (2) | 58 |
| 13-280 클라우드 목록 대조 (리뷰 R-233) | cloud_resource, cloud_missing, cloud_sync_run (3) | 61 |
| 13-290 보안 교육 이수 · 서약 자동 수집 (리뷰 R-244) | training_sync_run, training_sync_unknown (2) | 63 |
| 13-348 동시 로그인 · 멀티 디바이스 (리뷰 R-292) | device_key, device_code (2) | 65 |

Better Auth 가 만드는 `user` `session` `account` `verification` 은 단계 1 에서 CLI 가 추가하며 위 숫자에 포함하지 않는다. 패스키 플러그인의 `passkey` 도 같다(리뷰 R-292). 머리의 62개는 이 테이블의 누적 61개에 `user` 를 더한 것이다(2026-12-17 13-253 행 누락을 함께 바로잡음)(2026-12-14 `cpi_rate` 누락을 바로잡음 — `docs/survey/model-survey.md`). `stored_file` 은 단계 7 에서 더했다 — CSV 원본을 DB 에 두기로 했기 때문이다.

단계 1 에 `ip_allowlist` 와 `ip_setting` 이 들어가는 이유는 `proxy.ts` 가 그것을 읽기 때문이다. 화면은 단계 6 에서 만든다.
