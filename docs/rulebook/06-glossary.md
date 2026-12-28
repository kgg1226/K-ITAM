# 06 용어

> v4.12 · 2026-12-28 · 운영자 지시("PoC 같은 건 테스트라고 함")로 소프트웨어 확인 · PoC 를 뜻하는 "시험" 을 화면 · 문서 · 코드 주석 전체에서 "테스트" 로 바꿨다. "쓰지 않는 말" 표에 한 줄을 더해 `tests/arch/glossary.test.ts` 가 막는다. ISMS-P 인증 기준 항목 이름의 인용만 원문 그대로 둔다.
> v4.11 · 2026-12-26 · 화면 표기 단어집에 오늘 할 일 "보안 업데이트 미적용" 의 0건 보조 줄 "현재 v버전" 을 더했다 — 0건 항목도 표시(03-decisions 13-377 · 리뷰 R-309).
> v4.10 · 2026-12-26 · 화면 표기 단어집에 대시보드 오늘 할 일의 구역 이름 "조치 필요 · 확인 필요" · "외부 연동 오류" · "분실 조치" 와 새로 모은 항목 이름 · 사유를 더했다(03-decisions 13-376 · 리뷰 R-308).
> v4.9 · 2026-12-26 · 운영자 지적("한글 원칙이 시스템에 반영되지 않음")으로 화면 글 3,979개를 문구 기준(13-279)에 다시 대조했다 — 원장 → K-ITAM · 등록되지 않은, 판 → 버전, 바꾸다 → 변경, 올리다 → 업로드 · 등록, 받기 → 다운로드 · 발급, 가림 → 마스킹, 쪽 → 페이지, 꼴 → 형식, 말단 → 최하위, 끝일 → 종료일. "쓰지 않는 말" 표에 35줄을 더해 `tests/arch/glossary.test.ts` 가 막는다.
> v4.8 · 2026-12-20 · 로그인 이력의 결과 꼬리표에 회사 계정 로그인 거절 사유 넷을 더했다(03-decisions 13-282 · 리뷰 R-236).
> v4.7 · 2026-12-20 · 화면 문구를 상용 한자어 · 외래어로 줄였다 — 고르다 → 선택, 고치기 → 수정, 되돌리기 → 취소 · 복원, 셈 · 몫 → 기준 · 비용, 내려받기 → 다운로드, 가림 → 마스킹, 올리기 → 업로드 등 18개 말을 "쓰지 않는 말" 표에 더했다(03-decisions 13-279 · 리뷰 R-232).
> v4.6 · 2026-12-09 · 화면 표기 단어집에 "시트 추가" · 시트 상한 줄 "{플랜} {사용}/{상한}" 을 더했다 — 넘는 할당은 막는다(03-decisions 13-222 ⑩ · 13-223 · 리뷰 R-123). 예전 경고 상자의 "그래도 할당" · "시트 상한 고치기" 는 쓰지 않는다.
> v4.5 · 2026-12-08 · 열거값 `ContractCycle` 의 화면 이름을 "월 결제 · 연 결제 · 일회성" 으로 고쳤다(예전 "월간 · 연간"). 결제 주기를 가리키는 "월간 · 연간" 은 "쓰지 않는 말" 표에 넣지 않는다 — "월간 비용" · "월간 내보내기" · 실사 회차 이름 예시 "2026 연간 실사" 와 글자가 겹쳐 가드로 막을 수 없다(03-decisions 13-217 · 리뷰 R-119).
> v4.4 · 2026-12-08 · 화면 표기 단어집에 "해제하면 줄어드는 비용 · 해제해도 나가는 비용" 을 더했다 — 퇴사 정리 상자 합계 두 줄(03-decisions 13-216 · 리뷰 R-118).
> v4.3 · 2026-12-08 · "쓰지 않는 말" 표에 "남은 가치 → 잔존가" · "내년 늘어날 금액 → 내년 예상 상승분" 을 더하고, 변경 이력 칸 이름에 `expectedRaisePct`(내년 예상 인상률)를 더했다(03-decisions 13-188 · 13-189 · 리뷰 R-101).
> v4.2 · 2026-12-08 · "쓰지 않는 말" 표에 "월 환산 · 월 비용 → 월간 비용", "월 감가상각 → 감가상각", "월 단가 → 단가" 를 더하고 `NAMED` 예외를 비웠다. 대상 종류 `cost_accrual` 의 말을 "월간 비용" 으로(03-decisions 13-211 · 13-215 · 리뷰 R-117).
> v4.1 · 2026-12-08 · "쓰지 않는 말" 표에 "셈에서 빠짐 → 계산 제외" 를 더했다 — 하드웨어 상세 문구(03-decisions 13-206 · 리뷰 R-115).
> v4.0 · 2026-12-03 · "항목 이름" 표에 `previousId`(이전 계약)를 더했다 — 계약 갱신 사슬(03-decisions 13-166 · 리뷰 R-72).
> v3.9 · 2026-12-03 · "로그인 아이디" 하나로 — 화면 표기 단어집의 쓰지 않는 말과 "쓰지 않는 말" 표에 "계정 식별자", 항목 이름 `loginId` 를 "로그인 아이디" 로(리뷰 R-65 차).
> v3.8 · 2026-12-03 · "항목 이름" 표에 `serial`(시리얼)을 더했다 — api 거름 오류도 이 표의 말로 칸 이름을 낸다(영문 키를 화면에 내지 않는다, 리뷰 R-65 카).
> v3.7 · 2026-12-03 · "의견" 절에 제보 저장소 라벨 `의견함` 과 본문 칸 이름 넷(구분 · 발생 화면 · 현상 · 기대 결과)을 더했다(03-decisions 13-154 · 리뷰 R-64).
> v3.6 · 2026-12-01 · "제품 이름" 절(K-ITAM — 03-decisions 13-132 · 리뷰 R-56)과 "쓰지 않는 말" 두 줄(자산관리 시스템 · 자산 원장)을 더했다.
> v3.5 · 2026-12-01 · "의견" 절에 제보 · 제보 저장소 · 격리 · 묶음 · 지금 단계 · 비공개 취약점 신고를 더했다(03-decisions 13-129 ~ 13-131, 리뷰 R-55).
> v3.4 · 2026-12-01 · "의견" 절(의견 · 의견함 · Git 작업)과 상태값 `FeedbackKind` · `FeedbackStatus` 를 더했다(03-decisions 13-71 · 13-75 · 13-111 ~ 13-115, 리뷰 R-46).
> v3.3 · 2026-12-01 · 화면 표기 단어집에 "조직 · 조직도" · "분류 · 기록"(묶음 메뉴와 탭의 이름, 03-decisions 13-73 · 리뷰 R-50)을 더했다.
> v3.2 · 2026-11-29 · 로그인 이력의 결과 꼬리표 표를 더했다(03-decisions 13-41 · 13-42).
> v3.1 · 2026-11-29 · 조직장(`org.headId`)과 변경 이력 칸 `headId` 를 더했다(03-decisions 13-43).
> v3.0 · 2026-11-23 · 화면 시안 v1.6 의 말을 옮겼다(03-decisions U-4 · U-8 · U-9 · U-16 · U-18). 역할 표를 사용자 종류로 바꿨다.
> v2.1 · 2026-11-14 · "쓰지 않는 말" 표를 더했다(리뷰 13 R-18). 로그인 이력의 주소와 코드 이름을 "바꾼 이름" 에 더했다(N-9).
> v2.0 · 2026-11-13 · `docs/review/02-terms.md` 의 확정분과 2026-11-13 의 이름 결정을 옮겼다.

같은 것을 다른 이름으로 부르면 코드가 흩어진다. 아래 표의 이름만 쓴다.

## 이름은 뜻을 담는다

**모든 이름은 그것이 가리키는 상태·속성의 뜻을 담아야 한다**(운영자, 2026-11-13).

- 코드의 이름, 화면의 말, 동작의 이름이 **같은 뜻**을 가리킨다. 단추가 "해제" 이고 동작이 `releaseAccount` 인데 상태만 `CLOSED` 인 것은 어긋난 것이다.
- **뜻이 바로 떠오르지 않는 말을 만들지 않는다.** `auditFlag` 의 flag 는 무엇의 표시인지 말하지 않는다. `isAdminOrAbove` 의 above 는 무엇의 위인지 말하지 않는다. 역할 이름을 그대로 적는다.
- **비슷한 글자로 다른 뜻을 부르지 않는다.** `LEAVE`(휴직)와 `LEFT`(퇴사)가 그랬다.
- **같은 이름으로 다른 뜻을 부르지 않는다.** 정책 함수 `isAdmin`(자산 담당자 이상인가)과 계정의 `isAdmin` 칸(그 소프트웨어의 관리자 계정인가)이 그랬다.
- 새 상태값을 더하면 아래 "상태값" 표에 **값·화면의 말·뜻**을 먼저 적는다. `tests/arch/glossary.test.ts` 가 이 표와 스키마의 enum, 화면 라벨을 맞댄다.
- **이름을 바꿔도 이력은 고치지 않는다.** 자산 이력과 변경 이력에 남은 옛 이름은 그대로 두고 읽는 쪽이 받는다. 그래서 이름은 실제 데이터가 쌓이기 전에 바로잡는다 — 아래 "바꾼 이름" 에 옛 이름을 남긴다.

## 자산

| 뜻 | 쓸 이름 | 화면의 말 | 쓰지 말 것 |
|---|---|---|---|
| 자산 | `asset` | 자산 | item, device, equipment, hardware |
| 자산번호 | `assetNo` | 자산번호 | assetCode, assetNumber, tag, label |
| 시리얼 | `serial` | 시리얼 | serialNo, sn |
| 그 자산을 쓰는 임직원 | `holder` / `holderId` | **사용자** | owner, user, assignee, possessor · 한국어 "보유자" |
| 운영 상태 | `opStatus` | 운영 상태 | status, state |
| 사고 상태 | `incidentStatus` | 사고 상태 | lostStatus, issueStatus |
| 실사에서 확인되지 않음 | `auditUnchecked` | 실사 미확인 | auditFlag, checked, verified |
| 이력 | `event` / `AssetEvent` | 변경 이력 | log, history, audit, trail |
| 분류 | `classification` | 분류 | category, type, kind |
| 분류별 속성 | `attrs` | 분류별 속성 | properties, meta, custom, extra |
| 속성 정의 | `attrDef` | 속성 정의 | fieldDef, schema |
| C · I · A 각각의 1~3 값 | `cia` (`ciaC` · `ciaI` · `ciaA`) | **CIA 점수** | grade, level, rating · "CIA 등급"(2026-11-23 에 물림 — 점수에서 정하는 "보안 등급" 과 섞인다) |
| 점수에서 정하는 자산의 중요도 | `securityGrade(c, i, a)` (`core/domain`, 저장하지 않고 계산) | 보안 등급 (1등급 · 2등급 · 3등급) | 중요도 등급, CIA 합계 |
| 그 자산을 맡은 사람 | `managerId` | 관리 책임자 | owner, 담당자 |
| 분류별 속성 묶음 | `attrs` | **상세 정보** | 사양, 속성(속성 정의 화면의 말과 섞인다) |
| 자산·계정을 사람에게 붙이는 일 | `ASSIGN` | **할당** | 배정(2026-11-23 에 물림) |
| 등급 출처 | `ciaSource` | — | inherited, isManual |
| 자산을 들인 날 | `purchasedAt` | **취득일** | 구매일, 구매일자, 산 날 (2026-11-25 운영자 — U-12 에서 화면 · CSV 머리를 고친다. CSV 예약 라벨은 예전 머리 "구매일" 도 같은 칸으로 알아본다) |
| 내보내기 파일을 만듦 | `EXPORT_GENERATED` | 내보내기 생성 | export, 다운로드 (2026-11-25, step-U U-12i) |

**화면과 문서의 말은 "사용자" 하나다.** "보유자" 는 쓰지 않는다 — 가지고 있는 사람이 곧 쓰는 사람이다(2026-11-13). 코드 이름은 `holder` 로 둔다. `user` 는 이 시스템에 로그인하는 계정을 가리키는 이름으로 이미 쓰고 있어, 자산을 쓰는 임직원에 `user` 를 붙이면 둘이 섞인다.

## 사람과 조직

| 뜻 | 쓸 이름 | 화면의 말 | 쓰지 말 것 |
|---|---|---|---|
| 임직원 | `person` | 임직원 | employee, member, staff |
| 이 시스템에 로그인하는 계정 | `user` | — | account (소프트웨어 계정과 혼동) |
| 조직 | `org` | 조직 | department, team, group |
| 조직장 — 그 조직에 바로 속한 재직자 한 명, 보이기만 한다(2026-11-29, 03-decisions 13-43) | `org.headId` | 조직장 | leader, manager(관리 책임자와 혼동), owner |
| 직무 | `jobRole` | 직무 | position, title(직책과 혼동), job |
| 직책 — 회사 안의 직위 · 맡은 자리, 자유 입력(2026-12-01, 03-decisions 13-99 · 리뷰 R-54). 직무와 다르다 — 직무는 보안 등급과 이어지고 공개 범위로 가려진다 | `person.title` | 직책 | position, rank, jobTitle |

`person` 과 `user` 는 다르다. 모든 임직원이 이 시스템의 사용자는 아니다.

### 사용자 종류 (2026-11-23, 07-permissions "사용자 종류")

| 뜻 | 쓸 이름 | 화면의 말 | 쓰지 말 것 |
|---|---|---|---|
| 아무 관리 권한도 없는 계정 | `role = USER` | 일반 사용자 | 일반 임직원(사람 `person` 과 섞인다) |
| 시스템의 모든 것을 관리하는 계정 | `role = SUPERADMIN` | **최고 관리자** | 시스템 운영자(2026-11-23 에 물림) · 최고관리자(띄어 쓴다) · 슈퍼관리자 |
| 권한 묶음 | `perm_group` · `PermGroup` | 권한 그룹 | role, 역할(옛 체계), team |
| 권한을 주는 단위 | `area` · `Area` | 권한 항목 | scope(범위와 섞인다), menu |
| 권한의 단계 | `level` · `Level` (0 · 1 · 2 · 3) | 없음 · 조회 · 수정 · 삭제 (위가 아래를 포함) | read/write, 읽기/쓰기, 관리(옛 3단계의 말) |
| 그룹과 개별을 합친 결과 | `perms` (`Ctx`) | 실제 권한 | effective, 유효 권한(화면에서는 "실제 권한") |
| 그룹 밖에서 한 사람에게 더 준 것 | `user_perm_grant` | 개별 추가 권한 | override, 예외 |
| 특정 객체를 맡은 사람 | `managerId` | **관리 책임자** | owner, 소유자, 담당자(자산 담당자 그룹과 섞인다). 공용 계정은 이미 쓰는 `sharedAccountResponsibleId` 를 그대로 두고 화면의 말만 "관리 책임자" 로 맞춘다 |
| 정보마다 누구에게 보일지 | `visibility` · `FieldSpec` | 정보 공개 범위 | 노출 설정, privacy |
| 마이그레이션이 만드는 기본 그룹 | `builtIn` 그룹 | 자산 담당자 | admin, ADMIN |

"최고관리자" 라고 붙여 쓰지 않는다 — 띄어 쓴다.

**"자산 담당자" 는 이제 역할이 아니라 권한 그룹의 이름이다.** 최고 관리자가 이름을 바꿀 수 있으므로 코드에 이 말을 적어 판정하지 않는다.

`core/domain/auth/policy.ts` 가 묻는 것은 이제 "이 항목에 이 단계가 있나" 다.

| 묻는 것 | 이름 | 쓰지 말 것 |
|---|---|---|
| 역할이 `SUPERADMIN` 인가 | `isSuperadmin` | `isSuper` |
| 항목의 단계 | `level(ctx, area)` (policy.ts 안에서만) | `hasPermission`, `isAdminOrSuperadmin`(2026-11-23 에 없앴다) |
| 이 객체의 관리 책임자인가 | `manages(ctx, obj)` (policy.ts 안에서만) | `isOwner` |

service·api·화면은 이 둘을 직접 부르지 않고 `can*` 정책 함수를 부른다(rulebook 03).

## 소프트웨어와 계약

| 뜻 | 쓸 이름 | 화면의 말 | 쓰지 말 것 |
|---|---|---|---|
| 소프트웨어 | `software` | 소프트웨어 | app, saas, service, product |
| 라이선스 플랜 | `licensePlan` / `license_plan` | 플랜 | `licenseTier`, `등급`, `tier` |
| 좌석 | `seat` | 시트(2026-12-06, 13-194) | license (좌석 의미로), slot |
| 계정 | `account` | 계정 | credential, login |
| 그 계정을 쓰는 임직원 | `personId` | 사용자 | 한국어 "보유자" |
| 공용 계정 | `sharedAccount` | 공용 계정 | commonAccount, groupAccount |
| 공용 계정 책임자 | `sharedAccountResponsibleId` / `shared_account_responsible_id` | 책임자 | `ownerId`(소유자로 읽힌다) |
| 여럿이 쓰는 기기의 사용 조직 | `sharedOrgId` / `shared_org_id` | 공용 · 사용 조직 | 공유 기기, 공동 사용자(13-321 · 리뷰 R-273 — 자산 사용자 칸의 값 "공용") |
| 그 소프트웨어의 관리자 계정인가 | `isAdmin` (`software_account` 의 칸) | 관리자 | — |
| 회사 계정으로 승인됐지만 소프트웨어와 이어지지 않은 외부 앱(2026-12-26, 13-359 · 리뷰 R-301) | `unlistedApp` / `unlisted_app` | 등록되지 않은 앱 | saas app, shadow IT, 섀도 IT, 미등록 앱 |
| 계약 | `contract` | 계약 | subscription, agreement |
| 실제 결제 | `payment` | 결제 | billing, charge, invoice |
| 관리용 월간 비용 — 매달 내는 돈과 연 · 다년 결제를 달마다 나눈 몫의 합 (2026-12-08, 13-211 · 13-215) | `costAccrual` | 월간 비용 | monthlyCost, amortized, 월 환산 · 월 비용(13-211 · 13-215 로 물러남) |
| 분류의 내용연수(년) (2026-12-04, 13-187) | `usefulLifeYears` (`classification` 의 칸) | 내용연수 | `lifespan`, 사용 연한 |
| 다시 사지 않을 자산 표시 (13-187) | `noReplace` (`asset` 의 칸) | 교체 안 함 | `noRenew`(계약 갱신과 섞인다) |
| 한 달 치 감가상각 금액 (13-187) | `monthlyDepreciation` (`core/domain/depreciation.ts`) | 감가상각 | 상각비, `amortization`(월간 비용과 섞인다) |
| 지금까지 감가상각한 금액 합 (13-187) | `accumulatedDepreciation` | 감가액(누계) | 누적 감가상각액, 감가 |
| 취득가 − 감가액(누계) (13-187) | `residualValue` | 잔존가 | 남은 가치, 장부가, `bookValue` |
| 폐기 · 분실 확정 때 남아 있던 잔존가 (13-187) | `disposalLoss` | 처분 손실 | 폐기 비용, 손상차손 |
| 기간 안에 내용연수가 끝나는 자산의 구매가 합 (13-188) | `replacementEstimate` | 교체 예상가 | 교체 예정 금액, 교체 비용 |
| 내년 예상 인상률 · 관리자가 적은 값 (13-189) | `expectedRaisePct` (`software` 의 칸) | 예상 인상률 · 관리자 값 | 인상 예정률 |
| 소비자물가 상승률 (13-189) | `cpiRate` / `cpi_rate` | 소비자물가 | 물가지수, 인플레이션 |
| 월간 비용을 나누는 달 수 (2026-11-27, 03-decisions 13-1) | `months` (`contract` 의 칸) | 계약 개월 수 | 기간 달 수(날짜로 센 값과 섞인다), term |

`payment` 와 `costAccrual` 은 다른 숫자다. 실제로 낸 돈은 "결제", 달마다 나눈 관리용 숫자는 "월간 비용" 이다(2026-12-08, 13-211 · 13-215 — 예전 이름 "월 환산" 을 바꿈). 월간 비용 그래프는 "월 결제" 와 "연 결제 월분" 두 색으로 나눠 보인다(03-flows 13).

**라이선스의 종류는 "플랜"(`license_plan`)이다.** "등급" 이라 부르지 않는다 — 이 시스템에는 이미 보안 등급이 있어 섞인다. Sketchline Professional·보기 전용, Docuworks Standard·Premium 이 플랜이다. 자산·직무의 `cia` 는 "CIA 점수" 이고(2026-11-23), "등급" 은 그 점수에서 정하는 "보안 등급" 하나뿐이다. 보안 등급은 **세 점수의 합**으로 정한다 — 7~9점 1등급 · 5~6점 2등급 · 3~4점 3등급(2026-11-24, 03-decisions 7-2). 화면에는 등급만 보이고 합계 점수는 보이지 않는다.

| 뜻 | 쓸 이름 | 화면의 말 | 쓰지 말 것 |
|---|---|---|---|
| 직무에 붙는 기본 구성 | `job_default_plan` | 기본 라이선스 | 기본 세트, 템플릿 |
| 모든 재직자가 쓰는 소프트웨어 | `companyWide` | 전사 공통 | 공용(공용 계정과 섞인다) |
| 좌석이 없거나 사람에게 나눌 수 없는 비용 | — (계산값) | 공통 계약 | 기타 비용 |
| 비어 있는 좌석의 비용 | — (계산값) | 미사용 시트(13-194) | 쓰지 않는 좌석, 유휴 |
| 쓰는 좌석이 보유 좌석보다 많음 (34 / 33) | — (계산값) | 시트 초과 · "1시트 초과"(13-194) | 좌석 넘침 (2026-11-25 운영자 — U-12 에서 화면 · 코드를 고친다) |
| 임직원이 보내는 라이선스 요청 | `account_request` | 할당 · 해제 요청 | 신청, 티켓 |
| 비용으로 세는 좌석 수 — 상한이 있으면 `max(상한, 사용)`, 없으면 사용(2026-12-01, 03-decisions 13-74 · 리뷰 R-38) | `countedSeats` (`core/domain/plan-cost.ts`) | 셀 좌석 | 과금 좌석, billable |
| 플랜 단가로 센 한 달 비용 = 단가 × 셀 좌석 | `planMonthlyCost` (`core/domain/plan-cost.ts`) | 플랜 단가(비용 파일 · 이달 분 표의 줄 · 플랜 요약 표의 월간 비용 칸) | 단가 비용, 좌석 비용 |
| 플랜을 따로 두지 않는 소프트웨어의 플랜(이름 없음) | `isDefault` (`license_plan` 의 칸) | — (이름을 숨김, 소프트웨어 등록 칸에 상한 · 단가) | 무명 플랜, 가상 플랜 |
| 단가 플랜의 달별 좌석 · 단가 기록 | `planSeatMonth` / `plan_seat_month` | 플랜 달별 좌석 | 좌석 스냅숏, seat history |
| 단가 플랜을 덮어 비용에 넣지 않는 계약 줄의 비고 | — | 단가로 셈 | 제외, 무시 |

**범주어 "소프트웨어" 는 설치형만이 아니다.** SaaS·내부 시스템·패키지 셋을 담는 상위 개념이다(02-data-model). 좁은 쪽이 `PACKAGE` 다. 라벨 묶음의 코드 이름은 `softwareType`, 지원 종료 판정은 `eolVerdict` 로 한 곳에만 둔다.

### "관리자" 라벨

계정의 `isAdmin` 칸은 화면에서 **"관리자"** 다. 시스템의 역할은 화면에 띄우지 않으므로 겹칠 자리가 없다.

**소프트웨어 이름이 같은 화면에 없으면 `{software.name} 관리자` 로 적는다.**

| 어디 | 어떻게 | 왜 |
|---|---|---|
| 소프트웨어 상세 · 계정 관리 목록 | `관리자` | 제목이나 바로 옆 열에 소프트웨어 이름이 있다 |
| 알림 본문 · 내보내기 파일 | `{software.name} 관리자` | 보낸 글과 파일에는 나중에 맥락이 없다 |

보간하는 값은 `software.name` 이다. `license_plan.name` 이 아니다 — 플랜이 없는 계정(관리 전용·내부 시스템)에는 보간할 값이 없다.

## 알림 (2026-11-19, 03-flows 17)

| 뜻 | 쓸 이름 | 화면의 말 | 쓰지 말 것 |
|---|---|---|---|
| 앱이 만든 알림 한 건 | `notification` (`notification_log`) | 알림 | message, alert(운영 경보와 섞인다) |
| 알림의 종류 | `kind` (`NotifyKind`) | 종류 | type, category |
| 한 계정에 들어온 알림의 자리 | `inbox` (`notification_inbox`) | 알림함 | mailbox, feed |
| 최고 관리자가 정한, 그 종류를 받는 계정 | `receiver` (`notification_receiver`) | 받는 계정 | subscriber, assignee(계정 "할당" 과 섞인다) |
| 그 종류를 받을 수 있는 역할인가 | `canReceiveNotification` | 받을 수 있는 역할 | — |
| 읽은 시각 | `readAt` | 읽음 · 안 읽음 | seen, checked |
| 메신저로도 보낼 종류 | `notifyChannels.slack`(열쇠 이름은 지난 기록과 맞추려 그대로 둔다, 리뷰 R-234) | 메신저 발송 | critical(무엇이 중요한지는 이 목록이 정한다) |
| 알림을 보낼 메신저 | `messenger` (`Messenger`) | 메신저 | chat, channel(알림 경로 `NotifyChannel` 과 섞인다) |
| 메신저가 받는 주소 | `messengerWebhookUrl` | 웹훅 주소 | hook, endpoint |

받는 계정을 정하는 일의 화면의 말은 "받는 계정 정하기" 다. 소프트웨어 계정의 할당(`ACCOUNT_ASSIGN`)과 섞이지 않도록 다른 말을 쓴다. 이 말은 물러난 말이 아니라 쓰는 자리가 다른 말이다 — 계정 화면에서는 그대로 "할당" 이다.

## 퇴사와 파기 (2026-11-19, 03-flows 18)

| 뜻 | 쓸 이름 | 화면의 말 | 쓰지 말 것 |
|---|---|---|---|
| 퇴사로 로그인을 막은 계정 | `loginLock` (`login_lock`) | 로그인 막힘 | ban, suspend(계정 상태 "비활성" 과 섞인다), disable |
| 보유기간이 지난 사람의 이름 · 이메일을 되돌릴 수 없게 가림 | `dispose` (`person_disposal`) | 파기 | delete, purge(정리 작업의 말이다), anonymize |
| 계정의 이름 · 이메일을 가림 | `maskLogin` (`LOGIN_MASK`) | 마스킹 | — |
| 서버 명령으로 낸 임시 비밀번호 | `resetPasswordFromShell` (`PASSWORD_RESET`) | 임시 비밀번호 | — |
| 파기 전의 퇴사를 재직으로 되돌림(R-23) | `revertPersonLeft` (`PERSON_STATUS`) | 퇴사 취소 | rehire(파기한 뒤 새 사람으로 등록하는 것과 섞인다), restore(복구 명령의 말이다), reactivate |
| 퇴사를 되돌려 로그인 막음을 지움 | `unlockLoginOfPerson` (`LOGIN_UNLOCK`) | 막음 풀림 | unban |

"파기" 와 "정리" 를 섞지 않는다. 정리(`*_PURGE`)는 보관 기간이 지난 **기록 표의 줄을 지우는** 예약 작업이고, 파기는 **사람 행을 가리는** 최고 관리자의 동작이다.

## 분류 옮기기 (2026-11-19, 03-flows 20)

| 뜻 | 쓸 이름 | 화면의 말 | 쓰지 말 것 |
|---|---|---|---|
| 분류를 다른 상위 아래로 옮김 | `moveClass` (`CLASS_MOVE`) | 옮기기 | reparent, relocate, change parent(이름 · 코드 수정인 `update` 와 섞인다) |
| 옮기기 전에 보이는 영향 | `getClassMoveImpact` (`ClassMoveImpactDto`) | 옮기면 바뀌는 것 | preview(화면마다 뜻이 다르다) |
| 새 자리에서 없어지는 상속 속성 | `removed` | 빠지는 속성 | deleted(값은 지우지 않는다) |
| 새 자리에서 필수가 되는 속성 | `newlyRequired` | 새로 필수가 되는 속성 | — |

## 의견 (2026-12-01, 03-decisions 13-71 · 13-75, 리뷰 R-46)

| 뜻 | 쓸 이름 | 화면의 말 | 쓰지 말 것 |
|---|---|---|---|
| 로그인한 사람이 원장 안에서 적은 버그 · 결함 · 기능 요청 · 보안 한 건 | `feedback` | 의견 · 의견 #n | 티켓, 문의, issue(GitHub 이슈와 혼동) |
| 의견을 모아 보고 처리하는 화면 — 최고 관리자만 | `/feedback` | 의견함 | 피드백함, 티켓함 |
| 머리의 단추와 그 창 | — | 의견 보내기 | 피드백, 신고(분실 신고와 혼동) |
| 의견을 GitHub 이슈로 올리는 일과 그 상태 | `GIT_REGISTERED` | Git 작업으로 등록(단추) · Git 작업 등록(상태) | GitHub 등록(13-71 이 물렸다) |
| GitHub 에 올리기 전 서버가 만든 제목 · 본문 | — | 미리보기 | — |
| 이슈 본문에서 이름 · 이메일 · 자산번호 · 시리얼을 `[이름]` 꼴로 바꾸는 일 | `redact` | 마스킹 · "n곳을 마스킹했습니다" | 가림(내보내기의 "마스킹" 과 같은 말을 쓴다 — 13-279) |
| 전국의 설치본이 보낸 의견이 GitHub 이슈가 된 것 (2026-12-01, 13-129 · 리뷰 R-55) | — | 제보 | 신고(비공개 취약점 신고와 혼동), 티켓 |
| 제보를 받는 공개 GitHub 저장소 — 코드 저장소와 따로 | `FEEDBACK_REPO` | 제보 저장소 | 이슈 저장소, 피드백 저장소 |
| 명령 · SQL · 코드처럼 보이는 글이 걸린 제보와 그 라벨 (13-130) | `reportFlags` · 라벨 `격리` | 격리 | 차단(IP 차단과 혼동), 스팸 |
| 같은 문제의 제보를 모으는 이슈 하나와 그 라벨 (13-131) | 라벨 `묶음` · `묶음: #n` | 묶음 · 묶음 #n | 중복(제보를 닫지 않는다), 그룹(권한 그룹과 혼동) |
| 묶음 이슈의 지금 단계 — 라벨 하나 (13-131 ②) | `접수` · `검토 중` · `개발 중` · `고침 vX.Y.Z` · `하지 않음` | 지금 단계 | 상태(의견의 상태와 혼동) |
| 보안 의견을 올리는 GitHub 의 비공개 화면 (13-129) | `security/advisories/new` | 비공개 취약점 신고 | 보안 권고(저장소 주인이 쓰는 글과 혼동) |
| 설치본의 의견함에서 올라온 제보에 붙는 라벨 (2026-12-03, 13-154) | 라벨 `의견함` · `isInboxIssue` | 의견함 | from-ledger, ledger(예전 이름) |
| 의견 · 제보의 칸 이름 — 창 · 표 · 상세 · 이슈 본문 · 이슈 양식 모두 (13-154) | `kind` · `screenPath` · `happened` · `expected` | 구분 · 발생 화면 · 현상 · 기대 결과 | 종류, 화면, 무엇이 일어났는지, 어떻게 되어야 하는지 |

## 표의 한국어 이름

화면의 메뉴·제목과 문서가 표를 부를 때 쓰는 말이다.

| 표 | 한국어 |
|---|---|
| `AppSetting` | 앱 설정 |
| `Attachment` | 첨부자료 |
| `ChangeLog` | 변경 이력 |
| `IpAllowlist` | IP 허용목록 |
| `LoginLog` | 로그인 이력 |
| `ContractTarget` | 계약 대상 |
| `FxRate` | 환율 |
| `OsEol` | OS 지원 종료 |
| `HwSupport` | 기기 지원 종료 |
| `NotificationLog` | 알림 이력 |
| `NotificationReceiver` | 알림 받는 계정 |
| `NotificationInbox` | 알림함 |
| `LoginLock` | 로그인 막힘 |
| `PermissionChange` | 권한 변경 이력 |
| `PersonDisposal` | 임직원 개인정보 파기 이력 |
| `PlanSeatMonth` | 플랜 달별 좌석 |
| `EndpointStatus` | PC 보안 상태 |
| `EndpointCollectRun` | PC 보안 상태 수집 실행 |
| `CloudResource` | 클라우드 자원 목록 |
| `CloudMissing` | 목록에 없음 표시 |
| `CloudSyncRun` | 클라우드 목록 대조 실행 |
| `CloudMap` | 클라우드 네트워크 구성도 |
| `UnlistedApp` | 등록되지 않은 앱 |
| `UnlistedAppRun` | 등록되지 않은 앱 수집 실행 |

`SoftwareAccount` · `SharedAccountAccess` · `EolReview` · `IpSetting` 은 지금 이름 그대로 둔다(2026-11-12, 03-decisions 3-1). "변경 이력" 은 띄어 쓴다 — 02-terms 는 붙여 적었으나 화면이 띄어 쓰고 있어 그쪽에 맞췄다(2026-11-13).

## 화면 표기 단어집 (2026-12-01, 03-decisions 13-61 · 13-70, 리뷰 R-44)

화면에 보일 말을 정할 때 먼저 이 표를 본다. **새 화면의 말은 여기에 먼저 올린다.** 원칙 둘 —

- **업계에서 그대로 쓰는 기술 용어는 옮기지 않는다** — 키 · 타입 · 텍스트 · 선택 목록 · IP · OS · MAC · SaaS · CSV · Slack · 로그인 아이디. 옮기면 뜻이 흐려진다("열쇠 test · 종류 text").
- **우리말이 이미 굳은 말은 우리말** — 계정 · 계약 · 분류. 좌석은 화면에서 **"시트"** 로 쓴다(2026-12-06 운영자, 13-194 — 2026-12-01 의 "시트 → 좌석" 을 되돌림).
- **상용 한자어로 짧게, 한글로 풀기 어려운 외래어는 그대로**(2026-12-20 운영자, 03-decisions 13-279 · 리뷰 R-232) — 고유어로 풀어 길어진 말은 중학생이 아는 한자어로 줄인다(선택 · 일괄 · 변경 · 수정 · 취소 · 복원 · 산정 · 비중 · 사유 · 잔여일). 우리말로 풀면 길어지거나 뜻이 흐려지는 외래어는 그대로 쓴다(다운로드 · 업로드 · 마스킹 · 태그 · 버튼 · 드래그). 첫째 원칙(업계 기술 용어)과 같은 방향이다 — 억지 순우리말 · 현장 약어 · 영어 그대로의 전문어는 피한다.

"쓰지 않는 말" 칸의 말 가운데 어디서도 쓰지 않는 것은 아래 "쓰지 않는 말" 표에도 올라 가드(`tests/arch/glossary.test.ts`)가 지킨다. "종류" 처럼 다른 뜻으로는 쓰는 말은 가드에 올리지 않고 이 표의 "쓰는 곳" 이 범위를 정한다.

| 화면의 말 | 뜻 | 쓰는 곳 | 쓰지 않는 말 |
|---|---|---|---|
| 키 | 속성을 가리키는 영문 이름(`snake_case`) — 가져오기 · 내보내기의 열 이름 | 속성 정의 · 변경 이력의 속성 정의 줄 | 열쇠 |
| 타입 | 속성 값의 형식 — 텍스트 · 숫자 · 날짜 · 예 / 아니요 · 선택 목록 | 속성 정의 · 변경 이력의 속성 정의 줄 | 종류(값 형식을 뜻할 때만 — 소프트웨어 종류 · 알림 종류 · 대상 종류는 그대로) |
| 텍스트 · 숫자 · 날짜 · 예 / 아니요 · 선택 목록 | 타입의 다섯 값(02-data-model `attr_def.type`, 아래 "문자열 칸의 값") | 속성 정의 · 기본 속성 템플릿 · 변경 이력의 속성 정의 줄 | 문자 · 목록(선택 목록을 뜻할 때) |
| 로그인 아이디 | 그 서비스에 들어가는 이름 | 계정 · 변경 이력의 항목 이름 | 접속 이름 · 계정 식별자 |
| IP · MAC · OS · SaaS · CSV · Slack | 업계에서 그대로 쓰는 말 | 어디서나 | (우리말로 옮기지 않는다) |
| 멀티 디바이스 | 등록한 기기 여러 대에서 함께 로그인하는 방식 — 켜면 패스키 + 기기 등록 키로 확인(2026-12-23, 13-348 · 리뷰 R-292) | 접속 보안 탭 · 변경 이력의 항목 이름 | 다중 기기 · 여러 기기 |
| 패스키 | 비밀번호 대신 기기의 화면 잠금(지문 · 얼굴 · PIN)으로 본인을 확인하는 표준 | 등록 기기 · 기기 등록 화면 | 생체 인증 키 |
| 등록 기기 | 그 계정으로 로그인할 수 있게 등록한 브라우저 | 일반 설정 · 사용자별 권한 ⋯ · 변경 이력의 대상 | 신뢰 기기(쿠키의 "신뢰된 기기" 와 다르다) |
| 기기 등록 코드 | 새 기기를 등록할 때 넣는 일회용 코드(15분) | 사용자별 권한 ⋯ · 기기 등록 화면 | 인증 번호 · OTP |
| 연동 라이선스 | 업무 도구(Google Workspace · Microsoft 365)의 라이선스 종류(SKU) 중 이 플랜에 연결한 것(2026-12-23, 13-349 · 리뷰 R-293). 공급자 쪽 원문 코드는 `title` 에만 | 플랜 수정 · 확인 필요 "연결 안 된 라이선스 n개" | (원문 코드를 화면 글로 쓰지 않는다) |
| 훈련 | 실제 사고가 아닌 사고 대응 모의훈련으로 올린 신고(2026-12-25, 13-343 · 리뷰 R-289) — 신고 창 첫 칸 체크 · 판정 대기 표의 무채색 태그 · 보안 사고 화면 보조 버튼 "훈련 신고" | 보안 사고 · 신고 화면 · 정기 점검 "사고 대응 모의훈련" | (태그 · 버튼 글에 "모의" · "연습" · "테스트" 를 쓰지 않는다 — 업무 이름 "사고 대응 모의훈련" 은 그대로) |
| 자동 | 사람이 넣지 않고 연동이 넣은 값 — 회색 태그, `title` 에 연동 · 마지막 수집 시각(13-342 · 13-349) | 계정 할당 줄 · 계약 달별 금액 | ("자동" 한 단어로 쓴다) |
| 연동에 없음 | 원장에 할당이 있는데 공급자 할당 목록에 없고, 직접 넣었거나 수정한 할당이라 자동으로 해제하지 않았다(13-349 ④) | 계정 관리 확인 필요 이유 태그 | ("배정" 은 쓰지 않는다 — 위 "쓰지 않는 말") |
| 공급자에서 정지 | 재직자의 회사 계정(Google Workspace · Microsoft 365)이 정지 · 보관됐거나, 전에 보였는데 사용자 목록에서 사라졌다(2026-12-25, 13-357 · 리뷰 R-300). 퇴사 처리는 사람이 한다 | 임직원 목록 확인 필요 이유 태그 | |
| 퇴사자 계정 활성 | 퇴사한 사람(파기 전)의 회사 계정이 아직 활성이다 — 공급자 쪽 정지를 잊었거나 재입사했다(13-357) | 임직원 목록 확인 필요 이유 태그 | |
| 조직 없음 | 자동으로 등록한 사람의 부서 이름이 원장 조직과 맞지 않아 조직을 비워 두었다(13-357) | 임직원 목록 확인 필요 이유 태그 | |
| 조치 필요 · 확인 필요 | 대시보드 오늘 할 일의 구역 이름 둘(2026-12-26, 13-376 · 리뷰 R-308) — 조치 필요는 기한 · 처리가 있는 일, 확인 필요는 기한 없이 살펴볼 것 | 대시보드 오늘 할 일 구역 왼쪽 | |
| 외부 연동 오류 | 오늘 할 일 카드 맨 아래 한 줄 — 수집 실패가 2일을 넘은 연동의 수와 짧은 이름(PC 보안 · 클라우드 · 교육 · 서약 · 업무 도구 · 임직원, 13-376 ⑤) | 대시보드 오늘 할 일 맨 아래 | |
| 분실 조치 | 위반 상태가 기준 날수를 넘어 조치가 필요한 건수(13-325 ② · 13-376 ③) — 구역 이름 "조치 필요" 와 겹쳐 이름을 변경 | 대시보드 오늘 할 일 | |
| 회수 대기 계정 · 시트 확인 필요 · 임직원 변경 확인 | 다른 화면에만 있던 확인 표시를 오늘 할 일로 모은 항목(13-376 ④) — 사유는 퇴사자 사용 · 책임자 퇴사 · 연동에 없음 / 사람 없음 · 이메일 중복 / 자동 반영 확인 필요 이유 | 대시보드 오늘 할 일 | |
| OS 변경 · 판정 변경 | 보안 지원 종료 "재확인 필요" 의 사유 둘(13-366 ⑤ · 13-376 ④) | 대시보드 오늘 할 일 "재확인 필요" 보조 줄 | |
| 현재 v버전 | 오늘 할 일 "보안 업데이트 미적용" 이 0건일 때의 보조 줄 — 설치 버전(13-377 ③). 0건인 사유 항목은 세는 사유 전체를 보인다 | 대시보드 오늘 할 일 "보안 업데이트 미적용" 보조 줄 | |
| 대상 아님 | 공용 메일함 · 회의실처럼 사람이 아닌 계정이라 원장에서 지우고 다시 등록하지 않는다(13-357 ③). [복원]으로 기억을 지운다 | 임직원 확인 필요 줄 끝 · 외부 연동 줄 아래 "대상 아님 n개" | |
| 등록 예정 | 임직원 자동 반영을 처음 켤 때 등록될 사람 수(13-357 ③) | 처음 켤 때 확인 창 | |
| 등록되지 않은 앱 | 회사 Microsoft 365 계정으로 승인됐는데 원장 소프트웨어와 이어지지 않은 외부 앱(2026-12-26, 13-359 · 리뷰 R-301) | 소프트웨어 목록 위 접힌 구획 · 정기 점검 재검토 줄 · 변경 이력의 대상 | |
| 판정 안 함 | 등록되지 않은 앱 가운데 아직 [소프트웨어로 등록] · [대상 아님] 을 하지 않은 줄(13-359 · 조사 6-2) | 정기 점검 재검토 완료 줄 | |
| 연결 정보 | 업무 도구 조회에 쓰는 서비스 계정 키 · 클라이언트 암호 등 — 암호화해 저장하고 다시 보이지 않는다(13-349 ③) | 외부 연동 줄 ⋯ | (자격 증명이라고 쓰지 않는다) |
| 이 기기 | 지금 쓰고 있는 브라우저 | 등록 기기 표 · 접속 보안 탭 | 현재 장치 |
| 계정 · 시트 · 계약 · 분류 | 굳은 말(시트는 2026-12-06 운영자 — 13-194) | 어디서나 | 어카운트 |
| 생성 · 수정 · 할당 · 회수 · 이동 · 삭제 · 폐기 · 해제 · 시스템 · 로그인 | 변경 이력 · 자산 이력의 작업명 열 가지(13-70 · 13-100) — 아래 "변경 이력의 작업명" | 변경 이력 · 자산 상세 이력 · 변경 이력 내보내기 | 만듦 · 고침 · 편집(작업명으로) |
| 꼬리표 | 상태 · 작업을 보이는 알약 — **누를 수 없다** | 목록의 상태 · 작업명 · "자동" | 칩(누를 수 없는 것을) |
| 칩 | 누르면 목록이 걸러지는 알약 — 필터 버튼 · 선택한 필터 | 목록 머리 | 꼬리표(누르는 것을) |
| 선택 · 일괄 등록 · 변경 · 수정 · 취소 · 복원 · 단가 기준 · 계약 기준 · 일회성 비용 · 시트 비중 · 항상 · 비밀번호 오류 · 조건 해제 · 미래 날짜 불가 · 불일치 · 사유 · 다운로드 · 잔여일 · 마스킹 · 업로드 · 버튼 · 드래그 | 상용 한자어 · 굳은 외래어로 짧게 쓴 말(13-279 · 리뷰 R-232). 취소는 방금 한 동작을 무를 때(퇴사 취소 · 가져오기 취소), 복원은 지난 상태를 되살릴 때(기본 문구 복원) | 어디서나 | 고르십시오 · 골라야 · 고르기 · 고치기 · 되돌리기 · 단가로 셈 · 계약으로 셈 · 일회성 몫 · 비밀번호 틀림 · 조건 풀기 · 오늘 또는 앞 · 어긋납니다 · 내려받기 · 남은 날 · 개인정보 가림 · 파일 올리기 · 단추 · 끌어 놓 · 늘(부사로) |
| 무상 수리(보증) 만료 · 무상 수리 만료 | 제조사 무상 A/S(보증)가 끝나는 날 — `asset.warrantyUntil`. 좁은 자리(목록 열 · 필터 · 알림 묶음 머리 · CSV 머리)는 "무상 수리 만료"(2026-12-01, 13-97 · 리뷰 R-52) | 자산 목록 · 상세 · 등록 칸 · 만료 알림 · 대시보드 · 내보내기 | 보증 만료 · 보증 만료일(예전 CSV 머리로만 받는다) |
| 보안 지원 종료(EOS) · 보안 지원 종료 | OS · 기기의 보안 업데이트가 끝나는 날 — `eol` 모듈의 판정(`os_eol.eolDate`). 좁은 자리(탭 · 필터 · 표 머리)는 "보안 지원 종료"(13-97) | 자산 필터 · 상세 · 보안 지원 종료 탭 · 만료 알림 | 지원 종료(맨 — 앞에 "보안 " 이나 "기기 " 가 없는 것) |
| 내용연수 만료 | 회계상 쓰는 기간이 끝나는 날 — `asset.eolUntil`(코드 이름의 `eol` 은 보안 지원 종료와 다르다, 13-97) | 자산 목록 필터 · 상세 · 등록 칸 · 내보내기 · CSV 머리 | 내용연수 만료일(예전 CSV 머리로만 받는다) |
| 끝나는 날 | 자산 상세에서 위 셋을 묶은 구획의 이름(13-97) | 자산 상세 | (없다) |
| 이달 분 | 이번 달에 셀 비용(월간 비용의 이번 달 몫) | 대시보드 "이번 달에 셀 비용" 표의 머리(13-68 · 13-105) | 이번 달 몫 |
| 재무 개요 · 전체 월간 비용 추이 · 내년 예상 상승분 | 대시보드 재무 구획과 상세 페이지의 이름(2026-12-04, 13-185 · 13-188) | 대시보드 · 재무 상세 | 교체 예정 금액 · 남은 가치 · 내년 늘어날 금액 ("쓰지 않는 말" 표에 있다 — R-101) |
| 축소 가능 · 다음 갱신 시 축소 권고 · 매월 | 미사용 좌석의 결제 주기별 말 — 월 결제는 지금 줄일 수 있고 연 결제는 다음 갱신 때 줄인다(13-182 · 13-188) | 재무 개요 · 소프트웨어 상세 플랜 표 · 퇴사 정리 상자("매월") | (R-97 · R-94 가 코드와 함께 "쓰지 않는 말" 표에 "지금 줄일 수 있음" 을 넣는다. "매달" 은 "매달 나가는 돈" 같은 설명 글에 남으므로 표에 넣지 않고 금액 앞에서만 "매월") |
| 해제하면 줄어드는 비용 · 해제해도 나가는 비용 | 퇴사 정리 상자 합계 두 줄 — 해제하면 실제로 빠지는 금액(상한 없는 플랜 · 상한을 넘겨 쓰는 몫)과, 해제해도 산 시트라 계속 나가는 금액(13-216, 03-flows 3 "퇴사 정리 합계 나누기"). 둘째 줄 끝에 "— 다른 사람에게 할당할 시트" | 임직원 상세 퇴사 정리 상자 | (합계 한 줄 "해제하지 않으면 매월 ₩n" 으로 합치지 않는다) |
| 시트 추가 · {플랜} {사용}/{상한} | 할당하면 시트 상한을 넘게 될 때 할당 칸의 한 줄 — 글 없이 숫자만 붉게(상태는 색으로, 13-222 ⑩), 같은 뜻은 `aria-label` "{플랜} 시트 {사용}/{상한}, 상한 초과로 할당 불가". [시트 추가] 는 플랜 수정 칸으로(13-223) | 소프트웨어 상세 · 목록 우측 · 계정 관리 할당 칸 · 임직원 상세 라이선스 부여 · 요청 상자 | 그래도 할당 · 시트 상한 고치기 |
| 하드웨어 자산 · 소프트웨어 월간 비용 · 소프트웨어 연 비용 · 계약 갱신 | 대시보드 카드 줄의 이름 — 무엇을 센 것인지 적는다(2026-12-01, 13-68 · 13-102). 갱신 카드는 "계약 갱신" 과 아래 한 줄 "90일 안 n건 · 지난 갱신 n건"(2026-12-06, 13-193 ④) | 대시보드 카드 줄 | (센 것을 빼고 "월간 비용" · "연 비용" 만 적지 않는다) |
| 갱신 31일 전 · 오늘 갱신 · 갱신 31일 지남 | 남은 날 — 사건의 말을 앞에(2026-12-01, 13-68 · 13-104). 보증은 "만료 31일 전 · 오늘 만료 · 만료 31일 지남", 실사는 "유예 마감 …". 사건의 말은 `core/locales` 의 `common.dayEvent` 한 곳 | 날짜 아래 작은 글자 · 곧 만료 · 만료 알림 | (D-31 · D+3 꼴 — `tests/arch/days-left.test.ts` 가 화면 글자에서 막는다) |
| 보안 상태 · 준수 · 암호화 안 됨 · 정책 미준수 · 확인 90일 지남 · 보안 미준수 · 외부 연동 · PC 관리 프로그램 · 연동 안 됨 · 수집 실패 · n일 · 보안 상태 수집 | PC 관리 프로그램(Intune · Jamf Pro)에서 매일 받은 디스크 암호화 · 준수 상태(2026-12-20, 03-decisions 13-278 · 리뷰 R-231). "준수" 만 청록, 어긴 항목 · 90일 지남 · 2일 넘은 수집 실패는 주황. 제품 이름(Microsoft Intune · Jamf Pro)은 옮기지 않는다 | 자산 상세 · 자산 목록 태그 · 대시보드 오늘 할 일 · 일반 설정 › 외부 연동 · 자산 이력 | (없다 — 제품 이름 · MDM 은 업계 말 그대로. 파일로 올리는 "보안 상태 가져오기" 는 만들지 않는다 — 13-278) |
| 메모리 부족 · 저장 공간 부족 · 프로세서 미지원 · 보안 칩 미지원 · 보안 부팅 미지원 · 현재 OS 미지원 · 외 n · PC 관리 프로그램 · yyyy/mm/dd · 모델 값 | 지원 종료 OS 기기의 업그레이드 불가 이유와 판정 출처(2026-12-26, 03-decisions 13-366 ③ · 리뷰 R-302). Intune `ramCheckFailed` → 메모리 부족, `storageCheckFailed` → 저장 공간 부족, 프로세서 네 항목(`processorCoreCountCheckFailed` · `processorSpeedCheckFailed` · `processorFamilyCheckFailed` · `processor64BitCheckFailed`) → 프로세서 미지원(하나로), `tpmCheckFailed` → 보안 칩 미지원, `secureBootCheckFailed` → 보안 부팅 미지원, `osCheckFailed` → 현재 OS 미지원. 무엇이 어떻다는 명사구로 쓴다. 코드 이름은 `UpgradeReason`(`RAM` · `STORAGE` · `PROCESSOR` · `TPM` · `SECURE_BOOT` · `OS`) — 스키마 enum 이 아니라 상태값 표에 두지 않는다 | 보안 지원 종료 판정 칸 둘째 줄 · 판정 글 title | (TPM · 시큐어 부트 · RAM 은 화면에 쓰지 않는다) |
| 클라우드 목록 대조 · 자동 대조 · 새로 생김 · 목록에 없음 · 그대로 · 오류 · 일괄 등록 · 자원 ID · 자원 종류 · 리전 · 태그 없음 · 클라우드 목록 확인 · 마지막 대조 · 대조 실패 · n일 · 대조 기록 없음 | 클라우드 계정의 자원 목록을 매일 읽기 전용 권한으로 받아 원장과 맞춘 결과(2026-12-20, 03-decisions 13-280 · 리뷰 R-233). "목록에 없음" · 2일 넘은 대조 실패는 주황, 오류는 붉은색. 공급자 이름(AWS)은 옮기지 않는다 | 자산 ⋯ 결과 화면 · 자산 목록 · 상세 태그 · 대시보드 오늘 할 일 · 일반 설정 › 외부 연동 | (없다 — 파일을 올리는 대조는 만들지 않는다, 13-280 ①) |
| 버전 · 설치 · 업데이트 확인 · 최신 · 마지막 확인 · 새 버전 · 확인 실패 · n일 · 확인 기록 없음 · 연결 안 됨 · 보안 업데이트 미적용 · 공개 뒤 n일 · 업데이트 내역 | 설치본의 버전(`vX.Y.Z`)과 공개 버전 목록 확인 결과(2026-12-22, 03-decisions 13-315 · 리뷰 R-267). "판" 은 화면에 쓰지 않는다(13-279 — 외래어 "버전" 이 더 짧고 흔하다). 새 버전 · 2일 넘은 확인 실패는 주황 | 관리자 설정 머리 · 의견 상세 묶음 현황 · 대시보드 오늘 할 일 · 저장소 릴리스 | (없다) |
| 파일 버전 · 클라우드 · 자동 · 미등록 n · 버전으로 저장 · 클라우드 자동 · 날짜 · VPC · 서브넷 · 공개 서브넷 · 비공개 서브넷 · 인터넷 · 서버 n대 · 외 n개 · 연결 n · 모든 주소 허용 · 그림에 넣지 못한 자원 n개 · 그리지 않는 종류 · 위치를 알 수 없음 · 권한 없음 · 수집 실패 · 아직 수집하지 않았습니다 · 보안 그룹이 허용한 접속 방향 · 같은 보안 그룹 서버 묶음 | 네트워크 구성도의 클라우드 탭(2026-12-24, 03-decisions 13-350 · 리뷰 R-294 — 03-flows 43). 넣지 못한 자원의 까닭 셋은 `UNSUPPORTED` 그리지 않는 종류 · `NO_PLACE` 위치를 알 수 없음 · `DENIED` 권한 없음. 화살표는 실제 통신량이 아니라 허용된 방향이라 범례에 그렇게 적는다 | 네트워크 구성도 클라우드 탭 · 버전으로 저장 모달 | |
| 기능 · 기본 — 항상 켬 · 운영 · 보안과 심사 — 처음 설치 때 꺼짐 · {기능}을 끕니다 · {기능}을 켭니다 · 메뉴 n · 탭 n · 정기 점검 n줄 · 자산 상세 구획 n · 대시보드 카드 n · 데이터는 보관 기간 동안 남음 · 다시 켜면 그대로 돌아옵니다. · 끄기 · 켜기 | 설치처 전체에서 쓰지 않는 기능을 끄는 관리자 설정 탭과 그 확인 창(2026-12-23, 03-decisions 13-341 · 13-345 · 리뷰 R-287, 기준 그림 feature-toggle-1222). 기능 이름은 13-339 ② 그대로(자산 · CSV 가져오기 · 분류 · 임직원 · 소프트웨어 · 계정 · 비용 · 계약 · 갱신 알림 · 접속 보안 · 보안 사고 · 월간 내보내기 · 자산 실사 · 보안 지원 종료 · 네트워크 구성도 · 의견함) | 관리자 설정 › 기능 · 변경 이력의 대상 이름 "기능" | (없다) |
| 90일 안 갱신 | 계약 목록 필터 — 갱신일이 90일 안이거나 지남(2026-12-01, 13-103 — `RENEW_SOON_DAYS`) | 계약 목록 | 60일 안 갱신 |
| 조직 · 조직도 | "조직" 은 사이드바 묶음 메뉴의 이름(탭 임직원 · 조직도 · 직무 및 보안 등급), "조직도" 는 조직의 나무를 만들고 고치는 화면(`/settings/org`)과 그 탭의 이름(2026-12-01, 13-73 · 리뷰 R-50). 표 `org` 의 화면의 말 · 조직 칸 · 변경 이력의 대상 종류는 그대로 "조직" | 사이드바 · 탭 줄 · 상단 경로 | 조직(그 화면의 탭 이름으로) |
| 분류 · 기록 | 사이드바 묶음 메뉴의 이름 — 분류(탭 분류 · 속성 정의), 기록(탭 변경 이력 · 로그인 이력 · 내보내기). "분류" 는 그 묶음의 첫 탭 이름이기도 하다(2026-12-01, 13-73 · 리뷰 R-50) | 사이드바 · 탭 줄 · 상단 경로 | 조직 설정 · 기록(사이드바 머리로 — 머리는 "자산 관리" 하나) |

## 변경 이력의 작업명 (2026-11-28, step-U U-12g · 03-decisions ⑩ S-9)

변경 이력은 영문 이벤트 코드(`change_log.type`)를 화면에 보이지 않는다. 이벤트마다 **작업명**을, 기록의 대상(`change_log.entity`)마다 **대상 종류의 말**을 여기 적고, 코드(`core/domain/change-words.ts`)가 이 두 표와 같다 — `tests/arch/change-words.test.ts` 가 두 표 · 코드 · 기록하는 곳(`writeChangeLog` · `writeSystemChangeLog` 의 `type` · `entity`) · 03-flows 6 의 `change_log.type` 목록을 맞댄다. 새 이벤트를 더하면 여기 한 줄부터 적는다.

- 작업명은 짧은 동사다. 무엇에 한 일인지는 옆의 **대상**("분류 · 개발용")이 말한다 — 정본 Ex10.
- **작업명은 열 가지다**(2026-12-01, 03-decisions 13-70 · 13-100, 리뷰 R-44) — 생성 · 수정 · 할당 · 회수 · 이동 · 삭제 · 폐기 · 해제 · 시스템 · 로그인. 이벤트의 **고유한 말**(해지 · 보관 · 퇴사 처리 · 권한 변경 · 거절 …)은 아래 표의 셋째 칸이고, 화면은 "내용" 칸 맨 앞에 붙인다. "해제" 는 계정 · 좌석을 놓는 일(과 계약 해지)에만 쓰고, 접속 통제(차단 해제 · 영구 차단 · 로그인 막음 · 막음 풀기)는 로그인이다. 만들기 · 고치기 · 지우기는 "상태값" 표 `ChangeAction` 과 같은 **생성 · 수정 · 삭제** 다.
- 작업명은 **꼬리표**(design-system "작업명 꼬리표")로 보이고, 색은 묶음 다섯이다 — 생성 초록 · 수정 파랑 · 할당 · 회수 · 이동 보라 · 삭제 · 폐기 · 해제 빨강 · 시스템 · 로그인 회색.
- 내보내기 묶음의 `변경 이력.csv`(03-flows 15 "즉시 내보내기")는 감사용이라 작업명과 영문 코드를 **둘 다** 적는다 — 가림을 켜도 남는 칸이다 작업명 칸은 화면과 같은 열 가지이고, 고유한 말은 "내용" 칸 맨 앞에 남긴다(증적 2.9.4 — 무엇을 했는지 잃지 않는다).

### 작업명

| 이벤트 | 작업명 | 고유한 말 |
|---|---|---|
| `ACCOUNT_ASSIGN` | 할당 | — |
| `ACCOUNT_UPDATE` | 수정 | — |
| `ACCOUNT_RELEASE` | 해제 | — |
| `ACCOUNT_REQUEST_CREATE` | 생성 | 요청 |
| `ACCOUNT_REQUEST_REJECT` | 수정 | 거절 |
| `ACCOUNT_REQUEST_CANCEL` | 삭제 | 요청 취소 |
| `ACCRUAL_ADJUST` | 수정 | 조정 |
| `ACCRUAL_AUTO` | 수정 | 자동 수집 |
| `ACCRUAL_AUTO_OVERRIDE` | 수정 | 자동 값 덮어씀 |
| `ASSET_EVENT_PURGE` | 시스템 | 보관 기간 정리 |
| `CHANGE_LOG_PURGE` | 시스템 | 보관 기간 정리 |
| `LOGIN_LOG_PURGE` | 시스템 | 보관 기간 정리 |
| `PI_ACCESS_PURGE` | 시스템 | 보관 기간 정리 |
| `LOG_REVIEW` | 생성 | 로그 점검 |
| `DEPLOY` | 시스템 | — |
| `PERIODIC_CHECK` | 생성 | 정기 점검 |
| `ACCESS_LOCATION_IMPORT` | 생성 | 접속 위치 가져오기 |
| `ACCESS_LOCATION_REVIEW` | 수정 | 접속 위치 확인 |
| `ACCESS_LOCATION_PURGE` | 시스템 | 보관 기간 정리 |
| `SESSION_PURGE` | 시스템 | 보관 기간 정리 |
| `DEVICE_COOKIE_PURGE` | 시스템 | 보관 기간 정리 |
| `BLOCK_PURGE` | 시스템 | 보관 기간 정리 |
| `DEVICE_CODE_ISSUE` | 로그인 | 기기 등록 코드 발급 |
| `DEVICE_REGISTER` | 로그인 | 기기 등록 |
| `DEVICE_REVOKE` | 로그인 | 기기 해제 |
| `NETWORK_MAP_UPLOAD` | 생성 | 네트워크 구성도 새 버전 |
| `NOTIFICATION_PURGE` | 시스템 | 보관 기간 정리 |
| `IMPORT_PURGE` | 시스템 | 보관 기간 정리 |
| `EXPORT_PURGE` | 시스템 | 보관 기간 정리 |
| `ATTACHMENT_ADD` | 생성 | 첨부 |
| `ATTACHMENT_DELETE` | 삭제 | — |
| `FEEDBACK_SUBMITTED` | 생성 | 의견 접수 |
| `FEEDBACK_STATUS_CHANGED` | 수정 | 상태 |
| `FEEDBACK_ISSUE_LINKED` | 수정 | 이슈 주소 |
| `FEEDBACK_PURGE` | 시스템 | 보관 기간 정리 |
| `ATTR_CREATE` | 생성 | — |
| `ATTR_UPDATE` | 수정 | — |
| `ATTR_DELETE` | 삭제 | — |
| `AUDIT_ROUND_OPEN` | 생성 | 시작 |
| `AUDIT_ROUND_CLOSE` | 수정 | 마감 |
| `BLOCK_RELEASE` | 로그인 | 차단 해제 |
| `BLOCK_PERMANENT` | 로그인 | 영구 차단 |
| `CLASS_CREATE` | 생성 | — |
| `CLASS_UPDATE` | 수정 | — |
| `CLASS_DELETE` | 삭제 | — |
| `CLASS_MOVE` | 이동 | 옮기기 |
| `CONTRACT_CREATE` | 생성 | — |
| `CONTRACT_UPDATE` | 수정 | — |
| `CONTRACT_TERMINATE` | 해제 | 해지 |
| `CONTRACT_ARCHIVE` | 수정 | 보관 |
| `CONTRACT_DELETE` | 삭제 | — |
| `CONTRACT_SECURITY` | 생성 | 보안 조항 |
| `SITE_WORK` | 생성 | 작업 기록 |
| `VIOLATION_ACTION` | 수정 | 위반 조치 |
| `INCIDENT_DRILL_REPORT` | 생성 | 훈련 신고 |
| `INCIDENT_DRILL_JUDGE` | 수정 | 훈련 판정 |
| `INCIDENT_DRILL_TO_REAL` | 수정 | 실제 사고로 변경 |
| `INCIDENT_DRILL_FROM_REAL` | 생성 | 훈련으로 변경 |
| `EXPORT_CREATE` | 생성 | — |
| `EXPORT_GENERATED` | 시스템 | — |
| `HW_SUPPORT_CREATE` | 생성 | — |
| `HW_SUPPORT_UPDATE` | 수정 | — |
| `HW_SUPPORT_DELETE` | 삭제 | — |
| `IMPORT_UPLOAD` | 생성 | 업로드 |
| `IMPORT_APPLY` | 생성 | 적용 |
| `IMPORT_DISCARD` | 삭제 | 버리기 |
| `IMPORT_REVERT` | 삭제 | 취소 |
| `IP_GUARD_UPDATE` | 수정 | — |
| `IP_GUARD_CONFIRM` | 수정 | 확정 |
| `IP_ALLOW_ADD` | 생성 | — |
| `IP_ALLOW_REMOVE` | 삭제 | — |
| `JOB_DEFAULT_UPDATE` | 수정 | — |
| `LOGIN_LOCK` | 로그인 | 로그인 막음 |
| `LOGIN_UNLOCK` | 로그인 | 막음 해제 |
| `LOGIN_MASK` | 로그인 | 마스킹 |
| `PASSWORD_RESET` | 로그인 | 비밀번호 재설정 |
| `USER_CREATE` | 생성 | — |
| `USER_PASSWORD_REISSUE` | 로그인 | 임시 비밀번호 재발급 |
| `NOTIFICATION_RECEIVER_CHANGE` | 수정 | 받는 계정 정하기 |
| `ORG_CREATE` | 생성 | — |
| `ORG_UPDATE` | 수정 | — |
| `ORG_DELETE` | 삭제 | — |
| `PAYMENT_CREATE` | 생성 | — |
| `PAYMENT_UPDATE` | 수정 | — |
| `PAYMENT_DELETE` | 삭제 | — |
| `PERMISSION_CHANGE` | 수정 | 권한 변경 |
| `PERSON_CREATE` | 생성 | — |
| `PERSON_UPDATE` | 수정 | — |
| `PERSON_STATUS` | 수정 | 상태 변경 |
| `PERSON_LEFT` | 수정 | 퇴사 처리 |
| `PERSON_DISPOSE` | 폐기 | 파기 |
| `PERSON_DELETE` | 삭제 | 대상 아님 |
| `PERSON_PLEDGE` | 생성 | 보안 서약 |
| `TRAINING_IMPORT` | 생성 | 교육 이수 가져오기 |
| `TRAINING_SYNC` | 생성 | 교육 이수 자동 수집 |
| `PLEDGE_SYNC` | 생성 | 보안 서약 자동 수집 |
| `PLAN_CREATE` | 생성 | — |
| `PLAN_UPDATE` | 수정 | — |
| `PLAN_DELETE` | 삭제 | — |
| `ROLE_CREATE` | 생성 | — |
| `ROLE_UPDATE` | 수정 | — |
| `ROLE_DELETE` | 삭제 | — |
| `SETTING_UPDATE` | 수정 | — |
| `SHARED_ACCESS_RECORD` | 생성 | 접근자 기록 |
| `SHARED_RESPONSIBLE_CHANGE` | 이동 | 관리 책임자 이관 |
| `SOFTWARE_MANAGER_CHANGE` | 이동 | 관리 책임자 이관 |
| `SW_CREATE` | 생성 | — |
| `SW_UPDATE` | 수정 | — |
| `SW_REVIEW` | 생성 | 보안 검토 |
| `SW_DELETE` | 삭제 | — |
| `UNLISTED_APP_LINK` | 수정 | 등록되지 않은 앱 연결 |
| `UNLISTED_APP_EXCLUDE` | 수정 | 대상 아님 |
| `UNLISTED_APP_RESTORE` | 수정 | 복원 |

### 자산 이력의 작업명 (2026-12-01, 03-decisions 13-101, 리뷰 R-44)

자산 상세 "이력" 도 같은 열 가지 · 같은 꼬리표다. 변경 이력과 자산 이력은 표를 나눈 채로 둔다(02-data-model `change_log` — "자산 밖의 모든 변경 이력"). 종류의 이름(`eventType`, `core/locales/ko.ts`)이 고유한 말의 자리이고, 아래 셋째 칸이 그 가운데 내용 앞에 붙이는 말이다.

| 자산 이력 종류 | 작업명 | 고유한 말 |
|---|---|---|
| `REGISTER` | 생성 | — |
| `ASSIGN` | 할당 | — |
| `RETURN` | 회수 | 회수 접수 |
| `WIPE_DONE` | 수정 | 초기화 완료 |
| `REPAIR_IN` | 수정 | 수리 입고 |
| `REPAIR_OUT` | 수정 | 수리 완료 |
| `DISPOSE` | 폐기 | — |
| `LOST_REPORT` | 수정 | 분실 신고 |
| `LOST_CONFIRM` | 수정 | 분실 확정 |
| `LOST_DISMISS` | 수정 | 분실 종결 |
| `LOST_TO_DRILL` | 수정 | 훈련으로 변경 |
| `AUDIT_CHECK` | 수정 | 실사 확인 |
| `AUDIT_MISS` | 수정 | 실사 미확인 |
| `AUDIT_ESCALATE` | 수정 | 실사 조사 대상 |
| `GRADE_CHANGE` | 수정 | 등급 변경 |
| `ATTR_CHANGE` | 수정 | 속성 변경 |
| `FIELD_CHANGE` | 수정 | — |
| `ASSET_NO_CHANGE` | 수정 | 자산번호 변경 |
| `MANAGER_CHANGE` | 이동 | 관리 책임자 변경 |
| `IMPORT_UPDATE` | 수정 | CSV 가져오기 |
| `REVERT` | 수정 | 가져오기 취소 |
| `LOAN_EXTEND` | 수정 | 대여 연장 |
| `CARRY_OUT` | 수정 | 반출 |
| `CARRY_IN` | 수정 | 반입 |
| `CARRY_EXTEND` | 수정 | 반입 연장 |
| `RECOVERY_PLAN` | 수정 | 복구 계획 변경 |
| `RECOVERY_TEST` | 수정 | 복구 테스트 기록 |
| `SITE_WORK` | 수정 | 작업 기록 |
| `ENDPOINT_SYNC` | 수정 | 보안 상태 수집 |
| `DOMAIN_CHECK` | 수정 | 자동 확인 |
| `PUBLIC_EXPOSURE` | 수정 | 외부 공개 판정 |
| `PUBLIC_CANDIDATE` | 수정 | 외부 공개 후보 |
| `INSPECT_CYCLE_DEFAULT` | 수정 | 점검 주기 기본값 적용 |

### 대상 종류

| 대상 | 화면의 말 |
|---|---|
| `account_request` | 할당·해제 요청 |
| `app_setting` | 설정 |
| `asset_event` | 자산 이력 |
| `site_work` | 작업 기록 |
| `violation_case` | 보안 위반 |
| `incident_drill` | 모의훈련 |
| `attachment` | 첨부자료 |
| `attr_def` | 속성 정의 |
| `audit_round` | 실사 회차 |
| `block` | 자동 차단 |
| `device_cookie` | 신뢰된 기기 |
| `device_key` | 등록 기기 |
| `device_code` | 기기 등록 코드 |
| `session` | 로그인 세션 |
| `change_log` | 변경 이력 |
| `classification` | 분류 |
| `contract` | 계약 |
| `cost_accrual` | 월간 비용 |
| `export_snapshot` | 월간 내보내기 |
| `feedback` | 의견 |
| `hw_support` | 기기 지원 종료 |
| `import_batch` | CSV 가져오기 |
| `instant_export` | 즉시 내보내기 |
| `ip_allowlist` | IP 허용목록 |
| `ip_setting` | IP 제한 |
| `job_default_plan` | 직무 기본 라이선스 |
| `job_role` | 직무 |
| `license_plan` | 플랜 |
| `login_log` | 로그인 이력 |
| `log_review` | 로그 점검 |
| `pi_access_log` | 개인정보 접속기록 |
| `deploy` | 배포 |
| `periodic_check` | 정기 점검 |
| `access_location` | 접속 위치 |
| `training_completion` | 교육 이수 |
| `security_pledge` | 보안 서약 |
| `work_location` | 근무지 |
| `install_location` | 설치 위치 |
| `network_map_version` | 네트워크 구성도 |
| `notification_log` | 알림 이력 |
| `notification_receiver` | 알림 받는 계정 |
| `org` | 조직 |
| `payment` | 결제 |
| `person` | 임직원 |
| `software` | 소프트웨어 |
| `software_account` | 계정 |
| `unlisted_app` | 등록되지 않은 앱 |
| `user` | 로그인 계정 |

### 항목 이름

펼친 행의 "항목별 변경 전 · 후 표" 와 "변경 내용" 한 줄이 쓰는 칸 이름이다(2026-11-28, 03-decisions 13-25). core 가 기록의 `before` · `after` 윗단 칸을 견줘 바뀐 칸만 이 말로 보인다 — 모듈은 바뀌지 않는다. 표에 없는 칸은 키 그대로 보인다(값을 숨기지 않는다). 새 칸을 기록에 넣으면 여기 한 줄을 더한다.

api 의 거름 오류(400)도 이 표로 칸 이름을 낸다 — "시리얼 칸은 120자까지 적습니다." 표에 없는 칸이면 칸 이름 없이 "입력이 올바르지 않습니다." 다. 영문 키는 화면에 내지 않는다(2026-12-03, 리뷰 R-65 카, `core/http/respond.ts`).

- **사람 · 객체를 가리키는 칸**(`…Id` · `…Ids` · `…By`)은 값 대신 "바뀜" 이다. 같은 기록에 그 이름이 함께 있으면(`software` 의 `name` · `…Name`) 이름을 보인다. id 를 지금 이름으로 바꾸어 읽지 않는다 — 파기로 가린 이름이 되살아나지 않게.
- 예 · 아니오 칸은 "예" · "아니오", 빈 값은 "—", 목록은 "n개", 날짜 · 시각은 화면의 날짜 꼴이다.

| 칸 | 항목 이름 |
|---|---|
| `access` | 접근자 |
| `accountId` | 계정 |
| `accounts` | 계정 수 |
| `adminOnly` | 관리 전용 수 |
| `amount` | 금액 |
| `amountForeign` | 외화 금액 |
| `amountKrw` | 원화 금액 |
| `appliedAt` | 적용 시각 |
| `appliedBy` | 적용한 사람 |
| `archived` | 보관 여부 |
| `archivedAt` | 보관 시각 |
| `assetId` | 자산 |
| `assetNoFormat` | 자산번호 양식 |
| `assets` | 자산 |
| `merged` | 합친 위치 |
| `at` | 시각 |
| `attrDefs` | 속성 정의 |
| `autoRenew` | 자동 갱신 |
| `blockedAt` | 차단 시각 |
| `carryInDueAt` | 반입 예정일 |
| `approverId` | 승인자 |
| `carryOutApproverId` | 반출 승인자 |
| `carryOutAt` | 반출일 |
| `carryOutMemo` | 반출 메모 |
| `carryOutReason` | 반출 사유 |
| `changes` | 변경 이력 필터 |
| `checkedOn` | 확인일 |
| `content` | 내용 |
| `children` | 하위 분류 |
| `ciaA` | 가용성 점수 |
| `ciaC` | 기밀성 점수 |
| `ciaI` | 무결성 점수 |
| `ciaCriteria` | CIA 점수 기준 |
| `cidr` | IP 대역 |
| `classId` | 분류 |
| `closedAt` | 마감 시각 |
| `closedBy` | 마감한 사람 |
| `code` | 코드 |
| `commit` | 커밋 |
| `companyName` | 회사명 |
| `companyWide` | 전사 공통 |
| `confirmedAt` | 확정 시각 |
| `conflictCount` | 충돌 건수 |
| `consumesSeat` | 시트 사용 |
| `contractId` | 계약 |
| `createdCount` | 생성 건수 |
| `currency` | 통화 |
| `cycle` | 주기 |
| `deploys` | 배포 기록 수 |
| `email` | 이메일 |
| `enabled` | 켜짐 |
| `excluded` | 대상 아님 |
| `unlistedApp` | 등록되지 않은 앱 |
| `endDate` | 종료일 |
| `errorCount` | 오류 건수 |
| `expectedRaisePct` | 내년 예상 인상률 |
| `filename` | 파일 이름 |
| `files` | 파일 |
| `fxAuto` | 환율 자동 |
| `fxRate` | 환율 |
| `fxSource` | 환율 출처 |
| `handledAt` | 처리 시각 |
| `handledBy` | 처리한 사람 |
| `handleNote` | 처리 사유 |
| `headId` | 조직장 |
| `internetControlExporters` | 마스킹 없는 내보내기 권한자 |
| `internetControlKeyRoles` | 1등급 직무 |
| `ip` | IP |
| `isAdmin` | 관리자 |
| `isShared` | 공용 계정 |
| `issueUrl` | 이슈 주소 |
| `itemCount` | 항목 수 |
| `items` | 항목 |
| `jobAssignedAt` | 직무 지정일 |
| `jobDefaultRequestsFrom` | 자동 요청 시작 |
| `jobRoleId` | 직무 |
| `keptPaid` | 남긴 결제 |
| `key` | 키 |
| `kind` | 종류 |
| `label` | 라벨 |
| `level` | 단계 |
| `loanApproverId` | 대여 승인자 |
| `loanDueAt` | 반납 예정일 |
| `loanReason` | 대여 사유 |
| `loginId` | 로그인 아이디 |
| `managerId` | 관리 책임자 |
| `managerPendingId` | 이관 대기 관리 책임자 |
| `masked` | 마스킹 |
| `memo` | 메모 |
| `multiDevice` | 멀티 디바이스 |
| `messenger` | 메신저 |
| `messengerWebhookUrl` | 웹훅 주소 |
| `maxOs` | 최대 OS |
| `method` | 방식 |
| `model` | 모델 |
| `months` | 개월 수 |
| `month` | 대상 달 |
| `mustChangePassword` | 비밀번호 변경 필요 |
| `name` | 이름 |
| `needsCheck` | 확인 필요 수 |
| `osFrom` | 적용 전 버전 |
| `osTo` | 적용 후 버전 |
| `osResult` | 적용 결과 |
| `newlyRequired` | 새로 필수 |
| `note` | 메모 |
| `notifyChannels` | 메신저 발송 종류 |
| `noticeMutedAt` | 안내 끈 시각 |
| `noReplace` | 교체 안 함 |
| `domainAuto` | 자동 확인 |
| `openedAt` | 연 시각 |
| `openedBy` | 연 사람 |
| `options` | 선택지 |
| `order` | 순서 |
| `orgId` | 조직 |
| `origin` | 출처 |
| `paidAt` | 결제일 |
| `parentId` | 상위 |
| `parentPath` | 상위 경로 |
| `pendingUntil` | 유예 기한 |
| `period` | 기간 |
| `permanent` | 영구 |
| `personId` | 임직원 |
| `planId` | 플랜 |
| `pr` | PR |
| `previousId` | 이전 계약 |
| `reason` | 사유 |
| `releasedAt` | 해제 시각 |
| `releasedBy` | 해제한 사람 |
| `removed` | 지운 것 |
| `renewDate` | 갱신일 |
| `requestedAt` | 요청 시각 |
| `requestedBy` | 요청한 사람 |
| `required` | 필수 |
| `restored` | 이전 버전 복귀 |
| `result` | 결과 |
| `retainUntil` | 파기 예정일 |
| `revertedAt` | 취소 시각 |
| `revertedBy` | 취소한 사람 |
| `reviewedOn` | 검토일 |
| `role` | 사용자 종류 |
| `rowCount` | 줄 수 |
| `scope` | 범위 |
| `seatTotal` | 시트 수 |
| `selected` | 선택한 건수 |
| `serial` | 시리얼 |
| `sha256` | 파일 지문 |
| `sharedAccountResponsibleId` | 관리 책임자 |
| `sharedAccountResponsiblePendingId` | 이관 대기 관리 책임자 |
| `size` | 크기 |
| `slack` | 메신저 |
| `software` | 소프트웨어 |
| `softwareId` | 소프트웨어 |
| `sortOrder` | 순서 |
| `source` | 출처 |
| `stage` | 실패 단계 |
| `startDate` | 시작일 |
| `rejectReason` | 반려 사유 |
| `status` | 상태 |
| `targets` | 대상 |
| `task` | 업무 |
| `versionNo` | 버전 번호 |
| `template` | 양식 |
| `terminatedAt` | 해지일 |
| `title` | 직책 |
| `type` | 종류 |
| `typeChanged` | 종류 바뀜 |
| `unchangedCount` | 그대로인 건수 |
| `unitPrice` | 단가 |
| `unitPriceMonths` | 단가 기준(개월) |
| `updatedCount` | 편집 건수 |
| `uploadedAt` | 업로드 시각 |
| `uploadedBy` | 업로드한 사람 |
| `usefulLifeYears` | 내용연수(년) |
| `removableMedia` | 보조저장매체 |
| `mediaReviewCycle` | 보조저장매체 실태 점검 주기 |
| `userId` | 로그인 계정 |
| `userIds` | 로그인 계정 |
| `vendor` | 공급사 |
| `vendorName` | 외부 업체 |
| `workedOn` | 작업일 |
| `workerId` | 작업자 |
| `action` | 조치 |
| `actionOn` | 조치일 |
| `zeroed` | 0으로 만든 것 |
| `accessLocationOn` | 접속 위치 기록 |
| `noticeDate` | 공지일 |
| `noticeMethod` | 공지 방법 |
| `noticeFile` | 공지문 파일 |
| `cityCheck` | 도시도 판정 |
| `reviewResult` | 확인 결과 |
| `reviewMemo` | 확인 메모 |
| `region` | 지역 |
| `added` | 넣은 건수 |
| `domestic` | 국내 |
| `abroad` | 해외 |
| `unregistered` | 미등록 |
| `error` | 오류 |
| `unconfirmed` | 미확인 |
| `country` | 국가 |
| `city` | 도시 |
| `workLocationId` | 근무지 |
| `employment` | 고용 형태 |
| `endsOn` | 종료 예정일 |

**대상마다 다른 이름**(2026-12-01, 리뷰 R-44 — "화면 표기 단어집") — 속성 정의(`attr_def`)의 `type` 은 **타입**이다. 다른 대상의 `type`(소프트웨어 종류 · 알림 종류 …)은 위 표의 "종류" 그대로다. 임직원(`person`)의 `vendor` 는 **소속 업체**다(리뷰 R-254 — 소프트웨어의 공급사와 다름). 코드는 `CHANGE_FIELD_WORDS_BY_ENTITY` 이고 이 줄과 가드가 맞댄다.

### 보이지 않는 칸

기술 칸 — 표에도 한 줄에도 나오지 않는다. 내보내기(CSV)에는 전 · 후 전체가 그대로 들어간다. `via` 는 임직원 가져오기가 적는 들어온 길(`"import"`, 03-flows 14-1)이다 — `path` 처럼 화면에는 보이지 않고 내보내기에 남는다(리뷰 R-176).

| 칸 |
|---|
| `_count` |
| `byManager` |
| `createdAt` |
| `createdBy` |
| `fileKey` |
| `id` |
| `noticeFileKey` |
| `path` |
| `requestId` |
| `updatedAt` |
| `updatedBy` |
| `version` |
| `via` |

### 열거값의 축

(2026-11-28, 03-decisions 13-27) 항목별 표 · 한 줄에서 아래 칸의 값은 아래 "상태값" 표의 **화면의 말**로 보인다(예: `person` · `status` 의 `LEFT` → 퇴사). 같은 칸 이름이라도 대상마다 축이 다르므로 대상 · 칸 둘로 찾는다. 표에 없는 칸의 값과, 화면의 말이 `—` 인 값은 기록된 그대로 보인다. 내보내기 파일은 원값이다(가림을 켜면 전 · 후 칸이 빠진다 — 03-decisions 13-31). `tests/arch/change-words.test.ts` 가 이 표와 "상태값" 표 · 코드를 맞댄다 — 축이 "상태값" 표에 있는가, 같은 대상 · 칸이 두 번 없는가.

| 대상 | 칸 | 축 |
|---|---|---|
| `account_request` | `kind` | `AccountRequestKind` |
| `account_request` | `source` | `AccountRequestSource` |
| `account_request` | `status` | `AccountRequestStatus` |
| `contract` | `cycle` | `ContractCycle` |
| `contract` | `result` | `ContractSecurityResult` |
| `site_work` | `kind` | `SiteWorkKind` |
| `violation_case` | `action` | `ViolationAction` |
| `incident_drill` | `kind` | `IncidentKind` |
| `incident_drill` | `result` | `IncidentDrillResult` |
| `deploy` | `result` | `DeployResult` |
| `deploy` | `stage` | `DeployStage` |
| `export_snapshot` | `origin` | `ExportOrigin` |
| `feedback` | `kind` | `FeedbackKind` |
| `feedback` | `status` | `FeedbackStatus` |
| `import_batch` | `status` | `ImportStatus` |
| `log_review` | `result` | `LogReviewResult` |
| `periodic_check` | `result` | `LogReviewResult` |
| `periodic_check` | `task` | `PeriodicCheckTask` |
| `periodic_check` | `osResult` | `OsUpdateResult` |
| `access_location` | `status` | `AccessLocationStatus` |
| `access_location` | `reviewResult` | `AccessReviewResult` |
| `app_setting` | `noticeMethod` | `AccessNoticeMethod` |
| `app_setting` | `mediaReviewCycle` | `MediaReviewCycle` |
| `person` | `status` | `PersonStatus` |
| `person` | `employment` | `PersonEmployment` |
| `software` | `type` | `SoftwareType` |
| `software` | `result` | `SoftwareReviewResult` |
| `software_account` | `status` | `AccountStatus` |
| `user` | `role` | `Role` |

### 문자열 칸의 값

(2026-12-01, 리뷰 R-44 — 위 "화면 표기 단어집") 스키마의 enum 이 아니라 **문자열 칸**인데 값이 몇 가지로 정해진 칸이다. 화면은 값 대신 아래 화면의 말을 보인다 — 업계에서 그대로 쓰는 기술 용어(텍스트 · CSV · API)는 옮기지 않는다. 값이 소문자라 "상태값" 표(SCREAMING_SNAKE)에 넣지 않고 여기 둔다. 표에 없는 값은 기록된 그대로 보인다. 내보내기 파일은 원값이다.

- `attr_def` · `type` — 변경 이력의 항목별 표 · 한 줄(`core/domain/change-words.ts` 의 `CHANGE_TEXT_VALUE_WORDS`)과 속성 정의 화면(`modules/classification/locales` 의 `attrTplType`)이 같은 말이다.
- `asset_event` · `source` — 자산 상세 "변경 이력" 의 수행자 아래 한 줄(`modules/lifecycle/locales` 의 `eventSource`). 값은 02-data-model `asset_event.source` 다.

`tests/arch/change-words.test.ts` 가 이 표와 세 곳의 코드를 맞댄다.

| 대상 | 칸 | 값 | 화면의 말 |
|---|---|---|---|
| `attr_def` | `type` | `text` | 텍스트 |
| `attr_def` | `type` | `number` | 숫자 |
| `attr_def` | `type` | `date` | 날짜 |
| `attr_def` | `type` | `boolean` | 예 / 아니요 |
| `attr_def` | `type` | `select` | 선택 목록 |
| `asset_event` | `source` | `ui` | 화면 |
| `asset_event` | `source` | `csv` | CSV 가져오기 |
| `asset_event` | `source` | `api` | API |
| `asset_event` | `source` | `system` | 시스템 |

## 상태값

enum 값은 SCREAMING_SNAKE 로 쓰고 아래 표를 벗어나지 않는다. **값마다 화면의 말과 뜻을 적는다.** 화면에 나오지 않는 값은 화면의 말에 `—` 를 적는다. 이 표가 정본이고 `tests/arch/glossary.test.ts` 가 스키마의 enum(값이 빠짐없이 같은가)과 화면 라벨(말이 같은가)을 맞댄다.

| 축 | 값 | 화면의 말 | 뜻 |
|---|---|---|---|
| `OpStatus` | `IN_USE` | 사용 중 | 임직원이 쓰고 있다 |
| `OpStatus` | `WIPE_REQUIRED` | 초기화 필요 | 돌려받았으나 아직 초기화하지 않았다. 데이터가 남아 있어 다른 사람에게 줄 수 없다. 담당자가 초기화해야 한다 |
| `OpStatus` | `IN_STOCK` | 재고 | 초기화를 마쳤고 줄 수 있다 |
| `OpStatus` | `REPAIR` | 수리 중 | 수리에 들어가 있다 |
| `OpStatus` | `DISPOSED` | 폐기 | 폐기했다. 되돌리지 않는다 |
| `IncidentStatus` | `NONE` | — | 사고가 없다 |
| `IncidentStatus` | `SUSPECT_LOST` | 분실 의심 | 분실 신고가 들어왔고 사용자가 다시 확인하는 중이다 |
| `IncidentStatus` | `INVESTIGATING` | 조사 중 | 담당자가 판정하기 전이다. 실사에서 유예가 지난 자산도 여기로 온다 |
| `IncidentStatus` | `LOST` | 분실 | 분실로 확정했다 |
| `IncidentKind` | `LOSS` | 분실 | 기기를 잃어버렸거나 찾지 못한다. 실사 승격도 분실이다(03-flows 8) |
| `IncidentKind` | `MALWARE` | 악성코드 | 기기에서 악성코드가 발견됐다 |
| `IncidentKind` | `LEAK` | 유출 의심 | 정보가 밖으로 나갔을 수 있다 |
| `IncidentKind` | `CARRY` | 무단 반출 | 승인 없이 기기를 밖으로 가져갔다 |
| `IncidentKind` | `OTHER` | 기타 | 그 밖의 보안 사고 — 한 조치를 사유에 적는다 |
| `IncidentDrillResult` | `CONFIRMED` | 확정 | 훈련 신고를 판정했다 — 분실이면 "분실 확정", 다른 종류는 "조치 완료" 버튼으로(03-flows 8 "모의훈련", 13-343 · 리뷰 R-289) |
| `IncidentDrillResult` | `DISMISSED` | 종결 | 훈련 신고를 사고 아님 · 오탐으로 종결했다 |
| `PersonRecordSource` | `MANUAL` | — | 보안 서약 줄을 "정보 수정" 에서 사람이 넣었다(13-284) |
| `PersonRecordSource` | `IMPORT` | — | 교육 이수 줄을 CSV 가져오기로 넣었다(03-flows 34) |
| `PersonRecordSource` | `SYNC` | — | 교육 플랫폼 · 전자서명 서비스에서 예약 작업이 받아 넣었다(13-290 · 리뷰 R-244). 화면 말로 따로 두지 않고 날짜 `title` 에만 "자동 수집 · 공급자 · 시각" |
| `TrainingSyncKind` | `TRAINING` | 보안 교육 이수 | 자동 수집의 교육 이수 쪽이다 |
| `TrainingSyncKind` | `PLEDGE` | 보안 서약 | 자동 수집의 보안 서약 쪽이다 |
| `TrainingSyncProvider` | `XAPI` | xAPI | 교육 이수를 xAPI LRS 에서 받는다 |
| `TrainingSyncProvider` | `DOCUSIGN` | Docusign | 보안 서약을 Docusign 완료 봉투에서 받는다 |
| `SeatProvider` | `GOOGLE` | Google Workspace | 업무 도구 시트 배정을 Google Licensing 에서 받는다(03-flows 41 · 리뷰 R-293) |
| `SeatProvider` | `MICROSOFT` | Microsoft 365 | 업무 도구 시트 배정을 Microsoft Graph 에서 받는다 |
| `PeopleSyncCheckReason` | `SUSPENDED` | 공급자에서 정지 | 재직자가 공급자에서 정지 · 보관 · 목록에서 사라졌다(03-flows 14-3 · 리뷰 R-300) |
| `PeopleSyncCheckReason` | `LEFT_ACTIVE` | 퇴사자 계정 활성 | 퇴사자(파기 전)가 공급자에서 아직 활성이다 |
| `PeopleSyncCheckReason` | `NO_ORG` | 조직 없음 | 자동으로 등록한 재직 · 휴직자에게 조직이 없다 — 계산하는 이유라 숨긴 줄(`people_sync_hidden`)에만 저장한다(13-357 ⑦) |
| `SeatUnmatchedReason` | `NO_PERSON` | 사람 없음 | 공급자에 배정된 이메일이 어느 임직원과도 같지 않다 — 별칭 · 외부 계정 · 공용 메일함일 수 있다 |
| `SeatUnmatchedReason` | `DUPLICATE` | 이메일 중복 | 그 이메일을 쓰는 재직 · 휴직자가 둘 이상이라 자동으로 정하지 않았다 |
| `CiaSource` | `INHERITED` | 직무에서 물려받음 | 등급을 사용자의 직무에서 받았다 |
| `CiaSource` | `MANUAL` | 직접 지정 | 등급을 사람이 손으로 정했다 |
| `LoginResult` | `SUCCESS` | 성공 | 로그인했다 |
| `LoginResult` | `FAIL` | 실패 | 아이디나 비밀번호가 틀렸다 |
| `LoginResult` | `BLOCKED` | 거부 | 맞게 넣었으나 IP 제한이나 차단으로 막았다 |
| `LoginResult` | `ENDED` | 종료 | 앱이 세션을 끝냈다 — 다른 곳에서 로그인 · 등록 기기 해제 · 로그인 막음(2026-12-23, 13-348 · 리뷰 R-292) |
| `PersonStatus` | `ACTIVE` | 재직 | 일하고 있다 |
| `PersonStatus` | `ON_LEAVE` | 휴직 | 쉬는 중이고 돌아온다. 자산과 계정을 그대로 둔다 |
| `PersonStatus` | `LEFT` | 퇴사 | 떠났다. 파기 전에는 최고 관리자가 사유를 적고 재직으로 되돌릴 수 있다(R-23). 파기한 뒤에는 되돌리지 않는다 |
| `PersonEmployment` | `EMPLOYEE` | 임직원 | 회사에 고용된 사람이다(기본) |
| `PersonEmployment` | `EXTERNAL` | 외부 인력 | 협력사 · 파견 · 용역으로 일하는 사람이다. 소속 업체 · 종료 예정일을 둘 수 있다(03-flows 39, 리뷰 R-254) |
| `Role` | `SUPERADMIN` | 최고 관리자 | 시스템의 모든 것을 관리하는 로그인 계정이다(위 "사용자 종류"). Prisma enum 이 아니라 `user.role` 문자열 칸이고, 값의 정본은 코드의 `Role` 타입이다 |
| `Role` | `USER` | 일반 사용자 | 아무 관리 권한도 없는 로그인 계정이다. 할 수 있는 일은 권한 그룹 · 개별 권한으로 정해진다 |
| `ChangeAction` | `CREATE` | 생성 | 새로 만들었다 |
| `ChangeAction` | `UPDATE` | 수정 | 있는 것을 고쳤다 |
| `ChangeAction` | `DELETE` | 삭제 | 지웠다 |
| `AccountStatus` | `ACTIVE` | 활성 | 쓰고 있다. 좌석을 차지한다 |
| `AccountStatus` | `SUSPENDED` | 비활성 | 잠시 막아 두었다. 공급자 쪽 계정은 남아 있다. 해제로 가는 중간 단계다 |
| `AccountStatus` | `RELEASED` | 해제됨 | 거둬들여 원장에서 끝냈다. 공급자 쪽 계정을 지운 뒤에 누른다. 행은 이력으로 남고 되돌리지 않는다 |
| `AccountRequestKind` | `ASSIGN` | 할당 | 계정을 달라는 요청이다(소프트웨어 상세의 "사용 요청", 2026-11-24 단계 U-5) |
| `AccountRequestKind` | `RELEASE` | 해제 | 쓰던 계정을 거둬 달라는 요청이다("반납 요청"). 요청할 때 자기 계정을 고른다 |
| `AccountRequestSource` | `SELF` | 본인 요청 | 임직원이 소프트웨어 상세에서 자기 것을 요청했다(단계 U-5) |
| `AccountRequestSource` | `JOB_DEFAULT` | 직무 기본 · 자동 | 입사하거나 직무가 바뀐 사람에게 직무 기본 라이선스로 시스템이 만든 할당 요청이다(03-decisions 7-9, 03-flows 21). 요청한 사람이 비어 있다 |
| `AccountRequestStatus` | `PENDING` | 대기 | 관리 책임자나 `software` 수정 권한자의 처리를 기다린다 |
| `AccountRequestStatus` | `DONE` | 처리됨 | 할당하거나 해제했다. 계정 · 요청 · 이력이 한 트랜잭션에서 바뀌었다 |
| `AccountRequestStatus` | `REJECTED` | 거절 | 처리하는 사람이 거절했다 |
| `AccountRequestStatus` | `CANCELLED` | 취소 | 요청한 사람이 거두었다. 퇴사 · 직무 변경으로 정리된 직무 기본 요청과, 다른 길로 계정이 생겨 거둔 요청도 여기 온다(03-flows 21) |
| `SoftwareType` | `SAAS` | SaaS | 공급자가 운영하는 서비스 |
| `SoftwareType` | `INTERNAL` | 내부 시스템 | 회사가 직접 운영하는 시스템 |
| `SoftwareType` | `PACKAGE` | 패키지 | 기기에 설치하는 소프트웨어 |
| `ContractCycle` | `ANNUAL` | 연 결제 | 한 해에 한 번 낸다(13-217 — 예전 "연간") |
| `ContractCycle` | `MONTHLY` | 월 결제 | 달마다 낸다(13-217 — 예전 "월간". "월간 비용" 과 겹치지 않게) |
| `ContractCycle` | `ONETIME` | 일회성 | 한 번만 낸다 |
| `ContractSecurityResult` | `INCLUDED` | 포함 | 계약서 · 협약서에 보안 요구사항이 들어 있다(13-323, 무채색 · 목록 태그 없음) |
| `ContractSecurityResult` | `GENERAL` | 일반 조항만 | 비밀유지 · 손해배상 같은 일반 조항만 있다(목록 태그 무채색) |
| `ContractSecurityResult` | `NONE` | 없음 | 보안 조항이 없다(주황) |
| `ContractSecurityResult` | `NOT_NEEDED` | 해당 없음 | 정보 · 시스템에 접근하지 않아 조항이 필요 없다 — 사유 필수(목록 태그 없음) |
| `SiteWorkKind` | `INSPECT` | 점검 | 보호구역 안 장비를 제자리에서 점검했다(13-324) |
| `SiteWorkKind` | `PART` | 부품 교체 | 디스크 · 전원 장치 같은 부품을 바꿨다 |
| `SiteWorkKind` | `CONFIG` | 설정 변경 | 펌웨어 · 설정을 바꿨다 |
| `SiteWorkKind` | `INSTALL` | 설치 | 장비를 새로 놓거나 랙에 올렸다 |
| `SiteWorkKind` | `OTHER` | 기타 | 위에 없는 작업 |
| `ViolationKind` | `ENDPOINT` | PC 보안 미준수 | PC 보안 상태가 암호화 안 됨 또는 정책 미준수다(03-flows 46, 13-325) |
| `ViolationKind` | `CARRY_OVERDUE` | 반입 예정일 지남 | 반출 중인데 반입 예정일이 지났다 |
| `ViolationKind` | `LOAN_OVERDUE` | 매체 반납 지남 | 대여 중인 보조저장매체의 반납 예정일이 지났다 |
| `ViolationKind` | `PLEDGE_TRAINING` | 서약 · 교육 미이수 | 재직자인데 보안 서약 기록이 없거나 교육 이수가 1년 넘게 없다 |
| `ViolationAction` | `NOTICE` | 안내 | 당사자에게 위반을 알리고 바로잡도록 안내했다 |
| `ViolationAction` | `EXPLAINED` | 소명 받음 | 당사자의 소명을 받았다 |
| `ViolationAction` | `HR_NOTIFIED` | 인사 통보 | 인사 담당에 알렸다 — 그 뒤 처리 내용은 K-ITAM 에 두지 않는다 |
| `ViolationAction` | `NOT_APPLICABLE` | 해당 없음 | 위반으로 보지 않는다 — 사유 필수. 줄이 최근 처리로 간다 |
| `EolVerdict` | `UPGRADE` | OS 업그레이드 필요 | 기기가 상위 OS 를 지원한다. 올리면 된다 |
| `EolVerdict` | `REPLACE` | 기기 교체 | 기기가 상위 OS 를 지원하지 않는다 |
| `EolVerdict` | `HOLD` | 판정 보류 | 에디션이나 상위 OS 지원을 몰라 정하지 못했다 |
| `ExportOrigin` | `SCHEDULE` | 자동 | 매월 1일의 예약 작업이 만들었다 |
| `ExportOrigin` | `CATCH_UP` | 보정 | 놓친 달을 다음 날의 작업이 채웠다 |
| `ExportOrigin` | `MANUAL` | 수동 | 사람이 화면에서 만들었다 |
| `ImportStatus` | `READY` | 미리보기 | 올렸고 아직 적용하지 않았다 |
| `ImportStatus` | `APPLIED` | 적용함 | 원장에 반영했다 |
| `ImportStatus` | `DISCARDED` | 버림 | 적용하지 않고 버렸다 |
| `ImportStatus` | `REVERTED` | 취소됨 | 적용했다가 칸을 되돌렸다 |
| `ConflictMatch` | `ASSET_NO_ONLY` | 자산번호만 맞음 | 자산번호는 같은데 시리얼이 다르다 |
| `ConflictMatch` | `SERIAL_ONLY` | 시리얼만 맞음 | 시리얼은 같은데 자산번호가 다르다 |
| `ConflictMatch` | `DIFFERENT_ASSETS` | 자산번호와 시리얼이 서로 다른 자산 | 자산번호와 시리얼이 각각 다른 자산을 가리킨다 |
| `AuditRoundStatus` | `OPEN` | — | 실사 회차가 열려 있다. 열린 회차는 하나뿐이다 |
| `AuditRoundStatus` | `CLOSED` | — | 실사 회차를 마감했다 |
| `FeedbackKind` | `BUG` | 버그 | 오류 · 깨짐 · 틀린 값(13-75). GitHub 라벨 `bug` |
| `FeedbackKind` | `DEFECT` | 결함 | 기능이나 흐름이 업무에 맞지 않음. 버그와 다른 결로 받는다(13-75). GitHub 라벨 `defect` |
| `FeedbackKind` | `FEATURE` | 기능 요청 | 새로 있었으면 하는 것. GitHub 라벨 `feature` |
| `FeedbackKind` | `SECURITY` | 보안 | 권한 없이 남의 정보가 보이는 것 같은 문제. 공개 이슈로 올리지 않고 접수 즉시 최고 관리자 전원에게 알린다(13-75) |
| `FeedbackStatus` | `RECEIVED` | 접수 | 들어왔고 아직 보지 않았다(노랑 — 할 일) |
| `FeedbackStatus` | `REVIEWING` | 검토 중 | 최고 관리자가 보고 있다(파랑) |
| `FeedbackStatus` | `GIT_REGISTERED` | Git 작업 등록 | GitHub 이슈로 올렸다 — 개발이 진행 중이다(파랑) |
| `FeedbackStatus` | `DONE` | 완료 | 반영을 확인했다(초록 — 초록은 완료에만, 13-71) |
| `FeedbackStatus` | `REJECTED` | 반려 | 하지 않기로 했다. 사유가 있다(회색, 13-113) |
| `DeployResult` | `OK` | 성공 | 운영 배포가 끝났고 새 판이 요청을 받는다(05-operations "배포 기록과 성공 알림", 13-304) |
| `DeployResult` | `FAIL` | 실패 | 운영 배포가 실패했다. 이전 판이 그대로(또는 되돌려) 요청을 받는다. 변경 이력에서 붉은 글자 |
| `DeployStage` | `ROLES` | DB 역할 | 배포가 DB 역할 · 권한을 맞추다 멈췄다 |
| `DeployStage` | `MIGRATE` | 마이그레이션 | 마이그레이션이 실패했다. 스키마는 앞으로만 간다(05-operations "배포") |
| `DeployStage` | `HEALTH` | 새 버전 헬스체크 | 새 벌이 헬스체크를 통과하지 못해 요청을 넘기지 않았다 |
| `DeployStage` | `NGINX` | 전환 뒤 헬스체크 | 요청을 새 벌로 넘긴 뒤 nginx 를 거친 헬스체크가 실패해 이전 벌로 되돌렸다(이전 버전으로 복귀) |
| `PiAccessKind` | `PEOPLE_LIST` | 열람 | 임직원 목록을 열었다(03-flows 36). 대상 칸은 "임직원 목록 · 범위" |
| `PiAccessKind` | `PERSON_DETAIL` | 열람 | 임직원 상세를 열었다. 대상 칸은 "이름 · 임직원 상세" |
| `PiAccessKind` | `EXPORT` | 내보내기 | 가림을 끄고 즉시 내보내기를 만들었다(무채색 태그) |
| `PiExportReason` | `AUDIT` | 심사 제출 | 가림 끈 내보내기의 사유(13-289) |
| `PiExportReason` | `HR` | 인사 요청 | 같음 |
| `PiExportReason` | `ASSET_AUDIT` | 자산 실사 | 같음 |
| `PiExportReason` | `OTHER` | 기타 | 같음 — 메모 필수 |
| `LogReviewResult` | `OK` | 이상 없음 | 지난달 로그인 이력 · 변경 이력을 점검했고 이상이 없었다(03-flows 25) |
| `LogReviewResult` | `ISSUE` | 이상 있음 | 점검에서 이상을 찾았다. 메모에 내용과 조치를 적는다(주황, 13-241) |
| `RemoteAccessSource` | `VPN` | VPN | 원격 접속 기록을 VPN 에서 내보냈다. 출처를 두기 전(리뷰 R-235)의 기록도 이 값이다 |
| `RemoteAccessSource` | `SECURE_ACCESS` | 보안 접속 서비스 | 원격 접속 기록을 보안 접속 서비스(ZTNA · SSE 처럼 VPN 대신 쓰는 제품)에서 내보냈다 |
| `Messenger` | `NONE` | 사용 안 함 | 알림을 메신저로 보내지 않는다. 알림함에만 남는다(03-flows 17, 13-281) |
| `Messenger` | `SLACK` | Slack | Slack 수신 웹훅으로 보낸다. 기존 설치처의 기본값이다 |
| `Messenger` | `TEAMS` | Microsoft Teams | Teams 워크플로가 만든 웹훅으로 보낸다(적응형 카드 한 장) |
| `Messenger` | `GOOGLE_CHAT` | Google Chat | Google Chat 스페이스의 수신 웹훅으로 보낸다 |
| `PeriodicCheckTask` | `MONTHLY_EXPORT` | 월간 내보내기 확인 | 매월 — 지난달 월별 묶음이 만들어졌는지 확인했다(03-flows 26). 정기 점검 기록의 결과는 `LogReviewResult` 두 값을 함께 쓴다 |
| `PeriodicCheckTask` | `RESTORE_REHEARSAL` | 복구 리허설 | 분기 — 백업에서 복구해 보았다(2.9.3) |
| `PeriodicCheckTask` | `CLOUD_REVIEW` | 클라우드 보안 설정 점검 | 분기 — 보안 그룹 · IAM · S3 설정을 점검했다(2.10.2) |
| `PeriodicCheckTask` | `ASSET_AUDIT` | 자산 실사 | 연 1회 — 자산 실사를 했다(2.1.3). 실사 회차를 닫아도 저절로 완료되지 않는다 |
| `PeriodicCheckTask` | `PERMISSION_REVIEW` | 권한 검토 | 연 1회 — 실제 권한 내보내기로 권한을 검토했다(2.5.5) |
| `PeriodicCheckTask` | `SECRET_ROTATION` | 비밀 값 교체 | 연 1회 — 서버의 비밀 값을 바꾸었다 |
| `PeriodicCheckTask` | `NETWORK_MAP_REVIEW` | 구성도 현행화 | 연 1회 — 네트워크 구성도가 지금 망과 맞는지 확인했다(2.6.1, 13-253). 새 판을 올려도 저절로 완료되지 않는다 |
| `PeriodicCheckTask` | `REMOVABLE_MEDIA_REVIEW` | 보조저장매체 실태 점검 | 설정 주기(기본 반기) — 보조저장매체 관리대장과 실물을 맞춰 보았다(2.10.7, 13-255) |
| `MediaReviewCycle` | `QUARTER` | 분기 | 보조저장매체 실태 점검을 분기마다 한다(13-255) |
| `MediaReviewCycle` | `HALF` | 반기 | 반기마다 한다 — 기본값 |
| `MediaReviewCycle` | `YEAR` | 연 1회 | 해마다 한다 |
| `PeriodicCheckTask` | `CARRY_REVIEW` | 반출입 이력 점검 | 분기 — 반출 · 반입 · 반입 연장 기록과 반출 중 · 반입 지연 자산을 점검했다(2.4.6, 13-256) |
| `PeriodicCheckTask` | `ACCOUNT_REVIEW` | 계정 검토 | 반기 — 소프트웨어 계정(관리 전용 · 확인 필요)을 검토했다(2.5.6, 13-259). 완료 때 계정 수 · 관리 전용 수 · 확인 필요 수를 함께 남긴다 |
| `PeriodicCheckTask` | `OPS_ACCESS_REVIEW` | 운영 권한 목록 확인 | 연 1회 — AWS · GitHub · 서버 접속 · 최고 관리자 권한 목록을 확인했다(2.2.5, 13-274). 운영자 교체 직후에도 이 줄에 완료 기록을 남긴다. 앱 밖 셋은 완료 기록 메모로 |
| `PeriodicCheckTask` | `SOFTWARE_REVIEW` | 도입 소프트웨어 재검토 | 연 1회 — 도입한 소프트웨어의 보안 검토 기록을 다시 확인했다(2.8.1, 13-285 · 리뷰 R-239). 완료 때 소프트웨어 수 · 검토 없음 수 · 조건부 수를 남긴다 |
| `SoftwareReviewResult` | `APPROVED` | 승인 | 보안 검토에서 도입을 승인했다(무채색) |
| `SoftwareReviewResult` | `CONDITIONAL` | 조건부 | 조건을 붙여 승인했다. 조건은 검토 문서에 둔다(주황) |
| `SoftwareReviewResult` | `ON_HOLD` | 보류 | 도입을 보류했다(주황) |
| `PeriodicCheckTask` | `TRAINING_REVIEW` | 교육 이수 확인 | 연 1회 — 보안 교육 이수 현황을 확인했다(2.2.4, 13-284 · 리뷰 R-238). 교육 이수 가져오기를 적용하면 올해 줄이 저절로 완료되고, 완료 때 재직자 이수 · 미이수 수를 남긴다 |
| `PeriodicCheckTask` | `KEY_ROLE_REVIEW` | 주요 직무자 재검토 | 연 1회 — 보안 등급 1등급 직무를 맡은 재직 · 휴직자(주요 직무자) 명단을 다시 확인했다(2.2.1, 13-301 · 리뷰 R-255). 완료 때 주요 직무자 수 · 1등급 직무 수를 남긴다. 기능 `key-roles` 가 꺼지면 줄이 없다 |
| `PeriodicCheckTask` | `DR_TEST` | 재해 복구 테스트 | 연 1회 — 핵심 자산(가용성 3 · 폐기 아님)의 복구 계획과 자산별 복구 테스트를 확인했다(2.12.2, 13-302 · 리뷰 R-256). 완료 때 핵심 자산 · 복구 계획 없음 · 테스트 기록 없음 · 테스트 1년 지남 · 목표 밖 수를 남긴다. 기능 `recovery-plan` 이 꺼지면 줄이 없다 |
| `PeriodicCheckTask` | `PUBLIC_SERVER_REVIEW` | 공개 서버 점검 | 분기 — 외부 공개로 판정 · 확인된 자산 목록을 확인했다(2.10.3, 13-319 · 리뷰 R-271). 완료 때 외부 공개 자산 · 관리 포트 열림 수를 남긴다. 기능 `public-servers` 가 꺼지면 줄이 없다 |
| `PeriodicCheckTask` | `SECURITY_SYSTEM_REVIEW` | 보안시스템 정책 검토 | 분기 — 보안시스템 표시 분류의 자산마다 정책 검토 이상 유무를 남겼다(2.10.1, 13-314 · 리뷰 R-266). 자산마다의 결과는 `items`, 한 줄이라도 이상 있음이면 전체 이상 있음. 기능 `security-systems` 가 꺼지면 줄이 없다 |
| `PeriodicCheckTask` | `INSTALL_LOCATION_REVIEW` | 설치 위치 현행화 | 연 1회 — 설치 위치 목록과 위치별 대수를 맞춰 보았다(2.4.3, 13-316 · 리뷰 R-268). 완료 때 위치별 대수 · 위치 미지정 수를 `counts` 에 남긴다. 기능 `location-review` 가 꺼지거나 위치 목록이 비면 줄이 없다 |
| `PeriodicCheckTask` | `PROTECTIVE_EQUIPMENT_REVIEW` | 보호설비 점검 | 분기 — 점검 주기가 돌아온 보호설비마다 이상 유무를 남겼다(2.4.4, 13-317 · 리뷰 R-269). 자산마다의 결과는 `items`, 완료하면 그 설비의 마지막 점검일(`last_inspected`)이 완료일로 바뀐다. 기능 `protective-equipment` 가 꺼지면 줄이 없다 |
| `PeriodicCheckTask` | `SEGREGATION_REVIEW` | 직무 분리 보완 검토 | 반기 — 그 반기의 최고 관리자 전용 동작(폐기 · 권한 변경 · 퇴사 처리 · 파기 · 가져오기 취소)과 자기 요청 처리 건수를 다른 사람이 검토했다(2.2.2, 13-318 · 리뷰 R-270). 건수는 `counts`, 검토자는 `reviewerId`. 기능 `segregation-review` 가 꺼지면 줄이 없다 |
| `PeriodicCheckTask` | `WIRELESS_REVIEW` | 비인가 무선 점검 | 반기 — 허가되지 않은 무선 AP 를 점검했다(2.6.5, 13-320 · 리뷰 R-272). 완료 때 무선 AP · 약한 설정 수와 업무 · 외부인별 수를 `counts` 에 남긴다. 기능 `wireless-check` 가 꺼지거나 무선 AP 분류가 없으면 줄이 없다 |
| `PeriodicCheckTask` | `WORKPLACE_REVIEW` | 업무환경 보안 점검 | 분기 — 공용 사무기기와 사무실 클린데스크를 점검했다(2.4.7, 13-321 · 리뷰 R-273). 완료 때 공용 기기 대수와 공용 PC 의 보안 상태 미수집 · 미준수 수를 `counts` 에 남긴다. 기능 `workplace-check` 가 꺼지면 줄이 없다 |
| `PeriodicCheckTask` | `INTERNET_CONTROL_REVIEW` | 인터넷 접속 통제 확인 | 분기 — 인터넷 접속을 통제해야 하는 PC(대상 기준에 걸린 사람의 PC)마다 통제 적용을 확인했다(2.6.7, 13-322 · 리뷰 R-274). 단말마다의 결과는 `items`, 대상자 · 단말 · 단말 없는 대상자 수는 `counts`. 기능 `internet-control` 이 꺼지거나 대상 기준이 모두 꺼지면 줄이 없다 |
| `PeriodicCheckTask` | `VENDOR_SECURITY_REVIEW` | 외부자 보안 이행 점검 | 연 1회 — 외부 계약의 보안 조항 확인 결과를 모아 외부자의 보안 이행을 점검했다(2.3.3, 13-323 · 리뷰 R-275). 유효 계약 · 결과별 · 확인 1년 지남 수는 `counts`. 기능 `vendor-security` 가 꺼지거나 유효 계약이 없으면 줄이 없다 |
| `PeriodicCheckTask` | `SITE_WORK_REVIEW` | 보호구역 작업 기록 검토 | 분기 — 그 분기의 서버 · 네트워크 작업 기록을 출입 대장과 대조했다(2.4.5, 13-324 · 리뷰 R-276). 작업 수 · 외부 업체 수 · 종류별 수는 `counts`, 결과는 "일치 · 불일치 있음". 기능 `site-work` 가 꺼지거나 서버 · 네트워크 분류가 없으면 줄이 없다 |
| `PeriodicCheckTask` | `INCIDENT_DRILL_REVIEW` | 사고 대응 모의훈련 | 연 1회 — 그 해 훈련 신고(03-flows 8)를 모아 결과와 개선 사항을 남겼다(2.11.4, 13-343 · 리뷰 R-289). 훈련 수 · 판정 수 · 걸린 시간 합 · 표의 줄은 `counts`, 0건이면 이상 있음으로 잠긴다. 기능 `incident-drill` 이 꺼지면 줄이 없다 |
| `PeriodicCheckTask` | `VIOLATION_REVIEW` | 보안 위반 조치 검토 | 반기 — 그 반기에 조치 필요로 모인 보안 위반과 조치를 검토했다(2.2.6, 13-325 · 리뷰 R-277). 종류별 탐지 · 조치 수는 `counts`, 결과는 "이상 없음 · 이상 있음". 기능 `violation-action` 이 꺼지면 줄이 없다 |
| `PeriodicCheckTask` | `SERVER_OS_UPDATE` | 서버 OS 업데이트 | 매월 — 운영 서버 OS 새 버전을 적용했거나 이미 최신인지 확인했다(2.10.8, 13-312 · 리뷰 R-264). 적용 기록(`os_update_record`)이 없는 달은 주황 "적용 기록 없음" |
| `OsUpdateResult` | `OK` | 성공 | 서버 OS 적용 명령이 끝났다 — "이전 판 → 새 판 · 성공"(13-312) |
| `OsUpdateResult` | `FAIL` | 실패 | 적용 명령이 실패했다 — 판은 적용하려던 판 |
| `AccessLocationStatus` | `OK` | 정상 | 접속 지역이 그 사람의 근무지와 맞는다(03-flows 30, 13-257) |
| `AccessLocationStatus` | `UNCONFIRMED` | 미확인 | 근무지와 다른 나라(도시 판정을 켰으면 다른 도시)에서 접속했고 아직 확인하지 않았다(주황) |
| `AccessLocationStatus` | `UNKNOWN` | 알 수 없음 | 판정하지 않았다 — IP 위치를 찾지 못했거나(사설 대역 · IP 위치 DB 없음) 그 사람의 근무지가 비어 있다 |
| `AccessLocationStatus` | `REVIEWED` | 확인함 | 미확인 줄을 확인했다. 결과는 `AccessReviewResult` |
| `AccessReviewResult` | `APPROVED` | 업무 승인됨 | 출장 · 재택 등 업무로 확인했다 |
| `AccessReviewResult` | `ISSUE` | 이상 있음 | 이상을 찾았다. 메모에 내용과 조치를 적는다 |
| `AccessNoticeMethod` | `NOTICE` | 사내 공지 | 접속 위치 기록을 사내 공지로 알렸다(13-257) |
| `AccessNoticeMethod` | `MAIL` | 메일 | 메일로 알렸다 |
| `AccessNoticeMethod` | `SIGNED` | 서명 동의 | 서명으로 동의를 받았다 |
| `AccessNoticeMethod` | `OTHER` | 기타 | 그 밖의 방법으로 알렸다 |
| `CarryOutReason` | `REPAIR` | 수리 맡김 | 수리를 위해 제조사 · 수리 업체에 맡겼다(03-flows 29) |
| `CarryOutReason` | `INSTALL` | 외부 설치 | 회사 밖 장소에 설치했다 |
| `CarryOutReason` | `TRIP` | 출장/행사 | 출장 · 행사에 가져갔다 |
| `CarryOutReason` | `OTHER` | 기타 | 그 밖의 사유 — 메모가 필수다 |
| `RecoveryTime` | `H4` | 4시간 | 핵심 자산 복구 목표 시간(RTO) 4시간 안(03-flows 40, 13-302 · 리뷰 R-256) |
| `RecoveryTime` | `D1` | 1일 | 복구 목표 시간 하루 안 |
| `RecoveryTime` | `D3` | 3일 | 복구 목표 시간 사흘 안 |
| `RecoveryTime` | `W1` | 1주 | 복구 목표 시간 한 주 안 |
| `RecoveryPoint` | `H1` | 1시간 | 데이터 손실 허용(RPO) — 마지막 1시간까지 잃어도 된다 |
| `RecoveryPoint` | `D1` | 1일 | 데이터 손실 허용 하루 |
| `RecoveryPoint` | `W1` | 1주 | 데이터 손실 허용 한 주 |
| `RecoveryPoint` | `NONE` | 해당 없음 | 저장하는 데이터가 없어 손실 허용을 따지지 않는다 — 복구 목표 줄에는 시간만 보인다 |
| `AuditItemStatus` | `PENDING` | 아직 | 이 회차에서 아직 확인하지 않았다 |
| `AuditItemStatus` | `CHECKED` | 확인함 | 눈으로 확인했다 |
| `AuditItemStatus` | `MISSING` | 미확인 · 유예 중 | 마감 때까지 확인하지 못했다. 1개월 유예가 돈다 |
| `AuditItemStatus` | `ESCALATED` | 조사 대상 | 유예가 지나도 확인되지 않아 조사 대상으로 올렸다 |

**로그인 이력의 결과 꼬리표**(2026-11-29, 03-decisions 13-41 · 13-42 — screens "로그인 이력"). 화면은 위 세 값을 까닭으로 나눠 아래 말로 보인다. 내보내기 파일은 위 세 값과 실패 까닭을 그대로 적는다(03-flows 15).

| 결과 · 까닭 | 꼬리표 | 버튼 · 카드 |
|---|---|---|
| `SUCCESS` | 성공 | 성공 |
| `FAIL` — 입력한 아이디가 지금 있는 로그인 계정 | 비밀번호 틀림 | 비밀번호 틀림 |
| `FAIL` — 입력한 아이디가 어느 로그인 계정도 아님 | 없는 아이디 | 비밀번호 틀림(버튼이 따로 없다) |
| `BLOCKED` · `IP_NOT_ALLOWED` | 허용되지 않은 IP | 허용되지 않은 IP |
| `BLOCKED` · `ACCOUNT_LOCKED` | 잠긴 계정 | 잠김(버튼) · 잠긴 계정(카드) |
| `BLOCKED` · `COMPANY_NOT_LISTED` · `COMPANY_ON_LEAVE` · `COMPANY_LEFT` (2026-12-20, 03-flows 32 · 13-282) | 명단 밖 · 휴직 · 퇴사 — 회사 계정 로그인 거절 사유 | 버튼 · 카드 없음 |
| `BLOCKED` · `COMPANY_EMAIL_UNVERIFIED` · `COMPANY_SUPERADMIN` (같은 날, 리뷰 296) | 이메일 미확인 · 최고 관리자 계정 — 공급자가 이메일을 확인했다고 하지 않음 · 같은 이메일이 최고 관리자 계정 | 버튼 · 카드 없음 |
| `BLOCKED` · `COMPANY_LOGIN_REQUIRED` (같은 날) | 회사 계정 전용 — 회사 계정을 켠 설치처에서 일반 사용자의 비밀번호 로그인 | 버튼 · 카드 없음 |
| `FAIL` · `DEVICE_NOT_REGISTERED` (2026-12-23, 13-348 · 리뷰 R-292) | 등록 안 된 기기 — 멀티 디바이스에서 패스키 · 기기 등록 키가 그 계정의 해제되지 않은 기기와 맞지 않음 | 버튼 · 카드 없음 |
| `ENDED` · `SIGNED_IN_ELSEWHERE` (같은 날) | 다른 곳에서 로그인 — 같은 사람이 새로 로그인해 이 세션을 끝냄 | 버튼 · 카드 없음 |
| `ENDED` · `DEVICE_REVOKED` (같은 날) | 기기 해제 — 등록 기기를 해제해 그 기기의 세션을 끝냄 | 버튼 · 카드 없음 |
| `ENDED` · `ACCOUNT_LOCKED` (같은 날) | 잠긴 계정 — 로그인을 막으며 세션을 끝냄 | 버튼 · 카드 없음 |

`EXPIRED` 라는 상태는 없다. 보증과 내용연수는 날짜일 뿐 상태가 아니다.

## 제품 이름 (2026-12-01, 03-decisions 13-132 · 리뷰 R-56)

| 뜻 | 쓸 이름 | 화면의 말 | 쓰지 말 것 |
|---|---|---|---|
| 이 제품 — 저장소 · 화면 · 코드 · 문서 · 시연 주소가 모두 같은 이름 | `k-itam`(패키지 이름 · 코드 안의 식별자) | **K-ITAM**(사이드바 로고 칸 글자는 `K`, 13-142) | asset-ledger, 자산 원장(제품 이름으로), 자산관리 시스템 |

**화면 글자**에는 "자산 원장" 을 쓰지 않는다(제품 이름과 헷갈린다 — 아래 "쓰지 않는 말" 표가 막는다). **문서 · 주석**에서 "원장" 이 자산 기록을 뜻하는 낱말(K-ITAM 사용자 · 원장을 들고 있는 모듈 따위)은 그대로 쓴다(리뷰 93). `tests/arch/product-name.test.ts` 가 코드 · 문서의 `asset-ledger` 를 막고, 화면 글자의 "자산관리 시스템" · "자산 원장" 은 아래 "쓰지 않는 말" 표가 막는다. 남겨 두는 것 — 시드의 기본 계정 이메일 `admin@asset-ledger.local`(설치본마다 이 이메일로 기본 계정을 찾는다 — 바꾸면 계정이 하나 더 생긴다. 바꾸려면 설치 때 `SEED_ADMIN_EMAIL` 로, 13-142), 예전 시연 주소 `asset-ledger-verify.vercel.app`(새 주소로 넘기려고 붙여 둔다), 데이터베이스 · 표 이름, 닫힌 단계 안내서(`docs/implementation/step-*.md`) · 화면 시안(`docs/design/mockup/`) · 리뷰 기록(`docs/review/`).

## 쓰지 않는 말

화면에 나가는 글자에 쓰지 않는 말이다. **말을 물리면 이 표에 한 줄을 더한다.** 본문에 "쓰지 않는다" 고만 적으면 아무것도 지키지 않는다 — `tests/arch/glossary.test.ts` 가 이 표를 읽어 `app/` · `core/` · `modules/` 의 글자에서 이 말을 찾으면 실패한다. 주석과 테스트, 이 문서는 보지 않는다.

| 물러난 말 | 대신 쓰는 말 | 물러난 날 |
|---|---|---|
| 시험 | 테스트 | 2026-12-28 |
| 자산관리 시스템 | K-ITAM | 2026-12-01 |
| 자산 원장 | K-ITAM | 2026-12-01 |
| 열쇠 | 키 | 2026-12-01 |
| 접속 이름 | 로그인 아이디 | 2026-12-01 |
| 계정 식별자 | 로그인 아이디 | 2026-12-03 |
| 어카운트 | 계정 | 2026-12-01 |
| 60일 안 갱신 | 90일 안 갱신 | 2026-12-01 |
| 이번 달 몫 | (이달 분 — 비용 표의 머리, 13-68. 그 표는 아직 화면에 없다) | 2026-12-01 |
| 보유자 | 사용자 | 2026-11-13 |
| 최고관리자 | 최고 관리자 | 2026-11-13 |
| 접속 기록 | 로그인 이력 | 2026-11-13 |
| 초기화 대기 | 초기화 필요 | 2026-11-13 |
| 해지됨 | 해제됨 | 2026-11-13 |
| 변경이력 | 변경 이력 | 2026-11-13 |
| 오류가 발생했습니다 | (무엇이 잘못됐는지 적는다) | 2026-11-04 |
| 원장 | K-ITAM · 등록되지 않은 | 2026-12-26 |
| 새 판 | 새 버전 | 2026-12-26 |
| 이전 판 | 이전 버전 | 2026-12-26 |
| 판 목록 | 버전 목록 | 2026-12-26 |
| 판으로 | 버전으로 | 2026-12-26 |
| 바꾸 | 변경하 | 2026-12-26 |
| 바꿔야 | 변경해야 | 2026-12-26 |
| 바꿔도 | 변경해도 | 2026-12-26 |
| 바꾼 | 변경한 | 2026-12-26 |
| 바꿀 | 변경할 | 2026-12-26 |
| 바꿨 | 변경했 | 2026-12-26 |
| 바뀌 | 변경되 | 2026-12-26 |
| 바뀐 | 변경된 | 2026-12-26 |
| 바뀝 | 변경됩 | 2026-12-26 |
| 고칠 | 수정할 | 2026-12-26 |
| 골랐 | 선택했 | 2026-12-26 |
| 고른 | 선택한 | 2026-12-26 |
| 거른 조건 | 필터 조건 | 2026-12-26 |
| 되돌림 | 복원 | 2026-12-26 |
| 올리 | 업로드하 · 등록하 | 2026-12-26 |
| 올린 | 업로드한 · 등록한 | 2026-12-26 |
| 올릴 | 업로드할 · 등록할 | 2026-12-26 |
| 받기 | 다운로드 · 발급 | 2026-12-26 |
| 가림 | 마스킹 | 2026-12-26 |
| 가립니다 | 마스킹합니다 | 2026-12-26 |
| 가려 | 마스킹 | 2026-12-26 |
| 쪽당 | 페이지당 | 2026-12-26 |
| 쪽 이동 | 페이지 이동 | 2026-12-26 |
| 꼴 | 형식 | 2026-12-26 |
| 말단 | 최하위 | 2026-12-26 |
| 견줍 | 비교합 | 2026-12-26 |
| 견주 | 비교 | 2026-12-26 |
| 끝일 | 종료일 | 2026-12-26 |
| 셉니다 | 계산합니다 | 2026-12-26 |
| 거두었 | 취소했 | 2026-12-26 |
| 시스템 운영자 | 최고 관리자 | 2026-11-23 |
| 배정 | 할당 | 2026-11-23 |
| CIA 등급 | CIA 점수 | 2026-11-23 |
| 기준 정보 | 조직 설정 | 2026-11-23 |
| 직무와 등급 | 직무 및 보안 등급 | 2026-11-23 |
| 쓰지 않는 좌석 | 미사용 시트 | 2026-11-23 |
| 넘침 | 시트 초과 | 2026-11-25 |
| GitHub 등록 | Git 작업 등록 | 2026-12-01 |
| 교체 예정 금액 | 교체 예상가 | 2026-12-07 |
| 셈에서 빠짐 | 계산 제외 | 2026-12-07 |
| 월 환산 | 월간 비용 | 2026-12-08 |
| 월 비용 | 월간 비용 | 2026-12-08 |
| 월 감가상각 | 감가상각 | 2026-12-08 |
| 월 단가 | 단가 | 2026-12-08 |
| 남은 가치 | 잔존가 | 2026-12-08 |
| 내년 늘어날 금액 | 내년 예상 상승분 | 2026-12-08 |
| 좌석 한도 도달 | (쓰는 시트가 보유 시트와 같은 것은 꼬리표 · 필터 버튼으로 알리지 않는다 — 상한을 넘게 될 때만 할당 칸에 붉은 숫자 한 줄, 03-decisions 13-65 · 13-223 · 리뷰 R-48 · R-123) | 2026-11-30 |
| 좌석 | 시트 | 2026-12-06 |
| 그래도 할당 | (넘는 할당은 막는다 — 할당 칸의 붉은 숫자 줄 "{플랜} {사용}/{상한}", 03-decisions 13-223 · 리뷰 R-123) | 2026-12-09 |
| 시트 상한 고치기 | 시트 추가 | 2026-12-09 |
| 고르십시오 | 선택하십시오 | 2026-12-20 |
| 골라야 | 선택해야 | 2026-12-20 |
| 고르기 | 선택 | 2026-12-20 |
| 고치기 | 수정 | 2026-12-20 |
| 되돌리기 | 취소 · 복원 | 2026-12-20 |
| 단가로 셈 | 단가 기준 | 2026-12-20 |
| 계약으로 셈 | 계약 기준 | 2026-12-20 |
| 일회성 몫 | 일회성 비용 | 2026-12-20 |
| 비밀번호 틀림 | 비밀번호 오류 | 2026-12-20 |
| 조건 풀기 | 조건 해제 | 2026-12-20 |
| 오늘 또는 앞 | 미래 날짜 불가 | 2026-12-20 |
| 어긋납니다 | 불일치합니다 | 2026-12-20 |
| 내려받기 | 다운로드 | 2026-12-20 |
| 남은 날 | 잔여일 | 2026-12-20 |
| 개인정보 가림 | 개인정보 마스킹 | 2026-12-20 |
| 파일 올리기 | 파일 업로드 | 2026-12-20 |
| 단추 | 버튼 | 2026-12-20 |
| 끌어 놓 | 드래그하거나 | 2026-12-20 |
| 다중 기기 | 멀티 디바이스 | 2026-12-23 |
| 여러 기기 | 멀티 디바이스 | 2026-12-23 |
| 생체 인증 키 | 패스키 | 2026-12-23 |
| 신뢰 기기 | 등록 기기 | 2026-12-23 |
| 인증 번호 | 기기 등록 코드 | 2026-12-23 |
| 현재 장치 | 이 기기 | 2026-12-23 |

> 단계 U 에서 물린 말(2026-11-23, 03-decisions U-3 · U-8 · U-16 · U-18)은 모두 위 표에 있다. 여섯 줄은 U-1 에서 화면 글자를 바꾼 커밋이, 마지막 "쓰지 않는 좌석" 줄은 그 말을 처음 화면에 쓴 U-7(대시보드 비용)이 옮겼다(05-questions U1-1).

표를 읽는 법.

- **빈칸.** 표의 말에 든 빈칸은 있든 없든 같은 말로 본다 — "접속 기록" 은 "접속기록" 도 잡는다. 빈칸 없이 적은 말은 그 글자 그대로만 찾는다 — "변경이력" 이 "변경 이력" 을 잡으면 안 된다.
- **대신 쓰는 말이 둘이면** ` · ` 로 가른다. 숫자에 맞는 쪽을 쓴다.
- **대신 쓸 말이 하나로 정해지지 않으면** 어떻게 쓸지를 괄호에 적는다.
- **새로 정한 이름이 물러난 말을 품으면** 그 앞말이 붙은 꼴만 가드가 비켜 간다(`glossary.test.ts` 의 `NAMED`). 지금 이 예외를 쓰는 말은 "원격 접속 기록"(VPN · 보안 접속 서비스가 내보낸 기록 — 접속 위치의 원본, 03-decisions 13-281 · 리뷰 R-235)과 "개인정보 접속기록"(법령 용어 그대로 — 임직원 열람 · 가림 끈 내보내기 기록, 03-decisions 13-289 · 리뷰 R-243) 둘이다. 앞말 없는 "접속 기록" 은 여전히 로그인 이력을 부르던 말이라 쓰지 않는다. 예전에는 "전체 월 비용"(재무 개요의 옛 이름, 13-185) 때문에 두었으나 13-211 · 13-215(2026-12-08)로 이름이 "월간 비용" 이 되었다. `NAMED` 의 그 줄은 리뷰 R-117 이 지웠다.
- **"해지됨"** 은 계정 상태를 부르던 말이다. 계약의 "해지" · "해지일" · "해지 처리" 는 지금 쓰는 말이고 가드는 "해지됨" 꼴만 찾는다.
- 물러난 날이 2026-11-04 인 둘은 이 문서의 첫 판부터 쓰지 않기로 한 말이다.

### 표에 넣지 않은 말

물러났지만 **글자만으로는 물러난 쓰임과 지금의 쓰임을 가르지 못하는 말**이다. 표에 넣으면 맞게 쓴 글자가 실패한다. 넣지 않고 까닭을 적는다.

| 말 | 물러난 쓰임 | 넣지 않은 까닭 | 대신 지키는 것 |
|---|---|---|---|
| 첨부 | 표 `Attachment` 를 부르는 말 — "첨부자료" 로 바꿨다 | "첨부자료" 안에 들어 있다. "첨부한다" 처럼 동작을 가리킬 때는 지금도 쓴다 | 없음 — 사람이 본다 |
| 추가 | 변경 이력의 동작 — "생성" 으로 바꿨다("수정" 은 2026-12-01 13-70 으로 작업명이 되었다) | 단추의 말로는 지금도 쓴다 | "상태값" 표의 `ChangeAction` 이 그 자리의 말을 지킨다 |
| 구매일 | 자산을 들인 날 — "취득일" 로 바꿨다(2026-11-25 ⑩) | 예전 CSV 머리로 알아봐야 해서 가져오기의 빼는 칸 · 예약 라벨 목록에 글자가 남는다 | `tests/arch/import-columns.test.ts` 가 빼는 칸 · 예약 라벨을 문서 표와 맞춘다. 화면 라벨은 사람이 본다 |
| 보증 만료 · 보증 만료일 · 내용연수 만료일 | 자산 날짜의 이름 — "무상 수리(보증) 만료" · "내용연수 만료" 로 바꿨다(2026-12-01, 13-97 · 리뷰 R-52) | 예전 CSV 머리로 알아봐야 해서 가져오기의 머리 표 · 예약 라벨 목록에 글자가 남는다 | `tests/arch/glossary.test.ts` "끝나는 날 이름" — 화면 글자에 맨 "보증 만료" 가 없고, "보증 만료일" · "내용연수 만료일" 은 가져오기 머리 표(`integrity/rules.ts`) · 예약 라벨(`classification/rules.ts`)에만 있다 |
| 지원 종료 | 자산 날짜 · 필터 · 탭의 이름 — "보안 지원 종료" 로 바꿨다(13-97 · R-52) | "보안 지원 종료" · "기기 지원 종료" 안에 들어 있다 | 같은 가드 — 화면 글자의 "지원 종료" 앞에는 늘 "보안 " 이나 "기기 " 가 붙는다 |
| 등급 | 라이선스의 종류 — "플랜" 이다 | 자산 · 직무에는 "보안 등급"(1 · 2 · 3등급)을 쓴다. C · I · A 는 "점수" 다(2026-11-24, U-1) | 없음 — 사람이 본다 |
| 만듦 · 고침 · 편집 | 변경 이력 · 자산 이력의 작업명 — "생성 · 수정" 으로 바꿨다(2026-12-01, 13-70 · 13-100) | 작업명 밖에서는 지금도 쓴다 — 단추 "기준 편집", 항목 이름 "편집 건수", 기록의 대상 이름 "계정 만듦 — 권한 부여" | `tests/arch/change-words.test.ts` 가 작업명을 열 가지(`CHANGE_WORKS`)로 묶고 이벤트마다 그 가운데 하나인지 본다 |
| 종류 | 속성 값의 형식 — "타입" 으로 바꿨다(2026-12-01, 13-61) | 소프트웨어 종류 · 알림 종류 · 대상 종류처럼 갈래를 뜻할 때는 지금도 쓴다 | `tests/arch/change-words.test.ts` 가 속성 정의의 `type` 항목 이름(타입)과 "문자열 칸의 값" 을 본다 |
| 문자 · 목록 | 타입의 값 — "텍스트" · "선택 목록" 으로 바꿨다(2026-12-01, 13-61) | "선택 목록" 안에 "목록" 이 들어 있고, "문자" 는 "문자열" 처럼 다른 뜻으로도 쓴다 | `tests/arch/change-words.test.ts` 가 타입의 다섯 값을 속성 정의 화면 · 변경 이력과 맞댄다("문자열 칸의 값") |
| 조직 | 조직의 나무를 고치는 화면(`/settings/org`)의 사이드바 · 탭 이름 — "조직도" 로 바꿨다(2026-12-01, 13-73 · 리뷰 R-50) | 묶음 메뉴의 이름, 표 `org` 의 화면의 말, 임직원의 조직 칸으로 지금도 쓴다 | `e2e/menu-groups.spec.ts` 가 조직 묶음의 탭 이름(임직원 · 조직도 · 직무 및 보안 등급)을 본다 |
| 조직 설정 · 기록 | 사이드바 묶음의 머리 — 없앴다(2026-12-01, 13-73 · 리뷰 R-50). 머리는 "자산 관리" 하나다 | "기록" 은 묶음 메뉴 이름으로, "조직 설정" 은 권한 그룹 화면의 항목 묶음 이름(`core/locales/ko.ts` 권한 표)으로 지금도 쓴다 | `tests/arch/layer.test.ts` 가 사이드바 머리를 04-ui 번호대 표와 맞댄다 |
| 칩 · 꼬리표 | 서로 바꿔 부르던 말 — 누를 수 있으면 칩, 없으면 꼬리표(2026-12-01, 리뷰 R-44) | 둘 다 지금 쓰는 말이고, 무엇을 가리키는지는 글자로 가를 수 없다 | 없음 — 사람이 본다 |
| 늘 | 부사 "항상" 의 뜻 — "항상" 으로 바꿨다(2026-12-20, 13-279 · 리뷰 R-232) | "늘어나다" · "늘리기" 처럼 다른 낱말 안에 글자가 들어 있다 | 없음 — 사람이 본다 |
| OTP | 기기 등록 코드를 부르는 말(2026-12-23, 13-348 · 리뷰 R-292) — "기기 등록 코드" 로 쓴다 | 영문 약어라 위 표의 검사(한글 낱말)가 읽지 않는다 | 없음 — 사람이 본다 |

가드는 이 표도 읽는다. 이 문서의 본문이 `"…" 는 쓰지 않는다` 고 적은 말이 두 표 어디에도 없으면 실패한다. 위 "화면 표기 단어집" 의 "쓰지 않는 말" 칸의 말(괄호는 쓰는 조건이라 뺀다, 괄호만 적은 칸은 말이 아니다)도 두 표 어디엔가 있어야 한다(2026-12-01, 리뷰 R-44).

## 바꾼 이름

이력에는 옛 이름이 남아 있다. 읽을 때 여기서 찾는다.

| 옛 이름 | 지금 이름 | 왜 | 언제 |
|---|---|---|---|
| `AccountStatus.CLOSED` | `RELEASED` | 단추 "해제"·동작 `releaseAccount` 와 다른 말이었다 | 2026-11-13 |
| `OpStatus.WIPE_PENDING` · "초기화 대기" | `WIPE_REQUIRED` · "초기화 필요" | 기다리는 것이 아니라 해야 하는 것이다 | 2026-11-13 |
| `PersonStatus.LEAVE` | `ON_LEAVE` | `LEFT`(퇴사)와 한 글자 차이였다 | 2026-11-13 |
| 이벤트 `PERSON_LEAVE` | `PERSON_LEFT` | 퇴사 처리를 남기는 이벤트인데 휴직으로 읽혔다 | 2026-11-13 |
| `asset.auditFlag` · `audit_flag` | `auditUnchecked` · `audit_unchecked` | flag 가 무엇의 표시인지 말하지 않았다 | 2026-11-13 |
| `software_account.ownerId` · `owner_id` | `sharedAccountResponsibleId` · `shared_account_responsible_id` | owner 는 소유자로 읽혔다. 공용계정의 책임자다 | 2026-11-13 |
| 이벤트 `SHARED_OWNER_CHANGE` · 사유 `OWNER_LEFT` | `SHARED_RESPONSIBLE_CHANGE` · `RESPONSIBLE_LEFT` | 위와 같다 | 2026-11-13 |
| `policy.isAdmin` · `isSuper` | `isAdminOrSuperadmin` · `isSuperadmin` | 계정의 `isAdmin` 칸과 이름이 같고 뜻이 달랐다 | 2026-11-13 |
| 작업 `wipe-pending-remind` · 알림 종류 `WIPE_PENDING` | `wipe-required-remind` · `WIPE_REQUIRED` | 운영 상태의 이름을 따른다 | 2026-11-13 |
| 화면의 "보유자" | "사용자" | 한 가지 말로 부른다 | 2026-11-13 |
| 화면의 "최고관리자" | "시스템 운영자" | 역할표의 말 하나로 부른다 | 2026-11-13 |
| 화면의 "시스템 운영자" | "최고 관리자" | 운영자가 화면 이름으로 정했다(03-decisions U-8) | 2026-11-23 |
| 화면의 "배정" | "할당" | 자산과 계정에 같은 말을 쓴다(U-18). 이벤트 이름 `ASSIGN` 은 그대로다 | 2026-11-23 |
| 화면의 "CIA 등급" | "CIA 점수" | 점수와 등급을 가른다(U-16) | 2026-11-23 |
| 화면의 "접속 기록" · "첨부" | "로그인 이력" · "첨부자료" | 표의 한국어 이름과 같게 | 2026-11-13 |
| 변경 이력의 동작 "추가 · 수정" | "생성 · 편집" | 02-terms 확정(2026-11-06)이 화면에 반영되지 않았었다 | 2026-11-13 |
| 주소 `/settings/access-log` · `listAccessLogs` · `canSeeAccessLog` · `AccessLogRowDto` | `/settings/login-log` · `listLoginLogs` · `canSeeLoginLog` · `LoginLogRowDto` | 화면의 말은 "로그인 이력", 표는 `login_log` 인데 주소와 코드만 access 였다 | 2026-11-14 |

자산 이력(`asset_event` 의 before·after)을 읽는 `modules/lifecycle/reads.ts` 의 `shapeOf` 가 `WIPE_PENDING` 과 `auditFlag` 를 지금 이름으로 받아 준다. 변경 이력의 이벤트 이름은 그때 적힌 글자 그대로 보인다.

## 함수 이름

| 하는 일 | 접두 | 예 |
|---|---|---|
| 하나 조회 | `get` | `getAsset` |
| 여러 건 조회 | `list` | `listAssets` |
| 존재 확인 | `has` / `exists` | `hasAccount` |
| 가능 여부 | `can` | `canAssign` |
| 상태 변경 | 동사 | `assign`, `acceptReturn`, `completeWipe` |
| 변환 | `to` | `toDto`, `toDomain` |

`handle`, `process`, `manage`, `doSomething` 같은 이름을 쓰지 않는다. 무엇을 하는지 드러나지 않는다. service 함수의 접두어 표는 rulebook 03 에 있다.

## 한국어 문구

- 화면 문구는 명사형이나 서술형 중 하나로 통일한다. 목록 제목은 명사형.
- "~하실 수 있습니다" 대신 "~합니다" 또는 명사형.
- 오류 문구에 "오류가 발생했습니다" 를 쓰지 않는다. 무엇이 잘못됐는지 적는다.
- 필터를 여러 개 고를 때 묶는 말은 화면에서도 **AND · OR** 그대로 쓴다(2026-11-27, 03-decisions 13-7). "그리고 · 또는" · "모두 · 하나라도" 로 옮기지 않는다. 처음 보이는 곳에만 설명을 붙인다 — AND(모두 맞음) · OR(하나라도 맞음).
- 화면에 보이는 글자는 "거르기" 대신 **"필터"** 를 쓴다 — "필터 해제" · "결과 필터" · "플랜 필터"(2026-12-03, 03-decisions 13-164). 설계 문서 산문의 "거르기" 는 그대로다.
- 목록 위에 건수와 함께 놓여 누르면 목록을 거르는 버튼은 문서에서 **필터 버튼** 이라 부른다(2026-11-27, 03-decisions ⑬ — 예전 "상태 버튼"). 조각 이름은 `StatusFilter` 그대로다.
- **문서와 주석에 뜻이 바로 떠오르지 않는 말을 새로 만들어 쓰지 않는다.** 짧게 줄일 말이 없으면 줄이지 말고 풀어서 쓴다(2026-11-10). 예: 배포의 "청록 교대" → "두 벌 번갈아 띄우기", "받는 벌" → "요청을 받는 벌". 앱의 두 벌 이름 `app-blue`·`app-green` 은 구분 표지일 뿐 색과 관계없다.
