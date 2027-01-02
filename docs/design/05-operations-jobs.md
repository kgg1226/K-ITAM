# 05 운영 — 스케줄 작업

> v1.3 · 2027-01-03 · 실사 자동 확인 작업(13-469 · 리뷰 R-435). v1.2 · 2027-01-02 · OS 종료일의 첫 수집(13-450). v1.1 · 2026-12-29 · 문체 정리(03-decisions 13-384) · `05-operations.md` 에서 분리했다(03-decisions 13-382). 다른 절의 위치는 그 문서의 "문서 구성" 표에 있다.

## 스케줄 작업

| 작업 | 이름 | 시각 | 실패 시 |
|---|---|---|---|
| 월간 내보내기 | `export-monthly` | 매월 1일 09:00 · 09:10 · 09:20 · 09:30 | 이미 있으면 건너뜀. 09:30 도 실패하면 알림 |
| 놓친 실행 보정 | `export-catch-up` | 매일 10:00 | 전월 내보내기가 없으면 즉시 생성. 실패하면 알림 |
| OS 종료일 수집 | `os-eol-collect` | 매월 1일 03:00 | 이전 수집분 유지 · 화면에 수집일 표시. 수집한 값이 하나도 없으면 스케줄러가 시작할 때도 한 번 실행하며, 실패하면 다음 시작이나 다음 달 1일에 다시 수집한다(2027-01-02, 03-decisions 13-450 · 리뷰 R-420) |
| 환율 수집 | `fx-collect` | 매일 11:00 | 이전 수집분 유지 · 화면에 수집일 표시 · 지난 7일의 빈 날을 다음 실행이 다시 받음(13-248) |
| 소비자물가 수집 | `cpi-collect` | 매월 20일 11:00 | 이전 수집분 유지 · 재무 "내년 예상" 에 기준 달 표시. 다음 달 같은 작업이 누락된 달을 채운다. 통계표의 갱신이 3개월 이상 중단되면 실패로 기록한다(13-397). 인증키(`ECOS_API_KEY`)가 없으면 아무것도 하지 않는다(2026-12-04, 03-decisions 13-189 · 리뷰 R-101) |
| PC 보안 상태 수집 | `endpoint-collect` | 매일 06:00 | 이전 수집분 유지. 실패는 `endpoint_collect_run` 에 이유 코드로 남기고 운영 경보(알림 발송 Slack, 종류 · 날짜만 — 개인정보 없음). 설정 › 외부 연동 줄이 "수집 실패 · n일", 2일 넘으면 주황 · 오늘 할 일 원. 공급자(`ENDPOINT_PROVIDER`)가 없으면 아무것도 하지 않는다(2026-12-20, 03-decisions 13-278 · 리뷰 R-231) |
| 도메인 · 인증서 만료 확인 | `domain-check` | 매일 06:30 | 마지막으로 읽은 날짜 유지. 자산마다 실패 첫날을 `domain_check` 에 사유 코드로 남기고, 사흘 이상이면 상세 "확인 실패 · n일" · 오늘 할 일 "자동 확인 실패 n건"(2026-12-20, 03-decisions 13-283 · 리뷰 R-237). 운영 경보는 보내지 않는다 — 실패는 자산 하나의 일이다. 기능 `public-servers` 가 켜져 있으면 이름을 조회해 얻은 공인 IP 를 관리 IP 가 같은 클라우드 밖 자산과 대조해 외부 공개 후보(`public_candidate`)로 올린다(2026-12-24, 03-flows 42 · 리뷰 R-271) |
| 클라우드 분류 자원 ID 속성 | `cloud-attr` | 매일 05:50 | 다음 날 다시 추가한다. 클라우드 템플릿을 적용한 분류에 자원 ID 속성(`resource_id`)이 없으면 추가하고 변경 이력 `ATTR_CREATE`(수행자 시스템)를 남긴다. 공급자(`CLOUD_PROVIDER`)가 없으면 아무것도 하지 않는다(2026-12-24, 03-decisions 13-313 · 리뷰 R-265) |
| 클라우드 목록 대조 | `cloud-sync` | 매일 06:00 | 이전 목록 · "목록에 없음" 표시 유지. 실패는 `cloud_sync_run` 에 이유 코드로 남기고 운영 경보(알림 발송 Slack, 공급자 · 이유 · 날짜만). 설정 › 외부 연동 줄이 "대조 실패 · n일", 2일 넘으면 주황 · 최고 관리자 오늘 할 일 원. 공급자(`CLOUD_PROVIDER`)가 없으면 아무것도 하지 않는다(2026-12-20, 03-decisions 13-280 · 리뷰 R-233) |
| 클라우드 백업 시각 수집 | `cloud-backup` | 매일 06:20 | 이전 값 유지. 실패는 `cloud_sync_run`(kind `BACKUP`)에 이유 코드로만 남긴다(경보 없음 — 표시 줄 하나라 다음 날 다시 받는다). 권한이 없으면(`AUTH`) 복구 계획 구획에 줄이 없고 외부 연동 줄에 "백업 조회 · 권한 없음". 자원 대조(06:00) 뒤에 실행되어 그날 자원 목록의 리전만 읽는다. 공급자(`CLOUD_PROVIDER`)가 없으면 아무것도 하지 않는다(2026-12-23, 03-flows 40 · 리뷰 R-291) |
| 외부 공개 판정 | `cloud-exposure` | 매일 06:40 | 기능 `public-servers` 가 꺼져 있거나 공급자(`CLOUD_PROVIDER`)가 없으면 아무것도 하지 않는다. 그날 자원 목록의 리전마다 EC2 · 보안그룹 · 로드 밸런서 · RDS 설정을 읽어 `cloud_exposure` 를 변경해 쓰고 판정이 생기거나 해제된 자산에 이력. 실패하면 이전 판정 유지, `cloud_sync_run`(kind `EXPOSURE`)에 이유 코드만(경보 없음). 권한이 없으면(`AUTH`) 외부 연동 줄에 "공개 판정 · 권한 없음"(2026-12-24, 03-flows 42 · 리뷰 R-271) |
| 클라우드 구성도 수집 | `cloud-map` | 매일 06:50 | 기능 `cloud-map` 이 꺼져 있거나 공급자(`CLOUD_PROVIDER`)가 없으면 아무것도 하지 않는다. 그날 자원 목록의 리전마다 VPC · 서브넷 · 라우팅 표 · 게이트웨이 · 피어링 · 서버 · 보안 그룹 · 로드 밸런서 · 대상 그룹 · DB 설정을 읽어 `cloud_map` 을 변경해 쓴다(03-flows 43). 실패하면 이전 그림 유지, `cloud_sync_run`(kind `MAP`)에 이유 코드만(경보 없음 — 화면에 주황 한 줄, 다음 날 다시). **권한이 모자라면**(화면 "권한 없음" 또는 넣지 못한 자원의 이유 "권한 없음") 읽기 연결 정책을 `deploy/aws/cloud-read-policy.json` 의 `CloudMapReadOnly` 와 일치시킨다 — 연결한 다음 날 수집부터 표시된다 |
| 클라우드 사용료 수집 · 반영 | `cloud-bill` | 매일 05:20 | 이전 금액 유지(지난 달 값 · 계약 월별 금액 모두 그대로). 실패는 `cloud_sync_run`(kind `BILL`)에 이유 코드로 남기고 운영 경보(공급자 · 이유 · 날짜만). 지난달 확정분을 읽지 못한 계정만 계약 상세에 주황 "수집 실패". 수집이 실패해도 이미 받은 확정 금액으로 반영은 실행된다. 공급자(`CLOUD_PROVIDER`)가 없으면 아무것도 하지 않는다(2026-12-23, 03-flows 38 · 03-decisions 13-342 · 리뷰 R-288) |
| 보안 교육 이수 · 서약 자동 수집 | `training-sync` | 매일 05:40 | 이전 기록 유지. 종류(교육 · 서약)마다 실패를 `training_sync_run` 에 이유 코드로 남기고 운영 경보(종류 · 공급자 · 이유 · 날짜만 — 이메일 없음). 설정 › 외부 연동 줄이 "수집 실패 · n일", 2일 넘으면 주황. 기능 "보안 교육 · 서약 자동 수집" 이 꺼져 있거나 공급자(`TRAINING_PROVIDER` · `PLEDGE_PROVIDER`)가 없으면 아무것도 하지 않는다(2026-12-23, 03-decisions 13-290 · 리뷰 R-244) |
| 임직원 자동 반영 | `people-sync` | 매일 05:45 | 이전 원장 유지. 공급자마다 실패를 `people_sync_run` 에 이유 코드로 남기고 그 공급자의 판정을 건너뛴다(목록을 끝까지 받지 못한 날도 같다 — 일부만 받은 목록으로 "목록에 없음" 을 판정하지 않는다). 운영 경보는 공급자 · 이유 · 날짜만(이메일 없음). 기능 `people-sync` 가 꺼져 있거나 처음 켤 때 확인(`peopleSync.confirmedAt`)이 없거나 연결 정보가 없으면 아무것도 하지 않는다. 업무 도구 할당 수집(05:50)보다 먼저 실행된다(03-flows 14-3) |
| 업무 도구 시트 자동 반영 | `seat-sync` | 매일 05:50 | 이전 할당 유지. 공급자(Google Workspace · Microsoft 365)마다 실패를 `seat_sync_run` 에 이유 코드로 남기고 운영 경보(공급자 · 이유 · 날짜만 — 이메일 없음). 설정 › 외부 연동 줄이 "수집 실패 · n일", 2일 넘으면 주황. 기능이 꺼져 있거나 연결 정보가 없으면 아무것도 하지 않는다(03-flows 41) |
| 등록되지 않은 업무 도구 찾기 | `unlisted-apps` | 매일 05:55 | 이전 목록 유지. 실패를 `unlisted_app_run` 에 이유 코드로 남기고 **그날 판정을 건너뛴다** — 토큰 · 위임 권한 부여 목록 · 앱 이름 가운데 하나라도 끝까지 받지 못하면 아무것도 변경하지 않는다(13-359 ③). 기능 `unlisted-apps` 가 꺼져 있거나 Microsoft 연결 정보가 없으면 아무것도 하지 않는다. 시트 자동 반영(05:50) 뒤에 실행된다(03-flows 47) |
| 정기 점검 대상 확인 | `check-targets` | 매일 00:05 | 다음 날. 실패하면 `periodic_check_target.lastAbsentAt` 이전 값이 그대로 남는다 — 그 사이 생긴 대상은 바로 보일 수 있다(13-346 ④, 받아들임). 대상이 없는 업무만 그 시각으로 덮어쓰고, 있으면 변경하지 않는다. 기능 켜고 끄기와 관계없이 실행된다(화면 판정만 돕는다) |
| 보안 위반 수집 | `violation-sync` | 30분마다 | 다음 시각. 실패하면 그사이 생긴 위반은 탐지일이 늦어지고 해소된 위반은 늦게 닫힌다(03-flows 46). 기능 `violation-action` 이 꺼져 있으면 실행되지 않는다 |
| 업데이트 확인 | `release-check` | 매일 08:30 | 이전 목록 유지. 실패 첫 시각을 `release_check.failSince` 에 남기고 관리자 설정 › 외부 연동 "확인 실패 · n일"(2일 넘으면 주황). 경보는 보내지 않는다 — 앱 동작과 무관하다. `UPDATE_CHECK=off` 면 아무것도 하지 않는다(2026-12-22, 03-decisions 13-315 ④ · 리뷰 R-267 — `05-operations-deploy.md` "버전 내기와 업데이트 확인") |
| DB 덤프와 업로드 | backup 컨테이너 `backup.sh` | 매일 04:00 | **즉시 알림. 재시도 없음** |
| 백업 검증 | backup 컨테이너 `verify.sh` | 매일 05:00 | 즉시 알림 |
| 디스크·인증서 검사 | backup 컨테이너 `check.sh` | 매일 05:30 | 즉시 알림 — 디스크 80%, 인증서 만료 30일 전(`05-operations-integrations.md` "외부 연동") |
| 가동 신호 | backup 컨테이너 `heartbeat.sh` | 5분마다 | 알리지 않는다 — 신호가 중단되면 외부 감시 서비스가 알린다(10분). nginx 를 거친 `/api/health` 가 `ok` 일 때만 보낸다. 신호 주소(`HEARTBEAT_URL`)가 없으면 아무것도 하지 않는다. 백업 신호는 `backup.sh` 가 성공한 뒤에만 같은 스크립트로 보낸다(2026-12-22, 03-decisions 13-287 · 리뷰 R-241 — `05-operations-recovery.md` "감시 신호가 끊겼을 때") |
| 만료 알림 | `expiry-daily` | 매일 09:00 | 다음 날 |
| └ 함께 집계한다 | — | — | 보증·지원 종료·계약 갱신일, **퇴사자 미회수 계정** |
| 실사 유예 검사 | `audit-escalate` | 매일 03:00 | 다음 날 |
| 실사 자동 확인 | `audit-auto-check` | 매일 06:15 | 다음 날. PC 보안 상태 수집(06:00) 다음에 실행한다. 열린 회차가 없거나 공급자(`ENDPOINT_PROVIDER`)가 없으면 아무것도 하지 않는다(2027-01-02, 03-decisions 13-469 · 리뷰 R-435 — `docs/flows/inventory-audit.md` "자동 확인") |
| 초기화 필요 알림 | `wipe-required-remind` | 48시간마다 — 이틀에 한 번 09:00 | 다음 주기 |
| 알림 발송 | `notify-flush` | 1분마다 | 1분 → 5분 → 30분 뒤 다시. 아래 "알림 재시도" |
| 관리 책임 이관 대기 정리 — 자산 | `asset-manager-pending` | 10분마다 | 다음 실행이 다시 본다. 받는 사람이 퇴사(`LEFT`)했으면 `asset.managerPendingId` 를 비우고 `permission_change`(`MANAGER` · 취소 · 시스템)를 남긴다(03-flows 21, 단계 U-8b) |
| 관리 책임 이관 대기 정리 — 소프트웨어 · 공용 계정 | `account-manager-pending` | 10분마다 | 다음 실행이 다시 본다. `software.managerPendingId` · `software_account.sharedAccountResponsiblePendingId` 를 같은 규칙으로(03-flows 21, 단계 U-8b). 퇴사한 사람의 대기 중인 할당 요청도 취소한다(03-decisions 13-428) |
| 플랜의 월별 시트 · 단가 | `plan-seat-month` | 매일 00:10 | 다음 날 같은 작업이 누락된 달을 채운다 — 이 달 줄이 없는 단가 플랜에 지난 달 줄을 옮겨 만든다(없으면 지금 값). 이미 있으면 둔다 — 그 달에 시트 · 단가를 변경한 트랜잭션이 먼저 만든 줄을 덮어쓰지 않는다(2026-12-01, 03-decisions 13-121 · 13-126, 리뷰 R-38). 줄은 삭제하지 않는다 |
| 직무 기본 라이선스 요청 | `account-default-requests` | 10분마다 | 다음 실행이 누락된 요청을 다시 만든다(03-flows 21). 켜지 않았으면(`app_setting.jobDefaultRequestsFrom` 비어 있음) 아무것도 하지 않는다 |
| 보관 기간 정리 | 아래 표 | 매일 02:00 | 다음 날 |

**이름 칸이 정본이다.** app 안에서 실행되는 작업의 이름은 `core/slots.ts` 의 `allJobs()` 가 반환하는 이름과 같고, backup 컨테이너의 작업은 `deploy/backup/crontab` 의 스크립트와 같다. `tests/arch/jobs.test.ts` 가 이 표·아래 "보관 기간 정리 작업" 표와 그 둘을 대조한다 — 표에만 있고 코드에 없는 작업이 다섯이나 경고 없이 남아 있었다(리뷰 01 R-14). 작업을 추가하거나 제외하면 표와 코드를 함께 수정한다.

**단계 U 에서 추가한 작업**(2026-11-24, 03-decisions 7-9) — `account-default-requests` 는 U-8 에서 코드와 함께 위 표로 옮겼다.

**초기화 필요 알림의 "48시간마다".** cron 으로는 48시간 간격을 적을 수 없다 — 날짜 칸에 `*/2` 를 쓰면 31일 다음 1일에 하루 만에 다시 실행된다. 그래서 작업은 매일 09:00 에 깨어나고, **1970-01-01 부터 센 한국 날짜가 짝수인 날에만** 알림을 만든다. 간격이 달을 넘어도 정확히 48시간이다. 초기화 필요인 자산이 없으면 만들지 않는다. **09:00 은 잠정값이다** — 설계에 시각이 없어 만료 알림과 같은 시각으로 채웠다. 정할 것으로 올려 두었다(03-decisions 5-1).

IP 유예 만료는 이 표에 없다. 아래 "어디서 도나"를 본다.

### 보관 기간 정리 작업

| 대상 | 이름 | 처리 |
|---|---|---|
| `asset_event` 3년 경과 | `asset-event-cleanup` | 삭제. `change_log` 에 `ASSET_EVENT_PURGE` — 삭제한 건수와 기준일 |
| `login_log` 1년 경과 | `login-log-cleanup` | 삭제. `change_log` 에 `LOGIN_LOG_PURGE` — 삭제한 건수와 기준일 |
| `pi_access_log` 1년 경과 | `pi-access-cleanup` | 삭제. `change_log` 에 `PI_ACCESS_PURGE` — 삭제한 건수와 기준일(03-decisions 13-289 ④, 리뷰 R-243). core 의 표라 core 가 삭제한다 |
| `access_location` 1년 경과 | `access-location-cleanup` | 삭제. 기능이 꺼져 있어도 실행된다. `change_log` 에 `ACCESS_LOCATION_PURGE` — 삭제한 건수와 기준일(03-decisions 13-257 ⑥, 리뷰 R-195) |
| `endpoint_collect_run` 1년 경과 | `endpoint-run-cleanup` | 삭제. 하루 한 줄의 실행 기록이라 삭제한 사실은 남기지 않는다(개인정보가 없다 — 건수 · 이유 코드뿐, 13-278) |
| `cloud_sync_run` 1년 경과 | `cloud-run-cleanup` | 삭제. 하루 한 줄의 실행 기록이라 삭제한 사실은 남기지 않는다(건수 · 이유 코드뿐, 13-280). `cloud_resource` · `cloud_missing` 은 매일 대조가 변경해 쓴다 |
| `training_sync_run` 1년 경과 | `training-sync-run-cleanup` | 삭제. 하루 한 줄의 실행 기록이라 삭제한 사실은 남기지 않는다(건수 · 이유 코드뿐, 13-290). `training_sync_unknown` 은 수집이 성공할 때마다 다시 쓰므로 따로 삭제하지 않는다 |
| `people_sync_run` 1년 경과 | `people-sync-run-cleanup` | 삭제. 공급자마다 하루 한 줄의 실행 기록이라 삭제한 사실은 남기지 않는다(건수 · 이유 코드뿐, 13-357 · 리뷰 R-300). 기능이 꺼져 있어도 실행된다(13-345) |
| `unlisted_app_run` 1년 경과 | `unlisted-apps-run-cleanup` | 삭제. 하루 한 줄의 실행 기록이라 삭제한 사실은 남기지 않는다(건수 · 이유 코드뿐, 13-359 · 리뷰 R-301). 기능이 꺼져 있어도 실행된다(13-345) |
| `seat_sync_run` 1년 경과 · 파기한 사람의 `seat_sync_email_link`(13-438) | `seat-sync-run-cleanup` | 삭제. 하루 한 줄의 실행 기록이라 삭제한 사실은 남기지 않는다(건수 · 이유 코드뿐, 13-349 · 리뷰 R-293). 기능이 꺼져 있어도 실행된다(13-345) |
| CSV 원본 1개월 경과 | `import-cleanup` | 원본만 삭제(`import_batch.fileKey` 를 비움). 적용하지 않은 묶음은 버린 것으로 변경함. `change_log` 에 `IMPORT_PURGE` |
| `import_batch`·`import_conflict` 적용 뒤 3개월 경과 | `import-cleanup` | 삭제 — 되돌리기 기간(3개월)이 끝난 뒤. 적용하지 않은 묶음은 올린 뒤 3개월. `change_log` 에 `IMPORT_PURGE` |
| 월간 내보내기 만든 뒤 5년 경과 | `export-cleanup` | 묶음 삭제. `change_log` 에 `EXPORT_PURGE` |
| `notification_log` 1년 경과 | `notification-cleanup` | 삭제. `change_log` 에 `NOTIFICATION_PURGE` — 삭제한 건수와 기준일 |
| 닫힌 의견(완료 · 반려) 마지막으로 변경된 날부터 3년 경과 | `feedback-cleanup` | 삭제. 접수 · 검토 중 · Git 작업 등록은 삭제하지 않는다. `change_log` 에 `FEEDBACK_PURGE` — 삭제한 건수와 기준일(03-decisions 13-116) |
| `change_log` 3년 경과 | `change-log-cleanup` | 삭제. **`*_PURGE` 줄은 남긴다**(03-decisions 5-4 (다)). `change_log` 에 `CHANGE_LOG_PURGE` — 삭제한 건수와 기준일 |
| 만료가 지난 `session` | `session-cleanup` | 삭제. 세션은 상태라 보관 기간이 없다 — Better Auth 는 만료된 쿠키로 다시 온 요청에서만 삭제하므로 재접속하지 않은 세션의 IP · User-Agent 가 남던 것을 정리한다. `change_log` 에 `SESSION_PURGE` — 삭제한 건수와 기준일(03-decisions 13-275 ①, 리뷰 R-225) |
| `device_cookie` 마지막 사용(`lastSeenAt`) 1년 + 하루 경과 | `device-cookie-cleanup` | 삭제. 로그인 이력 정리보다 하루 늦은 기준 — 그 기기를 참조하는 로그인 이력이 아직 있으면 건너뛰고 다음 날 다시 본다(앱 역할은 `login_log` 를 수정할 수 없다, 13-268). 삭제한 기기를 다시 쓰면 새 기기 알림이 한 번 간다. `change_log` 에 `DEVICE_COOKIE_PURGE`(13-275 ②) |
| 해제된 `block` 해제 뒤 1년 경과 | `block-cleanup` | 삭제. 해제되지 않은 차단 · 영구 차단은 남긴다. 해제 · 영구 전환 기록은 `change_log`(`BLOCK_RELEASE` · `BLOCK_PERMANENT`, 3년)에 따로 있다. `change_log` 에 `BLOCK_PURGE`(13-275 ③) |
| `person.retainUntil` 경과 | `person-retention-remind` | **삭제하지 않고 담당자에게 알림.** 확인 후 수동 파기하며 `person_disposal` 에 기록. 파기는 이름 · 이메일을 가리고 행은 남긴다(03-flows 18) |

**기능이 꺼져 있어도 이 표의 작업은 실행된다**(03-decisions 13-345). 기능 켜고 끄기(03-flows 37)는 꺼진 기능의 예약 작업을 건너뛰지만, 보관 기간을 초과한 개인정보 · 기록이 남지 않도록 이 표에 이름이 있는 작업만 예외로 둔다.

**작업은 테이블을 소유한 모듈이 담당한다.** 한 작업에 모으지 않는다 — `asset_event` 는 lifecycle, `login_log` · `access_location` · `device_cookie` · `block` 은 ip-guard, `import_*` 는 integrity, 월간 내보내기는 evidence, 의견은 feedback, `person` 은 directory 가 자기 `service.ts` 에 두고 자기 `slot.ts` 에 등록한다. `notification_log` 는 core 의 표라(모듈은 `notify()` 로만 쓴다) `core/app/notify` 가 삭제하고 `coreJobs` 에 등록한다. `session` 은 Better Auth(core)의 표라 `core/app/access/session.ts` 가 삭제하고 `coreJobs` 에 등록한다(R-225). `change_log` · `pi_access_log` 도 core 의 표라 `core/app/record` 가 삭제한다. 한 곳에 모으면 그 한 곳이 모든 모듈의 표를 직접 만지게 되어 층 규칙을 위반한다.

**"N년 경과" 의 기준은 한국 날짜다.** 오늘(한국 날짜)에서 N년 전 같은 날의 00:00(KST)보다 이른 행을 삭제한다. 그날 몇 번을 실행해도 기준이 같아 두 번째 실행은 삭제할 것이 없다. 2월 29일의 N년 전은 2월 28일로 당긴다 — 덜 삭제하는 쪽이다. 계산은 `core/domain/day.ts` 의 `shiftDayYears` · `kstDayStart` 한 곳에서 한다.

**로그 표 여섯(`asset_event` · `login_log` · `access_location` · `notification_log` · `change_log` · `pi_access_log`)은 행마다가 아니라 한 번에 삭제하고, 삭제한 사실을 `change_log` 에 한 줄 남긴다**(수행자 없음, `source = system`). 삭제할 것이 없으면 남기지 않는다. `login_log.attemptedId` 와 알림 본문에는 이름·이메일이 들어 있을 수 있다 — 삭제한 기록이 없으면 파기했다는 것을 보일 수 없다(CSV 원본과 같은 이유, 03-flows 14).

**`person.retainUntil` 알림.** `retainUntil` 이 오늘(한국 날짜)보다 이르고 `person_disposal` 에 파기 기록이 없는 사람을 집계한다(`retainUntil` 은 퇴사 처리할 때만 채워진다). 하루에 한 통, **인원수만** 기재한다 — 알림 본문은 1년 남으므로 파기할 사람의 이름을 거기에 다시 남기지 않는다. 파기 기록이 생길 때까지 매일 알린다.

사람 정보만 자동 삭제하지 않는다. 보유기간이 지났어도 진행 중인 사안이 있을 수 있고, 파기는 되돌릴 수 없다.

백업만 재시도 없이 바로 알린다. 알리지 않고 다시 시도하면 며칠째 백업이 없는 상태를 모른 채 지나간다.

### 어디서 도나

스케줄러는 **app 컨테이너 안에서 `node-cron` 으로 실행된다.** 컨테이너를 늘리지 않아도 된다.

다만 배포 중에는 구·신 컨테이너가 약 60초간 동시에 실행되므로 **인스턴스가 하나라는 가정이 성립하지 않는다.** 작업마다 DB 잠금을 하나 잡고 시작한다.

> **앱을 블루-그린 방식으로 배포하기로 정했다(2026-11-09, step-9 Q2).** 새 컨테이너를 먼저 실행하고 nginx upstream 을 변경한 뒤 구 것을 내린다. 그래서 이 문장의 전제는 유지된다 — 겹침은 실제로 생기고, 잠금은 필수다. Compose 의 기본 교체(`up -d`)는 겹치지 않는다는 실측이 있으나 그 방법을 채택하지 않는다. 절차는 `step-9.md` "두 벌 번갈아 띄우기".

```sql
-- core/app/scheduler/lock.ts 의 withJobLock — 트랜잭션 안에서 잡고, 트랜잭션이 끝나면 저절로 풀린다
SELECT pg_try_advisory_xact_lock(hashtext('job:<작업 이름>'));
```

세션 잠금(`pg_try_advisory_lock`)을 쓰지 않는다. Prisma 는 풀에서 커넥션을 선택해 주므로 잠근 커넥션과 해제하는 커넥션이 같다는 보장이 없다. 트랜잭션 잠금은 작업이 중간에 죽어도 남지 않는다.

잠금을 못 잡으면 그 회차는 건너뛴다. **잠금이 차단하는 것은 겹쳐 실행되는 것뿐이다.** 앞 실행이 끝난 뒤에 다시 호출하면 또 실행된다. 그래서 모든 작업은 두 번 실행되어도 결과가 같아야 한다 — 고유키·`dedupeKey`·상태를 조건으로 건 갱신이 그 역할을 한다. 또 잠금 트랜잭션의 상한(120초)을 초과하면 잠금이 먼저 해제된다 — 상한을 초과한 작업은 실패가 아니라 경고로 남긴다(step-9 Q7). 실측과 작업별 확인은 `step-9-measured.md` "확인한 것" 에 있다.

**두 컨테이너가 동시에 실행되는 동안의 실측(2026-11-09, step-9 실측 5).** 두 색을 8분 함께 실행하자 1분 작업이 동시에 실행된 적은 없고, 한 번은 같은 분에 연속으로 두 번 실행됐다. 잠금은 동시 실행을 차단하고, 같은 분의 재실행은 작업의 멱등성이 받는다. 반대로 그 시각에 컨테이너가 하나도 없어 실행을 놓치는 경우가 있으므로, 월간 내보내기는 다음 날 **놓친 실행 보정** 작업이 전월분 유무를 확인해 채운다. 증적이 한 달 비는 것은 되돌릴 수 없다.

**IP 유예 만료만 예외다.** 이것은 스케줄 작업이 아니라 `proxy.ts` 가 요청마다 호출하는 `loadGuard()` 안에서 확인한다. 유예가 지났는데 확인되지 않았으면 즉시 설정을 끈다. 스케줄러가 멈춰도 잠기지 않는다.

## 알림 재시도

```
알림 발생
 ├→ notification_log 에 PENDING 으로 기록      항상 성공
 ├→ 같은 트랜잭션에서 수신 계정마다 notification_inbox 한 줄   (03-flows 17)
 └→ 스케줄러가 1분마다 PENDING 을 집어 발송
      성공 → result = SENT
      실패 → retryCount 증가, 다음 시도는 1분 → 5분 → 30분 뒤
      4회 실패 → result = FAILED. 화면에 표시
```

**메신저 발송 종류는 묶어 보낸다.** 한 번 실행될 때 집은 `SLACK`(메신저 발송 — 값 이름은 그대로) 알림을 종류별로 묶어 종류마다 한 통 — "분실 신고 2건 — 알림함에서 확인" — 을 보내고, 그 묶음의 행을 함께 `SENT` 로 변경한다. 실패하면 묶음의 행마다 위 순서로 다시 보낸다. 제목과 본문은 보내지 않는다(5-2). `SYSTEM` 은 보낼 곳이 없어 집는 즉시 `SENT` 다.

**기록이 먼저고 발송이 나중이다.** 두 일을 한 트랜잭션에 묶지 않는다 — 받는 쪽이 느리면 트랜잭션이 그만큼 열려 있고, 발송이 실패하면 기록까지 롤백되어 "알림이 있었다는 사실" 자체가 사라진다.

같은 알림을 두 번 만들지 않는 것은 `dedupeKey` 의 부분 유니크가 담당한다. 잠금은 **거의 모든 경우**를 차단하고, 겹치는 60초는 DB 가 차단한다.

**대기열을 메모리에 두지 않는다.** `notification_log` 테이블 자체가 대기열이다. 메모리 큐는 재배포나 재시작에서 사라져 "경고 없이 무시하지 않는다"는 약속을 지킬 수 없다. Redis 를 실행하지 않기로 한 것과 같은 이유로, DB 한 곳에 두는 편이 1인 운영에 맞다.

발송 실패를 경고 없이 무시하지 않는다. 초기화 필요나 분실 신고처럼 놓치면 안 되는 알림이 섞여 있다.
