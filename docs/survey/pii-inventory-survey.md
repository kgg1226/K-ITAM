# K-ITAM 이 스스로 다루는 개인정보 목록 — 조사 v0.2

> v0.2 · 2026-12-19 · 개발 실행(기획 걸음) · 빈 곳 2 · 3 코드 대조(5절) → 기획 판단 13-275 · 지적 R-225
> v0.1 · 2026-12-19 · 결정 보드 예약(기획 P-47) · 문서만, 화면 변경 없음

## 1. 왜 보나

증적 대응표(`isms-evidence-map.md`)의 3장 줄은 3.4.1 · 3.4.2(퇴사자 파기) 하나뿐이다. 심사에서는 "이 시스템이 어떤 개인정보를, 왜, 얼마나 오래 들고 있고, 누가 보며, 어떻게 지우는가" 를 한 장으로 묻는다(ISMS-P 3.1.1 수집 · 3.2.x 보유 · 이용 현황 관리 · 3.4.1 파기 — 번호 대응은 [불확실], 심사 준비 때 KISA 안내서 원문 대조). 설계 문서에는 표마다 흩어져 있고 한 장으로 모은 곳이 없다.

## 2. 목록 (설계 문서 기준)

| 표 · 칸 | 무엇 | 어디서 들어옴 | 왜 | 보관 | 지우는 방법 | 근거 |
|---|---|---|---|---|---|---|
| `person` email · name · title · orgId · jobRoleId · workLocationId | 임직원 기본 정보 | 담당자 입력 · 임직원 CSV(13-240) | 자산 · 라이선스 배정, 보안 등급 | 퇴사 처리 때 `retainUntil` 을 정함 | 기한이 지나면 매일 알림 → 사람이 파기, 이름 · 이메일을 가리고 직책 · 근무지를 비움(`person_disposal` 기록) | 02-data-model person · 05-operations 보관 표 · 03-flows 18 |
| `user` name · email | 로그인 계정 | 관리자 생성 | 로그인 · 권한 | 지우지 않음(퇴사자 로그인 이력이 남아야 함) | 계정 잠금 · 세션 끊기만 | 02-data-model user |
| `session` ipAddress · userAgent | 로그인 세션 | 로그인 때 자동 | 유휴 30분 세션 | 로그아웃 · 잠금 · 회수 때, 그리고 같은 브라우저가 만료 뒤 다시 올 때만 지움 — 돌아오지 않는 세션은 남음(5절) | 위와 같음 → R-225 정리 작업 | lib/auth.ts `expiresIn` |
| `login_log` attemptedId · ip · userAgent | 로그인 이력 | 로그인 시도마다 자동 | 2.9.4 · 2.9.5 접속 기록 | 1년 | `login-log-cleanup` 매일, 지운 건수를 `change_log` 에 | 05-operations 보관 표 · 13-268 |
| `access_location` ip · country · city | 접속 위치 | 로그인 성공마다 자동(기능이 켜졌을 때) | 근무지 밖 접속 확인 | 1년 | `access-location-cleanup` | 13-257 |
| `device_cookie` label · lastSeenAt | 신뢰된 기기(브라우저 · OS 이름) | 로그인 성공 때 자동 | 새 기기 알림 | **정리 작업 없음**(5절에서 확인) | 없음 → R-225 마지막 사용 1년 | 02-data-model device_cookie |
| `block` ip · userId | 자동 차단 | 실패 누적 때 자동 | 무차별 대입 방어 | 해제해도 행은 남음, 정리 작업 없음(5절에서 확인) | 없음 → R-225 해제 뒤 1년 | 02-data-model block |
| `notification_log` 본문 | 알림 기록(이름 · 이메일이 들어갈 수 있음) | 알림마다 자동 | 발송 증적 | 1년 | `notification-cleanup` | 05-operations |
| `change_log` · `asset_event` 전후 값 | 변경 이력(이름이 들어갈 수 있음) | 변경마다 자동 | 2.9.4 변경 기록 | 3년 | 각 정리 작업 | 05-operations |
| `feedback` 본문 · 작성자 | 의견 | 사용자 입력 | 개선 요청 | 닫힌 뒤 3년 | `feedback-cleanup` | 13-116 |
| CSV 원본(`import_batch.fileKey`) | 올린 파일(임직원 CSV 는 이름 · 이메일) | 담당자 업로드 | 가져오기 미리보기 · 되돌리기 | 1개월 | `import-cleanup` | 05-operations |
| 월간 내보내기 묶음 | 위 기록의 사본 | 매월 자동 | 심사 증적 | 5년 | `export-cleanup` | 05-operations |
| 백업 덤프 | DB 전체 사본 | 매일 자동 | 복구 | 30일(서버) · S3 수명 주기 | 자동 만료 | 05-operations · 08-cloud |

누가 보는지(열람 권한)는 07-permissions 의 화면별 권한을 따른다 — 이 표에 다시 적지 않는다.

## 3. 빈 곳

1. **목록이 한 장으로 없다.** 위 표를 증적 문서로 둘 자리가 없다 — 3장 증적 줄이 3.4.1 · 3.4.2 하나뿐.
2. **`device_cookie` · `block` 에 보관 기간이 없다.** 브라우저 · OS 이름과 마지막 사용 시각, IP 가 기한 없이 남는다(5절 확인).
3. **만료된 `session` 행이 남는다.** 브라우저를 닫고 돌아오지 않은 세션의 IP · User-Agent 가 기한 없이 남는다(5절 확인).
4. **백업 덤프 안의 파기 대상.** 파기한 사람의 이름이 백업 보관 기간 동안 덤프에 남는다 — 파기 절차에 "백업은 보관 기간이 지나면 사라짐" 한 줄이 필요한지 [불확실].

## 4. 다음 걸음

- 빈 곳 2 · 3 을 코드로 대조해 사실을 확정한다(문서만).
- 확정되면 기획 판단으로 지적을 연다 — 후보: ① 05-operations 에 "K-ITAM 이 다루는 개인정보" 절(이 표) ② 보관 표에 `device_cookie` · `block` · 끝난 `session` 줄과 정리 작업 ③ 증적 대응표 3.1.1 · 3.2.x 줄. 화면이 바뀌지 않으므로 보드는 필요 없을 것으로 본다(기간 값을 운영자에게 물을지는 디자인 상의 뒤 판단).

## 5. 코드 대조 (v0.2, 2026-12-19 main 기준)

| 표 | 지우는 곳 | 결과 |
|---|---|---|
| `session` | `core/app/access/session.ts`(로그아웃) · `lock.ts`(잠금 · 회수) · `admin.ts`(권한 회수 · 최고 관리자 해제) · `recover.ts`(복구) 의 `session.deleteMany`. Better Auth 1.7.16 `getSession` 은 **만료된 세션 쿠키를 들고 다시 온 요청**에서만 그 행을 지움(`dist/api/routes/session.mjs`) | 브라우저를 닫거나 쿠키가 지워진 세션은 만료(최대 8시간) 뒤에도 행이 남음. 만료 세션을 지우는 작업은 `core/slots.ts` · 모듈 `jobs` 어디에도 없음 |
| `device_cookie` | `core/app/access/sign-in.ts` 는 만들기 · `lastSeenAt` 갱신만. `deleteMany` · `delete` 없음 | 기기가 쌓이기만 함. `login_log.device_id` 는 `ON DELETE SET NULL`(마이그레이션 `20261107052928_access_control`) — 그러나 앱 역할은 `login_log` 를 UPDATE 할 수 없으므로(13-268) **로그인 이력이 아직 가리키는 기기 행을 지우면 거절됨**. 마지막 사용(`lastSeenAt`)이 1년 + 하루 지난 기기만 지우면, 그 기기를 가리키는 로그인 이력은 이미 `login-log-cleanup` 으로 지워져 있다(로그인마다 `lastSeenAt` 을 갱신하므로 그 기기의 로그인 이력은 모두 `lastSeenAt` 이전) |
| `block` | `modules/ip-guard/service.ts` 는 해제(`releasedAt` 기록) · 영구 전환만. 지우는 곳 없음 | 해제된 차단 행이 쌓임. 해제 · 영구 전환은 `change_log`(`BLOCK_RELEASE` · `BLOCK_PERMANENT`, 3년)에 따로 남으므로 차단 행을 지워도 증적은 남음. 해제되지 않은 차단 · 영구 차단은 지금 효력이 있으므로 지우지 않음 |

### 기획 판단(13-275 · R-225)

- 기준은 이미 정한 로그인 이력 보관 1년(02-data-model `login_log`)을 따른다 — 같은 로그인 흐름에서 생기는 IP · User-Agent 이므로 더 길게 둘 이유가 없다. 새 화면 · 새 조작이 없으므로 결정 보드는 만들지 않는다.
  - `session` — 만료(`expiresAt`)가 지난 행을 매일 지운다. 세션은 기록이 아니라 상태이므로 보관 기간이 없다.
  - `device_cookie` — 마지막 사용이 1년 지난 행을 매일 지운다(위 순서 때문에 로그인 이력 정리보다 늦은 기준).
  - `block` — 해제된 뒤 1년 지난 행을 매일 지운다. 해제되지 않은 차단 · 영구 차단은 남긴다.
- 지운 건수 · 기준일을 `change_log` 에 남기는 것은 다른 정리 작업과 같다.
- 빈 곳 1(한 장 목록)은 05-operations 에 "K-ITAM 이 다루는 개인정보" 절로 R-225 개발 PR 이 이 표를 옮겨 적고, 빈 곳 4(백업 안 파기 대상)는 그 절에 "파기한 값은 백업 보관 기간(서버 30일 · S3 수명 주기)이 지나면 백업에서도 사라진다" 한 줄로 둔다.
