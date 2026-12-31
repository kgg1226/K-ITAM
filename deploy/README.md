# 운영 절차서

EC2 한 대 + Docker Compose(05-operations "서버 구성"). 설계와 실측은 `docs/implementation/step-9.md`, AWS 계정 안의 설정은 `docs/design/08-cloud.md` 다. 계정을 처음 세우는 순서와 누가 무엇을 하는지는 `docs/implementation/step-9-ec2.md` 에 있다. **이 파일은 서버에서 손으로 치는 순서만 적는다.**

배포 폴더는 서버의 `/srv/ledger` 다. 이 폴더(`deploy/`)의 내용이 그대로 거기 놓인다. 서버에만 있는 것은 셋 — `.env`(권한 600), `certs/`, `run/`(배포 상태·덤프·리허설 기록). 셋 다 저장소와 이미지에 없다.

## 처음 설치

1. **DNS 설정** — 아래 "DNS 설정" 절. 이름 · DNS 업체는 설치하는 조직이 고른다(03-decisions 13-244). 접속 기기에는 아무것도 설치하지 않는다 — 공인 인증서라 브라우저가 그대로 믿는다.
2. **서버** — Docker·Compose 플러그인·SSM 에이전트·**AWS CLI**(자동 배포가 서버에서 `aws ecr get-login-password` 를 부른다). `bash`·`flock`·`curl`·`openssl`·`tar`·`sha256sum` 도 있어야 한다 — `deploy.sh` 와 `restore.sh` 가 쓴다. 탄력적 IP·보안그룹·IAM 은 08-cloud 대로. **chrony** 로 서버 시계를 Amazon Time Sync Service 에 맞춘다(Amazon Linux 2023 은 기본 — 확인만, 05-operations "시각과 날짜").
3. **배포 폴더**
   값마다 필수 여부 · 비우면 어떻게 되는지 · 비밀 여부는 05-operations "설치처 설정값" 표가 정본이다(13-292).
   ```bash
   sudo install -d -m 750 /srv/ledger && cd /srv/ledger
   # deploy/ 의 내용을 여기에 놓는다(첫 번은 손으로, 그다음부터는 배포가 이미지에서 꺼낸다)
   cp env.example .env && chmod 600 .env    # 칸을 채운다 — LEDGER_HOST · ACME_DNS_PROVIDER · 업체 키("DNS 설정"). DB_APP_* · DB_BACKUP_* 는 비워 둔다(첫 배포가 채운다)
   install -d -m 700 certs run/acme         # acme 컨테이너가 server.crt · server.key(600)를 놓는다
   ```
   서버 시계 매일 점검(05:40 KST, 오차 · 동기화 끊김이면 Slack 경보)을 켠다 — 한 번만. 배포가 `ops/time-check.sh` 를 바꿔도 다시 할 일은 없다.
   ```bash
   sudo cp ops/time-check.service ops/time-check.timer /etc/systemd/system/
   sudo systemctl daemon-reload && sudo systemctl enable --now time-check.timer
   ```
   **`.env` 의 사본을 오프라인에 둔다.** 디스크를 통째로 복사해 두지 않으므로(05-operations "백업") 이 사본이 없으면 서버를 새로 세울 수 없다. 바꿀 때마다 사본도 바꾼다. 인증서는 사본이 없어도 된다 — 새 서버에서 다시 받는다.
4. **첫 배포** — 이미지를 받은 뒤 `bash deploy.sh <이미지>`. 마이그레이션까지 한다. 앱 · 백업 DB 역할(05-operations "DB 접속 역할")을 만들고 그 이름 · 비밀번호를 `.env` 에 채우므로 **첫 배포 뒤 `.env` 오프라인 사본을 다시 만든다.** nginx 는 acme 가 첫 인증서를 놓은 뒤에 뜬다(보통 1 ~ 3분) — "DNS 설정" 5 의 첫 발급을 먼저 확인한다.
5. **시스템 운영자** — 한 번만. 비밀번호는 명령줄 기록에 남지 않게 변수로 넘긴다.
   ```bash
   read -rs SEED_ADMIN_PASSWORD && export SEED_ADMIN_PASSWORD
   docker compose --env-file .env --env-file run/images.env -f compose.yml run --rm --no-deps \
     -e SEED_ADMIN_PASSWORD app-blue npm run db:seed
   ```
   첫 로그인 뒤 비밀번호 변경이 강제된다.

## DNS 설정 (03-decisions 13-243 · 13-244)

접속 주소는 회사 도메인 아래 이름 하나(예 `asset.example.com`)이고, 인증서는 DNS 기록으로 이름의 소유를 확인하는 공인 인증서(DNS-01)다. acme 컨테이너가 받고 스스로 갱신한다. **80번은 열지 않는다** — DNS-01 은 80번이 필요 없다. 보안그룹 443 은 회사 IP 만, 앱 허용 IP 목록 · 로그인은 그대로다.

1. **이름 정하기** — 회사 도메인 아래 이름 하나. `.env` 의 `LEDGER_HOST` 에 적는다. 로그인 주소 · nginx `server_name` · 인증서 이름이 모두 이 값이다.
2. **A 기록** — DNS 업체에서 그 이름을 서버의 탄력적 IP 에 A 기록으로 연결한다.
3. **갱신용 키** — 업체에서 `_acme-challenge.<이름>` 의 TXT 만 고칠 수 있는 키를 만든다. 지원 업체와 키 만드는 곳은 아래 표(정본은 06-tech-choices "인증서 발급 도구"). 목록 밖 업체면 acme 컨테이너가 멈춘다 — 06-tech-choices 에 먼저 더한다.

   | `ACME_DNS_PROVIDER` | 키 만드는 곳 | `.env` 에 넣는 키 |
   |---|---|---|
   | `route53` | IAM › 정책 — Route 53 의 그 호스팅 영역, `_acme-challenge.<이름>` TXT 만 바꾸게(06-tech-choices 표). EC2 면 인스턴스 역할에 붙이고 키는 비운다 | `AWS_HOSTED_ZONE_ID`, (EC2 밖이면) `AWS_ACCESS_KEY_ID` · `AWS_SECRET_ACCESS_KEY` |
   | `cloudflare` | My Profile › API Tokens › Create Token — Zone · DNS · Edit + Zone · Zone · Read, 범위는 그 영역 하나 | `CF_DNS_API_TOKEN` |

   `route53` 의 키는 백업의 S3 자격 증명과 같은 변수 이름이다. EC2 밖에서 S3 호환 저장소 키를 이미 쓰면 같은 키에 두 권한을 붙이거나 `cloudflare` 를 쓴다.
4. **`.env` 세 값** — `LEDGER_HOST`, `ACME_DNS_PROVIDER`, 업체 키. 값은 `.env`(권한 600)에만 둔다 — 저장소 · 문서 · 로그에 적지 않는다. 값을 검사만 하려면:
   ```bash
   docker compose --env-file .env --env-file run/images.env -f compose.yml run --rm --no-deps acme check
   ```
   비었거나 목록 밖이면 무엇이 빠졌는지(변수 이름만) 말하고 멈춘다.
5. **첫 발급 확인** — `docker compose … up -d acme` 뒤 `docker compose … logs acme` 에 "새 인증서를 놓았다" 가 보이면 된다. `certs/server.crt` 의 이름 · 만료를 본다:
   ```bash
   openssl x509 -in certs/server.crt -noout -subject -enddate
   ```
6. **갱신 확인** — acme 는 12시간마다 갱신할 때가 됐는지 보고(만료 약 3분의 1 남았을 때) 새 인증서를 놓는다. nginx 는 5분마다 파일이 바뀌었는지 보고 다시 읽는다. 실패하면 1시간 뒤 다시 하고, 만료 30일 전부터 backup 컨테이너가 Slack 으로 알린다.

## 회사 계정 로그인 (03-decisions 13-282 · 03-flows 32)

쓰지 않는 설치처는 건너뛴다 — `.env` 의 `OIDC_*` 를 비워 두면 지금 로그인 화면 그대로다.

1. 회사 계정 관리 화면(구글 · 마이크로소프트 · 그 밖의 OIDC 공급자)에서 웹 앱을 하나 등록한다. 되돌림 주소(redirect URI)는 `https://<LEDGER_HOST>/api/auth/callback/company`, 받는 정보는 `openid` · `email` · `profile`. 공급자 주소는 **이 조직 하나의 발급자(단일 테넌트)** 여야 한다 — 여러 조직이 함께 쓰는 공용 발급자(`…/common` · `…/organizations` 등)는 쓰지 않는다. 공급자가 `email_verified` 를 참으로 주지 않으면 로그인이 거절된다(03-flows 32). 최고 관리자 계정은 회사 계정에 이어지지 않으므로 비상용 비밀번호를 따로 보관한다.
2. 발급된 클라이언트 ID · 비밀값과 공급자 주소(issuer)를 `.env` 의 `OIDC_CLIENT_ID` · `OIDC_CLIENT_SECRET` · `OIDC_ISSUER` 에 넣는다. 상태 줄에 보일 이름은 `OIDC_PROVIDER_NAME`. **`.env` 오프라인 사본을 다시 만든다.**
3. 앱을 다시 만든다(`bash deploy.sh <같은 이미지>`). 관리자 설정 › 접속 보안 머리 아래 "회사 계정 로그인 · 켜짐" 을 확인한다 — "오류" 면 공급자 주소 · 서버의 바깥 연결을 본다.
4. 임직원 명단에 **재직**으로 있는 사람만 첫 로그인 때 계정이 생긴다. 권한 그룹은 왼쪽 메뉴 계정 › "계정 생성" 뒤 그 사람의 권한 화면에서 미리 배정해 둔다. 아이디 · 비밀번호 로그인은 비상용 최고 관리자만 남는다(로그인 화면의 "관리자 로그인").

## 배포

AWS 계정 쪽 준비(IAM 역할 둘 · 백업 버킷 · ECR 수명 규칙)는 `aws/` 의 초안 JSON 에서 자리표시만 바꿔 붙여 넣는다 — 어느 파일을 어디에 넣는지는 `aws/README.md`(08-cloud, 13-333).

main 에 푸시하면 Actions 가 한다(테스트 → 이미지 → SSM → `deploy.sh`). **문서(`docs/**` 와 `*.md`)만 바뀐 푸시는 배포하지 않는다** — Actions 의 `gate` 로그에 이유가 남는다. 손으로 할 때:

```bash
cd /srv/ledger && bash deploy.sh <이미지>
```

배포가 끝나면 지난 이미지를 지운다. 서버에는 app 이미지가 둘 남는다 — 요청을 받는 벌의 것과 멈춰 둔 벌의 것(되돌릴 대상). 처음 배포한 뒤에는 한 벌뿐이라 지우지 않고 경보가 한 통 온다. 정상이다.

실패하면 요청을 받는 벌은 그대로이고 Slack 으로 경보가 온다. 이미지도 지우지 않는다. 배포 전 덤프는 `run/dumps/predeploy-*.dump`(30일)와 백업 위치의 `predeploy/`(S3 또는 `BACKUP_LOCAL_PATH`)에 있다 — **자동 복귀는 이미지만 되돌린다.** DB 를 되돌릴지는 사람이 정한다(아래 "복구").

## 잠겼을 때 — 복구 명령

세션 관리자로 들어와(AWS 콘솔의 세션 관리자 화면, 또는 `aws ssm start-session --target <인스턴스 ID>`) `cd /srv/ledger` 뒤 요청을 받는 벌 컨테이너에서 돌린다. 세션 관리자를 쓸 수 없을 때만 08-cloud "서버 접속" 의 비상 개방 순서로 22번을 잠시 연다(2026-12-22, 03-decisions 13-307). 요청을 받는 벌은 `run/images.env` 의 `ACTIVE`.

```bash
docker compose --env-file .env --env-file run/images.env -f compose.yml exec app-<blue 또는 green> npm run ip-allowlist:disable
docker compose --env-file .env --env-file run/images.env -f compose.yml exec app-<blue 또는 green> npm run ip-block:release -- <IP>
```

시스템 운영자가 비밀번호를 잊었으면(03-flows 19, R-22) 아래를 돌린다. **임시 비밀번호가 터미널에 한 번만 보인다** — 받아 적고, 로그인하면 바로 바꾸게 된다. 비밀번호를 인자로 주지 않는다(셸 기록에 남는다).

```bash
docker compose --env-file .env --env-file run/images.env -f compose.yml exec app-<blue 또는 green> npm run password:reset -- <이메일>
```

### AWS 가 아닐 때 (03-decisions ⑫)

Docker Compose 를 돌리는 서버면 어디서든 돈다. 클라우드에 닿는 곳은 둘뿐이다.

| 자리 | AWS | AWS 가 아닐 때 |
|---|---|---|
| 배포 | Actions → ECR → SSM → `deploy.sh` | 공개 이미지를 받아 `bash deploy.sh <이미지>`(아래 "새 버전으로 갱신"), 또는 직접 빌드(`docker build -t ledger:<커밋> .`) |
| 백업 위치 | `BACKUP_TARGET=s3` · `BACKUP_S3_URI` · `BACKUP_S3_REGION` | `BACKUP_TARGET=local` · `BACKUP_LOCAL_PATH`(다른 디스크 · NAS 폴더), 또는 S3 호환 저장소면 `BACKUP_TARGET=s3` + `BACKUP_S3_ENDPOINT` |

`BACKUP_TARGET` 이 `s3` · `local` 밖이면 backup 컨테이너가 처음 돌 때 멈추고 경보를 보낸다 — 백업을 조용히 건너뛰지 않는다. `local` 은 30일 지난 덤프를 backup 컨테이너가 지운다(s3 는 버킷 수명 주기 규칙).

### 새 버전으로 갱신 (05-operations "버전 내기와 업데이트 확인", 13-315)

관리자 설정 머리에 주황 태그 "새 버전 v0.2.0" 이 보이면, 먼저 저장소 릴리스의 업데이트 내역에서 **설치처 확인 사항**(새 설정값 등)을 `.env` 에 반영하고 서버에서 아래를 돌린다. 여러 버전을 건너뛰어도 된다 — 마이그레이션은 `deploy.sh` 가 차례로 적용한다.

```bash
cd /srv/ledger
IMAGE=ghcr.io/kgg1226/k-itam:v0.2.0
docker pull "$IMAGE"
docker run --rm --entrypoint tar "$IMAGE" -C /app/deploy -cf - . | tar -xf - -C /srv/ledger   # 배포 파일을 같은 버전으로
bash deploy.sh "$IMAGE"
```

덤프 · 두 벌 번갈아 띄우기 · 헬스체크 · 자동 복귀 · 배포 기록(버전 포함)은 AWS 자동 배포와 같다. 업데이트 확인을 끄려면 `.env` 에 `UPDATE_CHECK=off`.

## 복구

```bash
bash restore.sh rehearsal backup:daily/<덤프 이름>  <수행자>   # 분기 1회 — 기록이 2.9.3 증적. 어느 BACKUP_TARGET 이든 같다
bash restore.sh live      <덤프 파일 또는 backup:daily/…> --yes # 운영 DB 를 되돌린다
```

`backup:` 은 백업 위치(S3 · 붙인 폴더)에서 꺼낸다. 덤프 이름은 `docker compose exec backup sh -c '. /backup/env.sh; store_list daily'` 로 본다. 예전처럼 `s3://…` 주소를 적어도 된다(`BACKUP_TARGET=s3` 일 때).

`live` 는 앱을 멈추고 되살린 뒤 다시 띄운다. 되살린 DB 가 확인을 통과하지 못하면 되살리기 직전 모습으로 돌아간다. 되살리기 직전 모습은 `run/dumps/before-restore-*.dump` 로 남고, 배포 전 덤프와 같이 `DUMP_KEEP_DAYS`(30일)가 지나면 다음 배포가 지운다(13-276). 리허설 기록은 `run/rehearsals/` 에 남는다 — 행 수와 시각만, 개인정보 없음.

## 비밀값 교체 (05-operations "비밀값 교체")

연 1회 또는 담당자가 바뀔 때. 업무 시간 밖에 한다.

```
bash ops/rotate-secret.sh db        <수행자>   # DB 소유 역할 비밀번호 — DB 역할과 .env 를 함께 바꾼다
bash ops/rotate-secret.sh app-db    <수행자>   # DB 앱 역할 비밀번호 — 요청을 받는 벌을 다시 띄운다
bash ops/rotate-secret.sh backup-db <수행자>   # DB 백업 역할 비밀번호 — backup 을 다시 띄운다
bash ops/rotate-secret.sh auth      <수행자>   # 로그인 서명 비밀 — 모든 사용자가 다시 로그인한다
```

새 값은 화면에 나오지 않고 `.env` 에만 들어간다. 실패하면 원래 값으로 되돌리고 경보를 보낸다. 기록은 `run/rotations/rotations.log`(값 없음). 끝나면 `.env` 오프라인 사본을 새로 만든다. Slack 웹훅 · DNS 토큰 · 키는 발급처에서 새로 받아 `.env` 를 고치고 해당 컨테이너를 다시 만든 뒤 예전 것을 폐기한다.

## 인증서 갱신

acme 컨테이너가 스스로 한다("DNS 설정" 6). backup 컨테이너가 매일 남은 날을 보고 30일 아래면 Slack 으로 알린다 — 자동 갱신이 멈췄다는 뜻이다. 로그를 보고(키 값은 찍히지 않는다), 키를 고친 뒤 한 번 돌린다.

```bash
docker compose --env-file .env --env-file run/images.env -f compose.yml logs --tail 50 acme
docker compose --env-file .env --env-file run/images.env -f compose.yml run --rm --no-deps acme once
```

nginx 는 파일이 바뀐 것을 5분 안에 보고 다시 읽는다. 바로 읽히려면:

```bash
docker compose --env-file .env --env-file run/images.env -f compose.yml exec nginx nginx -s reload
```

예전의 사내 CA(`deploy/ca/`)는 2026-12-16 13-243 으로 쓰지 않아 지웠다 — 기록은 `docs/records/step-9-2026-11.md` 에 있다.
