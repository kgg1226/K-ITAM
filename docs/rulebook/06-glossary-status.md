# 06 용어 — 상태값

> v1.1 · 2027-01-02 · 보안 지원 종료 판정의 뜻을 "설치 가능한 최신 OS" 로 기재(13-447 · 리뷰 R-417). v1.0 · 2026-12-29 · `06-glossary.md` 에서 분리했다(03-decisions 13-382). 다른 절의 위치는 그 문서의 "문서 구성" 표에 있다.

## 상태값

enum 값은 SCREAMING_SNAKE 로 쓰고 아래 표를 벗어나지 않는다. **값마다 화면의 말과 뜻을 기재한다.** 화면에 나오지 않는 값은 화면의 말에 `—` 를 기재한다. 이 표가 정본이고 `tests/arch/glossary.test.ts` 가 스키마의 enum(값이 빠짐없이 같은가)과 화면 라벨(말이 같은가)을 맞댄다.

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
| `SeatProvider` | `GOOGLE` | Google Workspace | 업무 도구 시트 할당을 Google Licensing 에서 받는다(03-flows 41 · 리뷰 R-293) |
| `SeatProvider` | `MICROSOFT` | Microsoft 365 | 업무 도구 시트 할당을 Microsoft Graph 에서 받는다 |
| `PeopleSyncCheckReason` | `SUSPENDED` | 공급자에서 정지 | 재직자가 공급자에서 정지 · 보관 · 목록에서 사라졌다(03-flows 14-3 · 리뷰 R-300) |
| `PeopleSyncCheckReason` | `LEFT_ACTIVE` | 퇴사자 계정 활성 | 퇴사자(파기 전)가 공급자에서 아직 활성이다 |
| `PeopleSyncCheckReason` | `NO_ORG` | 조직 없음 | 자동으로 등록한 재직 · 휴직자에게 조직이 없다 — 계산하는 이유라 숨긴 줄(`people_sync_hidden`)에만 저장한다(13-357 ⑦) |
| `SeatUnmatchedReason` | `NO_PERSON` | 사람 없음 | 공급자에 할당된 이메일이 어느 임직원과도 같지 않다 — 별칭 · 외부 계정 · 공용 메일함일 수 있다 |
| `SeatUnmatchedReason` | `DUPLICATE` | 이메일 중복 | 그 이메일을 쓰는 재직 · 휴직자가 둘 이상이라 자동으로 정하지 않았다 |
| `CiaSource` | `INHERITED` | 직무에서 물려받음 | 등급을 사용자의 직무에서 받았다 |
| `CiaSource` | `MANUAL` | 직접 지정 | 등급을 사람이 손으로 정했다 |
| `LoginResult` | `SUCCESS` | 성공 | 로그인했다 |
| `LoginResult` | `FAIL` | 실패 | 아이디나 비밀번호가 틀렸다 |
| `LoginResult` | `BLOCKED` | 거부 | 맞게 넣었으나 IP 제한이나 차단으로 막았다 |
| `LoginResult` | `ENDED` | 종료 | 앱이 세션을 끝냈다 — 다른 곳에서 로그인 · 등록 기기 해제 · 로그인 차단(2026-12-23, 13-348 · 리뷰 R-292) |
| `PersonStatus` | `ACTIVE` | 재직 | 일하고 있다 |
| `PersonStatus` | `ON_LEAVE` | 휴직 | 쉬는 중이고 돌아온다. 자산과 계정을 그대로 둔다 |
| `PersonStatus` | `LEFT` | 퇴사 | 떠났다. 파기 전에는 최고 관리자가 사유를 적고 재직으로 되돌릴 수 있다(R-23). 파기한 뒤에는 되돌리지 않는다 |
| `PersonEmployment` | `EMPLOYEE` | 임직원 | 회사에 고용된 사람이다(기본) |
| `PersonEmployment` | `EXTERNAL` | 외부 인력 | 협력사 · 파견 · 용역으로 일하는 사람이다. 소속 업체 · 종료 예정일을 둘 수 있다(03-flows 39, 리뷰 R-254) |
| `Role` | `SUPERADMIN` | 최고 관리자 | 시스템의 모든 것을 관리하는 로그인 계정이다(`06-glossary.md` "사용자 종류"). Prisma enum 이 아니라 `user.role` 문자열 칸이고, 값의 정본은 코드의 `Role` 타입이다 |
| `Role` | `USER` | 일반 사용자 | 아무 관리 권한도 없는 로그인 계정이다. 할 수 있는 일은 권한 그룹 · 개별 권한으로 정해진다 |
| `ChangeAction` | `CREATE` | 생성 | 새로 만들었다 |
| `ChangeAction` | `UPDATE` | 수정 | 있는 것을 고쳤다 |
| `ChangeAction` | `DELETE` | 삭제 | 지웠다 |
| `AccountStatus` | `ACTIVE` | 활성 | 쓰고 있다. 시트를 차지한다 |
| `AccountStatus` | `SUSPENDED` | 비활성 | 잠시 막아 두었다. 공급자 쪽 계정은 남아 있다. 해제로 가는 중간 단계다 |
| `AccountStatus` | `RELEASED` | 해제됨 | 거둬들여 원장에서 끝냈다. 공급자 쪽 계정을 지운 뒤에 누른다. 행은 이력으로 남고 되돌리지 않는다 |
| `AccountRequestKind` | `ASSIGN` | 할당 | 계정을 달라는 요청이다(소프트웨어 상세의 "할당 요청", 2026-11-24 단계 U-5) |
| `AccountRequestKind` | `RELEASE` | 해제 | 쓰던 계정을 거둬 달라는 요청이다("해제 요청"). 요청할 때 자기 계정을 고른다 |
| `AccountRequestSource` | `SELF` | 본인 요청 | 임직원이 소프트웨어 상세에서 자기 것을 요청했다(단계 U-5) |
| `AccountRequestSource` | `JOB_DEFAULT` | 직무 기본 · 자동 | 입사하거나 직무가 바뀐 사람에게 직무 기본 라이선스로 시스템이 만든 할당 요청이다(03-decisions 7-9, 03-flows 21). 요청한 사람이 비어 있다 |
| `AccountRequestStatus` | `PENDING` | 대기 | 관리 책임자나 `software` 수정 권한자의 처리를 기다린다 |
| `AccountRequestStatus` | `DONE` | 처리 완료 | 할당하거나 해제했다. 계정 · 요청 · 이력이 한 트랜잭션에서 바뀌었다 |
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
| `EolVerdict` | `UPGRADE` | OS 업그레이드 필요 | 모델의 설치 가능한 최신 OS 가 아직 지원 중이다. 업그레이드하면 된다 |
| `EolVerdict` | `REPLACE` | 기기 교체 | 모델의 설치 가능한 최신 OS 도 지원이 끝났다 |
| `EolVerdict` | `HOLD` | 판정 보류 | 에디션이나 설치 가능한 최신 OS 를 몰라 정하지 못했다 |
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
| `AuditRoundStatus` | `OPEN` | 진행 중 | 실사 회차가 열려 있다. 열린 회차는 하나뿐이다 |
| `AuditRoundStatus` | `CLOSED` | 마감 | 실사 회차를 마감했다 |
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
| `PeriodicCheckVia` | `AUDIT` | 자동 | 미확인 0대로 실사 회차를 마감해 정기 점검 "자산 실사" 를 기록했다. 회색 태그, `title` "실사 회차 마감으로 기록 · 날짜"(03-flows 26 "자동 완료", 13-385) |
| `PeriodicCheckVia` | `NETWORK_MAP` | 자동 | 네트워크 구성도 새 버전을 저장해 "구성도 현행화" 를 기록했다. `title` "구성도 새 버전 저장으로 기록 · 날짜" |
| `PeriodicCheckVia` | `TRAINING_IMPORT` | 자동 | 교육 이수 가져오기를 적용해 "교육 이수 확인" 을 기록했다. `title` "교육 이수 가져오기로 기록 · 날짜". 직접 기록은 값이 없다(태그 없음) |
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
| `AccessNoticeMethod` | `MAIL` | 이메일 | 이메일로 알렸다 |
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

**로그인 이력의 결과 태그**(2026-11-29, 03-decisions 13-41 · 13-42 — screens "로그인 이력"). 화면은 위 세 값을 이유로 나눠 아래 말로 보인다. 내보내기 파일은 위 세 값과 실패 이유를 그대로 기재한다(03-flows 15).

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
