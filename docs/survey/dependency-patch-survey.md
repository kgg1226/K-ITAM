# K-ITAM 자체 패치 관리 — 조사

> 2026-12-20 — 운영자 Q53 "1안" → 03-decisions 13-288 · 지적 R-242.
> v0.2 · 2026-12-31 · 5절 추가 — 자동 업데이트 대상에서 제외된 도구(13-421 · R-377).
> v0.1 · 2026-12-18 · 기획 후보 P-32 의 첫 걸음(`planning-backlog.md`). 코드 · 화면 · 저장소 설정은 바꾸지 않는다.
> 증적 대응표(`isms-evidence-map.md`)의 2.10.8 패치관리 줄은 **관리 대상 자산**(노트북 OS · 하드웨어)의 보안 지원 종료만 다룬다. **K-ITAM 자신**(npm 라이브러리 · 컨테이너 이미지 · 서버 OS)의 보안 패치를 누가 언제 확인하는지는 어느 문서에도 없다. 심사원이 "이 관리 시스템 자체의 패치는 어떻게 하느냐" 고 물으면 보일 것이 없다.

## 1. 지금 상태 (2026-12-18 저장소 기준)

| 대상 | 지금 | 근거 |
|---|---|---|
| npm 라이브러리 취약점 알림 | 없음 — `.github/dependabot.yml` 없음, CI(`ci.yml`)에 `npm audit` 단계 없음 | 저장소 |
| 라이브러리 판 재검토 | 판 올림 시점만 있음 — Next.js 연 1회, Better Auth 6개월 · 보안 공지 발생 시 | 06-tech-choices "재검토 시점" · ops-calendar 반기 · 연 1회 줄 |
| 앱 이미지 바탕 | `node:26-alpine`(부 판 고정 없음 — 빌드할 때마다 최신 26) | `Dockerfile` |
| 함께 도는 이미지 | `nginx:1.29-alpine` · `postgres:18.6-alpine` · `goacme/lego:v5.10.3` — 판 고정, 올리는 절차 없음 | `deploy/compose.yml` |
| 서버 OS(EC2) | 보안 업데이트 절차 없음 | 05-operations · 08-cloud 에 해당 절 없음 |

## 2. 지금 취약점 건수 (2026-12-18 `npm audit` 실행 결과)

운영에 들어가는 라이브러리만(`--omit=dev`) 5건 — 치명 2 · 높음 3. 개발 도구를 합치면 12건(보통 7 더함).

| 라이브러리 | 등급 | 들어오는 길 | 공지 | 실제 영향 판단 |
|---|---|---|---|---|
| vite 8.3.5 | 치명 | better-auth → vitest → vite | [GHSA-p4f5-76q4-ffq7](https://github.com/advisories/GHSA-p4f5-76q4-ffq7) — 네트워크에 열린 **개발 서버**의 원격 코드 실행, 8.3.7 에서 고침 | 운영 서버는 vite 개발 서버를 띄우지 않는다 — 영향 낮음 [불확실 — better-auth 가 vitest 를 운영 의존으로 끄는 이유는 확인 전] |
| cross-spawn 7.0.6 | 치명 | prisma → @prisma/dev → foreground-child → cross-spawn | [GHSA-ghv9-86vm-4v8m](https://github.com/advisories/GHSA-ghv9-86vm-4v8m) 외 2건 — **Windows** 에서 명령 주입, 7.1.1 에서 고침 | 서버는 Linux 컨테이너다 — 영향 낮음 [불확실] |
| prisma · @prisma/config · effect | 높음 | prisma 7.10.1 → effect | [GHSA-7589-6fvf-x4pw](https://github.com/advisories/GHSA-7589-6fvf-x4pw) — `Schema.TemplateLiteral` 정규식 ReDoS | npm 이 권하는 고침은 prisma 6.12 로 **내리는 것**(주 판 변경)이라 따르지 않는다. effect 를 고친 prisma 판을 기다린다 [불확실 — 앱 경로가 그 함수를 쓰는지 확인 전] |

치명 두 건은 `npm audit fix`(주 판 변경 없음)로 고칠 수 있다고 나온다. 영향이 낮다고 판단했지만 심사 때 "알려진 치명 취약점을 둔 채 운영" 으로 보일 수 있어 운영 배포 전에 올리는 편이 낫다(기획 판단).

## 3. 안

| 안 | 무엇 | 사람 손 | 남는 증적 |
|---|---|---|---|
| ① 자동 알림 + 자동 PR | GitHub Dependabot 경고 · 보안 업데이트를 켜고, `dependabot.yml` 로 npm · Docker 이미지 · Actions 를 주 1회 판 올림 PR 로 받는다. 개발 예약이 다른 PR 처럼 검토 · 병합한다 | 처음 한 번 저장소 설정(운영자) | GitHub 보안 탭 · 병합된 PR 기록 |
| ② CI 에서 막기 | `ci.yml` 에 `npm audit --omit=dev --audit-level=critical` — 치명이 있으면 CI 가 실패 | 없음 | CI 기록 |
| ③ 정기 점검 한 줄 | 정기 점검 탭(13-249) 반기 구획에 "의존성 · 이미지 점검" 을 더해 사람이 `npm audit` 결과를 보고 완료 기록 | 반기마다 30분 | 정기 점검 완료 기록 |

운영자 원칙(2026-12-18 "사람 손을 줄여 휴먼에러를 줄임")으로 보면 ① + ② 가 맞다. ③ 은 화면에 줄이 늘고 사람 확인이라 권하지 않는다. ② 는 지금 치명 2건 때문에 켜는 즉시 CI 가 실패하므로 치명 두 건을 먼저 올린 뒤에 켠다.

서버 OS 는 ① 로 덮이지 않는다. Amazon Linux 의 자동 보안 업데이트(`dnf-automatic` 등)를 08-cloud 에 적을지는 운영 배포(P-2) 때 정한다 [불확실 — 운영 AMI 미정].

## 4. 다음 걸음

1. **지적 개설(기획 판단, 화면 변경 없음)**: 치명 두 건 비주요 판 올림(vite 8.3.7 이상 · cross-spawn 7.1.1 이상) + 올린 뒤 `test:arch` · 단위 · e2e 통과.
2. **결정 보드 필요 — 질문**: Dependabot 경고 · 자동 PR 을 켤지(①, 저장소 설정은 운영자만 할 수 있음), 켠다면 자동 PR 을 주 1회로 받을지. ② 는 ① 과 함께 기획 판단으로 붙인다.
3. 증적 대응표 2.10.8 줄에 "K-ITAM 자체" 칸을 더하는 것은 위가 정해진 뒤.

## 5. 자동 업데이트 대상에서 제외된 도구 (2026-12-31)

저장소에서 버전을 고정한 곳을 모두 조회하고 `.github/dependabot.yml` 의 대상과 대조했다. 다음 네 가지는 버전 올림 PR 이 열리지 않는다.

| 고정한 곳 | 고정한 버전 | 현재 버전 | 영향 |
|---|---|---|---|
| `.github/scripts/websec.sh` 의 `ZAP_IMAGE` | 2.16.1(이미지 생성 약 12개월 전) | 2.17.1 | 이미지의 OpenJDK 가 17.0.17 이다. CVE-2026-114938(Base64 디코더, 17.0.21.1 에서 수정)의 영향을 받는 버전이다. 취약한 JavaScript 라이브러리를 찾는 규칙(retire)도 0.46.0 · 0.52.0 으로, 2.17.1 의 0.69.0 · 0.71.0 보다 이전이다 |
| `docker-compose.yml`(개발용) · `ci.yml` 의 postgres | 18.6 | 18.7 | 18.7 은 취약점을 다수 수정한 버전이다. 개발 PC 와 CI 의 일회용 DB 에만 사용한다. R-359 에서 함께 처리한다 |
| `package.json` 의 `auth:generate` | auth 1.7.17 | 1.7.32(설치된 better-auth 와 같음) | 두 버전의 생성 결과가 저장소의 `prisma/schema/auth.prisma` 와 같다. 현재 차이는 없으나 Better Auth 를 올릴 때마다 차이가 커진다 |
| `docs/implementation/verify.md` 의 `embedded-postgres` | 18.6 | 미확인 | 로컬 확인용이므로 변경하지 않는다 |

**위험의 크기.** 점검 도구는 CI 안에서 K-ITAM 테스트 서버만 읽는다. 외부 사이트에 접속하지 않으므로 취약점이 악용될 가능성은 낮다. 13-372 ⑥(취약점이 있는 버전은 항상 교체)에 따라 교체한다.

**교체 확인.** 같은 앱(운영 빌드, nginx 없음)을 두 버전으로 점검했다.

| 버전 | 시간 | 통과한 규칙 | 경고 종류 | 높은 위험 | 결과 |
|---|---|---|---|---|---|
| 2.16.1 | 32초 | 50 | 8 | 0 | 통과 |
| 2.17.1 | 36초 | 55 | 7 | 0 | 통과 |

명령 줄 옵션과 결과 파일의 형식이 같아 판정 스크립트(`websec-gate.mjs`)를 수정하지 않고 실행되었다.

출처: [ZAP 릴리스 목록](https://www.zaproxy.org/docs/desktop/releases/) · [ZAP 2.17.1](https://www.zaproxy.org/docs/desktop/releases/2.17.1/) · [CVE-2026-114938 분석](https://www.zscaler.com/blogs/security-research/cve-2026-114938-openjdk-base64-decoder-vulnerable-pre-authentication-rce) · [PostgreSQL 18.7 공지](https://www.postgresql.org/about/news/postgresql-187-1712-1616-1520-1425-and-19-rc-2-released-3442/)
