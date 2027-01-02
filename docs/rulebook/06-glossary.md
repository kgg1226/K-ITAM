# 06 용어

> v4.18 · 2027-01-02 · `HwSupport` 의 화면 이름 변경(13-447 · 리뷰 R-417) · v4.17 · 2026-12-31 · 용어 통일(리뷰 R-381) · v4.16 · 2026-12-30 · 알림 권한 함수 이름을 코드와 일치시킴 · 화면 표기 · 작업명 · 상태값은 별도 문서에 있다(03-decisions 13-382).

같은 것을 다른 이름으로 호출하면 코드가 흩어진다. 아래 표의 이름만 쓴다.

## 문서 구성

| 문서 | 절 |
|---|---|
| 이 문서 | 이름은 뜻을 담는다 · 자산 · 사람과 조직 · 소프트웨어와 계약 · 알림 · 퇴사와 파기 · 분류 이동 · 의견 · 표의 한국어 이름 · 제품 이름 · 함수 이름 · 한국어 문구 |
| `06-glossary-screens.md` | 같은 뜻은 한 단어 · 화면 표기 단어집 |
| `06-glossary-retired.md` | 쓰지 않는 말 · 바꾼 이름 |
| `06-glossary-changes.md` | 변경 이력의 작업명 |
| `06-glossary-status.md` | 상태값 |

## 이름은 뜻을 담는다

**모든 이름은 그것이 가리키는 상태·속성의 뜻을 담아야 한다**(운영자, 2026-11-13).

- 코드의 이름, 화면의 말, 동작의 이름이 **같은 뜻**을 가리킨다. 버튼이 "해제" 이고 동작이 `releaseAccount` 인데 상태만 `CLOSED` 인 것은 불일치한 것이다.
- **뜻이 바로 떠오르지 않는 말을 만들지 않는다.** `auditFlag` 의 flag 는 무엇의 표시인지 말하지 않는다. `isAdminOrAbove` 의 above 는 무엇의 위인지 말하지 않는다. 역할 이름을 그대로 기재한다.
- **비슷한 글자로 다른 뜻을 가리키지 않는다.** `LEAVE`(휴직)와 `LEFT`(퇴사)가 그랬다.
- **같은 이름으로 다른 뜻을 가리키지 않는다.** 정책 함수 `isAdmin`(자산 담당자 이상인가)과 계정의 `isAdmin` 칸(그 소프트웨어의 관리자 계정인가)이 그랬다.
- 새 상태값을 더하면 `06-glossary-status.md` "상태값" 표에 **값·화면의 말·뜻**을 먼저 기재한다. `tests/arch/glossary.test.ts` 가 이 표와 스키마의 enum, 화면 라벨을 맞댄다.
- **이름을 변경해도 이력은 수정하지 않는다.** 자산 이력과 변경 이력에 남은 옛 이름은 그대로 두고 읽는 쪽이 받는다. 그래서 이름은 실제 데이터가 쌓이기 전에 바로잡는다 — `06-glossary-screens.md` "바꾼 이름" 에 옛 이름을 남긴다.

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
| 속성 정의 | `attrDef` | **속성** | fieldDef, schema, 속성 정의(화면 표기 — 분류 화면에 통합하면서 폐지) |
| C · I · A 각각의 1~3 값 | `cia` (`ciaC` · `ciaI` · `ciaA`) | **CIA 점수** | grade, level, rating · "CIA 등급"(2026-11-23 에 물림 — 점수에서 정하는 "보안 등급" 과 섞인다) |
| 점수에서 정하는 자산의 중요도 | `securityGrade(c, i, a)` (`core/domain`, 저장하지 않고 계산) | 보안 등급 (1등급 · 2등급 · 3등급) | 중요도 등급, CIA 합계 |
| 그 자산을 맡은 사람 | `managerId` | 관리 책임자 | owner, 담당자 |
| 분류별 속성 묶음 | `attrs` | **상세 정보** | 사양, 속성(분류 화면의 속성 카드와 혼동된다) |
| 자산·계정을 사람에게 붙이는 일 | `ASSIGN` | **할당** | 배정(2026-11-23 에 물림) · 부여 · 지정(2026-12-31 — 권한은 부여, 관리 책임자는 지정) |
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

**"자산 담당자" 는 이제 역할이 아니라 권한 그룹의 이름이다.** 최고 관리자가 이름을 변경할 수 있으므로 코드에 이 말을 기재해 판정하지 않는다.

`core/domain/auth/policy.ts` 가 묻는 것은 이제 "이 항목에 이 단계가 있나" 다.

| 묻는 것 | 이름 | 쓰지 말 것 |
|---|---|---|
| 역할이 `SUPERADMIN` 인가 | `isSuperadmin` | `isSuper` |
| 항목의 단계 | `level(ctx, area)` (policy.ts 안에서만) | `hasPermission`, `isAdminOrSuperadmin`(2026-11-23 에 없앴다) |
| 이 객체의 관리 책임자인가 | `manages(ctx, obj)` (policy.ts 안에서만) | `isOwner` |

service·api·화면은 이 둘을 직접 호출하지 않고 `can*` 정책 함수를 호출한다(rulebook 03).

## 소프트웨어와 계약

| 뜻 | 쓸 이름 | 화면의 말 | 쓰지 말 것 |
|---|---|---|---|
| 소프트웨어 | `software` | 소프트웨어 | app, saas, service, product |
| 라이선스 플랜 | `licensePlan` / `license_plan` | 플랜 | `licenseTier`, `등급`, `tier` |
| 좌석 | `seat` | 시트(2026-12-06, 13-194) | license (좌석 의미로), slot |
| 계정 | `account` | 계정 | credential, login |
| 그 계정을 쓰는 임직원 | `personId` | 사용자 | 한국어 "보유자" |
| 공용 계정 | `sharedAccount` | 공용 계정 | commonAccount, groupAccount |
| 공용 계정 책임자 | `sharedAccountResponsibleId` / `shared_account_responsible_id` | 관리 책임자 | `ownerId`(소유자로 읽힌다) |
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
| 구매가 − 감가액(누계) (13-187) | `residualValue` | 잔존가 | 남은 가치, 장부가, `bookValue` |
| 폐기 · 분실 확정 때 남아 있던 잔존가 (13-187) | `disposalLoss` | 처분 손실 | 폐기 비용, 손상차손 |
| 기간 안에 내용연수가 끝나는 자산의 구매가 합 (13-188) | `replacementEstimate` | 교체 예상가 | 교체 예정 금액, 교체 비용 |
| 내년 예상 인상률 · 관리자가 적은 값 (13-189) | `expectedRaisePct` (`software` 의 칸) | 예상 인상률 · 관리자 값 | 인상 예정률 |
| 소비자물가 상승률 (13-189) | `cpiRate` / `cpi_rate` | 소비자물가 | 물가지수, 인플레이션 |
| 월간 비용을 나누는 달 수 (2026-11-27, 03-decisions 13-1) | `months` (`contract` 의 칸) | 계약 개월 수 | 기간 달 수(날짜로 센 값과 섞인다), term |

`payment` 와 `costAccrual` 은 다른 숫자다. 실제로 낸 돈은 "결제", 달마다 나눈 관리용 숫자는 "월간 비용" 이다(2026-12-08, 13-211 · 13-215 — 예전 이름 "월 환산" 을 변경함). 월간 비용 그래프는 "월 결제" 와 "연 결제 월분" 두 색으로 나눠 보인다(03-flows 13).

**라이선스의 종류는 "플랜"(`license_plan`)이다.** "등급" 이라 하지 않는다 — 이 시스템에는 이미 보안 등급이 있어 섞인다. Sketchline Professional·보기 전용, Docuworks Standard·Premium 이 플랜이다. 자산·직무의 `cia` 는 "CIA 점수" 이고(2026-11-23), "등급" 은 그 점수에서 정하는 "보안 등급" 하나뿐이다. 보안 등급은 **세 점수의 합**으로 정한다 — 7~9점 1등급 · 5~6점 2등급 · 3~4점 3등급(2026-11-24, 03-decisions 7-2). 화면에는 등급만 보이고 합계 점수는 보이지 않는다.

| 뜻 | 쓸 이름 | 화면의 말 | 쓰지 말 것 |
|---|---|---|---|
| 직무에 붙는 기본 구성 | `job_default_plan` | 기본 라이선스 | 기본 세트, 템플릿 |
| 모든 재직자가 쓰는 소프트웨어 | `companyWide` | 전사 공통 | 공용(공용 계정과 섞인다) |
| 시트가 없거나 사람에게 나눌 수 없는 비용 | — (계산값) | 공통 계약 | 기타 비용 |
| 비어 있는 시트의 비용 | — (계산값) | 미사용 시트(13-194) | 쓰지 않는 좌석, 유휴 |
| 쓰는 시트가 보유 시트보다 많음 (34 / 33) | — (계산값) | 시트 초과 · "1시트 초과"(13-194) | 좌석 넘침 (2026-11-25 운영자 — U-12 에서 화면 · 코드를 고친다) |
| 임직원이 보내는 라이선스 요청 | `account_request` | 할당 · 해제 요청 | 신청, 티켓 |
| 비용으로 집계하는 시트 수 — 상한이 있으면 `max(상한, 사용)`, 없으면 사용(2026-12-01, 03-decisions 13-74 · 리뷰 R-38) | `countedSeats` (`core/domain/plan-cost.ts`) | 셀 시트 | 과금 좌석, billable |
| 플랜 단가로 센 한 달 비용 = 단가 × 셀 시트 | `planMonthlyCost` (`core/domain/plan-cost.ts`) | 시트당 단가(비용 파일 · 이달 분 표의 줄 · 플랜 요약 표의 월간 비용 칸) | 단가 비용, 좌석 비용 |
| 플랜을 따로 두지 않는 소프트웨어의 플랜(이름 없음) | `isDefault` (`license_plan` 의 칸) | — (이름을 숨김, 소프트웨어 등록 칸에 상한 · 단가) | 무명 플랜, 가상 플랜 |
| 단가 플랜의 월별 시트 · 단가 기록 | `planSeatMonth` / `plan_seat_month` | 플랜 월별 시트 | 좌석 스냅숏, seat history |
| 단가 플랜을 덮어 비용에 넣지 않는 계약 줄의 비고 | — | 단가 기준 | 제외, 무시 |

**범주어 "소프트웨어" 는 설치형만이 아니다.** SaaS·내부 시스템·패키지 셋을 담는 상위 개념이다(02-data-model). 좁은 쪽이 `PACKAGE` 다. 라벨 묶음의 코드 이름은 `softwareType`, 지원 종료 판정은 `eolVerdict` 로 한 곳에만 둔다.

### "관리자" 라벨

계정의 `isAdmin` 칸은 화면에서 **"관리자"** 다. 시스템의 역할은 화면에 표시하지 않으므로 겹칠 자리가 없다.

**소프트웨어 이름이 같은 화면에 없으면 `{software.name} 관리자` 로 기재한다.**

| 어디 | 어떻게 | 왜 |
|---|---|---|
| 소프트웨어 상세 · 소프트웨어 계정 목록 | `관리자` | 제목이나 바로 옆 열에 소프트웨어 이름이 있다 |
| 알림 본문 · 내보내기 파일 | `{software.name} 관리자` | 보낸 글과 파일에는 나중에 맥락이 없다 |

보간하는 값은 `software.name` 이다. `license_plan.name` 이 아니다 — 플랜이 없는 계정(관리 전용·내부 시스템)에는 보간할 값이 없다.

## 알림 (2026-11-19, 03-flows 17)

| 뜻 | 쓸 이름 | 화면의 말 | 쓰지 말 것 |
|---|---|---|---|
| 앱이 만든 알림 한 건 | `notification` (`notification_log`) | 알림 | message, alert(운영 경보와 섞인다) |
| 알림의 종류 | `kind` (`NotifyKind`) | 종류 | type, category |
| 한 계정에 들어온 알림의 자리 | `inbox` (`notification_inbox`) | 알림함 | mailbox, feed |
| 최고 관리자가 정한, 그 종류를 받는 계정 | `receiver` (`notification_receiver`) | 수신 계정 | subscriber, assignee(계정 "할당" 과 섞인다) |
| 그 종류를 받을 권한이 있는가 | `canReceive` | 받을 권한이 있는 사람 | — |
| 읽은 시각 | `readAt` | 읽음 · 안 읽음 | seen, checked |
| 메신저로도 보낼 종류 | `notifyChannels.slack`(열쇠 이름은 지난 기록과 맞추려 그대로 둔다, 리뷰 R-234) | 메신저 발송 | critical(무엇이 중요한지는 이 목록이 정한다) |
| 알림을 보낼 메신저 | `messenger` (`Messenger`) | 메신저 | chat, channel(알림 경로 `NotifyChannel` 과 섞인다) |
| 메신저가 받는 주소 | `messengerWebhookUrl` | 웹훅 주소 | hook, endpoint |
| 앱 알림을 보낼 Slack 채널 | `slackChannel` (`slack_connection`) | 발송 채널 | room, 채널 코드 |
| Slack 앱의 봇 토큰 | `slackToken` | Slack 토큰 | API 키, 봇 키 |

수신 계정을 지정하는 일의 화면의 말은 "수신 계정 변경" 이다. 소프트웨어 계정의 할당(`ACCOUNT_ASSIGN`)과 섞이지 않도록 다른 말을 쓴다. 이 말은 물러난 말이 아니라 쓰는 자리가 다른 말이다 — 소프트웨어 계정 화면에서는 그대로 "할당" 이다.

## 퇴사와 파기 (2026-11-19, 03-flows 18)

| 뜻 | 쓸 이름 | 화면의 말 | 쓰지 말 것 |
|---|---|---|---|
| 퇴사로 로그인을 차단한 계정 | `loginLock` (`login_lock`) | 로그인 차단 | ban, suspend(계정 상태 "비활성" 과 섞인다), disable |
| 보유기간이 지난 사람의 이름 · 이메일을 되돌릴 수 없게 가림 | `dispose` (`person_disposal`) | 파기 | delete, purge(정리 작업의 말이다), anonymize |
| 계정의 이름 · 이메일을 가림 | `maskLogin` (`LOGIN_MASK`) | 마스킹 | — |
| 서버 명령으로 낸 임시 비밀번호 | `resetPasswordFromShell` (`PASSWORD_RESET`) | 임시 비밀번호 | — |
| 파기 전의 퇴사를 재직으로 되돌림(R-23) | `revertPersonLeft` (`PERSON_STATUS`) | 퇴사 취소 | rehire(파기한 뒤 새 사람으로 등록하는 것과 섞인다), restore(복구 명령의 말이다), reactivate |
| 퇴사를 되돌려 로그인 차단을 해제 | `unlockLoginOfPerson` (`LOGIN_UNLOCK`) | 로그인 차단 해제 | unban |

"파기" 와 "정리" 를 섞지 않는다. 정리(`*_PURGE`)는 보관 기간이 지난 **기록 표의 줄을 삭제하는** 예약 작업이고, 파기는 **사람 행을 가리는** 최고 관리자의 동작이다.

## 분류 이동 (2026-11-19, 03-flows 20)

| 뜻 | 쓸 이름 | 화면의 말 | 쓰지 말 것 |
|---|---|---|---|
| 분류를 다른 상위 아래로 옮김 | `moveClass` (`CLASS_MOVE`) | 이동 | reparent, relocate, change parent(이름 · 코드 수정인 `update` 와 섞인다) |
| 이동 전에 보이는 영향 | `getClassMoveImpact` (`ClassMoveImpactDto`) | 변경되는 내용 | preview(화면마다 뜻이 다르다) |
| 새 자리에서 없어지는 상속 속성 | `removed` | 제외되는 속성 | deleted(값은 지우지 않는다) |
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

화면의 메뉴·제목과 문서가 표를 호출할 때 쓰는 말이다.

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
| `HwSupport` | 모델별 설치 가능한 최신 OS |
| `NotificationLog` | 알림 이력 |
| `NotificationReceiver` | 알림 수신 계정 |
| `NotificationInbox` | 알림함 |
| `LoginLock` | 로그인 차단 |
| `PermissionChange` | 권한 변경 이력 |
| `PersonDisposal` | 임직원 개인정보 파기 이력 |
| `PlanSeatMonth` | 플랜 월별 시트 |
| `EndpointStatus` | PC 보안 상태 |
| `EndpointCollectRun` | PC 보안 상태 수집 실행 |
| `CloudResource` | 클라우드 자원 목록 |
| `CloudMissing` | 목록에 없음 표시 |
| `CloudSyncRun` | 클라우드 목록 대조 실행 |
| `CloudMap` | 클라우드 네트워크 구성도 |
| `UnlistedApp` | 등록되지 않은 앱 |
| `UnlistedAppRun` | 등록되지 않은 앱 수집 실행 |

`SoftwareAccount` · `SharedAccountAccess` · `EolReview` · `IpSetting` 은 지금 이름 그대로 둔다(2026-11-12, 03-decisions 3-1). "변경 이력" 은 띄어 쓴다 — 02-terms 는 붙여 기재했으나 화면이 띄어 쓰고 있어 그쪽에 맞췄다(2026-11-13).

## 제품 이름 (2026-12-01, 03-decisions 13-132 · 리뷰 R-56)

| 뜻 | 쓸 이름 | 화면의 말 | 쓰지 말 것 |
|---|---|---|---|
| 이 제품 — 저장소 · 화면 · 코드 · 문서 · 시연 주소가 모두 같은 이름 | `k-itam`(패키지 이름 · 코드 안의 식별자) | **K-ITAM**(사이드바 로고 칸 글자는 `K`, 13-142) | asset-ledger, 자산 원장(제품 이름으로), 자산관리 시스템 |

**화면 글자**에는 "자산 원장" 을 쓰지 않는다(제품 이름과 헷갈린다 — `06-glossary-screens.md` "쓰지 않는 말" 표가 막는다). **문서 · 주석**에서 "원장" 이 자산 기록을 뜻하는 낱말(K-ITAM 사용자 · 원장을 들고 있는 모듈 따위)은 그대로 쓴다(리뷰 93). `tests/arch/product-name.test.ts` 가 코드 · 문서의 `asset-ledger` 를 막고, 화면 글자의 "자산관리 시스템" · "자산 원장" 은 `06-glossary-screens.md` "쓰지 않는 말" 표가 막는다. 남겨 두는 것 — 시드의 기본 계정 이메일 `admin@asset-ledger.local`(설치본마다 이 이메일로 기본 계정을 찾는다 — 바꾸면 계정이 하나 더 생긴다. 바꾸려면 설치 때 `SEED_ADMIN_EMAIL` 로, 13-142), 예전 시연 주소 `asset-ledger-verify.vercel.app`(새 주소로 넘기려고 붙여 둔다), 데이터베이스 · 표 이름, 닫힌 단계 안내서(`docs/implementation/step-*.md`) · 화면 시안(`docs/design/mockup/`) · 리뷰 기록(`docs/review/`).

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
- 필터를 여러 개 선택할 때 묶는 말은 화면에서도 **AND · OR** 그대로 쓴다(2026-11-27, 03-decisions 13-7). "그리고 · 또는" · "모두 · 하나라도" 로 옮기지 않는다. 처음 보이는 곳에만 설명을 붙인다 — AND(모두 맞음) · OR(하나라도 맞음).
- 화면에 보이는 글자는 "거르기" 대신 **"필터"** 를 쓴다 — "필터 해제" · "결과 필터" · "플랜 필터"(2026-12-03, 03-decisions 13-164). 설계 문서 산문의 "거르기" 는 그대로다.
- 목록 위에 건수와 함께 놓여 클릭하면 목록을 필터링하는 버튼은 문서에서 **필터 버튼** 이라 한다(2026-11-27, 03-decisions ⑬ — 예전 "상태 버튼"). 조각 이름은 `StatusFilter` 그대로다.
- **문서와 주석에 뜻이 바로 떠오르지 않는 말을 새로 만들어 쓰지 않는다.** 짧게 줄일 말이 없으면 줄이지 말고 풀어서 쓴다(2026-11-10). 예: 배포의 "청록 교대" → "두 벌 번갈아 띄우기", "받는 벌" → "요청을 받는 벌". 앱의 두 벌 이름 `app-blue`·`app-green` 은 구분 표지일 뿐 색과 관계없다.
