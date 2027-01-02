# 06 용어 — 변경 이력의 작업명

> v1.4 · 2027-01-02 · 정보 공개 범위의 세 번째 칸(13-460). v1.3 · 2027-01-02 · `hw_support` · `maxOs` 를 "설치 가능한 최신 OS" 로 변경(13-447 · 리뷰 R-417). v1.2 · 2027-01-01 · 이름이 없던 칸 · 권한 변경 기록의 항목(13-413 · 리뷰 R-367). v1.1 · 2026-12-31 · 분실 외 사고 이력의 표시(13-412 · 리뷰 R-366). v1.0 · 2026-12-29 · `06-glossary.md` 에서 분리했다(03-decisions 13-382). 다른 절의 위치는 그 문서의 "문서 구성" 표에 있다.

## 변경 이력의 작업명 (2026-11-28, step-U U-12g · 03-decisions ⑩ S-9)

변경 이력은 영문 이벤트 코드(`change_log.type`)를 화면에 보이지 않는다. 이벤트마다 **작업명**을, 기록의 대상(`change_log.entity`)마다 **대상 종류의 말**을 여기 적고, 코드(`core/domain/change-words.ts`)가 이 두 표와 같다 — `tests/arch/change-words.test.ts` 가 두 표 · 코드 · 기록하는 곳(`writeChangeLog` · `writeSystemChangeLog` 의 `type` · `entity`) · 03-flows 6 의 `change_log.type` 목록을 맞댄다. 새 이벤트를 더하면 여기 한 줄부터 기재한다.

- 작업명은 짧은 동사다. 무엇에 한 일인지는 옆의 **대상**("분류 · 개발용")이 말한다 — 정본 Ex10.
- **작업명은 열 가지다**(2026-12-01, 03-decisions 13-70 · 13-100, 리뷰 R-44) — 생성 · 수정 · 할당 · 회수 · 이동 · 삭제 · 폐기 · 해제 · 시스템 · 로그인. 이벤트의 **고유한 말**(해지 · 보관 · 퇴사 처리 · 권한 변경 · 거절 …)은 아래 표의 셋째 칸이고, 화면은 "내용" 칸 맨 앞에 붙인다. "해제" 는 계정 · 시트를 놓는 일(과 계약 해지)에만 쓰고, 접속 통제(차단 해제 · 영구 차단 · 로그인 차단 · 차단 풀기)는 로그인이다. 만들기 · 수정 · 삭제는 "상태값" 표 `ChangeAction` 과 같은 **생성 · 수정 · 삭제** 다.
- 작업명은 **태그**(design-system "작업명 꼬리표")로 보이고, 색은 묶음 다섯이다 — 생성 초록 · 수정 파랑 · 할당 · 회수 · 이동 보라 · 삭제 · 폐기 · 해제 빨강 · 시스템 · 로그인 회색.
- 내보내기 묶음의 `변경 이력.csv`(03-flows 15 "즉시 내보내기")는 감사용이라 작업명과 영문 코드를 **둘 다** 기재한다 — 가림을 켜도 남는 칸이다 작업명 칸은 화면과 같은 열 가지이고, 고유한 말은 "내용" 칸 맨 앞에 남긴다(증적 2.9.4 — 무엇을 했는지 잃지 않는다).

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
| `CLASS_MOVE` | 이동 | — |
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
| `LOGIN_LOCK` | 로그인 | 로그인 차단 |
| `LOGIN_UNLOCK` | 로그인 | 로그인 차단 해제 |
| `LOGIN_MASK` | 로그인 | 마스킹 |
| `PASSWORD_RESET` | 로그인 | 비밀번호 재설정 |
| `USER_CREATE` | 생성 | — |
| `USER_DELETE` | 삭제 | — |
| `USER_PASSWORD_REISSUE` | 로그인 | 임시 비밀번호 재발급 |
| `NOTIFICATION_RECEIVER_CHANGE` | 수정 | 수신 계정 변경 |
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
| `SHARED_ACCESS_RECORD` | 생성 | 접근 가능자 기록 |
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

자산 상세 "이력" 도 같은 열 가지 · 같은 태그다. 변경 이력과 자산 이력은 표를 나눈 채로 둔다(02-data-model `change_log` — "자산 밖의 모든 변경 이력"). 종류의 이름(`eventType`, `core/locales/ko.ts`)이 고유한 말의 자리이고, 아래 셋째 칸이 그 가운데 내용 앞에 붙이는 말이다.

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

분실 외 사고(악성코드 · 유출 의심 · 무단 반출 · 기타)의 `LOST_REPORT` · `LOST_CONFIRM` · `LOST_DISMISS` 는 위 고유한 말 대신 "사고 신고 · 종류" · "조치 완료 · 종류" · "사고 종결 · 종류" 로 표시한다(예 "사고 신고 · 악성코드"). 자산 이력과 `자산 변동 이력.csv` 의 "무엇" 이 같다. 종류는 신고면 뒤, 판정이면 앞 스냅숏에서 읽고, 종류가 없는 이전 기록은 분실이다. 이벤트 이름 · DB 값은 변경하지 않는다(2026-12-31, 03-decisions 13-412 · 리뷰 R-366, 코드 `core/locales/ko.ts` `incidentEventName`).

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
| `hw_support` | 모델별 설치 가능한 최신 OS |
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
| `notification_receiver` | 알림 수신 계정 |
| `org` | 조직 |
| `payment` | 결제 |
| `person` | 임직원 |
| `software` | 소프트웨어 |
| `software_account` | 계정 |
| `unlisted_app` | 등록되지 않은 앱 |
| `user` | 로그인 계정 |

### 항목 이름

펼친 행의 "항목별 변경 전 · 후 표" 와 "변경 내용" 한 줄이 쓰는 칸 이름이다(2026-11-28, 03-decisions 13-25). core 가 기록의 `before` · `after` 윗단 칸을 비교해 변경된 칸만 이 말로 보인다 — 모듈은 변경되지 않는다. 표에 없는 칸은 키 그대로 보인다(값을 숨기지 않는다). 새 칸을 기록에 넣으면 여기 한 줄을 더한다.

api 의 거름 오류(400)도 이 표로 칸 이름을 낸다 — "시리얼 칸은 120자까지 적습니다." 표에 없는 칸이면 칸 이름 없이 "입력이 올바르지 않습니다." 다. 영문 키는 화면에 내지 않는다(2026-12-03, 리뷰 R-65 카, `core/http/respond.ts`).

- **사람 · 객체를 가리키는 칸**(`…Id` · `…Ids` · `…By`)은 값 대신 "바뀜" 이다. 같은 기록에 그 이름이 함께 있으면(`software` 의 `name` · `…Name`) 이름을 보인다. id 를 지금 이름으로 변경해 읽지 않는다 — 파기로 가린 이름이 되살아나지 않게.
- 예 · 아니요 칸은 "예" · "아니요", 빈 값은 "—", 목록은 "n개", 날짜 · 시각은 화면의 날짜 형식이다.

| 칸 | 항목 이름 |
|---|---|
| `access` | 접근 가능자 |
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
| `protectedZone` | 보호구역 |
| `securitySystem` | 보안시스템 |
| `cloudAccountId` | 연동 계정 |
| `isDefault` | 기본 플랜 |
| `autoProvider` | 자동 반영 출처 |
| `autoOff` | 자동 반영 중지 |
| `sessionsEnded` | 로그아웃된 접속 수 |
| `featuresOn` | 켜진 기능 |
| `assetQuery` | 자산 조건 |
| `missing` | 빠진 권한 |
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
| `maxOs` | 설치 가능한 최신 OS |
| `method` | 방식 |
| `model` | 모델 |
| `months` | 개월 수 |
| `month` | 대상 월 |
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
| `removed` | 삭제한 것 |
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
| `slackChannel` | 발송 채널 |
| `slackToken` | Slack 토큰 |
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
| `typeChanged` | 종류 변경 |
| `unchangedCount` | 그대로인 건수 |
| `unitPrice` | 단가 |
| `unitPriceMonths` | 단가 기준(개월) |
| `updatedCount` | 수정 건수 |
| `uploadedAt` | 업로드 시각 |
| `uploadedBy` | 업로드한 사람 |
| `usefulLifeYears` | 내용연수(년) |
| `removableMedia` | 보조저장매체 |
| `mediaReviewCycle` | 보조저장매체 실태 점검 주기 |
| `userId` | 로그인 계정 |
| `userIds` | 로그인 계정 |
| `vendor` | 공급자 |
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

기술 칸 — 표에도 한 줄에도 나오지 않는다. 내보내기(CSV)에는 전 · 후 전체가 그대로 들어간다. `via` 는 임직원 가져오기가 기재하는 들어온 길(`"import"`, 03-flows 14-1)이다 — `path` 처럼 화면에는 보이지 않고 내보내기에 남는다(리뷰 R-176).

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
| `autoSyncedAt` |
| `autoMissingAt` |
| `syncCreatedAt` |

### 열거값의 축

(2026-11-28, 03-decisions 13-27) 항목별 표 · 한 줄에서 아래 칸의 값은 `06-glossary-status.md` "상태값" 표의 **화면의 말**로 보인다(예: `person` · `status` 의 `LEFT` → 퇴사). 같은 칸 이름이라도 대상마다 축이 다르므로 대상 · 칸 둘로 찾는다. 표에 없는 칸의 값과, 화면의 말이 `—` 인 값은 기록된 그대로 보인다. 내보내기 파일은 원값이다(가림을 켜면 전 · 후 칸이 빠진다 — 03-decisions 13-31). `tests/arch/change-words.test.ts` 가 이 표와 "상태값" 표 · 코드를 맞댄다 — 축이 "상태값" 표에 있는가, 같은 대상 · 칸이 두 번 없는가.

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
| `audit_round` | `status` | `AuditRoundStatus` |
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

(2026-12-01, 리뷰 R-44 — `06-glossary-screens.md` "화면 표기 단어집") 스키마의 enum 이 아니라 **문자열 칸**인데 값이 몇 가지로 정해진 칸이다. 화면은 값 대신 아래 화면의 말을 보인다 — 업계에서 그대로 쓰는 기술 용어(텍스트 · CSV · API)는 옮기지 않는다. 값이 소문자라 "상태값" 표(SCREAMING_SNAKE)에 넣지 않고 여기 둔다. 표에 없는 값은 기록된 그대로 보인다. 내보내기 파일은 원값이다.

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

### 권한 변경 기록의 항목

(2027-01-01, 03-decisions 13-413 ① · 리뷰 R-367) 최고 관리자 설정 › 권한 변경 기록의 "전 · 후 보기" 에 표시하는 항목 이름과 값이다. 기록(`permission_change` 의 `before` · `after`)의 칸이 변경 이력과 달라 별도의 표로 관리한다. 같은 뜻의 단어는 위의 "항목 이름" 표와 해당 설정 화면의 표기를 그대로 사용한다.

| 칸 | 항목 이름 | 값 |
|---|---|---|
| `groups` | 권한 그룹 | 그룹 이름을 쉼표로 연결 |
| `group` | 권한 그룹 | 그룹 이름 하나(2026-11-24 권한 그룹 전환 때의 기록) |
| `members` | 소속 인원 | n명 |
| `affected` | 권한이 변경된 인원 | n명(계정 수) |
| `name` | 이름 | 그대로 |
| `description` | 설명 | 그대로 |
| `deleted` | 그룹 삭제 | 예 · 아니요 |
| `accountDeleted` | 계정 삭제 | 예 · 아니요 |
| `restricted` | IP 제한 적용 | 적용 · 적용 안 함(계정 화면과 같다) |
| `role` | 사용자 종류 | 최고 관리자 · 일반 사용자 |
| `sessionsEnded` | 로그아웃된 접속 수 | 숫자 |
| `managerId` | 관리 책임자 | 변경 이력의 사람 칸과 같다(id 를 표시하지 않음) |
| `pendingId` | 이관 대기 관리 책임자 | 변경 이력의 사람 칸과 같다(id 를 표시하지 않음) |
| `step` | 처리 | 요청 · 확인 · 거절 · 취소 · 지정 |

- **권한**(`levels` · `grants`)은 권한마다 한 줄이다. 항목 이름은 권한 이름, 값은 없음 · 조회 · 수정 · 삭제이고 `docs/design/07-permissions-users.md` "권한 항목과 단계" 표의 순서로 표시한다.
- **정보 공개 범위**는 변경된 칸마다 한 줄이다. 항목 이름은 "정보 이름 · 일반 사용자" · "정보 이름 · 관리 책임자" · "정보 이름 · 관리 권한이 있는 사람" 중 하나, 값은 정보 공개 범위 화면과 같은 **보임 · 숨김**이다.
- `step` 을 "단계" 로 표시하지 않는다. "단계" 는 권한의 조회 · 수정 · 삭제를 뜻한다("항목 이름" 의 `level`).
- 값이 없으면 "—" 를 표시한다. 대상 열에 있는 칸(`object` · `id` · `label`)은 표에 표시하지 않는다. 이 표에 없는 칸은 키 이름으로 표시하고 행을 생략하지 않는다(13-413 ③).
- 코드의 이름 표와 이 표를 대조하는 구조 테스트는 R-367 의 PR 에서 추가한다.
