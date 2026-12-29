# 05 운영 — 환경 변수와 비밀

> v1.2 · 2026-12-29 · `INTUNE_*` 를 비우면 화면의 Microsoft 연결 값을 쓴다(13-383 ③ · 리뷰 R-316) · v1.1 문체 정리(03-decisions 13-384) · `05-operations.md` 에서 분리했다(03-decisions 13-382). 다른 절의 위치는 그 문서의 "문서 구성" 표에 있다.

## 환경과 비밀

| 구분 | 개발 | 검증 | 운영 |
|---|---|---|---|
| 실행 | 로컬 Compose (DB 만) | 클라우드 작업 환경 | EC2 Compose (전체) |
| 비밀 | `.env.local` | 환경변수 (영속 안 함) | `.env` 권한 600 |
| 로그인 | 로컬 계정 | 로컬 계정 | SSO + 로컬 최고 관리자 비활성 보존 |
| 알림 | 콘솔 | 콘솔 | 메신저(설치처가 선택) |
| 백업 | 없음 | 없음 | S3 |

**제보 저장소 `FEEDBACK_REPO`**(2026-12-01, 03-decisions 13-129 · 리뷰 R-55 — 값은 아래 "설치처 설정값" 표가 정본) — 비밀이 아닌 환경 변수, `owner/name` 형식. 설치본이 자기 저장소로 변경할 수 있고, **`off` 면 의견함의 Git 작업 · 비공개 신고 버튼을 잠근다**(의견 보내기 · 의견함은 그대로). **비면 기본값 `kgg1226/K-ITAM-feedback`**(13-137 — 운영자가 만든 공개 제보 저장소). 외부로 나가는 주소는 06-tech-choices "바깥 주소 허용 목록" 만이다(13-130 ④).

### 설치처 설정값 (2026-12-22, 03-decisions 13-292 · 리뷰 R-246)

**설치처가 `.env` 에 기재하는 값의 정본은 이 표다.** 예시 파일 `deploy/env.example` 과 운영 배포 설정 `deploy/compose.yml` 이 이 표를 따른다. 값을 추가하는 지적은 이 표 · 예시 파일 · 배포 설정을 함께 수정한다. 테스트 `tests/arch/install-settings.test.ts` 가 셋과 앱 코드가 읽는 값을 대조한다 — 앱이 읽는데 예시 파일이나 앱 컨테이너에 없는 값, 예시 파일에 있는데 이 표에 없는 값을 잡는다. 비밀값은 `.env`(권한 600)와 오프라인 사본에만 두고 로그 · 화면 · 오류 메시지에 남기지 않는다(절대 규칙 9). 비밀값을 변경하는 법은 아래 "비밀값 교체".

| 이름 | 묶음 | 필수 | 기본값 | 비우면 | 비밀 | 근거 |
|---|---|---|---|---|---|---|
| `LEDGER_HOST` | 필수 | 예 | — | 배포가 멈춘다. 접속 주소 · 인증서 이름 · 로그인 되돌림 주소가 모두 이 값이다 | 아니오 | 13-243 · 13-244 |
| `BETTER_AUTH_SECRET` | 필수 | 예 | — | 앱이 기동되지 않는다 | 예 | 13-265 |
| `DATA_ENCRYPTION_KEY` | 필수 | 예(배포가 채움) | base64 32바이트 | 첫 배포가 만든다(`ops/db-roles.sh`). 수동으로 비우거나 변경하면 저장한 클라우드 접근 키를 열지 못해 사용료 수집이 실패한다 — 변경할 때는 `rotate-secret.sh data-key` | 예 | 13-342 ④ · 리뷰 R-288 |
| `DATA_ENCRYPTION_KEY_PREVIOUS` | 필수 | 아니오 | — | 평소에는 비어 있다. `rotate-secret.sh data-key` 가 다시 잠그는 동안만 앞 키를 넣었다가 비운다 | 예 | 리뷰 R-288 |
| `POSTGRES_USER` · `POSTGRES_PASSWORD` · `POSTGRES_DB` | 필수 | 예 | `ledger` · — · `ledger` | DB 가 기동되지 않는다. 비밀번호는 영숫자만 | 비밀번호만 | 13-268 |
| `DB_APP_USER` · `DB_APP_PASSWORD` · `DB_BACKUP_USER` · `DB_BACKUP_PASSWORD` | 필수 | 예(배포가 채움) | `ledger_app` · 영숫자 48자 · `ledger_backup` · 영숫자 48자 | 첫 배포가 채운다 | 비밀번호만 | 13-268 |
| `ACME_DNS_PROVIDER` | 인증서 | 예 | — | acme 가 이유를 말하고 멈춘다(인증서 없음 → nginx 가 기동되지 않음). `route53` · `cloudflare` | 아니오 | 13-243 · 13-244 |
| `ACME_EMAIL` | 인증서 | 아니오 | — | 인증 기관에 연락처를 남기지 않는다 | 아니오 | 13-244 |
| `CF_DNS_API_TOKEN` | 인증서 | cloudflare 일 때 | — | 인증서를 받지 못한다 | 예 | 13-244 |
| `AWS_HOSTED_ZONE_ID` | 인증서 | route53 일 때 | — | 인증서를 받지 못한다 | 아니오 | 13-244 |
| `BACKUP_TARGET` | 백업 | 예 | `s3` | `s3`. 그 밖의 값이면 backup 이 멈추고 경보 | 아니오 | ⑫ · `05-operations-recovery.md` "백업" |
| `BACKUP_S3_URI` · `BACKUP_S3_REGION` | 백업 | `s3` 일 때 | — | backup 이 멈추고 경보 | 아니오 | ⑫ · 08-cloud |
| `BACKUP_S3_ENDPOINT` | 백업 | S3 호환 저장소일 때 | — | AWS S3 로 보낸다 | 아니오 | ⑫ |
| `AWS_ACCESS_KEY_ID` · `AWS_SECRET_ACCESS_KEY` | 백업 · 인증서 | AWS 밖일 때만 | — | 인스턴스 역할로 받는다(AWS) | 예 | 08-cloud · 13-244 |
| `BACKUP_LOCAL_PATH` | 백업 | `local` 일 때 | `./run/backups` | 서버 디스크 안에 누적된다 — 다른 디스크 · NAS 로 변경한다 | 아니오 | ⑫ |
| `MESSENGER` | 공급자 선택 | 아니오 | `slack` | Slack 형식으로 보낸다. `slack` · `teams` · `google-chat` | 아니오 | 13-281 · R-234 |
| `MESSENGER_WEBHOOK_URL` | 공급자 선택 | 아니오 | — | 운영 경보는 서버 기록(`run/ops/alerts.log`)에만, 앱 알림은 관리자 설정 › 외부 연동의 웹훅 주소 · 알림함에만 | 예 | 13-147 · 13-281 |
| `SLACK_WEBHOOK_URL` | 공급자 선택(예전 이름) | 아니오 | — | 위 줄의 예전 이름. 새로 적을 때는 위 줄 | 예 | R-234 |
| `OIDC_ISSUER` · `OIDC_CLIENT_ID` · `OIDC_CLIENT_SECRET` | 공급자 선택 | 아니오 | — | 하나라도 비면 회사 계정 로그인이 꺼진다(로컬 계정 그대로) | 비밀값만 | 13-282 |
| `OIDC_PROVIDER_NAME` | 공급자 선택 | 아니오 | 공급자 주소의 호스트 | 접속 보안 상태 줄에 호스트를 보인다 | 아니오 | 13-282 |
| `ENDPOINT_PROVIDER` | 공급자 선택 | 아니오 | — | PC 보안 상태를 수집하지 않고 그 줄을 그리지 않는다. `intune` · `jamf` | 아니오 | 13-278 |
| `INTUNE_TENANT_ID` · `INTUNE_CLIENT_ID` · `INTUNE_CLIENT_SECRET` | 공급자 선택 | 아니오(`intune` 일 때 셋 다 비우면 관리자 설정 › 외부 연동 "Microsoft" 줄의 값 — 05-operations "Microsoft 연결 하나") | — | 하나라도 있으면 `.env` 가 먼저다. 셋 중 빈 것이 있으면 수집이 `CONFIG` 로, 틀리면 `AUTH` 로 실패하고 경보 | 비밀값만 | 13-278 · 13-383 ③ |
| `JAMF_URL` · `JAMF_CLIENT_ID` · `JAMF_CLIENT_SECRET` | 공급자 선택 | `jamf` 일 때 | — | 수집이 실패하고 경보. 주소는 `https://` 만 | 비밀값만 | 13-278 |
| `CLOUD_PROVIDER` | 공급자 선택 | 아니오 | — | 클라우드 목록을 대조하지 않고 메뉴 · 태그 · 원을 그리지 않는다. 지금은 `aws` 만 | 아니오 | 13-280 |
| `CLOUD_AWS_REGION` | 공급자 선택 | `aws` 일 때 | — | 대조가 실패하고 경보 | 아니오 | 13-280 |
| `CLOUD_AWS_VIEW_ARN` · `CLOUD_AWS_ROLE_ARN` | 공급자 선택 | 아니오 | — | 기본 보기 · 같은 계정만 본다 | 아니오 | 13-280 |
| `TRAINING_PROVIDER` | 공급자 선택 | 아니오 | — | 보안 교육 이수를 수집하지 않고 외부 연동 줄은 "연동 안 됨". 지금은 `xapi` 만 | 아니오 | 13-290 · R-244 |
| `XAPI_LRS_URL` · `XAPI_LRS_KEY` · `XAPI_LRS_SECRET` · `XAPI_COURSE_ID` | 공급자 선택 | `xapi` 일 때 | — | 수집이 `CONFIG` 로 실패하고 경보. 주소는 `https://` 만(LRS 의 xAPI 끝점, 끝 `/statements` 없이). 과정 식별자는 LMS 가 보내는 활동 IRI | 비밀값만 | 13-290 · R-244 |
| `PLEDGE_PROVIDER` | 공급자 선택 | 아니오 | — | 보안 서약을 수집하지 않고 외부 연동 줄은 "연동 안 됨". 지금은 `docusign` 만 | 아니오 | 13-290 · R-244 |
| `DOCUSIGN_AUTH_HOST` | 공급자 선택 | 아니오 | `account.docusign.com` | 운영 계정. 테스트 계정이면 `account-d.docusign.com`(그 밖의 값은 `CONFIG` 실패) | 아니오 | 13-290 · R-244 |
| `DOCUSIGN_INTEGRATION_KEY` · `DOCUSIGN_USER_ID` · `DOCUSIGN_ACCOUNT_ID` · `DOCUSIGN_PRIVATE_KEY` · `DOCUSIGN_PLEDGE_SUBJECT` | 공급자 선택 | `docusign` 일 때 | — | 수집이 `CONFIG` 로 실패하고 경보. 개인 키는 PEM(줄바꿈은 `\n`), 앱에 `signature impersonation` 동의가 있어야 한다. 제목 글자가 든 봉투만 서약으로 본다 | 개인 키만 | 13-290 · R-244 |
| `KOREAEXIM_API_KEY` | 외부 조회 키 | 아니오 | — | 환율을 수집하지 않는다 — 계약의 환율 칸을 사람이 기재한다 | 예 | `05-operations-deploy.md` "환율 수집" |
| `ECOS_API_KEY` | 외부 조회 키 | 아니오 | — | 소비자물가를 수집하지 않는다 — 소프트웨어의 "내년 예상 인상률" 을 사람이 기재한다 | 예 | 13-189 · `05-operations-deploy.md` "소비자물가 수집" |
| `FEEDBACK_REPO` | 제품 동작 | 아니오 | `kgg1226/K-ITAM-feedback` | 제품 제보 저장소. `off` 면 의견함의 Git 작업 · 비공개 신고를 잠근다(의견 보내기 · 의견함은 그대로) | 아니오 | 13-129 · 13-137 |
| `ACCESS_GEO_CSV` | 제품 동작 | 아니오 | — | 접속 위치를 판정하지 않는다 | 아니오 | 13-257 · R-195 |
| `LOGIN_SPRAY_MIN_IPS` · `LOGIN_SPRAY_MIN_FAILS` | 제품 동작 | 아니오 | `5` · `10` | 기본값으로 판정한다. 한 아이디에 최근 1시간 서로 다른 IP 몇 곳 · 실패 몇 회부터 "분산 대입 의심" 을 알릴지 — 사무실 NAT 뒤 인원이 많으면 올린다. 1 이하 · 숫자가 아니면 기본값 | 아니오 | 13-311 · 03-flows 17 |
| `VIOLATION_ACTION_DAYS` | 제품 동작 | 아니오 | `7` | 기본값으로 판정한다. 보안 위반이 탐지 뒤 며칠 해소되지 않으면 "조치 필요" 탭 · 오늘 할 일 원에 올릴지 — 1~90 밖 · 숫자가 아니면 기본값 | 아니오 | 13-325 · 03-flows 46 |
| `UPDATE_CHECK` | 제품 동작 | 아니오 | `kgg1226/K-ITAM` | 공개 버전 목록을 읽을 저장소(`owner/name`). `off` 면 업데이트 확인을 하지 않는다(외부 접속을 차단한 설치처) — 관리자 설정 › 외부 연동 "연결 안 됨", 보안 수정 원도 그리지 않는다. 형식이 틀리면 `off` 로 본다 | 아니오 | 13-315 ④ · `05-operations-deploy.md` "버전 내기와 업데이트 확인" |
| `HEARTBEAT_URL` · `BACKUP_HEARTBEAT_URL` | 감시 | 아니오 | — | 감시 신호를 보내지 않는다 — 서버 멈춤 · 백업 실패를 외부에서 알 수 없다 | 예(주소에 키) | 13-287 · `05-operations-recovery.md` "감시 신호가 끊겼을 때" |

**운영 경보 기준은 설정으로 열지 않는다**(13-292 — 1인 운영 기본값으로 충분하고 변경할 일이 드물다. 변경할 필요가 생기면 그때 지적을 연다). 스크립트 안 기본값이다 — 디스크 사용률 80%(`check.sh`) · 인증서 남은 날 30일(`check.sh`) · 서버 시계 오차 1초(`ops/time-check.sh`) · 서버에 남기는 덤프 30일(`deploy.sh` 의 `DUMP_KEEP_DAYS`).

**배포가 만드는 값**(예시 파일에 없다) — `DATABASE_URL`(앱 역할 이름 · 비밀번호로 만든다) · `BETTER_AUTH_URL`(`https://` + `LEDGER_HOST`) · `SCHEDULER`(`on`). **개발 · 검증 전용**(운영 예시에 넣지 않는다) — `NODE_ENV` · `NEXT_RUNTIME` · `VERCEL` · `FILE_STORE`(`db` 만 구현) · `DEMO_MODE` · `DEMO_ADMIN_*` · `E2E_*` · `SEED_ADMIN_PASSWORD`(처음 설치 때 한 번, 아래 "비밀값 교체").

### DB 접속 역할 (2026-12-19, 03-decisions 13-268 · 리뷰 R-218)

앱과 백업이 DB 초기 관리자(superuser)로 접속하지 않는다. 역할 셋을 두고, 앱 · 백업 역할은 `deploy.sh` 가 처음 실행될 때 만든다(`ops/db-roles.sh` — 이름 · 영숫자 48자 비밀번호를 `.env` 에 채우고, 배포마다 마이그레이션 앞 · 뒤로 권한을 다시 설정한다). 역할 이름 · 비밀번호는 설치마다 달라 마이그레이션에 기재하지 않는다.

| 역할 | `.env` 변수 | 사용처 | 권한 |
|---|---|---|---|
| 소유 | `POSTGRES_USER` · `POSTGRES_PASSWORD` | 마이그레이션(`deploy.sh` 2) · 배포 전 덤프 · 복구(`restore.sh`) · 역할 관리 | postgres 이미지의 초기 관리자. 상시 실행되는 컨테이너는 쓰지 않는다 |
| 앱 | `DB_APP_USER` · `DB_APP_PASSWORD` | app-blue · app-green | 일반 표 조회 · 쓰기 · 삭제. **기록 표 `asset_event` · `change_log` · `login_log` · `deploy_record`(13-304) · `os_update_record`(13-312) · `pi_access_log`(13-289) 는 INSERT · SELECT 만** — 보관 기간 정리는 정리 함수 `ledger_purge_log` 실행 권한으로만. `_prisma_migrations` 는 없음. superuser · DB 생성 · 역할 생성 없음 |
| 백업 | `DB_BACKUP_USER` · `DB_BACKUP_PASSWORD` | backup(매일 덤프) | 읽기만(`pg_read_all_data` — 뒤에 생기는 표도 따로 권한 없이 읽는다) |

정리 함수 `ledger_purge_log(표, 기준일)` 는 소유 역할이 만든 `SECURITY DEFINER` 함수다(마이그레이션 `20261219070000_log_purge_function`). 표 이름은 허용 목록 셋만 받고, 기준일보다 이른 줄만 삭제하며 `change_log` 의 `_PURGE` 줄은 남긴다. 기준일이 표의 보관 기간(로그인 이력 1년 · 자산 이력 · 변경 이력 3년)보다 최근이면 거절한다 — 앱 역할이 유출되어도 보관 기간 안의 기록은 삭제할 수 없다(보관 기간을 변경하면 앱 상수와 함수를 함께 변경하고, DB 테스트가 둘을 대조한다). `search_path` 를 함수 안에서 고정한다. 복구는 덤프의 권한을 복원하지 않고(`--no-acl`) 복원한 뒤 역할 권한을 다시 부여해 확인한다. 개발 · 테스트 DB 는 소유 역할로 실행되고, 역할 구성은 DB 테스트 `tests/app/db-roles.db.test.ts` 가 같은 스크립트로 만들어 확인한다(ISMS-P 2.6.4 증적 — 역할별 권한 목록과 거절 테스트).

비밀 관리 서비스를 쓰지 않는다. 운영자 한 명, 서버 한 대이므로 파일 권한과 디스크 암호화로 같은 수준이 나오고 장애 시 의존 대상이 하나 줄어든다. 교체 주기는 연 1회 또는 담당자 변경 시.

### 운영자 교체 (2026-12-19, 03-decisions 13-274 · 리뷰 R-224)

K-ITAM 은 1인 운영이라 운영 권한이 한 사람에게 있다. 운영자가 변경되면 아래를 **이 순서대로** 한다(조사 `docs/survey/operator-handover-survey.md`). 새 운영자가 먼저 접속한 뒤 이전 운영자를 제외한다 — 순서를 반대로 하면 아무도 접속할 수 없는 시점이 발생한다.

| 순서 | 항목 | 작업 |
|---|---|---|
| 1 | AWS | 새 운영자 IAM 사용자 · MFA 등록(08-cloud 권한 표). 루트 계정은 쓰지 않는다 |
| 2 | GitHub | 저장소 관리자 추가(또는 소유 이전), Actions 배포 변수 확인 |
| 3 | 서버 접속 | 새 운영자 IAM 사용자에 세션 관리자 정책(셸 문서만, 포트 포워딩 · SSH 문서 거부)을 연결하고, 비상용 키 쌍을 새로 만들어 오프라인 위치에 보관한다(2026-12-22, 13-307 — 08-cloud "서버 접속") |
| 4 | K-ITAM 최고 관리자 | 새 운영자를 최고 관리자로 지정(지정 사유) — 07-permissions |
| 5 | 비밀값 | 아래 "비밀값 교체" 를 모두 실행한다(DB · 로그인 서명 · 외부 연동 키 · DNS 업체 키 · 메신저 웹훅). 새 오프라인 사본을 만들고 이전 사본은 폐기를 확인한다 |
| 6 | 메신저 | 새 운영자를 운영 경보 채널에 넣는다 |
| 7 | 이전 운영자 회수 | AWS 사용자 비활성 · 키 삭제(세션 관리자 접속도 함께 종료된다), GitHub 권한 제거, 이전 비상용 키 쌍을 인스턴스에서 제외하고 오프라인 사본 폐기, K-ITAM 최고 관리자 해제 · 퇴사 처리, 메신저 채널에서 제외한다 |
| 8 | 기록 | 정기 점검 탭 연 1회 "운영 권한 목록 확인" 의 완료 기록을 남긴다 — 교체 직후의 점검 증적을 겸한다 |

**비상 접근 수단.** 운영자가 갑자기 부재할 때 쓸 수단(봉인 계정 · 회사 보관함 등)은 **설치하는 조직이 정한다**(13-244 원칙). 정했으면 그 위치를 이 절 아래 한 줄로 기재한다 — 이 저장소에는 비어 있다.

### 비밀값 교체 (2026-12-18, 03-decisions 13-265 · 리뷰 R-209)

정기 점검 탭(13-249)이 연 1회 "비밀 값 교체" 를 알린다. 1년에 한 번 하는 일이라 매번 처음 하는 일이 되므로, 순서를 사람이 기억하지 않게 **DB · 인증 비밀은 한 명령**으로 둔다(restore.sh 와 같은 이유).

```
bash ops/rotate-secret.sh db        [수행자]    # POSTGRES_PASSWORD(소유 역할)
bash ops/rotate-secret.sh app-db    [수행자]    # DB_APP_PASSWORD(앱 역할)
bash ops/rotate-secret.sh backup-db [수행자]    # DB_BACKUP_PASSWORD(백업 역할)
bash ops/rotate-secret.sh auth      [수행자]    # BETTER_AUTH_SECRET
bash ops/rotate-secret.sh data-key  [수행자]    # DATA_ENCRYPTION_KEY(저장한 클라우드 접근 키를 새 키로 다시 잠근다)
```

| 값 | 사용처 | 변경 시 영향 | 변경 방법 |
|---|---|---|---|
| `POSTGRES_PASSWORD` | 소유 역할 — 마이그레이션 · 복구(13-268) | **`.env` 만 변경하면 다음 배포의 마이그레이션이 실패한다** — postgres 이미지는 데이터 폴더를 처음 만들 때만 이 값을 읽는다 | `rotate-secret.sh db` — 새 값(영숫자 48자) → DB 역할 비밀번호 → `.env` → 배포의 마이그레이션과 같은 길(네트워크 · 비밀번호)로 접속 확인. 상시 실행되는 컨테이너는 다시 만들지 않는다 |
| `DB_APP_PASSWORD` | 앱 역할 — app 의 DB 연결 | `.env` 만 변경하면 접속이 끊긴다 | `rotate-secret.sh app-db` — 새 값 → 앱 역할 비밀번호 → `.env` → 요청을 받는 컨테이너 다시 만듦 → 앱 헬스체크. 역할 변경과 재시작 사이 몇 초는 새 연결이 실패하므로 업무 시간 밖에 한다 |
| `DB_BACKUP_PASSWORD` | 백업 역할 — backup 의 덤프 | `.env` 만 변경하면 다음 백업이 실패한다 | `rotate-secret.sh backup-db` — 새 값 → 백업 역할 비밀번호 → `.env` → backup 다시 만듦 → backup 접속 확인 |
| `BETTER_AUTH_SECRET` | 로그인 쿠키 서명 | **모든 사용자가 다시 로그인한다.** 이 값으로 암호화해 저장하는 데이터는 없다(2단계 인증 · OAuth 토큰 플러그인을 쓰지 않음) — 데이터는 그대로다(R-209 로컬 확인: 교체 전 쿠키의 세션이 없음으로 변경됨) | `rotate-secret.sh auth` — 새 값(base64 32바이트) → `.env` → app 다시 만듦 → 앱 헬스체크 |
| `DATA_ENCRYPTION_KEY` | DB 에 넣는 비밀(클라우드 접근 키 · 업무 도구 연결 정보 · Slack 봇 토큰)의 AES-256-GCM 암호화(리뷰 R-288) | **`.env` 만 변경하면 저장한 접근 키를 열지 못해** 다음 사용료 수집 · 목록 대조가 실패한다(키를 다시 입력하면 복구된다) | `rotate-secret.sh data-key` — 새 값(base64 32바이트) → 앞 값을 `DATA_ENCRYPTION_KEY_PREVIOUS` 에 → app 다시 만듦 → 앱 헬스체크 → 앱 안 `npm run secret:reseal`(앞 키로 열고 새 키로 잠금, 건수만 출력) → 앞 키 비움 → app 다시 만듦. 실패하면 두 값을 원래대로 되돌린다. 2026-12-23 로컬 Docker 실측(step-9-measured "만든 것과 실측" 10): 정상 16초, 실패 때 `.env` · 접근 키 모두 원래 키 그대로. 경보 "되돌렸지만 앱 확인이 실패한다" 인데 앱이 healthy 면 저장한 접근 키가 처음부터 지금 키로 열리지 않는 것이다(낡은 `.env` 사본 등) — 맞는 `.env` 사본으로 키를 되돌리거나, 외부 연동 "AWS 읽기 연결" 에서 접근 키를 다시 입력한다 |
| 클라우드 접근 키(AWS 밖 설치처만, `.env` 가 아니라 DB 에 암호문) | 사용료 수집 · 목록 대조(13-342 ③) | 예전 키는 AWS 에서 비활성 · 삭제하기 전까지 유효하다 | AWS 콘솔에서 같은 IAM 사용자에 새 키 → 관리자 설정 › 외부 연동 "AWS 읽기 연결" [변경](연결 확인 뒤 저장, 변경 사유) → 다음 날 외부 연동 줄 확인 → 예전 키 비활성 · 삭제(08-cloud "읽기 전용 IAM 사용자") |
| Slack 봇 토큰(`.env` 가 아니라 DB 에 암호문, 발송 채널을 선택한 설치처만) | 앱 알림 발송 · 채널 조회(13-389) | 예전 토큰은 Slack 에서 폐기하기 전까지 유효하다. 폐기하면 발송이 실패하고 외부 연동 줄에 표시된다 | Slack 앱에서 새 토큰 → 관리자 설정 › 외부 연동 › 메신저 연결 "Slack 토큰" [변경] → 채널 선택 · 저장 → 테스트 발송 |
| `MESSENGER_WEBHOOK_URL`(이전 이름 `SLACK_WEBHOOK_URL`) | 운영 경보 · 중요 알림 5종 | 예전 주소는 메신저에서 폐기하기 전까지 유효하다 | 메신저에서 새 웹훅(Slack 앱 설정 · Teams 워크플로 · Google Chat 스페이스 설정) → `.env` → app · backup 다시 만듦 → 예전 웹훅 폐기 |
| `HEARTBEAT_URL` · `BACKUP_HEARTBEAT_URL` | backup 컨테이너의 감시 신호(13-287 · 리뷰 R-241, 감시 서비스를 쓰는 설치처만) | 예전 주소는 감시 서비스에서 폐기하기 전까지 유효하다. 틀리면 신호가 닿지 않아 감시 서비스가 신호 중단으로 알린다 | 감시 서비스에서 새 신호 주소 → `.env` → backup 다시 만듦 → 감시 서비스에서 신호 도착 확인(가동 10분 안 · 백업 다음 날) → 예전 주소 폐기 |
| `CF_DNS_API_TOKEN`(cloudflare 설치처) | 인증서 갱신(DNS-01) | 틀리면 다음 갱신(만료 30일 전)이 실패하고 경보 | 새 토큰(그 영역 DNS 편집만) → `.env` → acme 다시 만듦 → 예전 토큰 폐기 |
| `AWS_ACCESS_KEY_ID` · `AWS_SECRET_ACCESS_KEY` | AWS 밖 S3 호환 저장소 · 키를 쓰는 route53 설치처만 | AWS 에서는 비어 있다(08-cloud "장기 액세스 키를 만들지 않는다") | 저장소 콘솔에서 새 키 → `.env` → backup · acme 다시 만듦 → 예전 키 폐기 |
| `KOREAEXIM_API_KEY` | 환율 수집 | 넣은 뒤부터 대상(2026-12-17 지금은 넣지 않음) | 발급처에서 재발급 → `.env` → app 다시 만듦 |
| `OIDC_CLIENT_SECRET` | 회사 계정 로그인(13-282, 켠 설치처만) | 예전 값은 회사 계정 관리 화면에서 폐기하기 전까지 유효하다. 틀리면 회사 계정 로그인이 모두 실패한다(비상용 최고 관리자는 비밀번호로 로그인한다) | 회사 계정 관리 화면의 앱 등록에서 새 비밀값 → `.env` → app 다시 만듦 → 회사 계정으로 한 번 로그인해 확인 → 예전 값 폐기 |
| `INTUNE_CLIENT_SECRET` · `JAMF_CLIENT_SECRET` | PC 보안 상태 수집(13-278, 설치처가 쓰는 공급자 하나) | 예전 값은 관리 프로그램에서 폐기하기 전까지 유효하다. 틀리면 다음 수집이 `AUTH` 로 실패하고 경보 | 관리 프로그램에서 새 비밀값(읽기 전용 권한 그대로) → `.env` → app 다시 만듦 → 다음 날 외부 연동 줄 확인 → 예전 값 폐기. Intune 을 화면의 Microsoft 연결로 쓰는 설치처는 `.env` 가 아니라 외부 연동 "Microsoft" 줄 [연결 정보 변경](13-383 ③) |
| `XAPI_LRS_SECRET` · `DOCUSIGN_PRIVATE_KEY` | 보안 교육 이수 · 서약 자동 수집(13-290) | 예전 값은 LRS · Docusign 에서 폐기하기 전까지 유효하다. 틀리면 다음 수집이 `AUTH` 로 실패하고 경보 | LRS 에서 새 자격 · Docusign 앱에 새 RSA 키 쌍(동의는 그대로) → `.env` → app 다시 만듦 → 다음 날 외부 연동 줄 확인 → 예전 값 폐기 |
| `SEED_ADMIN_PASSWORD` | 처음 설치 때 한 번 | 첫 로그인 때 변경이 강제되므로 교체 대상이 아니다 | — |

- **값은 화면 · 로그 · 기록에 출력하지 않는다.** 스크립트는 새 값을 표준 입력으로만 전달하고(명령줄 · `ps` 에 보이지 않음), DB 역할 변경 세션은 문장 기록을 끈다(postgres 는 오류 난 문장을 기본으로 로그에 기재한다). `.env` 는 같은 권한(600)의 새 파일로 전체를 교체한다.
- **중간에 실패하면 원래 값으로 되돌린다.** 역할 변경이 실패하면 `.env` 를 변경하지 않고 멈춘다. 교체 뒤 확인이 실패하면 DB 역할 · `.env` 를 원래 값으로 되돌리고 다시 실행한 뒤 경보를 보낸다.
- 배포와 겹치지 않게 `deploy.sh` 와 같은 잠금(`run/deploy.lock`)을 쓴다. 요청을 받는 컨테이너(`run/images.env` 의 ACTIVE)가 없으면 하지 않는다.
- **실행 기록**: `run/rotations/rotations.log` 에 한 줄씩 — 시각(UTC) · 수행자 · 변경한 이름 · 결과. 값은 남기지 않는다. 정기 점검 탭의 "비밀 값 교체" 완료 기록과 함께 ISMS-P 2.7.2(암호키 관리) 증적이다.
- **교체한 날 `.env` 오프라인 사본을 새로 만든다**(`05-operations-recovery.md` "백업"). 덤프(`pg_dump`)는 역할 비밀번호를 담지 않으므로 사본이 낡아도 복구는 되지만, 이미 폐기한 외부 값(Slack · DNS 토큰)은 사용할 수 없다.
- Better Auth 의 버전이 있는 비밀(`BETTER_AUTH_SECRETS`, 1.7.16)은 이 값으로 암호화해 저장하는 데이터가 생길 때만 쓴다 — 지금은 필요 없다.

`.env` 는 운영자가 오프라인 사본을 하나 둔다(`05-operations-recovery.md` "백업"). 서버를 새로 세울 때 그것으로 시작하고, 인증서는 acme 컨테이너가 다시 받는다(deploy/README "DNS 설정").

컬럼 암호화는 하지 않는다. 고유식별정보가 없고, 비밀번호는 해시, 전송은 TLS, 저장은 EBS 암호화가 담당한다.

- **비밀번호 해시**(2026-12-19, 03-decisions 13-269 · 13-271 · 리뷰 R-219 · R-221) — scrypt(`lib/password.ts`, Node 내장, 솔트 16바이트 · 키 64바이트). 로그인(Better Auth)과 시드 · 계정 복구가 같은 함수를 쓴다.
  - **저장 형식** `scrypt$N$r$p$솔트hex$키hex` — 매개변수를 해시에 기재해, 목표 값을 변경해도 예전 해시는 기재된 값으로 검증한다. R-221 전 형식 `솔트hex:키hex` 는 N=16384 · r=8 · p=1 로 검증한다. 알 수 없는 형식 · 범위를 넘는 매개변수(N 2^20 · r 32 · p 16 초과)는 계산하지 않고 거절한다.
  - **목표 값** `HASH_TARGET` = N=16384(2^14) · r=8 · p=1. OWASP 최소 권고(N=2^17, 하나에 128MiB)로 올리는 것은 step-9-ec2 6-7 메모리 실측 뒤 이 상수만 변경한다.
  - **다시 저장** — 로그인 성공 때 저장값이 예전 형식이거나 목표 값과 다르면 같은 비밀번호를 목표 값으로 다시 해시해 저장한다(`core/app/access/rehash.ts`, lib/auth.ts after 훅). 변경 이력 · 비밀번호 변경 시각은 남기지 않는다. 그사이 비밀번호가 변경되었으면 덮어쓰지 않는다. 실패해도 로그인은 차단하지 않고 로그에 오류 종류만 남긴다(다음 로그인 때 다시 한다). 수작업이 필요한 이전 작업은 없다.
  - **동시 계산 상한** `MAX_CONCURRENT_HASH` = 2 — 로그인 제한이 IP 기준이라 서로 다른 IP 의 동시 로그인이 메모리(128·N·r 바이트)를 겹쳐 쓴다. 넘은 요청은 기다린다(실패 아님).
  - **목표 값을 변경한 기록** — 변경할 때 아래 표에 한 줄 추가한다. 테스트 `tests/app/password-hash.test.ts` 의 목표 값도 함께 변경한다.

    | 날짜 | N · r · p | 이유(근거) |
    |---|---|---|
    | 2026-12-19 | 16384 · 8 · 1 | 형식 도입, 값은 그대로(13-271 — 6-7 실측 전) |

  - 테스트 `tests/app/password-hash.test.ts` 가 저장된 해시를 기재된 매개변수 · 같은 솔트로 다시 계산해 대조하므로, 함수나 라이브러리 버전이 알고리즘 · 매개변수를 변경하면 실패한다. 다시 저장은 `tests/app/password-rehash.db.test.ts` 가 실제 로그인으로 확인한다.
- **HSTS** — nginx 가 `Strict-Transport-Security: max-age=31536000` 을 추가한다(`includeSubDomains` · `preload` 없음 — 같은 회사 도메인의 다른 사내 서비스에 적용되지 않게). 브라우저가 1년 동안 이 이름에 https 로만 접속한다. 80 번은 원래 열지 않는다.

> **이 판단은 TLS 에 얹혀 있다.** 사내 전용으로 가면서도 TLS 를 제외하지 않은 이유가 이것이다(2026-11-09, step-9 "인증서"). 인증서를 공인 인증서(DNS-01)로 변경한 뒤에도(2026-12-16, 13-243) 이 판단은 같다. 전송을 평문으로 변경하면 컬럼 암호화를 다시 정해야 한다.
