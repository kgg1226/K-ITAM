# 배포물 제3자 라이선스 고지 — 현황 조사

> v0.3 · 2026-12-21 · 7절 — 허용 목록 확정(EPL 제외) · 13-295 기획 판단 · R-249 개설. P-81 끝.
> v0.2 · 2026-12-21 · 6절 — Prisma Studio 패키지를 지웠을 때 Prisma CLI 가 도는지 로컬에서 확인함.
> v0.1 · 2026-12-21 · 기획 후보 P-81 의 첫 걸음(`planning-backlog.md`). 코드 · 화면은 바꾸지 않는다. K-ITAM 은 MIT 라이선스(저장소 `LICENSE`)의 범용 제품이라(13-281) 설치처에 Docker 이미지로 배포된다. 이미지에 들어가는 제3자 패키지 · 글꼴 · 데이터의 라이선스 고지가 어디에 있는지 확인했다.

## 1. 출처와 전제

- 집계는 로컬 작업 트리의 `npm ls --omit=dev --all` 결과(이름 · 판 기준 중복 제거 270개)와 각 패키지 `package.json` 의 `license` 칸이다 [불확실 — 운영 이미지 실측 아님. Dockerfile 이 테스트 도구와 주인 없는 패키지를 지우므로 이미지에는 이보다 적게 든다].
- 라이선스 의무 해석은 일반적인 설명 수준이다 [불확실 — 법률 검토 아님. 설치처가 배포 · 재배포 범위를 정할 때 법무 확인이 필요하다].
- `npm sbom`(npm 10.9 내장)으로 운영 의존성 SPDX 2.3 목록(210개)을 새 라이브러리 없이 만들 수 있다(2026-12-21 로컬 실행 확인).

## 2. 라이선스별 집계

| 라이선스 | 개수 | 의무 요지 |
|---|---|---|
| MIT · ISC · BSD-2/3 · 0BSD · Apache-2.0 | 257 | 저작권 · 라이선스 문구 유지(Apache 는 NOTICE 파일 유지) |
| Unlicense | 2 | 없음(`postgres` 드라이버 · `robust-predicates`) |
| MPL-2.0 | 3 | 파일 단위 공개 — `lightningcss`(vitest · vite 경유, 이미지에서는 지워질 것으로 보임 [불확실]) |
| OFL-1.1 | 2 | 글꼴 · 라이선스 문구 함께 배포, 글꼴만 따로 팔지 않음 — `pretendard` · `@fontsource/nanum-gothic-coding` |
| LGPL-3.0-or-later | 3 | 고지 · 라이선스 문구 · 라이브러리 교체 가능성 — `sharp` 의 libvips 바이너리(Next 이미지 처리) |
| EPL-2.0 | 1 | 수정 없이 재배포면 라이선스 문구 · 원본 안내 — `elkjs`(Prisma CLI → `@prisma/studio-core` 경유) |
| CC-BY-4.0 | 1 | 출처 표시 — `caniuse-lite`(빌드 때 브라우저 목록) |

그 밖에 이미지 바깥 · 화면에 이미 처리된 것:

- DB-IP Lite(CC BY 4.0) — 기록 › 접속 위치 탭 아래 출처 링크로 처리됨(06-tech-choices, 13-257).
- 기반 이미지 `node:26-alpine` · `postgres:18.6-alpine` — Alpine 패키지들의 라이선스가 함께 들어간다 [불확실 — 설치처가 이미지를 직접 받는지, K-ITAM 이 만든 이미지를 넘기는지는 P-58 배포 경로에 따름].

## 3. 빈 곳

1. **제3자 고지 파일이 없다.** 저장소 · 이미지 어디에도 패키지 · 판 · 라이선스를 모은 목록(THIRD_PARTY_NOTICES 등)이 없다. 각 패키지 폴더의 LICENSE 파일에 기대는데, 270개 중 **17개는 폴더에 라이선스 파일이 없다**(`pretendard` · `@img/sharp-libvips-*` · `postgres` · `pg-types` 등).
2. **라이선스 허용 목록 검사가 없다.** GPL · AGPL 처럼 MIT 배포와 맞지 않을 수 있는 라이선스가 새 의존성으로 들어와도 CI 가 막지 않는다. 06-tech-choices 표는 2026-11-04 에 직접 확인한 라이선스만 적고, 하위 의존성은 보지 않는다.
3. **`package.json` 에 `license` 칸이 없다**(`private: true`). SBOM 도구가 K-ITAM 자신의 라이선스를 읽지 못한다.
4. **운영에서 쓰지 않는 EPL 패키지.** `elkjs` 는 Prisma Studio(화면 DB 편집기)용인데 운영에서는 Studio 를 띄우지 않는다. 다만 Prisma CLI 가 마이그레이션에 필요해 함께 들어간다 — v0.2 6절에서 `elkjs` 만 지우면 CLI 가 돌고, `@prisma/studio-core` 까지 지우면 CLI 가 뜨지 않음을 확인했다.

## 4. 안

| 안 | 내용 | 화면 | 사람 작업 |
|---|---|---|---|
| A | 빌드 때 `npm sbom` 으로 제3자 고지 파일(패키지 · 판 · 라이선스 · 원본 주소)과 라이선스 문구 묶음을 만들어 이미지 · 배포 묶음에 넣고, 허용 목록 밖 라이선스가 들어오면 CI 를 멈추는 구조 테스트를 더함. `package.json` 에 `license` 칸 | 없음 | 없음(자동) |
| B | A + 화면 하단 · 일반 설정에 "오픈소스 라이선스" 링크 | 링크 하나 | 없음 |
| C | 지금대로 — 저장소 `LICENSE` 와 패키지 폴더 문구에 기댐 | 없음 | 배포마다 사람이 확인 |

**기획 의견: A.** 새 라이브러리 없이(`npm sbom` 내장) 빌드 단계와 구조 테스트만 바뀌어 화면 변화가 없다(기획 판단 범위). 허용 목록 검사가 있으면 앞으로 GPL · AGPL 하위 의존성이 들어오는 순간 CI 가 알려, 1인 운영에서 배포마다 직접 확인할 일이 없다(사람 손 줄이기 원칙). 같은 SBOM 은 P-32(자체 패치 관리)의 취약점 대조 입력으로도 쓸 수 있다. B 는 화면이 바뀌므로 설치처 요구가 생기면 결정 보드로 묻는다.

## 5. 다음 걸음

1. ~~Prisma Studio 패키지를 지워도 CLI 가 도는지 확인~~ — v0.2 6절: `elkjs` 만 지울 수 있음.
2. 허용 목록 초안(MIT · ISC · BSD · 0BSD · Apache-2.0 · Unlicense · MPL-2.0 · OFL-1.1 · CC-BY-4.0 · LGPL-3.0-or-later(동적 연결만) · EPL-2.0)을 정해 03-decisions 기획 판단 줄과 01-structure 지적(고지 파일 생성 · 허용 목록 구조 테스트 · `license` 칸 · 운영 이미지에서 `elkjs` 지우기)을 연다. 허용 목록에서 EPL-2.0 은 `elkjs` 를 지우면 뺄 수 있다.

## 6. Studio 패키지를 지워도 되는가(v0.2, 로컬 실행)

`prisma` 7.10.1 은 `@prisma/studio-core` 를 **일반 의존성**(선택 아님)으로 두고, `elkjs` 는 그 아래에만 매인다(`npm ls elkjs`). 로컬에서 패키지를 잠시 옮겨 두고 CLI 를 돌린 뒤 되돌렸다(가짜 연결 문자열, DB 는 띄우지 않음).

| 지운 것 | `prisma --version` | `prisma migrate status` | 판단 |
|---|---|---|---|
| 없음(지금) | 됨 | 연결 단계까지 감(P1001 연결 실패 — 가짜 주소라 정상) | — |
| `elkjs` 만 | 됨 | 연결 단계까지 감 — 같음 | **지워도 CLI 가 뜬다** |
| `@prisma/studio-core` 까지 | 뜨지 않음(Node 오류로 종료) | 뜨지 않음 | CLI 번들이 시작할 때 studio-core 를 불러온다 — 지울 수 없음 |

남은 확인:

- 실제 DB 에 `prisma migrate deploy` 를 끝까지 돌린 것은 아니다 [불확실 — 이 실행 환경에 Postgres 가 없음, Node 22 로 실행(운영은 26)]. 지적을 열면 완료 조건에 "elkjs 를 지운 이미지로 빈 DB 에 migrate deploy" 를 넣는다.
- `elkjs` 를 지우면 `npm ls` 에 "missing" 문제가 생긴다. Dockerfile 의 빌드 멈춤 검사는 "extraneous" 만 보므로 걸리지 않지만, 테스트 도구 지우기(R-15)처럼 지운 이유와 이름을 Dockerfile 주석 · `tests/arch/deploy.test.ts` 에 남겨야 한다.
- 크기: `elkjs` 7.7MB.

판단(기획): 고지 파일 안(A)과 별개로 **운영 이미지에서 `elkjs` 를 지운다** — 운영에서 쓰지 않는 패키지라 취약점 관리 대상만 늘리고(ISMS-P 2.10.8 · 2.11.2, R-15 와 같은 이유), EPL 고지 대상도 하나 준다. `@prisma/studio-core`(Apache-2.0)는 남긴다. 화면 변화가 없어 다음 걸음의 지적 개설에 함께 넣는다.

## 7. 결과 (v0.3 · 2026-12-21, 기획 판단)

- 03-decisions 13-295 — 빌드 때 `npm sbom` 고지 파일, 허용 목록(MIT · ISC · BSD-2/3 · 0BSD · Apache-2.0 · Unlicense · MPL-2.0 · OFL-1.1 · CC-BY-4.0 · LGPL-3.0-or-later 동적 연결만) 구조 테스트, `license` 칸, 운영 이미지에서 `elkjs` 제거.
- 01-structure **R-249** 개설(하, R-248 뒤). 완료 조건에 elkjs 를 지운 이미지로 빈 DB 에 `migrate deploy` 를 끝까지 돌리는 확인을 넣음.
- 화면 링크(안 B)는 설치처 요구가 생기면 결정 보드로 묻는다.

