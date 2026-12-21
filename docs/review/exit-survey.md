# 설치처 사용 종료 — 전체 반출과 파기 · 조사 v0.2

> v0.2 · 2026-12-21 · 6절 — 스키마 모델 69개를 다섯 묶음으로 나눠 즉시 내보내기가 덮는 원장을 확정(사람이 넣은 원장 38개 중 8개), 경보 · 메신저 문구 대조로 3절 3 의 [불확실] 을 닫음.
> v0.1 · 2026-12-21 · 기획 후보 P-86 의 첫 걸음(`planning-backlog.md`). 코드 · 화면은 변경하지 않는다.
> 출처: main `dd6f47f8` 의 `docs/design/03-flows.md` 15 "즉시 내보내기" · 16 "첨부" · 18 "퇴사자 파기", `docs/design/05-operations.md` "볼륨" · "보관 기간" 표, `docs/design/08-cloud.md` "S3 — 백업 버킷의 수명 규칙", `docs/review/pii-inventory-survey.md` 2절.

## 1. 왜 보나

K-ITAM 은 특정 회사 전용이 아닌 범용 제품이다(13-281). 설치처가 다른 시스템으로 옮기거나 사용을 끝내는 날이 오면 두 가지를 묻는다.

1. **넘겨받을 수 있는가.** 자산 · 임직원 · 계약 · 첨부 · 이력을 K-ITAM 없이도 읽을 수 있는 형식으로 일괄 반출할 수 있는지. 받을 수 없으면 설치처는 도입 전부터 이 점을 위험으로 본다.
2. **지웠다고 보일 수 있는가.** K-ITAM 이 들고 있던 개인정보(임직원 이름 · 이메일, 로그인 이력, 접속 위치)를 서버 · 백업 · 사본에서 모두 파기했다는 기록. ISMS-P 3.4.1(개인정보 파기)은 파기 사실의 기록을 요구한다(번호 · 이름은 `isms-evidence-map.md` 기준, KISA 원문 대조는 P-79 와 같은 사정 [불확실]).

지금 설계는 **운영 중** 보관 기간이 지난 기록을 지우는 길(05-operations 보관 표, 퇴사자 파기 03-flows 18)은 갖췄지만, **사용을 끝낼 때** 의 반출 · 파기 순서는 어디에도 없다.

## 2. 있는 것

| 무엇 | 지금 | 근거 |
|---|---|---|
| 즉시 내보내기 | 자산 목록 · 계정 목록 · 변경 이력 · 로그인 이력 · 자산 실사 결과 · 소프트웨어 · 원장 사용자 · 비용, 여덟 대상을 CSV zip 으로. 대상별 조회 권한, 가림 선택, `목록.txt` 에 행 수 · SHA-256 | 03-flows 15 "즉시 내보내기" |
| 월간 내보내기 | 매월 전월 말일 기준 묶음, 5년 보관 | 03-flows 15 · 05-operations |
| DB 전체 덤프 | 매일 04:00, 첨부 · CSV 원본 · 월간 묶음까지 DB(`stored_file`) 안에 있으므로 덤프 하나가 전부를 담는다 | 05-operations "볼륨" |
| 운영 중 파기 | 기록 표마다 보관 기간 정리 작업 + 지운 건수를 `change_log` 에, 퇴사자는 알림 뒤 사람이 파기하고 `person_disposal` 에 기록 | 05-operations 보관 표 · 03-flows 18 |
| 가져오기 | 자산 · 임직원 · 구매 정보 CSV | 03-flows 14 · 14-1 · 14-2 |

## 3. 빈 곳

1. **즉시 내보내기에 없는 원장이 있다.** 임직원(조직 · 직무 · 근무지 포함), 조직도, 계약(비용 대상은 월간 비용이 있는 계약만), 분류 체계 · 속성 정의, 첨부 파일 원본이 빠져 있다. 스키마 모델 69개 가운데 사람이 넣은 원장만 추려도 여덟 대상으로는 다 나오지 않는다 — 어느 모델이 빠지는지는 다음 걸음에서 코드와 대조한다.
2. **덤프는 전부를 담지만 K-ITAM 밖에서 읽기 어렵다.** PostgreSQL 형식이라 받는 쪽이 같은 DB 를 띄워야 하고, 첨부는 `stored_file` 의 바이너리 칸이다.
3. **사용 종료 때 파기할 곳의 목록이 없다.** 서버 디스크(DB 볼륨 · 임시 볼륨 셋), 백업 버킷(버전 관리 때문에 덤프 하나가 최대 37일 머문다 — 08-cloud), 오프라인 `.env` 사본(4-6), 운영자 PC 에 받아 둔 내보내기 파일, ECR 이미지(데이터 없음 — 파기 대상 아님), 운영 경보 · 메신저 기록(개인정보 없음 — 6절에서 확인, 설치처 메신저에 남는 것은 설치처가 정리).
4. **파기 확인서 양식이 없다.** 퇴사자 파기는 `person_disposal` 이 남지만, 시스템 전체를 끄면 그 기록도 함께 사라진다. 확인서는 K-ITAM 밖(설치처 문서)에 남아야 한다.
5. **반출 파일 자체가 개인정보 사본이다.** 반출 뒤 받는 쪽에 넘기고 나면 그 사본의 파기는 설치처 책임이지만, 넘긴 날 · 받은 쪽 · 해시를 남길 자리가 필요하다.

## 4. 생각할 수 있는 길

| 안 | 내용 | 화면 | 사람 손 |
|---|---|---|---|
| A | **문서만** — 05-operations 에 "사용 종료" 절: 반출 순서(즉시 내보내기 전부 + 덤프) · 파기 순서(3절 목록) · 확인서 양식(파기 대상 · 방법 · 날짜 · 수행자 · 확인자) | 없음 | 반출 · 파기 모두 사람이 순서대로 |
| B | **A + 서버 명령 하나** — `deploy/ops/` 에 전체 반출 명령: 사람이 넣은 원장 전부를 CSV 로, 첨부를 원래 파일 이름 폴더로, `목록.txt`(행 수 · SHA-256)와 함께 zip. 실행 사실을 `change_log` 에 한 줄 | 없음 | 명령 한 번 + 파기 순서 |
| C | **A + 화면** — 즉시 내보내기 대상에 "전체(사용 종료용)" 추가 | 내보내기 화면이 바뀐다 | 화면에서 한 번 |

- 기획 의견(잠정): **B.** 사용 종료는 설치처마다 한 번뿐인 일이라 화면 자리를 늘릴 이유가 약하고, 서버 명령이면 권한 검사(최고 관리자 · 서버 접속)가 운영 접속 통제와 같아진다. 2026-12-18 원칙(사람 손 줄이기)에 따라 반출은 명령 하나로 끝나게 한다.
- B 의 명령이 개인정보를 가리지 않은 원문을 내보내는 것은 의도다(이관용). 대신 실행 기록과 받은 쪽 · 해시를 확인서에 적는다.
- C 는 화면이 바뀌므로 결정 보드가 필요하다. A · B 는 화면 변화가 없어 기획 판단 범위다 — 단, 제품 범위(반출 명령을 제품에 넣을지)라 보드로 한 번 여쭐지는 디자인과 상의해 정한다.

## 5. 다음 걸음

1. ~~코드 대조 — 모델 69개 나누기~~ → 6절(2026-12-21).
2. ~~경보 문구 대조~~ → 6절.
3. 디자인 스레드와 상의 — 안 B 가 화면 없이 충분한지, 보드로 여쭐지.

## 6. 모델 대조 (v0.2, 2026-12-21)

출처: main `4f579597` 의 `prisma/schema/*.prisma`(모델 69개)와 03-flows 15 "즉시 내보내기" 의 대상별 범위 · 칸. 덮는지는 설계 문서 기준이며, 실제 출력 칸은 개발 때 코드로 다시 확인한다.

| 묶음 | 개수 | 모델 | 즉시 내보내기 |
|---|---|---|---|
| 사람이 넣은 원장 — 덮임 | 8 | Asset · Software · LicensePlan · SoftwareAccount · User · Contract · AuditRound · AuditItem | 덮이지만 범위가 좁다 — 자산은 폐기하지 않은 것만, 계정은 해제되지 않은 것만, 계약은 기간 안 월간 비용이 있는 것만, 실사는 최근 회차만 |
| 사람이 넣은 원장 — 빠짐 | 30 | Classification · AttrDef · Org · Person · WorkLocation · JobRole · JobDefaultPlan · SharedAccountAccess · SoftwareReview · AccountRequest · ContractTarget · Payment · EolReview · Attachment · StoredFile · PersonDisposal · SecurityPledge · TrainingCompletion · NetworkMapVersion · Feedback · PeriodicCheck · LogReview · PermGroup · PermGroupGrant · UserPermGroup · UserPermGrant · IpAllowlist · IpRestrictedUser · IpSetting · AppSetting | 없음. 임직원 · 조직은 자산 · 계정 목록의 이름 · 조직 · 직책 칸으로만, 권한 그룹은 원장 사용자의 그룹 이름으로만 나간다 |
| 자동 기록(로그) | 11 | ChangeLog · LoginLog · AssetEvent · AccessLocation · NotificationLog · PermissionChange · EndpointCollectRun · CloudSyncRun · ImportBatch · ImportConflict · ExportSnapshot | 변경 이력(`change_log`) · 로그인 이력만, 기간을 넣어야 한다. 자산 이벤트(`asset_event`)는 즉시 내보내기 대상이 아니다 |
| 자동 수집 · 계산 · 참조값 | 10 | EndpointStatus · DomainCheck · CloudResource · CloudMissing · PlanSeatMonth · CostAccrual · CpiRate · FxRate · OsEol · HwSupport | 반출하지 않아도 받는 쪽이 다시 수집 · 계산할 수 있다. 환율처럼 직접 넣을 수 있는 값은 원장과 함께 반출하는 편이 안전하다 |
| 세션 · 화면 상태 | 10 | Session · Account · Verification · LoginLock · Block · DeviceCookie · NotificationReceiver · NotificationInbox · NotificationMute · UserPref | 반출 대상 아님 — 파기 대상 |

**판단(조사):** 사람이 넣은 원장 38개 가운데 즉시 내보내기가 덮는 것은 8개이고, 그마저 범위가 좁다. 대상을 화면에 하나씩 더하는 길(안 C)은 30개를 다 덮으려면 내보내기 화면의 대상 목록이 네 배 가까이 늘어난다. 모델이 늘 때마다 대상도 함께 늘려야 하므로 누락이 다시 생긴다. **안 B 의 명령은 표 단위로 전부를 CSV 로 내보내는 방식(모델이 늘면 저절로 포함)이 맞다** — 칸 이름은 코드 이름 그대로이므로 반출 묶음에 표 · 칸 설명(02-data-model 발췌)을 함께 넣는다. 첨부는 `StoredFile` 바이너리를 원래 파일 이름 폴더로 풀어 넣는다.

**경보 · 메신저 문구 대조:** 운영 경보(`deploy/ops/alert.sh` 를 부르는 문구 약 30개 — 배포 · 백업 · 복구 · 비밀값 교체 · 시계 · 인증서)는 파일 이름 · 크기 · 개수 · 시각만 담고 사람 이름 · 이메일이 없다. 앱 알림의 메신저 발송은 종류 · 건수 · 알림함 주소만 보낸다(03-flows 17, `core/app/notify` 의 `messengerText`). 사용 종료 때 설치처 메신저 · 운영 경보 채널에 개인정보가 남지 않으므로 파기 목록에서는 "설치처가 채널을 정리" 한 줄로 충분하다.
