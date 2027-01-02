# 02 데이터 모델 — 임직원 · 조직 · 분류

> v1.2 · 2027-01-02 · 예약 키 · 라벨에 OS 상세 버전과 기록일 추가(13-444 · 리뷰 R-414). v1.1 · 2026-12-29 · 문체 정리(03-decisions 13-384) · `02-data-model.md` 에서 분리했다(03-decisions 13-382). 다른 절의 위치는 그 문서의 "문서 구성" 표에 있다.

### person — 임직원

| 컬럼 | 타입 | 비고 |
|---|---|---|
| id | uuid | PK |
| email | string | 유일 |
| name | string | |
| orgId | uuid? | org. 외래 키 `ON DELETE RESTRICT`(2027-01-02, 03-decisions 13-456 · 리뷰 R-424) — 조직을 삭제할 때 퇴사자는 서비스가 상위 조직으로 이동하고 `PERSON_UPDATE` 를 기록한다 |
| jobRoleId | uuid? | job_role. 페이즈 0 에서 관계 추가 |
| title | string? | **직책**(2026-12-01, 03-decisions 13-99 · 리뷰 R-54) — 회사 안의 직위 · 담당 직책, 자유 입력, 비워도 됨, **40자까지**(앞뒤 공백을 제외하고 비면 null). 이름 옆 보조 글 "조직 · 직책" 으로 같은 이름의 사람을 구분한다. **직무(`jobRoleId`)와 다르다** — 직무는 보안 등급과 연결되고 공개 범위로 가려지지만 직책은 공개 범위를 두지 않는다. 애플리케이션 로그에 남기지 않는다. 파기 때 비운다(13-136) |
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

id, parentId(자기참조), name, sortOrder, headId, version, createdAt, updatedAt. 상·하위 구조이며 조직 수와 이름 모두 편집 가능. **같은 상위(최상위끼리 포함) 아래 같은 이름을 둘 수 없다**(2026-12-04 운영자, 03-decisions 13-178) — 앞뒤 공백을 제외한 이름으로, 대소문자는 구분한다. 이미 겹쳐 있는 행이 있을 수 있어 DB 유일 인덱스가 아니라 service 가 만들기 · 이름 변경 · 상위 이동에서 같은 트랜잭션 안에 확인한다. 상위가 다르면 같은 이름을 허용한다.

| 컬럼 | 타입 | 비고 |
|---|---|---|
| headId | uuid? | **조직장**(2026-11-29, 03-decisions 13-43). `person.id`. 비울 수 있다(화면은 "—"). 조직 "수정" 에서 **그 조직에 바로 속한 재직자** 가운데 선택하고, 이력은 `ORG_UPDATE` 다(전 · 후 값에 함께 남는다). 조직장이 **퇴사하거나 다른 조직으로 옮기면 같은 트랜잭션에서 비운다**(03-flows 6 "임직원의 조직이 바뀔 때" · 18). 휴직은 비우지 않는다. 보이기만 한다 — 권한 · 알림을 변경하지 않는다. 외래키는 `ON DELETE SET NULL` — 사람 행은 삭제하지 않지만(파기도 가리기만 한다) 유효하지 않은 참조가 남지 않게 둔다 |

조직의 숫자(인원 · 보유 자산)는 컬럼으로 두지 않고 읽을 때 집계한다(03-flows 6 "조직과 분류의 숫자").

### person_disposal — 파기 이력 · ISMS-P 3.4.1 · 3.4.2

id, personId, retainedUntil, disposedAt, disposedBy, method

퇴사자를 `status` 만 변경하고 영구 보관하면 보유기간 초과다.

**파기는 행을 삭제하지 않고 가린다**(2026-11-19, 03-decisions 5-3 (가), 03-flows 18). 사람 행의 이름은 `파기됨`, 이메일은 `disposed-<사람 id>@disposed.invalid` 로 변경하고 여기에 한 행 남긴다. `method` 는 지금 `MASK` 하나다. 이 테이블은 삭제하지 않는다 — 파기했다는 증거다. 한 사람에 한 행이다(두 번 파기하지 않는다).

### classification — 분류 · ISMS-P 2.1.3

| 컬럼 | 비고 |
|---|---|
| id | PK |
| parentId? | 상위 분류 |
| level | 1 대 / 2 중 / 3 소 |
| name | 화면 표시 이름 |
| code | 자산번호 양식의 `{분류}` 자리표시자에 대입됨. 영문 대문자 2~4자 |
| order | 같은 부모 안에서의 표시 순서. `docs/screens.md` 의 순서 변경에 용도 |
| removableMedia | boolean, 기본 false. **보조저장매체 표시**(2026-12-17, 03-decisions 13-255). 켜면 이 분류와 하위 분류의 자산을 할당할 때 승인자 · 사유 · 반납 예정일을 받는다(03-flows 6). 하위는 상위의 값을 상속한다 |
| securitySystem | boolean, 기본 false. **보안시스템 표시**(2026-12-24, 03-decisions 13-314 · 리뷰 R-266). 켜면 이 분류와 하위 분류의 폐기하지 않은 자산이 정기 점검 "보안시스템 정책 검토"(03-flows 26)의 대상이다. 하위는 상위의 값을 상속한다. 기능 `security-systems` 가 꺼져도 값은 삭제하지 않는다 |
| usefulLifeYears? | **내용연수(년)**(2026-12-04, 03-decisions 13-187). 1 ~ 20 정수. 비우면 상위의 값을 상속하고, 하위에 값이 있으면 하위가 이긴다(속성 상속과 같은 방향). 자산 등록 때 `eolUntil` 을 취득일 + 연수로 미리 채우고, 재무의 감가상각이 쓴다. 변경해도 이미 있는 자산의 `eolUntil` 은 수정하지 않는다 — 감가상각은 자산의 `eolUntil` 을 먼저 본다 |
| version | 낙관적 잠금 |
| createdAt / updatedAt | |

`code` 는 **트리 전체에서 유일**하다. 자산번호 양식(`{분류}-{YYYY}-{seq:4}`)에 들어가는 것은 말단 분류의 코드 하나뿐이고, **그 코드만 보고 어느 분류인지 알 수 있어야 한다.** 말단만 유일하게 하면 대분류 `NB` 와 말단 `NB` 가 공존할 수 있어 `NB-2026-0001` 이 어느 쪽인지 모호해진다.

조합 수는 문제가 아니다 — 2글자 676, 3글자 17,576, 4글자 456,976 개다. 실제로 겹치는 것은 뜻이 통하는 2글자뿐이므로, 그 경우 3글자로 늘린다.

대/중/소 3단계다.

**`asset.classId` 는 최하위 분류(소분류가 있으면 소분류)만 참조한다.** 그래서 자산이 있는 분류에는 하위 분류를 추가할 수 없다(2027-01-02, 03-decisions 13-457 · 03-flows 20). 속성은 **상위에서 상속된다** — 중분류에 정의한 속성은 그 아래 모든 소분류의 자산에 나타난다. 같은 `key` 가 상위와 하위에 있으면 하위가 이긴다.

**상위는 변경할 수 있다 — 이동**(2026-11-19, 03-decisions 6-3, 03-flows 20). 분류를 다른 상위 아래로 옮기면 `parentId` 가 변경되고, 그 분류와 **하위 분류 전체의 `level`** 이 같은 만큼 변경된다. 옮긴 뒤 3단계를 넘거나, 새 상위가 자산이 연결된 최하위 분류면 차단한다. `code` 는 변경되지 않으므로 자산번호도 변경되지 않는다. `level` 은 상위 관계에서 계산되는 값이지만 컬럼으로 둔다 — 목록 정렬과 3단계 검사가 매번 체인을 따라가지 않게 하려는 것이고, 이동이 하위까지 한 트랜잭션에서 함께 수정한다.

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

**정의를 수정할 때**(2026-11-30, 03-decisions 13-60 · 13-69 · 13-95, 리뷰 R-43). 검사는 **적용 범위**의 자산만 집계한다 — 정의가 놓인 분류와 그 하위 분류에 연결된 자산이고, 하위 분류가 같은 키를 따로 정의했으면 그 하위는 제외한다(그 자산에는 하위의 정의가 이긴다). "빈 값" 은 키가 없거나 `null` · 빈 글자 · 공백만인 글자다 — `boolean` 의 `false` 는 값이다.

| 고치는 것 | 규칙 | 폐기 자산(`opStatus = 'DISPOSED'`) |
|---|---|---|
| `key` | 변경하지 않는다 — 가져오기 · 내보내기의 열 이름이다 | — |
| `type` | 적용 범위에 값이 있는 자산이 **없을 때만** 변경한다. `select` 로 변경하면 `options` 를 함께 받고, `select` 에서 다른 타입으로 변경하면 `options` 를 비운다 | 넣어 집계한다 |
| `options` | 제외하는 값을 쓰는 자산이 있으면 차단한다. 이름 변경은 제외하고 추가하는 것과 같다. 선택지는 빈 글자 · 겹침 없이 하나 이상 | 넣어 집계한다 |
| `required` | 필수로 변경할 때 값이 빈 자산이 있으면 차단한다 | 제외한다 — 폐기 자산은 수정할 수 없다(13-10) |
| `label` · `order` | 언제나 수정한다(라벨은 위 예약 라벨 검사) | — |

**표시 순서는 상위 단계부터다.** 대분류의 정의가 먼저, 그다음 중분류, 그다음 소분류이고, 같은 단계 안에서는 `order` 순이다. `order` 는 분류마다 0 부터 매겨지므로 단계를 먼저 보지 않으면 상위에서 상속한 컬럼이 하위 컬럼 사이에 배치된다. 이 순서가 등록 화면의 입력칸·목록 열·내보내기 칼럼 세 곳에 그대로 쓰인다.

분류를 변경하거나 분류를 다른 상위 아래로 옮겨(03-flows 20) 기존 `attrs` 에 고아 키가 생기면 **삭제하지 않고 그대로 둔다.** 화면에는 표시하지 않고 이력에는 남는다. 분류를 되돌렸을 때 값이 복원되어야 하기 때문이다.

값은 `asset.attrs` jsonb 에 저장된다. 이 테이블은 **등록 화면·목록 열·내보내기 칼럼·검증·CSV 예시 파일** 다섯 곳을 동시에 만든다.

**자산의 고정 컬럼과 같은 키·라벨을 쓰지 않는다**(2026-11-23, 2026-11-25 05-questions U9-1 (가)). 같은 값이 두 곳에 기재되면 CSV 의 열 이름이 겹치고, 어느 쪽이 정본인지 알 수 없다 — 시안 초안에 "보증 만료일" 이 속성으로 포함되어 있었다. 구매가도 속성으로 두지 않는다 — 계약 연결과 `asset.purchasePrice` 가 있다(`02-data-model-cost.md` "contract", 03-decisions 7-3).

| 차단 대상 | 목록 | 비교 |
|---|---|---|
| 예약 키 | `assetNo` · `serial` · `name` · `classId` · `model` · `osProduct` · `osRelease` · `osEdition` · `osDetail` · `osDetailAt` · `warrantyUntil` · `eolUntil` · `opStatus` · `holderId` · `managerId` · `managerPendingId` · `incidentStatus` · `auditUnchecked` · `ciaC` · `ciaI` · `ciaA` · `ciaSource` · `purchasePrice` · `purchasedAt` | `_` 를 제외하고 소문자로 통일한 뒤 비교한다 — 속성 키 규칙(영소문자 snake_case)으로 기재하는 `asset_no` · `warranty_until` · `purchase_price` 가 여기서 검출된다 |
| 예약 라벨 | 자산번호 · 시리얼 · 이름 · 분류 · 모델 · OS 제품 · OS 릴리스 · OS 에디션 · OS 상세 버전 · OS 상세 버전 기록일 · 무상 수리 만료 · 무상 수리(보증) 만료 · 보안 지원 종료 · 내용연수 만료 · 보증 만료일 · 내용연수 만료일 · 운영 상태 · 사용자 · 관리 책임자 · 구매가 · 취득일 · 구매일 · 사고 상태 · 실사 미확인 · CIA 점수 · 기밀성 · 무결성 · 가용성 · 보안 등급 | 공백을 모두 제외하고 소문자로 통일한 뒤 비교한다 — "보증만료일" · "os 제품" 도 검출된다 "구매일" 은 취득일의 예전 CSV 머리다 — 같은 컬럼으로 알아본다(2026-11-25 ⑩, 06-glossary) "보증 만료일" · "내용연수 만료일" 은 무상 수리 만료 · 내용연수 만료의 예전 이름이자 예전 CSV 머리다 — 같은 컬럼으로 받으므로 속성 라벨로도 차단한다(2026-12-01, 13-97 · 리뷰 R-52) 내보낸 자산 목록에만 있는 열 "사용자 조직" · "사용자 직책" · "OS" · "속성" 은 가져오지 않지만 예약 라벨이 아니다 — 같은 이름의 속성은 `속성:` 이 붙은 열로 들어오므로 겹치지 않는다(2027-01-02, 13-445 · 리뷰 R-415) |

- 예약 라벨은 **CSV 가져오기의 열 이름(가져오는 칸 · 제외하는 칸) 전부**를 포함한다. `tests/arch/import-columns.test.ts` 가 03-flows 14 의 두 테이블과 이 목록을 대조한다.
- 속성을 **만들 때**(키 · 라벨)와 **라벨을 수정할 때** 차단한다. 이미 저장된 정의는 삭제하지 않는다 — 라벨을 수정 전까지 그대로 쓴다.
- 기본 속성 템플릿(03-flows 23, 단계 U-11)의 키도 같은 목록으로 검사한다.

> jsonb 는 DB 가 타입을 검사하지 않는다. `type` 에 따른 검증을 반드시 service 에서 한다.

### job_role — 직무

> **보안 등급은 저장하지 않는다**(2026-11-24, 03-decisions 7-2). `ciaC + ciaI + ciaA` 가 7~9 면 1등급, 5~6 이면 2등급, 3~4 면 3등급이다. 계산은 `core/domain` 의 순수 함수 `securityGrade` 하나가 한다 — 자산(`asset.cia*`)과 직무에 같은 함수를 쓴다. 화면에는 등급만 보이고 합계는 보이지 않는다.

id, name(유일), ciaC, ciaI, ciaA, order, version, createdAt, updatedAt. 자산 할당 시 이 등급이 자산으로 복사된다.

**계정을 여러 명에게 한 번에 할당·해제할 때 묶음으로도 쓴다**(2026-11-19, 04-usage-feedback 17). 그룹 테이블을 따로 두지 않는다 — 직무를 선택하면 그 직무의 재직자가 선택된다(03-flows 10 "여러 건을 한 번에").

등급을 변경하면 `ciaSource = INHERITED` 이고 `inheritedFrom` 이 그 직무인 자산만 갱신한다 — `docs/design/03-flows.md` 의 절차를 따른다. **임직원의 직무가 변경될 때도 같은 절차로 그 사람의 보유 자산을 갱신한다.**

등급을 상속한 자산이 남아 있는 직무는 **삭제할 수 없다.** 삭제하면 `inheritedFrom` 이 없는 직무를 가리켜 그 자산의 등급을 더는 갱신할 수 없다.

### people_sync_seen — 공급자 사용자를 마지막으로 본 시각 (2026-12-25, 03-flows 14-3 · 03-decisions 13-357 · 리뷰 R-300)

provider(`GOOGLE` · `MICROSOFT`) · email(소문자, 기본 이메일과 별칭 모두 행 하나씩) — 묶음 기본키. active(마지막으로 볼 때 활성) · firstSeenAt · lastSeenAt · lastLoginAt? · accountCreatedAt?. "목록에 없음 · 전에 보인 적 있음" 판정에 쓴다. 뒤의 두 컬럼은 Google 의 마지막 로그인과 계정 생성 시각이며(2027-01-02, 03-decisions 13-470 · 리뷰 R-436) 오래 로그인하지 않은 계정의 판정(`docs/flows/account-sync.md`)에만 사용한다. 로그인 기록이 없으면 `lastLoginAt` 만 비어 있고, Microsoft 는 둘 다 비어 있다. 목록을 끝까지 받은 실행만 쓴다. 사람을 파기하면 그 사람의 이메일 행을 같은 트랜잭션에서 삭제한다. 소유 모듈은 directory.

### people_sync_excluded — 대상 아님 이메일 (2026-12-25, 리뷰 R-300)

email(기본키, 소문자) · name(삭제할 때의 이름 — 복원 창에 보인다) · excludedAt · excludedBy?. 수집이 다시 등록하지 않는다. [복원]은 행을 삭제한다. 소유 모듈은 directory.

### people_sync_check — 임직원 확인 필요 (2026-12-25, 리뷰 R-300)

personId(기본키) · reason(`SUSPENDED` 공급자에서 정지 · `LEFT_ACTIVE` 퇴사자 계정 활성) · provider? (한 공급자만 보고 정한 행) · since(처음 표시된 시각, 실행마다 유지한다). 실행마다 목록을 끝까지 받은 공급자 해당분을 다시 저장한다. "조직 없음" 은 행을 두지 않고 계산한다(`person.syncCreatedAt` 있음 · 조직 없음 · 퇴사 아님). 소유 모듈은 directory.

### people_sync_hidden — 숨긴 확인 필요 줄 (2026-12-25, 13-357 ⑦ · 리뷰 411)

personId · reason(`SUSPENDED` · `LEFT_ACTIVE` · `NO_ORG`) — 묶음 기본키. hiddenAt · hiddenBy?. [대상 아님] 을 클릭했지만 삭제할 수 없는 사람(직접 등록했거나 기록이 있음)의 그 이유 확인 행을 다시 실행하지 않는다 — 수집은 이 (사람 · 이유)의 `people_sync_check` 행을 만들지 않고, "조직 없음" 계산도 제외한다. [복원]은 행을 삭제한다. 사람을 삭제하면 함께 삭제되고(`ON DELETE CASCADE`), 파기하면 같은 트랜잭션에서 삭제한다. 소유 모듈은 directory.

### people_sync_run — 임직원 자동 반영 실행 (2026-12-25, 리뷰 R-300)

id · provider · startedAt · finishedAt? · ok · users(받은 활성 사용자 수) · created(등록) · flagged(확인 필요 — 공급자에서 정지 · 퇴사자 계정 활성) · failReason?(`CONFIG` · `AUTH` · `HTTP` · `NETWORK` · `PARSE` 만 — 이메일 · 응답 본문 없음). 1년 뒤 삭제한다(`people-sync-run-cleanup`). 소유 모듈은 directory.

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

`directory` 모듈의 테이블이다. 서약할 때마다 한 행을 추가하고(다시 서약해도 지난 행은 남는다) 화면은 서약일이 가장 늦은 행을 보인다. 사람을 파기하면 행과 파일을 함께 삭제한다(03-flows 9). 저장은 `change_log` `PERSON_PLEDGE` 와 같은 트랜잭션.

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

`directory` 모듈의 테이블이다. 해마다 행이 누적되어 연도별 이수 이력이 남는다(사람 컬럼 하나로 두면 지난해 기록을 덮어쓴다). "올해 미이수" 는 이수일이 한국 날짜 올해인 행이 없다는 뜻이다. 사람을 파기하면 함께 삭제한다. 가져오기는 `change_log` `TRAINING_IMPORT`(건수만) 한 행.

### training_sync_run — 보안 교육 이수 · 서약 자동 수집 실행 (2026-12-23, 03-decisions 13-290 · 리뷰 R-244)

| 컬럼 | 비고 |
|---|---|
| id | uuid |
| kind | `TRAINING`(보안 교육 이수) · `PLEDGE`(보안 서약) |
| provider | `XAPI` · `DOCUSIGN` |
| startedAt | 실행 시각 |
| ok | 성공 여부 |
| received · matched · added · unknown | 받은 기록 수 · 원장 사람과 일치한 수 · 새로 넣은 행 수 · 등록되지 않은 이메일 수(서로 다른 이메일). **건수만** 남긴다 |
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
