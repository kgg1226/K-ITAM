# 운영 절차서

EC2 한 대 + Docker Compose(05-operations "서버 구성"). 설계와 실측은 `docs/implementation/step-9.md`, AWS 계정 안의 설정은 `docs/design/08-cloud.md` 다. 계정을 처음 세우는 순서와 누가 무엇을 하는지는 `docs/implementation/step-9-ec2.md` 에 있다. **이 파일은 서버에서 손으로 치는 순서만 적는다.**

배포 폴더는 서버의 `/srv/ledger` 다. 이 폴더(`deploy/`)의 내용이 그대로 거기 놓인다. 서버에만 있는 것은 셋 — `.env`(권한 600), `certs/`, `run/`(배포 상태·덤프·리허설 기록). 셋 다 저장소와 이미지에 없다.

## 처음 설치

1. **사내 CA** — 운영자의 오프라인 자리에서 한 번. 루트 키는 서버에 올리지 않는다.
   ```bash
   sh deploy/ca/new-ca.sh <CA 폴더>
   sh deploy/ca/issue-server-cert.sh <CA 폴더> <내부 이름> <출력 폴더>
   ```
   내부 이름은 `asset.internal`, 유효기간은 기본 365일이다(step-9 "9-A 에서 정한 것").
2. **접속 기기마다** — 사내 DNS 를 두지 않는다.
   - `root.crt` 를 신뢰할 루트로 설치한다.
   - hosts 에 `<EC2 탄력적 IP> asset.internal` 한 줄을 적는다.
   - **K-ITAM 에서 그 기기의 `사내 접속 설정일` 속성에 오늘 날짜를 적는다.** 이것이 설치한 기기 목록이다. 속성은 단말 대분류에 한 번 정의한다(날짜, 열쇠 `internal_access_setup_on`).
3. **서버** — Docker·Compose 플러그인·SSM 에이전트·**AWS CLI**(자동 배포가 서버에서 `aws ecr get-login-password` 를 부른다). `bash`·`flock`·`curl`·`openssl`·`tar`·`sha256sum` 도 있어야 한다 — `deploy.sh` 와 `restore.sh` 가 쓴다. 탄력적 IP·보안그룹·IAM 은 08-cloud 대로.
4. **배포 폴더**
   ```bash
   sudo install -d -m 750 /srv/ledger && cd /srv/ledger
   # deploy/ 의 내용을 여기에 놓는다(첫 번은 손으로, 그다음부터는 배포가 이미지에서 꺼낸다)
   cp env.example .env && chmod 600 .env    # 칸을 채운다 — LEDGER_HOST 는 인증서의 이름과 같게
   install -d -m 700 certs                  # server.crt · server.key(600) · root.crt
   ```
   **`.env` 와 서버 인증서의 사본을 오프라인에 둔다** — 루트 CA 키를 두는 자리. 디스크를 통째로 복사해 두지 않으므로(05-operations "백업") 이 사본이 없으면 서버를 새로 세울 수 없다. 바꿀 때마다 사본도 바꾼다.
5. **첫 배포** — 이미지를 받은 뒤 `bash deploy.sh <이미지>`. 마이그레이션까지 한다.
6. **시스템 운영자** — 한 번만. 비밀번호는 명령줄 기록에 남지 않게 변수로 넘긴다.
   ```bash
   read -rs SEED_ADMIN_PASSWORD && export SEED_ADMIN_PASSWORD
   docker compose --env-file .env --env-file run/images.env -f compose.yml run --rm --no-deps \
     -e SEED_ADMIN_PASSWORD app-blue npm run db:seed
   ```
   첫 로그인 뒤 비밀번호 변경이 강제된다.

## 배포

main 에 푸시하면 Actions 가 한다(테스트 → 이미지 → SSM → `deploy.sh`). **문서(`docs/**` 와 `*.md`)만 바뀐 푸시는 배포하지 않는다** — Actions 의 `gate` 로그에 이유가 남는다. 손으로 할 때:

```bash
cd /srv/ledger && bash deploy.sh <이미지>
```

배포가 끝나면 지난 이미지를 지운다. 서버에는 app 이미지가 둘 남는다 — 요청을 받는 벌의 것과 멈춰 둔 벌의 것(되돌릴 대상). 처음 배포한 뒤에는 한 벌뿐이라 지우지 않고 경보가 한 통 온다. 정상이다.

실패하면 요청을 받는 벌은 그대로이고 Slack 으로 경보가 온다. 이미지도 지우지 않는다. 배포 전 덤프는 `run/dumps/predeploy-*.dump`(30일)와 백업 위치의 `predeploy/`(S3 또는 `BACKUP_LOCAL_PATH`)에 있다 — **자동 복귀는 이미지만 되돌린다.** DB 를 되돌릴지는 사람이 정한다(아래 "복구").

## 잠겼을 때 — 복구 명령

22번(지정 IP)으로 들어와 요청을 받는 벌 컨테이너에서 돌린다. 요청을 받는 벌은 `run/images.env` 의 `ACTIVE`.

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
| 배포 | Actions → ECR → SSM → `deploy.sh` | 이미지를 직접 빌드(`docker build -t ledger:<커밋> .`)하거나 받아 `bash deploy.sh <이미지>` |
| 백업 위치 | `BACKUP_TARGET=s3` · `BACKUP_S3_URI` · `BACKUP_S3_REGION` | `BACKUP_TARGET=local` · `BACKUP_LOCAL_PATH`(다른 디스크 · NAS 폴더), 또는 S3 호환 저장소면 `BACKUP_TARGET=s3` + `BACKUP_S3_ENDPOINT` |

`BACKUP_TARGET` 이 `s3` · `local` 밖이면 backup 컨테이너가 처음 돌 때 멈추고 경보를 보낸다 — 백업을 조용히 건너뛰지 않는다. `local` 은 30일 지난 덤프를 backup 컨테이너가 지운다(s3 는 버킷 수명 주기 규칙).

## 복구

```bash
bash restore.sh rehearsal backup:daily/<덤프 이름>  <수행자>   # 분기 1회 — 기록이 2.9.3 증적. 어느 BACKUP_TARGET 이든 같다
bash restore.sh live      <덤프 파일 또는 backup:daily/…> --yes # 운영 DB 를 되돌린다
```

`backup:` 은 백업 위치(S3 · 붙인 폴더)에서 꺼낸다. 덤프 이름은 `docker compose exec backup sh -c '. /backup/env.sh; store_list daily'` 로 본다. 예전처럼 `s3://…` 주소를 적어도 된다(`BACKUP_TARGET=s3` 일 때).

`live` 는 앱을 멈추고 되살린 뒤 다시 띄운다. 되살린 DB 가 확인을 통과하지 못하면 되살리기 직전 모습으로 돌아간다. 리허설 기록은 `run/rehearsals/` 에 남는다 — 행 수와 시각만, 개인정보 없음.

## 인증서 갱신

backup 컨테이너가 매일 남은 날을 보고 30일 아래면 Slack 으로 알린다. 오프라인 자리에서 `issue-server-cert.sh` 로 다시 발급해 `certs/` 에 놓고 nginx 를 다시 읽힌다.

```bash
docker compose --env-file .env --env-file run/images.env -f compose.yml exec nginx nginx -s reload
```
