# 02 데이터 모델 — 소프트웨어와 계정

> v1.3 · 2027-01-01 · 파기한 사람의 이메일 연결 삭제(13-438) · v1.2 · 2026-12-29 · `seat_sync_connection` 암호문에 Intune 다른 앱 등록 값(리뷰 R-316) · v1.1 문체 정리(03-decisions 13-384) · `02-data-model.md` 에서 분리했다(03-decisions 13-382). 다른 절의 위치는 그 문서의 "문서 구성" 표에 있다.

### software — 소프트웨어

id, name, vendor, type(saas / internal / package), note?, **managerId?**, **managerPendingId?**, **companyWide**, **expectedRaisePct?**, version

| 컬럼 | 설명 |
|---|---|
| `managerId` | person. **관리 책임자**(2026-11-23, U-9). 그 소프트웨어의 할당·해제와 요청 처리를 한다(07-permissions). 변경하면 `change_log` 에 남는다. 담당자가 퇴사해도 **비우지 않는다** — 소프트웨어 목록 '관리 책임자 재지정 필요' 에 나온다(U5-7 · 13-167) |
| `managerPendingId` | person. 이관을 기다리는 관리 책임자(2026-11-24, 03-decisions 8-3). 자산의 같은 컬럼과 같다 |
| `companyWide` | **전사 공통** 표시. 켜면 직무와 상관없이 모든 재직자의 기본 라이선스로 본다(임직원 상세의 "할당 근거 · 전사 공통"). 기본 `false` |
| `expectedRaisePct` | **관리자가 입력한 내년 예상 인상률(%)**(2026-12-04, 03-decisions 13-189). 소수 한 자리, −50 ~ 100. 있으면 재무 "내년 예상" 이 갱신 기록 · 회사 평균 · 소비자물가 대신 이 값을 쓴다. 변경하면 `change_log`. 소유 모듈은 account 지만 화면은 `cost.amount` 가 보이고 내년 예상 비용(`cost.forecast`)이 숨김이 아닐 때만 표시한다 |

내부 시스템도 포함한다. 시트 수는 없어도 관리자/사용자 계정이 나뉘기 때문이다.

**계약을 참조하는 컬럼을 두지 않는다.** 소프트웨어 ↔ 계약은 `contract_target` **하나로만** 연결한다. 양쪽에 기재하면 한쪽만 수정됐을 때 어느 짝이 맞는지 알 수 없다 — 연간에서 월간으로 새 계약을 맺으면서 `software.contractId` 만 변경하고 `contract_target` 을 그대로 두는 식이다. 한 소프트웨어에 계약이 여러 개일 수 있고(월간 계약 + 시트 추가 계약) 한 계약이 여러 대상을 포함할 수도 있으므로 관계표가 맞는 모양이다.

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

`account` 모듈의 테이블이다(`software` 옆). 다시 검토하면 새 행을 추가하고 지난 행은 남는다 — 화면은 검토일이 가장 늦은 행(같은 날이면 늦게 기록한 행)을 보인다. 소프트웨어를 삭제하면 행과 파일을 함께 삭제한다. 저장은 `change_log` `SW_REVIEW` 와 같은 트랜잭션(03-flows 35). 첨부(`attachment`)는 lifecycle 의 표이고 lifecycle 은 account 와 같은 층 1 이라(같은 층끼리 참조 금지) 쓸 수 없어 서약서(`security_pledge`)와 같이 `FileStore` 에 직접 둔다.

### license_plan — 라이선스 플랜

id, softwareId, name, seatTotal, unitPrice, unitPriceMonths, currency, order, **isDefault**, version

Sketchline 의 보기 전용·개발·Professional, Docuworks 의 Standard·Premium 처럼 한 소프트웨어 아래 플랜이 여럿일 때 쓴다.

**"등급" 이라 하지 않는다.** 이 시스템에는 이미 CIA 등급이 있어 섞인다 — 룰북 06 의 용어를 따라 화면·문서·테이블 모두 "플랜" 이다.

`seatTotal` 이 **null 이면 시트 상한이 없다**(뷰어처럼 무제한·무료). `0` 은 "시트를 다 뺐다" 로 뜻이 다르다. 상한이 없으면 화면에 바를 그리지 않고 사용자 수만 기재한다.

`(id, softwareId)` 에 유니크를 둔다. 계정이 **같은 소프트웨어의** 플랜만 참조하도록 복합 외래 키를 두어 주기 위한 것이다.

**`isDefault` — 기본 플랜**(2026-12-01, 03-decisions 13-123 · 리뷰 R-38). 플랜을 따로 두지 않는 소프트웨어도 시트 상한 · 시트당 단가를 가지도록, 소프트웨어마다 **하나**의 기본 플랜을 둔다(부분 유니크 `license_plan_one_default` — `isDefault` 인 행은 소프트웨어마다 하나). 소프트웨어를 만들 때 자동으로 생기고(`name` 컬럼이 비지 않으므로 "기본 플랜" 으로 기재한다. **기본 플랜 하나뿐이면 플랜 이름을 어디에도 보이지 않는다**(13-127) — 소프트웨어 상세의 플랜 요약 테이블 · 플랜 칩 · 계정 목록의 플랜 열, 소프트웨어 목록 · 계정 관리 목록 · 임직원 상세 라이선스의 플랜 컬럼은 비우고, 할당 묶음 · 임직원 상세 부여는 플랜을 선택하지 않고 기본 플랜으로 넣으며, 내보내기의 플랜 열은 빈 칸이다. 시트 · 월간 비용은 소프트웨어 상세 요약 줄에, 상한 · 단가 · 단가 기준은 소프트웨어 등록 · 수정 컬럼에 보인다. 다른 플랜과 함께 남아 있으면 — 옮기지 않은 계정이 있을 때 — 어디서나 "기본 플랜" 으로 보인다), 소프트웨어를 삭제할 때 계정이 없으면 함께 삭제한다. 다른 플랜을 처음 추가하면 기본 플랜의 계정을 그 플랜으로 옮길지 확인한다. 옮긴 뒤 기본 플랜이 비고 지난 달 비용 기록(`plan_seat_month`)이 없으면 기본 플랜을 삭제한다(`PLAN_DELETE`). 다만 아래 셋 중 하나가 참조하면 삭제하지 않고 남긴다 — 직무 기본 라이선스(`job_default_plan`) · 라이선스 요청(`account_request`) · **업무 도구 연동 라이선스(`seat_sync_sku.planId`, 2026-12-23 03-decisions 13-351 ③ · 리뷰 R-295 — 플랜을 처음 더해도 연결은 기본 플랜에 남는다)**. 남은 기본 플랜은 다른 플랜과 함께 있으므로 "기본 플랜" 으로 보인다(13-127). 마이그레이션(`20261201120000_plan_seat_month`)이 플랜 없는 소프트웨어마다 기본 플랜을 만들고 그 소프트웨어의 플랜 없는 계정을 연결해 시트를 켠다 — 상한 · 단가가 없어 비용은 변경되지 않는다. 플랜이 이미 있는 소프트웨어의 플랜 없는 계정(관리 전용)은 변경하지 않는다.

### plan_seat_month — 플랜의 월별 시트 · 단가 (2026-12-01, 03-decisions 13-121 · 13-125 · 13-126, 리뷰 R-38)

id, planId, softwareId, period(YYYY-MM), seatCap?, seatsUsed, unitPrice?, unitPriceMonths?, currency?, createdAt, updatedAt

단가 플랜의 **지난 달 비용이 오늘의 할당으로 변경되지 않게** 달마다 그 달의 시트 상한 · 쓰는 시트(`consumesSeat` 인 활성 계정 수) · 단가 · 단가 기준 · 통화를 남긴다(`cost_accrual` 과 같은 생각). **소유 모듈은 account**(`TABLE_OWNER` `planSeatMonth: 'account'`) — 시트 · 단가 · 상한을 변경하는 account 의 service 함수가 **같은 트랜잭션에서** 그 달 행을 수정해 쓴다(절대 규칙 6, 13-121 ①). 변화 없는 달의 행은 account 의 작업 `plan-seat-month`(매일 00:10, 이 달 행이 없는 단가 플랜에 지난 달 행을 옮겨 만듦 — 지난 행이 없으면 지금 값, 13-126)가 만든다.

- `(planId, period)` 유니크. 단가가 있는 플랜(또는 이 달 행이 이미 있는 플랜)만 행을 가진다 — 단가가 없는 달의 비용은 계약으로 집계한다.
- **원화를 기재하지 않는다**(13-125). cost 가 읽을 때 그 달 1일 기준 환율(계약과 같은 `findFxRate` · `toKrw`, 7일 넘은 고시만 있으면 "환율 없음")로 집계한다 — 고시는 수정하거나 삭제하지 않으므로 같은 달은 항상 같은 원화다.
- **삭제하지 않는다**(13-121 ③). 플랜을 삭제할 때 **지난 달 행이 있으면 차단한다**(`plan_seat_month` → `license_plan` 외래 키 Restrict, 메시지 "월별 비용 기록이 있어 삭제할 수 없습니다") — 이미 센 비용이 사라지지 않게. 이 달 행만 있으면(만든 달에 삭제) 함께 삭제한다.
- 셀 시트 = 상한이 있으면 `max(상한, 사용)`, 없으면 사용(13-74). 월간 비용 = 월 단가(13-66) × 셀 시트 — 계산은 `core/domain/plan-cost.ts` 한 곳이다.

`unitPriceMonths` 는 **단가 기준 — 그 단가가 몇 달 치인가**다(2026-11-30, 03-decisions 13-66 · 리뷰 R-37). 월 1 · 분기 3 · 반기 6 · 연 12 · 2년 ~ 10년은 24 ~ 120(12 의 배수) 가운데 하나다(CHECK `license_plan_unit_price_months_valid`). **월 단가 = `unitPrice ÷ unitPriceMonths`** — 계산은 `core/domain/plan-price.ts` 한 곳이다. 단가와 짝이다 — 단가가 비면 함께 비우고, 단가가 있으면 반드시 있다(CHECK `license_plan_unit_price_months_paired`). 월 · 연 · 기타를 글자로 두지 않고 개월 수로 둔다 — 계산할 때마다 다시 변경하지 않게. 이미 있던 플랜의 단가는 기준 없는 참고값이었으므로 마이그레이션(`20261130090000_plan_unit_price_months`)이 **월(1)** 로 채웠다. 이 값으로 비용을 집계하는 것은 R-38 이다(03-decisions 13-74) — 그 전까지 비용은 계약 금액만 집계한다.

### software_account — 계정 · ISMS-P 2.5.1 · 2.5.6 · 2.2.5

| 컬럼 | 비고 |
|---|---|
| id, softwareId, personId? | 공용계정이면 personId 없음 |
| planId? | license_plan. `(planId, softwareId)` 복합 외래키 |
| **isAdmin** | 권한 |
| **consumesSeat** | 시트 소비 여부 |
| isShared | 공용계정 |
| sharedAccountResponsibleId? | 공용계정 책임자. 컬럼은 `shared_account_responsible_id` |
| sharedAccountResponsiblePendingId? | 이관을 기다리는 공용계정 책임자(2026-11-24, 03-decisions 8-3). 컬럼은 `shared_account_responsible_pending_id`. 자산의 `managerPendingId` 와 같다 |
| loginId? | 그 소프트웨어의 로그인 아이디. 공용 계정 카드에 표시하며, 조회 권한이 없는 사람에게는 "—" 로 표시한다 |
| status | ACTIVE / SUSPENDED / RELEASED |
| version | 낙관적 잠금 |
| autoProvider? · autoSyncedAt? · autoOff · autoMissingAt? | 업무 도구 시트 자동 반영(2026-12-23, 03-flows 41 · 03-decisions 13-349 · 리뷰 R-293). `autoProvider` 는 이 할당을 넣은 공급자(`GOOGLE` · `MICROSOFT`, 비면 직접 넣음) — 화면의 회색 "자동" 태그. `autoSyncedAt` 은 마지막으로 공급자 할당과 맞은 수집 시각(태그 title). `autoOff` 는 사람이 자동 할당을 직접 수정했는가 — 켜지면 태그가 사라지고 수집이 덮어쓰지도 해제하지도 않는다. `autoMissingAt` 은 공급자 할당에 없는데 자동 해제 대상이 아니라 확인 필요 "연동에 없음" 에 업로드 시각(다시 보이면 · 해제되면 비운다) |
| loginKeepUntil? | 오래 로그인하지 않은 계정을 "확인 필요" 에서 숨기는 마지막 날(2027-01-02, 03-decisions 13-470 · 리뷰 R-436). [계속 사용]을 클릭한 날 + 90일 |

`status` 는 **계정 자체의 상태**다. "회수 대기" 는 여기에 넣지 않는다 — `personId` 가 참조하는 사람이 `LEFT` 인데 계정이 `ACTIVE` 면 그것이 회수 대기이므로, 컬럼을 따로 두면 두 값이 불일치할 가능성이 생긴다. 상태는 **파생**으로 본다.

`isAdmin` 과 `consumesSeat` 는 별개 축이다. 관리자이면서 시트를 쓰지 않는 계정이 실제로 있다(라이선스 없는 그룹웨어 최고 관리자 계정). 시트 집계는 `consumesSeat` 만 집계한다.

DB 가 차단하는 것 넷. 전부 service 규율에 의존하면 한 곳만 누락해도 경고 없이 불일치한다.

| 차단 대상 | 이유 |
|---|---|
| 다른 소프트웨어의 플랜을 가리킴 | 시트가 다른 소프트웨어에 집계된다 |
| `consumesSeat` 인데 `planId` 가 없음 | 묶을 플랜이 없어 **어느 시트 바에도 나타나지 않는다.** 10석을 다 썼다고 보이는데 실제로는 11명이 쓴다 |
| 공용계정에 책임자가 없음 / 개인 계정에 책임자가 있음 | 03-flows 11 의 "책임자 1명 상시 유지" |
| 같은 사람이 같은 플랜을 두 번 | 라이선스 수량을 한 사람이 둘 차지한다. 다른 플랜 둘(풀 + 뷰어)은 허용한다 |

### seat_sync_connection — 업무 도구 연결 정보 (2026-12-23, 03-flows 41 · 03-decisions 13-349 ③ · 리뷰 R-293)

| 컬럼 | 비고 |
|---|---|
| provider | 기본키. `GOOGLE` · `MICROSOFT` |
| sealed | 연결 정보(Google 서비스 계정 키 · 대리 관리자 · 고객 ID, Microsoft 테넌트 · 클라이언트 ID · 클라이언트 암호, Intune 을 다른 앱 등록으로 쓰면 그 세 값도 — 2026-12-29 13-383 ③ · 리뷰 R-316)의 AES-256-GCM 암호문(`core/infra/secret-box`). 평문은 어느 컬럼에도 없다 |
| hint | 끝 4자리 — Google 키 ID · Microsoft 클라이언트 ID. 화면 · 변경 이력에 보이는 것은 이것뿐 |
| savedAt · savedBy? | 저장 시각 · 저장한 계정 id |
| missing | 저장 때 확인에서 권한이 없던 이름(예 `LicenseAssignment.Read.All`) |

최고 관리자만 쓰고 삭제한다. **소유 모듈은 core**(`core/app/workspace`, 2026-12-25 03-decisions 13-357 ④ · 리뷰 R-300) — 업무 도구 시트 자동 반영(account, 층 1)과 임직원 자동 반영(directory, 층 0)이 함께 읽는다. 테이블 이름 · 컬럼은 그대로다(처음에는 account 가 주인이었다).

### seat_sync_run — 업무 도구 시트 수집 실행 (2026-12-23, 리뷰 R-293)

| 컬럼 | 비고 |
|---|---|
| id · provider · startedAt · finishedAt? | |
| ok | 성공 여부 |
| users · assigned · released · kept · unmatched · missing · over | 받은 할당 수 · 자동 할당 · 자동 해제 · 그대로 · 확인 필요(사람 없음 · 이메일 중복) · 연동에 없음 · 상한을 초과한 플랜 수 |
| failReason? | `CONFIG` · `AUTH` · `HTTP` · `NETWORK` · `PARSE` — 응답 본문 · 주소 · 자격 · 이메일은 기재하지 않는다(절대 규칙 9) |

외부 연동 줄의 마지막 수집 · 실패 일수가 읽는다. 1년 뒤 삭제한다.

### seat_sync_sku — 공급자 라이선스(SKU)와 플랜 연결 (2026-12-23, 리뷰 R-293)

| 컬럼 | 비고 |
|---|---|
| provider · skuKey | 묶음 기본키. Google `Google-Apps/<skuId>`, Microsoft `skuId`(GUID) |
| name | 표시 이름(Google `skuName`, Microsoft `skuPartNumber`) |
| assigned · purchased? | 할당 수 · 구매 수(Microsoft `prepaidUnits.enabled` 만) |
| lastSeenAt | 마지막으로 응답에 보인 시각 |
| planId? | 연결한 플랜(유일 — 한 플랜은 한 SKU 에만). 사람이 정하고 수집은 변경하지 않는다. 플랜을 삭제하면 비운다 |

### seat_sync_email_link — 연결을 기억한 이메일 (2026-12-23, 13-349 ⑤ · 리뷰 R-293)

email(기본키, 소문자) · personId · linkedBy? · linkedAt. 확인 필요 줄에서 사람을 연결하면 남는다 — 같은 이메일은 다시 확인하지 않는다. 파기한 사람의 행은 매일 실행하는 `seat-sync-run-cleanup` 이 삭제한다(13-438. 층 0 의 파기가 층 1 의 테이블을 쓰지 않는다).

### seat_sync_unmatched — 확인 필요 공급자 할당 (2026-12-23, 13-349 ⑤ · 리뷰 R-293)

provider · email · skuKey(묶음 기본키) · reason(`NO_PERSON` · `DUPLICATE`) · firstSeenAt. 실행마다 그 공급자 해당분을 다시 저장한다(처음 표시된 시각은 유지한다). 연결 안 된 SKU 의 할당은 넣지 않는다.

### unlisted_app — 원장에 없는 업무 도구 (2026-12-26, 03-flows 47 · 03-decisions 13-359 · 리뷰 R-301)

provider(`MICROSOFT` — Google 은 13-359 ⑥ 뒤) · appKey(공급자의 앱 키 — Microsoft 서비스 주체 id) — 묶음 기본키. name(앱 이름, 200자) · userCount(사용자 수, 목록에서 내리면 0) · allUsers(관리자 전체 동의 — 화면 "전체") · firstSeenAt · lastSeenAt · softwareId?(연결된 소프트웨어, 삭제하면 `SetNull` — 행이 다시 보인다) · linkedAt?(연결한 시각 — 자동으로 이었으면 linkedBy 없음) · linkedBy? · excludedAt?(대상 아님) · excludedBy?. 판정 = 연결됨 · 대상 아님 · 판정 안 함(둘 다 없음). 행은 삭제하지 않는다(판정 기억). 소유 모듈은 account.

### unlisted_app_run — 원장에 없는 업무 도구 수집 실행 (2026-12-26, 리뷰 R-301)

id · at · provider · ok · failReason?(`CONFIG` · `AUTH` · `HTTP` · `NETWORK` · `PARSE` — 실패만) · apps(받은 앱 수 — 가려낸 뒤) · linked(그날 자동으로 연결한 수). 끝까지 받지 못한 날도 한 행. 1년 뒤 삭제한다(보관 기간 정리). 소유 모듈은 account.

### account_request — 할당·해제 요청 (2026-11-23, U-10)

id, softwareId, planId?, personId, accountId?(해제를 요청한 본인의 계정. 할당 요청이면 비어 있다 — 05-questions U5-5), kind(ASSIGN / RELEASE), **source(SELF / JOB_DEFAULT)**, **jobRoleId?**, reason?, status(PENDING / DONE / REJECTED / CANCELLED), requestedBy?, requestedAt, handledBy?, handledAt?, handleNote?

임직원이 자기 라이선스를 요청하거나 반납을 요청한 행이다(03-flows 21). `account` 의 테이블이다.

- `handleNote` 는 처리한 사람이 그 요청의 당사자일 때(자기 요청) **비울 수 없다**(2026-11-24, 03-decisions 8-4). service 가 검사한다.
- **요청은 자기 것만** 만든다 — `personId` 가 요청한 사람의 `personId` 와 같아야 한다(07-permissions). 이것은 `source = SELF` 에만 해당한다.
- **`source = JOB_DEFAULT` 는 시스템이 만든다**(2026-11-24, 03-decisions 7-9). `requestedBy` 가 비고, `jobRoleId` 에 그때의 직무를, `planId` 에 `job_default_plan` 의 플랜을 기재한다. **(personId, softwareId, jobRoleId) 에 `JOB_DEFAULT` 행은 취소(`CANCELLED`)가 아닌 것 하나만** 둔다(부분 유니크, 2026-11-25 05-questions U8-2 (가) — 처음엔 "상태와 관계없이" 였다) — 거절하거나 처리한 뒤 같은 직무로 다시 만들지 않고, 퇴사 취소 · 직무 되돌림으로 취소된 뒤에는 다시 만든다. `jobRoleId` 는 직무를 삭제하면 비운다(`SET NULL`). 만드는 규칙은 03-flows 21.
- **활성 계정이 생기면 대기 할당 요청을 취소한다**(2026-11-25, 05-questions U8-2 (가)) — 계정을 만드는 트랜잭션에서 그 사람 · 소프트웨어의 `PENDING` `ASSIGN` 가운데 `JOB_DEFAULT` 는 모두, `SELF` 는 플랜이 없거나 같은 것. 처리 중인 요청 자신은 제외하고 `DONE` 이 된다.
- 같은 사람 · 같은 소프트웨어 · 같은 종류의 `PENDING` 은 하나만 둔다(부분 유니크). 두 번 클릭하면 이미 있다고 알린다.
- 처리하면 `status` · `handledBy` · `handledAt` 을 채우고, 할당·해제 자체는 기존 `assignAccount` · `releaseAccount` 가 **같은 트랜잭션**에서 한다.
- **퇴사자의 회수는 요청 행을 만들지 않는다.** 회수 대기는 지금처럼 파생(`personId` 가 `LEFT` 인 활성 계정)이고, 화면이 요청 목록과 나란히 보여 준다. 같은 일을 두 곳에 기재하지 않는다.
- 보관 3년 — `change_log` 와 같다.

### job_default_plan — 직무 기본 라이선스 (2026-11-23, U-17)

jobRoleId, softwareId, planId?, createdAt. 기본 키 (jobRoleId, softwareId).

직무마다 기본으로 주는 라이선스다. **`account` 의 테이블이다** — 소프트웨어·플랜을 참조하므로 층 1 이 갖는다. `directory`(층 0)의 `job_role` 을 참조하는 것은 하위 층을 보는 것이라 괜찮다.

- `(planId, softwareId)` 는 `license_plan(id, softwareId)` 를 참조하는 복합 외래 키다(`software_account` 와 같다). 플랜을 비우면 그 소프트웨어의 첫 플랜을 고르게 둔다. "첫 플랜" 은 `order` 오름 → `createdAt` → id 순이다(2026-12-04, 13-176 ② — 플랜을 추가해도 기본으로 연결되는 플랜이 변경되지 않게).
- 직무를 삭제하면 함께 삭제한다(`ON DELETE CASCADE`). 소프트웨어를 삭제하려면 이 줄부터 제외해야 한다(Restrict).
- **자동으로 할당하지 않고 할당 요청을 만든다**(2026-11-24, 03-decisions 7-9 — 3안). 입사하거나 직무가 변경된 사람에게 이 행마다 `account_request`(`JOB_DEFAULT`)가 생긴다(03-flows 21). 임직원 상세의 라이선스 할당 묶음도 이 행으로 미리 선택해 둔다.

### shared_account_access — 공용계정 접근 가능자 · ISMS-P 2.5.1 · 2.5.6 · 2.2.5

id, accountId, personId, recordedAt, recordedBy

**시점마다 행이 누적된다.** 현재 명단을 덮어쓰지 않는다. 연 1회 실사와 책임자 변경 때 기록한다.
