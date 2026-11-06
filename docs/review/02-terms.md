# 02 용어 정리 — 결정 기록

> v1.0 · 2026-11-06 · `06-glossary.md` 개정의 재료. **미결이 전부 닫히면 glossary 로 옮기고 이 문서는 닫는다.**

용어 정의서(`용어 정의서_2026-11-06_Silas_v1.3.xlsx`)를 주고받으며 정한 것을 모았다. 대화에만 있으면 사라지므로 여기 둔다.

**이 문서만으로는 다시 어긋난다.** 이름 충돌의 원인은 라벨이 모듈마다 독립 정의되고 공유 창구가 없는 것이다 — 같은 열쇠를 두 모듈 이상이 각자 정의한 것이 32개, 그중 한국어가 어긋난 것이 13개다. 여기서 값을 맞추는 것은 증상 처리이고, 구조는 `01-structure.md` 의 **R-5** 에서 고친다. 둘을 같이 닫아야 한다.

## 확정 — 화면에 보이는 한국어

| 코드 | 한국어 |
|---|---|
| `holder` (자산을 쓰는 임직원) | 사용자 |
| `software_account.personId` (계정을 쓰는 임직원) | 사용자 |
| `SoftwareType.INTERNAL` | 내부 시스템 |
| `AccountStatus.ACTIVE` | 활성 |
| `AccountStatus.SUSPENDED` | 비활성 |
| `OpStatus.WIPE_PENDING` | 초기화 필요 |
| `ChangeAction.CREATE` / `UPDATE` / `DELETE` | 생성 / 편집 / 삭제 |
| `AppSetting` | 앱 설정 |
| `Attachment` | 첨부자료 |
| `ChangeLog` | 변경이력 |
| `IpAllowlist` | IP 허용목록 |
| `LoginLog` | 로그인 이력 |
| `ContractTarget` | 계약 대상 |
| `FxRate` | 환율 |
| `OsEol` | OS 지원 종료 |
| `HwSupport` | 기기 지원 종료 |
| `NotificationLog` | 알림 이력 |
| `PermissionChange` | 권한 변경 이력 |
| `PersonDisposal` | 임직원 개인정보 파기 이력 |

`보유자` 는 더 쓰지 않는다. `eol` 이 `colHolder` 를 "사용자" 로, 나머지가 "보유자" 로 적던 것이 이 결정으로 해소된다.

## 확정 — 코드 이름

| 지금 | 바꿀 것 | 비용 |
|---|---|---|
| `policy.isAdmin` | **`isSystemAdmin`** | 함수명. 마이그레이션 없음 |
| `account.swType` · `cost.softwareType` (라벨 묶음) | **`softwareType`** 으로 통일 | 없음 |
| `eol.verdict` · `expiry.eolVerdict` | **`eolVerdict`**, 정의는 한 곳에만 | 없음 |
| `software_account.isAdmin` (컬럼) | **그대로 둔다** | — |

`policy.isAdmin` 과 `software_account.isAdmin` 이 **같은 이름 다른 뜻**이었다. 지금 깨지지는 않는다 — 컬럼을 쓰는 7개 파일 중 `policy.isAdmin` 을 import 하는 곳이 없다. 한 파일에서 둘을 같이 쓰는 순간 틀리므로 함수 쪽 이름을 바꾼다.

## 확정 — 시스템 역할은 화면에 띄우지 않는다

`user.role`(`USER` · `ADMIN` · `SUPERADMIN`)은 **지금 어느 화면에도 한국어로 나오지 않는다.** locales 어디에도 라벨이 없고, 검색에 걸리는 `role` 은 전부 `role="alert"`(HTML)이거나 `jobRole`(직무)이다.

그래서 한국어 표기를 **정하지 않는다.** 화면에 띄울 일이 생기는 시점은 **단계 8** 이다.

- `07-permissions:229` — 유효 권한 미리보기를 연 1회 검토 증적으로 내보낸다
- `PermissionChange.beforeRole` · `afterRole` 을 보여주는 화면

그때 정한다. **미루는 것이 아니라 미룬다는 사실을 적어 둔다.**

## 확정 — "관리자" 라벨 규칙

`software_account.isAdmin` 의 화면 라벨은 **"관리자"** 그대로 둔다. 시스템 역할이 화면에 안 나오므로 겹칠 자리가 없다.

**소프트웨어 이름이 같은 화면에 없으면 `{software.name} 관리자` 로 적는다.**

| 어디 | 어떻게 | 왜 |
|---|---|---|
| 소프트웨어 상세 | `관리자` | 제목이 `{software.name}` (software-detail.tsx 48) |
| 계정 관리 목록 | `관리자` | 바로 옆 열이 `softwareName` (account-rows.tsx 185) |
| 알림 본문 | `{software.name} 관리자` | 보낸 문장을 그대로 저장하므로 나중에 맥락이 없다 |
| 단계 8 내보내기 | `{software.name} 관리자` | 증적 파일에는 맥락이 없다 |
| 임직원 기준 계정 목록 | `{software.name} 관리자` | 아직 화면이 없다 |

**보간하는 값은 `software.name` 이다.** `license_plan.name` 이 아니다 — 거기 들어가는 값은 "풀"·"뷰어"·"상한 3석" 같은 플랜명이고, GWS 수퍼관리자와 내부 시스템은 **플랜이 아예 없어** 보간할 값이 없다(`03-flows:236`). `software.name` 은 `SAAS`·`INTERNAL`·`PACKAGE` 세 종류 전부 반드시 값이 있다.

범주어 "소프트웨어" 는 그대로 둔다. 이 시스템에서 `software` 는 설치형만이 아니라 셋을 담는 상위 개념이다(`02-data-model:234` — "내부 시스템도 포함한다"). 좁은 쪽이 `PACKAGE`(설치형)다.

---

## 미결 — 사람이 정해야 함

### M-1 · 표 이름 4건

설명을 붙여 다시 물었으나 아직 답이 없다. `용어 정의서 v1.3` 의 "남은 이름" 탭.

| 표 | 무엇 |
|---|---|
| `SoftwareAccount` | 소프트웨어마다 임직원에게 발급된 계정 한 건 |
| `SharedAccountAccess` | 공용계정에 접근할 수 있는 사람 명단. 시점마다 쌓는다 |
| `EolReview` | 교체 판정을 사람이 확인한 기록 |
| `IpSetting` | IP 제한 on/off 와 15분 유예 |

### M-2 · `AccountStatus.CLOSED`

한국어를 "삭제됨" 으로 하실 경우 enum 도 `DELETED` 가 맞는지 물으셨다. **이 시스템의 행은 지우지 않는다** — 지우면 그 계정이 있었다는 이력이 사라진다. 없어지는 것은 공급자 쪽 실제 계정이다.

| 안 | 한국어 | enum | 비용 |
|---|---|---|---|
| 가 | 해지됨 | `CLOSED` 유지 | 없음 |
| 나 | 삭제됨 | `DELETED` 로 변경 | 마이그레이션 1건 + `02-data-model` 수정 |

### M-3 · `software_account.ownerId` 의 한국어

지금 "책임자". "소유자" 로 바꾸자는 제안이 있었다.

`06-glossary.md` 가 자산의 `holder` 에 대해 `owner` 를 쓰지 말라고 적어 둔 터라, 한국어 "소유자" 와 "사용자" 가 나란히 놓이면 자산 쪽으로 읽힐 여지가 있다. **"책임자" 가 "상시 1명 유지" 규칙과도 맞아 보인다** — 제 의견이며 결정은 받지 않았다.

### M-4 · 문서·주석에서 `SUPERADMIN` 을 부르는 말

화면에는 안 나오지만 문서에서는 계속 부른다. 지금 두 가지로 갈려 있다.

| 문서 | 부르는 말 |
|---|---|
| `07-permissions:23` (역할표 정의) | 시스템 운영자 |
| `03-flows:43 · 47 · 51` | 최고관리자 |
| `policy.ts:31 · 43` (주석) | 최고관리자 |

역할표가 정의를 들고 있으니 **"시스템 운영자"** 로 통일하자는 것이 제 의견이다. 결정은 받지 않았다.

### M-5 · ISMS-P 항목 번호 9건

가장 큰 것이다. **설계 문서 전체에서 ISMS-P 항목을 인용한 곳이 네 군데뿐이다.**

| 항목 | 어디 | 무엇에 |
|---|---|---|
| 2.5.2 책임추적성 | `03-flows:289` | `shared_account_access` 시점 스냅샷 |
| 2.5.5 권한 검토 | `07-permissions:229` | 유효 권한 미리보기 |
| 2.6 접근통제 | `07-permissions:199` | `permission_change` |
| 2.9.3 복구 테스트 | `05-operations:54` | 백업 리허설 |

나머지 표에는 "그렇게 동작한다" 만 있고 **왜 있어야 하는지가 없다.** `person_disposal` 조차 "보유기간 초과다" 뿐이고 항목 번호도 법령 조항도 없다.

항목 번호는 **붙이지 않았다.** 잘못 적으면 심사에서 그대로 문제가 되고, 문서의 "2.5.5 = 권한 검토" 와 내 기억이 어긋나는 부분이 있어 확인할 방법이 없다. 업무상 왜 필요한지는 `용어 정의서 v1.3` 의 "근거" 탭에 적어 두었으니 번호만 달면 된다.

번호가 달리면 `docs/design/` 에 **요구사항 추적표**로 옮긴다. 단계 8 증적 내보내기가 그대로 쓸 수 있는 모양으로 둔다.

---

## 닫는 법

M-1~M-5 가 전부 닫히면

1. `06-glossary.md` 를 개정한다 (확정분 전체 + 라벨 규칙)
2. 코드·라벨을 맞추는 지시서를 `docs/implementation/` 에 만든다
3. 요구사항 추적표를 `docs/design/` 에 만든다
4. 이 문서를 지운다
