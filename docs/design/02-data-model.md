# 02 데이터 모델

테이블 **103개**(2026-12-29 13-389 의 `slack_connection` 을 리뷰 R-326 에서 만든다. 2026-12-26 13-359 의 `unlisted_app` · `unlisted_app_run` 을 리뷰 R-301 에서 만든다. 2026-12-25 13-357 ⑦ 의 `people_sync_hidden` 을 리뷰 411 에서 만들었다 — 그때 이 숫자를 수정하지 않아 함께 바로잡는다. 2026-12-25 13-357 의 `people_sync_seen` · `people_sync_excluded` · `people_sync_check` · `people_sync_run` 을 리뷰 R-300 에서 만든다 — `person` 에 컬럼 `syncCreatedAt`(자동 등록 시각)을 추가한다. 2026-12-25 13-343 의 `incident_drill` 을 리뷰 R-289 에서 만든다 — 이때 `prisma/schema` 의 모델 수(Better Auth 의 `session` · `account` · `verification` · `passkey` 를 제외한 수)로 다시 집계했다. 앞 버전의 90 은 그 뒤 만든 표(`violation_case` 등)를 누락했다. 2026-12-24 13-313 의 `cloud_link_dismiss` 를 리뷰 R-265 에서 만든다. 같은 날 13-350 의 `cloud_map` 을 리뷰 R-294 에서 만든다. 같은 날 13-319 의 `cloud_exposure` · `public_candidate` 를 리뷰 R-271 에서 만들었다 — 그때 이 숫자를 수정하지 않아 함께 바로잡는다. 2026-12-23 13-349 의 `seat_sync_connection` · `seat_sync_run` · `seat_sync_sku` · `seat_sync_email_link` · `seat_sync_unmatched` 를 리뷰 R-293 에서 만든다. 같은 날 13-348 의 `device_key` · `device_code` 를 리뷰 R-292 에서 만든다 — Better Auth 패스키 플러그인의 `passkey` 는 `session` · `account` 처럼 따로 집계한다. 이때 `prisma/schema` 의 모델 수로 다시 집계했다 — 앞 버전의 73 은 몇 버전의 테이블을 누락했다. 2026-12-23 13-290 의 `training_sync_run` · `training_sync_unknown` 을 리뷰 R-244 에서 만든다. 같은 날 13-346 의 `periodic_check_target` 을 리뷰 R-278 에서 만든다. 같은 날 13-342 의 `cloud_bill` · `cloud_account` · `cloud_credential` 을 리뷰 R-288 에서 만든다. 같은 날 13-289 의 `pi_access_log` 를 리뷰 R-243 에서 만든다. 2026-12-22 13-315 의 `release_check` 를 리뷰 R-267 에서 만든다. 같은 날 13-312 의 `os_update_record` 를 리뷰 R-264 에서 만든다. 같은 날 13-304 의 `deploy_record` 를 리뷰 R-258 에서 만든다. 2026-12-20 13-283 의 `domain_check` 를 리뷰 R-237 에서 만든다. 같은 날 13-280 의 `cloud_resource` · `cloud_missing` · `cloud_sync_run` 을 리뷰 R-233 에서 만든다. 같은 날 13-278 의 `endpoint_status` · `endpoint_collect_run` 을 리뷰 R-231 에서 만든다. 2026-12-17 13-257 의 `work_location` · `access_location` 을 리뷰 R-195 에서 만든다. 같은 날 13-253 의 `network_map_version` 을 리뷰 R-191 에서 만든다. 같은 날 13-249 의 `periodic_check` 는 리뷰 R-188. 그 앞 2026-12-16 13-241 의 `log_review` 는 리뷰 R-177). Better Auth 가 만드는 `session` `account` `verification` 은 따로 집계하고, `user` 는 우리가 필드를 추가하므로 51개 안에 포함한다. 단계 8 까지 다 만든 37개에 묶음 E 의 알림함 둘과 묶음 F 의 `login_lock`(2026-11-19), 단계 U 의 아홉(2026-11-23 · 24), 리뷰 R-46 의 `feedback` · 리뷰 R-38 의 `plan_seat_month`(2026-12-01) · 13-189 의 `cpi_rate`(2026-12-04)를 더한 숫자이며, 단계별 내역은 이 문서 끝의 표에 있다.

> **테이블 제목 끝의 "ISMS-P 2.x.x" 는 그 테이블이 증적이 되는 인증기준 번호다**(2026-11-25 운영자, 03-decisions 2-1 — 2023 개정 기준). 번호가 없는 테이블은 업무상 필요하거나 인증과 무관하다. 테이블을 새로 만들면 2-1 표에 행을 추가하고 여기 제목에 번호를 기재한다.

> **이름 충돌 주의.** Better Auth 가 `account` 테이블을 만든다. 소프트웨어 계정 테이블은 `software_account` 로 둔다. 모듈 이름은 `account` 로 쓰되 테이블만 다르게 한다.

## 문서 구성

테이블을 추가하면 테이블을 소유한 모듈의 문서에 정의를 기재하고 이 표를 수정한다.

| 문서 | 절 |
|---|---|
| 이 문서 | 설계 원칙 네 가지 · 보관 기간 정리 · 언제 무엇을 스키마에 넣나 |
| `02-data-model-asset.md` | asset — 자산 · asset_event — 자산 이력 · os_eol — OS 지원 종료일 · hw_support — 하드웨어 상위 OS 지원 · eol_review — 교체 판정 확인 · audit_round — 실사 회차 · audit_item — 실사 항목 · recovery_plan — 핵심 자산 복구 계획 · recovery_test — 핵심 자산 복구 테스트 기록 · site_work — 서버 · 네트워크 작업 기록 · incident_drill — 사고 대응 모의훈련 · violation_case — 보안 위반 조치 · network_map_version — 네트워크 구성도 버전 · install_location — 설치 위치 목록 · work_location — 근무지 목록 · endpoint_status — PC 보안 상태 · domain_check — 도메인 · 인증서 자동 확인 상태 · endpoint_collect_run — PC 보안 상태 수집 실행 |
| `02-data-model-cloud.md` | cloud_resource — 클라우드 자원 목록 · cloud_missing — 목록에 없음 표시 · cloud_link_dismiss — 연결 후보에서 제외한 항목 · cloud_sync_run — 클라우드 목록 대조 실행 · cloud_map — 클라우드 네트워크 구성도 · cloud_backup — 클라우드 자원의 마지막 백업 · cloud_exposure — 클라우드 자원의 외부 공개 판정 · public_candidate — 클라우드 밖 서버의 외부 공개 후보 · cloud_bill — 클라우드 계정별 달 금액 · cloud_account — 클라우드 계정 · cloud_credential — 읽기 연결 접근 키 |
| `02-data-model-people.md` | person — 임직원 · org — 조직 · person_disposal — 파기 이력 · classification — 분류 · attr_def — 분류별 속성 정의 · job_role — 직무 · people_sync_seen — 공급자 사용자를 마지막으로 본 시각 · people_sync_excluded — 대상 아님 이메일 · people_sync_check — 임직원 확인 필요 · people_sync_hidden — 숨긴 확인 필요 줄 · people_sync_run — 임직원 자동 반영 실행 · security_pledge — 보안 서약 기록 · training_completion — 보안 교육 이수 기록 · training_sync_run — 보안 교육 이수 · 서약 자동 수집 실행 · training_sync_unknown — 자동 수집에서 등록되지 않은 이메일 |
| `02-data-model-account.md` | software — 소프트웨어 · software_review — 도입 소프트웨어 보안 검토 기록 · license_plan — 라이선스 플랜 · plan_seat_month — 플랜의 월별 시트 · 단가 · software_account — 계정 · seat_sync_connection — 업무 도구 연결 정보 · seat_sync_run — 업무 도구 시트 수집 실행 · seat_sync_sku — 공급자 라이선스(SKU)와 플랜 연결 · seat_sync_email_link — 연결을 기억한 이메일 · seat_sync_unmatched — 확인 필요 공급자 할당 · unlisted_app — 원장에 없는 업무 도구 · unlisted_app_run — 원장에 없는 업무 도구 수집 실행 · account_request — 할당·해제 요청 · job_default_plan — 직무 기본 라이선스 · shared_account_access — 공용계정 접근 가능자 |
| `02-data-model-cost.md` | contract — 계약 · contract_security — 외부 계약 보안 조항 확인 기록 · contract_target — 계약 대상 · payment — 실제 결제 · fx_rate — 환율 고시 · cpi_rate — 소비자물가 상승률 · cost_accrual — 관리용 월간 비용 |
| `02-data-model-access.md` | user — 시스템 계정 (Better Auth 생성) · login_log — 로그인 이력 · permission_change — 권한 변경 이력 · login_lock — 로그인을 막은 계정 · 권한 그룹 넷 (2026-11-23, 03-decisions U-7) · ip_allowlist — 허용 IP · ip_setting — IP 제한 설정 · ip_restricted_user — IP 제한 대상 (2026-11-24, 03-decisions 7-8) · block — 자동 차단 · device_cookie — 신뢰된 기기 · passkey — 패스키 (Better Auth 패스키 플러그인, 2026-12-23, 03-decisions 13-348 · 리뷰 R-292) · device_key — 등록 기기 (2026-12-23, 03-decisions 13-348 · 리뷰 R-292) · device_code — 기기 등록 코드 (2026-12-23, 03-decisions 13-348 · 리뷰 R-292) · 접근 통제 표는 core 에 둔다 · log_review — 로그 점검 기록 · pi_access_log — 개인정보 접속기록 · access_location — 접속 위치 기록 |
| `02-data-model-core.md` | attachment — 첨부 파일 · notification_log — 알림 발송 이력 · notification_receiver — 알림 수신 계정 · notification_inbox — 알림함 · app_setting — 전역 설정 · slack_connection — Slack 발송 채널 연결 · change_log — 자산 밖의 모든 변경 이력 · user_pref — 개인 설정 · notification_mute — 끈 알림 · import_batch — CSV 가져오기 · import_conflict — 충돌 기록 · stored_file — 파일 저장소 (core) · export_snapshot — 월간 내보내기 · feedback — 의견 |
| `02-data-model-ops.md` | periodic_check — 정기 점검 기록 · periodic_check_target — 정기 점검 대상 판정 기록 · deploy_record — 운영 배포 기록 · os_update_record — 운영 서버 OS 업데이트 적용 기록 · release_check — 공개 버전 목록 확인 상태 |

## 설계 원칙 네 가지

| 원칙 | 내용 |
|---|---|
| 불변 내부 ID | 모든 참조는 `id`(uuid)로 한다. 자산번호·시리얼은 변경될 수 있어 키로 쓰지 않는다 |
| 상태 축 분리 | 운영·사고·점검을 각각 다른 컬럼에 둔다. "사용 중이면서 실사 미확인"이 동시에 성립한다 |
| 계약 분리 | 계약은 자산 외부에 있다. 계약 하나가 자산 여러 대를 포함한다 |
| 비용 이중 기록 | 실제 지출(`payment`)과 관리용 월간 비용(`cost_accrual`)은 다른 숫자다 |

## 보관 기간 정리

> 2026-12-17 현행화(기획 후보 P-21) — 표마다 흩어져 있던 보관 문장을 이 테이블에 모았다. 삭제하는 작업의 이름 · 처리는 05-operations "보관 기간 정리 작업" 이 정본이다.

| 대상 | 기간 |
|---|---|
| 자산 이력 | 3년 |
| 변경 이력(`change_log`) | 3년 — 보관 기간 정리 행(`*_PURGE`)은 남긴다 |
| 운영 배포 기록(`deploy_record`) | 3년 — 변경 이력과 같다. 변경 이력 정리 작업이 함께 삭제한다(13-304 ②) |
| 원장에 없는 업무 도구 수집 실행(`unlisted_app_run`) | 1년 — 작업 `unlisted-apps-run-cleanup`(리뷰 R-301). 모인 앱 행(`unlisted_app`)은 판정 기억이라 삭제하지 않는다 |
| 업무 도구 시트 수집 실행(`seat_sync_run`) | 1년 — 작업 `seat-sync-run-cleanup`(리뷰 R-293). 확인 필요 줄(`seat_sync_unmatched`)은 실행마다 다시 쓴다 |
| 클라우드 계정별 달 금액(`cloud_bill`) · 계정(`cloud_account`) | **삭제하지 않는다** — 계정 하나에 한 해 12행. 계약 월별 금액의 "자동" 근거(리뷰 R-288). 사용료 수집 실행 행(`cloud_sync_run` kind `BILL`)은 위 대조 실행과 함께 1년 |
| 서버 OS 업데이트 적용 기록(`os_update_record`) | **삭제하지 않는다** — 한 해 열 몇 행, 정기 점검 기록과 같은 증적(13-312) |
| 권한 변경 (그룹·개별 권한·공개 범위 포함) | 5년 |
| 할당·해제 요청 | 3년 |
| 의견(닫힌 것 — 완료 · 반려, 마지막으로 변경된 날부터) | 3년 |
| 로그인 이력 | 1년 |
| 알림 기록(`notification_log`) | 1년 |
| 접속 위치 기록(`access_location`) | 1년 (13-257) |
| PC 보안 상태 수집 실행(`endpoint_collect_run`) | 1년 (13-278). `endpoint_status` 는 자산당 한 줄이라 삭제하지 않는다 |
| 클라우드 목록 대조 실행(`cloud_sync_run`) | 1년 (13-280). `cloud_resource` · `cloud_missing` · `cloud_map`(13-350) 은 매일 변경해 쓰므로 따로 삭제하지 않는다 |
| 보안 교육 이수 · 서약 자동 수집 실행(`training_sync_run`) | 1년 (13-290). `training_sync_unknown` 은 수집마다 다시 쓰므로 따로 삭제하지 않는다 |
| 월간 내보내기 | 5년 |
| 원본 CSV | 1개월 (지금은 DB `stored_file`, 나중에 S3) |
| 가져오기 묶음·충돌 기록 | 적용 뒤 3개월 — 되돌리기 기간과 같다. 적용하지 않은 묶음은 올린 뒤 3개월 |
| 되돌리기 | 3개월 · 최대 3개 버전 |
| 로그 점검 · 정기 점검 기록(`log_review` · `periodic_check`) | **삭제하지 않는다** — 한 해 약 40행, 심사 때 지난 해 점검 기록을 보여야 한다(13-241 · 13-249) |
| 네트워크 구성도 버전(`network_map_version`) | **삭제하지 않는다** — 버전 이력이 증적(13-253) |
| 플랜의 월별 시트 · 단가(`plan_seat_month`) | **삭제하지 않는다** — 관리용 월간 비용(`cost_accrual`)과 같다(2026-12-01, 03-decisions 13-121 ③) |

## 언제 무엇을 스키마에 넣나

**단계별로 추가한다.** 미리 만들어 두지 않는다. Prisma 는 나중 테이블 추가 비용이 거의 없고, 쓰지 않을 테이블을 미리 만들면 마이그레이션 이력만 복잡해진다.

| 단계 | 추가할 테이블 | 누적 |
|---|---|---|
| 1 골격 | asset, asset_event, person, org, login_log, permission_change, ip_allowlist, ip_setting, attachment, notification_log, person_disposal, app_setting (12) | 12 |
| 2 첫 모듈 | classification, attr_def (2) | 14 |
| 3 자산 기본 | job_role, change_log (2) | 16 |
| 4 소프트웨어·비용 | software, license_plan, software_account, shared_account_access, contract, contract_target, payment, cost_accrual, fx_rate (9) | 25 |
| 5 지원 종료 | os_eol, hw_support, eol_review (3) | 28 |
| 6 접근 통제 | block, device_cookie (2) | 30 |
| 7 운영 기능 | audit_round, audit_item, import_batch, import_conflict, stored_file (5) | 35 |
| 8 증적 | export_snapshot (1) | 36 |
| 묶음 E 알림함 | notification_receiver, notification_inbox (2) | 38 |
| 묶음 F 파기 | login_lock (1) | 39 |
| 단계 U 화면 개편 | perm_group, perm_group_grant, user_perm_group, user_perm_grant, user_pref, notification_mute, account_request, job_default_plan, ip_restricted_user (9) | 48 |
| 리뷰 R-46 의견 보내기 | feedback (1) | 49 |
| 리뷰 R-38 플랜 단가 기준 비용 | plan_seat_month (1) | 50 |
| 13-189 물가 상승률 | cpi_rate (1) | 51 |
| 13-241 로그 점검 (리뷰 R-177) | log_review (1) | 52 |
| 13-249 정기 점검 (리뷰 R-188) | periodic_check (1) | 53 |
| 13-253 네트워크 구성도 (리뷰 R-191) | network_map_version (1) | 54 |
| 13-257 접속 위치 기록 (리뷰 R-195) | work_location, access_location (2) | 56 |
| 13-278 PC 보안 상태 (리뷰 R-231) | endpoint_status, endpoint_collect_run (2) | 58 |
| 13-280 클라우드 목록 대조 (리뷰 R-233) | cloud_resource, cloud_missing, cloud_sync_run (3) | 61 |
| 13-290 보안 교육 이수 · 서약 자동 수집 (리뷰 R-244) | training_sync_run, training_sync_unknown (2) | 63 |
| 13-348 동시 로그인 · 멀티 디바이스 (리뷰 R-292) | device_key, device_code (2) | 65 |

Better Auth 가 만드는 `user` `session` `account` `verification` 은 단계 1 에서 CLI 가 추가하며 위 숫자에 포함하지 않는다. 패스키 플러그인의 `passkey` 도 같다(리뷰 R-292). 머리의 62개는 이 테이블의 누적 61개에 `user` 를 더한 것이다(2026-12-17 13-253 행 누락을 함께 바로잡음)(2026-12-14 `cpi_rate` 누락을 바로잡음 — `docs/survey/model-survey.md`). `stored_file` 은 단계 7 에서 추가했다 — CSV 원본을 DB 에 두기로 했기 때문이다.

단계 1 에 `ip_allowlist` 와 `ip_setting` 이 들어가는 이유는 `proxy.ts` 가 그것을 읽기 때문이다. 화면은 단계 6 에서 만든다.
