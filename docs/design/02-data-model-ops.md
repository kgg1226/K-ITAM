# 02 데이터 모델 — 정기 점검 · 배포 기록

> v1.1 · 2026-12-29 · 문체 정리(03-decisions 13-384) · `02-data-model.md` 에서 분리했다(03-decisions 13-382). 다른 절의 위치는 그 문서의 "문서 구성" 표에 있다.

### periodic_check — 정기 점검 기록 · ISMS-P 2.9.3 · 2.10.2 · 2.5.5 · 2.1.3 (2026-12-17, 03-decisions 13-249 · 리뷰 R-188)

| 컬럼 | 비고 |
|---|---|
| id | uuid |
| task | `MONTHLY_EXPORT` · `RESTORE_REHEARSAL` · `CLOUD_REVIEW` · `ASSET_AUDIT` · `PERMISSION_REVIEW` · `SECRET_ROTATION` · `NETWORK_MAP_REVIEW`(13-253) · `REMOVABLE_MEDIA_REVIEW`(13-255) · `ACCOUNT_REVIEW`(13-259) · `CARRY_REVIEW`(13-256) · `OPS_ACCESS_REVIEW`(13-274) · `TRAINING_REVIEW`(13-284) · `SOFTWARE_REVIEW`(13-285) · `SERVER_OS_UPDATE`(13-312) · `KEY_ROLE_REVIEW`(13-301) · `DR_TEST`(13-302) · `PUBLIC_SERVER_REVIEW`(13-319) · `SECURITY_SYSTEM_REVIEW`(13-314) · `INSTALL_LOCATION_REVIEW`(13-316) · `PROTECTIVE_EQUIPMENT_REVIEW`(13-317) · `SEGREGATION_REVIEW`(13-318) · `WIRELESS_REVIEW`(13-320) · `WORKPLACE_REVIEW`(13-321) · `INTERNET_CONTROL_REVIEW`(13-322) · `VENDOR_SECURITY_REVIEW`(13-323 · 리뷰 R-275) · `SITE_WORK_REVIEW`(13-324 · 리뷰 R-276) · `VIOLATION_REVIEW`(13-325 · 리뷰 R-277)(로그 점검은 `log_review`) |
| period | `YYYY-MM` · `YYYY-Qn` · `YYYY-Hn`(반기, 13-255) · `YYYY`(업무 주기에 맞는 형식). **(task, period) 유일** |
| result | `OK` · `ISSUE` |
| memo? | 500자까지. `ISSUE` 이면 비울 수 없다 |
| counts? | `ACCOUNT_REVIEW`(13-259) — 저장 시점 `{accounts, adminOnly, needsCheck}` 숫자 셋, `TRAINING_REVIEW`(13-284) — 저장 시점 재직자의 올해 `{completed, missing}` 숫자 둘, `SOFTWARE_REVIEW`(13-285) — 저장 시점 `{software, noReview, conditional}` 숫자 셋, `KEY_ROLE_REVIEW`(13-301 · 리뷰 R-255) — 저장 시점 주요 직무자(1등급 직무의 재직 · 휴직자) 수 · 1등급 직무 수 `{people, roles}` 숫자 둘, `DR_TEST`(13-302 · 리뷰 R-256) — 저장 시점 핵심 자산 · 복구 계획 없음 · 테스트 기록 없음 · 테스트 1년 지남 · 목표 밖 수 `{core, none, untested, stale, over}` 숫자 다섯, `PUBLIC_SERVER_REVIEW`(13-319 · 리뷰 R-271) — 저장 시점 외부 공개 자산 · 관리 포트 열림 수 `{servers, wide}` 숫자 둘, `INSTALL_LOCATION_REVIEW`(13-316 · 리뷰 R-268) — 저장 시점 위치별 대수 `{locations: [{name, protectedZone, count}], unassigned}`(이름 순, `protectedZone` 은 true · false · null), `WIRELESS_REVIEW`(13-320 · 리뷰 R-272) — 저장 시점 무선 AP · 약한 설정 수와 용도별 수 `{aps, weak, workAps, workWeak, guestAps, guestWeak}` 숫자 여섯(json), `WORKPLACE_REVIEW`(13-321 · 리뷰 R-273) — 저장 시점 공용 기기 대수와 공용 PC 의 보안 상태 `{devices, pcs, printers, others, uncollected, noncompliant}`(json — 뒤 둘은 PC 관리 프로그램 연동이 없으면 null). 다른 업무는 비운다 `SEGREGATION_REVIEW`(13-318 · 리뷰 R-270) — 저장 시점에 그 반기를 센 `{superadmins, kinds, byActor}` — 지금 최고 관리자 수, 종류마다의 건수 `kinds = {DISPOSE, PERMISSION, LEFT, PURGE, IMPORT_REVERT, SELF_REQUEST}`, 처리자(`user.id`, 없으면 null)마다의 건수 `byActor = [{kind, actor, count}]`(1건 이상만). `INTERNET_CONTROL_REVIEW`(13-322 · 리뷰 R-274) — 저장 시점 대상자 수 · 대상 단말(PC) 수 · 배정된 PC 가 없는 대상자 수 `{people, devices, noDevice}` 숫자 셋. · `VENDOR_SECURITY_REVIEW`(13-323 · 리뷰 R-275) — 저장 시점 유효 계약 수 · 일회 구매 수 · 결과별 수 · 확인 1년 지남 수 `{contracts, onetime, included, general, notNeeded, none, unrecorded, stale}` 숫자 여덟 · `SITE_WORK_REVIEW`(13-324 · 리뷰 R-276) — 저장 시점에 그 분기를 센 작업 수 · 외부 업체 작업 수 · 종류마다의 수 `{works, vendor, byKind: {INSPECT, PART, CONFIG, INSTALL, OTHER: {count, vendor}}}` · `VIOLATION_REVIEW`(13-325 · 리뷰 R-277) — 저장 시점에 그 반기를 센 종류마다의 탐지 · 조치 수 `{violations: {ENDPOINT, CARRY_OVERDUE, LOAN_OVERDUE, PLEDGE_TRAINING: {detected, acted}}}`(03-flows 26 "보안 위반 조치 검토 줄") |
| items? | `SECURITY_SYSTEM_REVIEW`(13-314 · 리뷰 R-266) · `PROTECTIVE_EQUIPMENT_REVIEW`(13-317 · 리뷰 R-269) · `INTERNET_CONTROL_REVIEW`(13-322 · 리뷰 R-274)만 — 인터넷 접속 통제 확인은 행마다 그 시점 대상 이유("1등급 직무" · "내보내기 권한")를 `kind` 에 추가한다 — 완료 창에 보인 사용자 이름은 남기지 않는다(개인정보는 원장에만). 저장 시점 대상 자산마다 `{assetId, assetNo, name, result, memo}` 의 배열(json). 보호설비 점검은 행마다 그 시점 종류 `kind` 를 추가한다. `result` 는 `OK` · `ISSUE`, `memo` 는 `ISSUE` 이면 비울 수 없고 500자까지. 자산번호 · 이름은 그 시점 값을 그대로 남긴다(뒤에 변경되어도 기록은 그대로). 다른 업무는 비운다 |
| reviewerId? | `SEGREGATION_REVIEW`(13-318 · 리뷰 R-270)만 — 검토한 사람(`person.id`). 외래 키 없음(아래 checkedBy 와 같은 이유 — 기록은 사람이 파기돼도 그대로 남는다). 다른 업무는 비운다 |
| via? | 자동 완료의 출처 `AUDIT`(실사 회차 마감) · `NETWORK_MAP`(구성도 새 버전 저장) · `TRAINING_IMPORT`(교육 이수 가져오기). 직접 기록은 비운다(2026-12-29, 13-385 · 리뷰 R-317). 마이그레이션이 기존 교육 이수 자동 기록을 `change_log` 의 `after.via = "import"` 로 식별해 채운다 |
| checkedBy | 저장한 로그인 계정(`user.id`). 외래 키 없음 — `log_review.reviewedBy` 와 같은 이유 |
| checkedAt | 저장 시각 |

`core` 의 테이블이다 — `log_review` 옆. 수정하거나 삭제하지 않는다. 저장은 `change_log` `PERIODIC_CHECK` 와 같은 트랜잭션(03-flows 26).

### periodic_check_target — 정기 점검 대상 판정 기록 (2026-12-23, 03-decisions 13-346 · 리뷰 R-278)

| 컬럼 | 비고 |
|---|---|
| task | 기본 키. `TARGETED_CHECKS`(core/slots.ts) 가운데 하나 |
| lastAbsentAt | 대상이 없다고 마지막으로 확인한 시각. 매일 00:05(KST) 작업 `check-targets` 가 대상이 없을 때만 덮어쓴다 |

`core` 의 테이블이다 — `periodic_check` 옆. 업무 수만큼의 행이고 삭제하지 않는다. 판정 보조 기록이라 `change_log` 를 남기지 않는다. 대상 기간 P 의 행은 지금 대상이 있고 `lastAbsentAt` 이 없거나 P 의 시작보다 앞일 때만 보통 행으로 그린다(13-326 ① "다음 기간부터").

### deploy_record — 운영 배포 기록 · ISMS-P 2.8.6 · 2.9.1 (2026-12-22, 03-decisions 13-304 · 리뷰 R-258)

| 컬럼 | 비고 |
|---|---|
| id | uuid |
| at | 기록 시각 — 배포가 끝난(성공 또는 실패가 정해진) 시각 |
| commit | 배포한 커밋. 소문자 16진수 7 ~ 40자 — 이미지 태그(CI 는 커밋 전체 40자)와 같다 |
| pr? | 그 커밋을 main 에 넣은 PR 번호. CI 가 병합 커밋 제목("Merge pull request #n …")에서 읽는다. 병합 커밋이 아니면(직접 푸시 · 수동으로 실행한 배포) 비운다 |
| result | `OK` · `FAIL` |
| restored | 이전 버전으로 자동 복귀했나. 요청을 새 컨테이너로 넘겼다가 nginx 를 거친 헬스체크가 실패해 이전 컨테이너로 되돌렸을 때만 참이다. 전환 전에 중단된 실패(역할 · 마이그레이션 · 새 컨테이너 헬스체크)는 이전 컨테이너가 그대로 받았으므로 거짓 |
| stage? | 실패한 단계 `ROLES` · `MIGRATE` · `HEALTH` · `NGINX`(05-operations "배포 기록과 성공 알림"). 성공이면 비운다 |
| version? | 기록을 남긴 컨테이너의 앱 버전(`package.json` version, 예 `0.2.0`). 성공이면 새로 실행한 버전, 실패면 그대로 요청을 받는 버전이다. 이 컬럼이 생기기 전(2026-12-22 리뷰 R-267) 행은 비어 있다 |

`core` 의 테이블이다. `deploy.sh` 가 배포 끝에 요청을 받는 컨테이너에서 서버 명령(`npm run deploy:record`)으로 한 행 넣고, 같은 트랜잭션에서 `change_log` `DEPLOY`(대상 종류 `deploy`, `source = deploy`, 수행자 없음 → 화면 "자동 배포")를 남긴다(03-flows 6). 수정하거나 삭제하지 않는다 — **기록 표**다(앱 역할은 INSERT · SELECT 만, 13-268 · `deploy/ops/db-roles.sh`). 변경 이력과 같이 3년 뒤 변경 이력 정리 작업이 정리 함수로 함께 삭제한다. 월간 내보내기의 `배포 기록.csv` 가 읽는다(03-flows 15). 관리자 설정 머리의 "v0.2.0 · 2026/12/20 설치" 는 지금 버전의 **가장 이른 성공 행**의 시각이다(13-315 ③ · 리뷰 R-267) — 같은 버전을 다시 배포해도 설치일은 처음 날이다.

### os_update_record — 운영 서버 OS 업데이트 적용 기록 · ISMS-P 2.10.8 (2026-12-22, 03-decisions 13-312 · 리뷰 R-264)

| 컬럼 | 비고 |
|---|---|
| id | uuid |
| at | 기록 시각 — 적용 명령이 끝난 시각 |
| fromVersion | 적용 전 서버 OS 버전(예 `2023.9.20260901`). 영숫자 · 점 · 하이픈 · 밑줄 1 ~ 64자 |
| toVersion | 적용 후 버전. 실패면 적용하려던 버전. 이미 최신이었으면 `fromVersion` 과 같다 |
| result | `OK` · `FAIL` |

`core` 의 테이블이다. 호스트의 `ops/os-update.sh` 가 적용 명령 끝에 요청을 받는 컨테이너에서 서버 명령(`npm run os:record`)으로 한 행 넣는다. 사람 정보는 없다. 정기 점검 "서버 OS 업데이트" 행이 읽는다(03-flows 26). 수정하거나 삭제하지 않는다 — **기록 표**다(앱 역할은 INSERT · SELECT 만, `deploy/ops/db-roles.sh`). 한 해 열 몇 줄이라 정리하지 않는다.

### release_check — 공개 버전 목록 확인 상태 (2026-12-22, 03-decisions 13-315 ④ · 리뷰 R-267)

| 컬럼 | 비고 |
|---|---|
| id | 항상 `1` — 행은 하나다(`app_setting` 과 같은 형식) |
| checkedAt | 마지막으로 확인한 시각(성공 · 실패 모두) |
| okAt? | 마지막으로 성공한 시각. 아직 성공한 적이 없으면 비운다 |
| failSince? | 실패가 연속된 첫 시각. 성공하면 비운다 — 외부 연동 줄의 "확인 실패 · n일" 이 이것으로 집계한다 |
| releases | 마지막 성공 때 받은 공개 버전 목록 JSON `[{ "version": "0.2.0", "publishedAt": "…Z", "security": true }]`. 정식 버전(`주.부.수`)만, 최대 30개. 본문 · 작성자는 담지 않는다 |

`core` 의 테이블이다. 매일 작업 `release-check`(05-operations "스케줄 작업")가 공개 버전 목록을 한 번 조회해 이 행을 변경해 쓴다. 보내는 값은 없다(05-operations "외부 연동"). 설치 버전과의 비교(새 버전 · 7일 넘은 보안 수정)는 읽을 때 앱 버전으로 한다 — 배포하면 즉시 변경된다. 상태 줄이라 보관 기간이 없다.
