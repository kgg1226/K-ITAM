# 06 용어

같은 것을 다른 이름으로 부르면 코드가 흩어진다. 아래 표의 오른쪽 이름만 쓴다.

## 자산

| 뜻 | 쓸 이름 | 쓰지 말 것 |
|---|---|---|
| 자산 | `asset` | item, device, equipment, hardware |
| 자산번호 | `assetNo` | assetCode, assetNumber, tag, label |
| 시리얼 | `serial` | serialNo, sn |
| 보유자 | `holder` / `holderId` | owner, user, assignee, possessor |
| 운영 상태 | `opStatus` | status, state |
| 사고 상태 | `incidentStatus` | lostStatus, issueStatus |
| 실사 미확인 | `auditFlag` | checked, verified |
| 이력 | `event` / `AssetEvent` | log, history, audit, trail |
| 분류 | `classification` | category, type, kind |
| 분류별 속성 | `attrs` | properties, meta, custom, extra |
| 속성 정의 | `attrDef` | fieldDef, schema |
| 등급 | `cia` | grade, level, rating |
| 등급 출처 | `ciaSource` | inherited, isManual |

## 사람과 조직

| 뜻 | 쓸 이름 | 쓰지 말 것 |
|---|---|---|
| 임직원 | `person` | employee, member, staff |
| 시스템 사용자 | `user` | account (계정과 혼동) |
| 조직 | `org` | department, team, group |
| 직무 | `jobRole` | position, title, job |

`person` 과 `user` 는 다르다. 모든 임직원이 이 시스템의 사용자는 아니다.

## 소프트웨어와 계약

| 뜻 | 쓸 이름 | 쓰지 말 것 |
|---|---|---|
| 소프트웨어 | `software` | app, saas, service, product |
| 라이선스 플랜 | `licensePlan` / `license_plan` | `licenseTier`, `등급`, `tier` |
| 좌석 | `seat` | license (좌석 의미로), slot |
| 계정 | `account` | credential, login |
| 공용계정 | `sharedAccount` | commonAccount, groupAccount |
| 계약 | `contract` | subscription, agreement |
| 실제 결제 | `payment` | billing, charge, invoice |
| 관리용 월 환산 | `costAccrual` | monthlyCost, amortized |

`payment` 와 `costAccrual` 은 다른 숫자다. "월 비용" 이라는 모호한 이름을 쓰지 않는다.

**라이선스의 종류는 "플랜"(`license_plan`)이다.** "등급" 이라 부르지 않는다 — 이 시스템에는 이미 CIA 등급이 있어 섞인다. Figma 풀·뷰어, MS 365 E3·E5 가 플랜이다. 자산·직무의 `cia` 만 "등급" 이다.

## 상태값

enum 값은 SCREAMING_SNAKE 로 쓰고 아래 목록을 벗어나지 않는다.

| 축 | 값 |
|---|---|
| `OpStatus` | `IN_USE` `WIPE_PENDING` `IN_STOCK` `REPAIR` `DISPOSED` |
| `IncidentStatus` | `NONE` `SUSPECT_LOST` `INVESTIGATING` `LOST` |
| `CiaSource` | `INHERITED` `MANUAL` |
| `LoginResult` | `SUCCESS` `FAIL` `BLOCKED` |
| `PersonStatus` | `ACTIVE` `LEAVE` `LEFT` |
| `ChangeAction` | `CREATE` `UPDATE` `DELETE` |
| `AccountStatus` | `ACTIVE` `SUSPENDED` `CLOSED` |
| `SoftwareType` | `SAAS` `INTERNAL` `PACKAGE` |
| `ContractCycle` | `ANNUAL` `MONTHLY` `ONETIME` |

`EXPIRED` 라는 상태는 없다. 보증과 내용연수는 날짜일 뿐 상태가 아니다.

## 함수 이름

| 하는 일 | 접두 | 예 |
|---|---|---|
| 하나 조회 | `get` | `getAsset` |
| 여러 건 조회 | `list` | `listAssets` |
| 존재 확인 | `has` / `exists` | `hasAccount` |
| 가능 여부 | `can` | `canAssign` |
| 상태 변경 | 동사 | `assign`, `acceptReturn`, `completeWipe` |
| 변환 | `to` | `toDto`, `toDomain` |

`handle`, `process`, `manage`, `doSomething` 같은 이름을 쓰지 않는다. 무엇을 하는지 드러나지 않는다.

## 한국어 문구

- 화면 문구는 명사형이나 서술형 중 하나로 통일한다. 목록 제목은 명사형.
- "~하실 수 있습니다" 대신 "~합니다" 또는 명사형.
- 오류 문구에 "오류가 발생했습니다" 를 쓰지 않는다. 무엇이 잘못됐는지 적는다.
- **문서와 주석에 뜻이 바로 떠오르지 않는 말을 새로 만들어 쓰지 않는다.** 짧게 줄일 말이 없으면 줄이지 말고 풀어서 쓴다(2026-11-10). 예: 배포의 "청록 교대" → "두 벌 번갈아 띄우기", "받는 벌" → "요청을 받는 벌". 앱의 두 벌 이름 `app-blue`·`app-green` 은 구분 표지일 뿐 색과 관계없다.
