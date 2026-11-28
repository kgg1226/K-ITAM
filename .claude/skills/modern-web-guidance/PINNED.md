# 이 폴더 — 판을 고정한 Modern Web Guidance

03-decisions 13-14(2026-11-28 형운님), 06-tech-choices "개발 도구". 앱에 들어가지 않는 개발 에이전트용 안내서다.

| 무엇 | 값 |
|---|---|
| 원본 | npm `modern-web-guidance` **1.0.2**(GoogleChrome, 저장소 `GoogleChrome/modern-web-guidance-src`) 꾸러미 안의 `skills/modern-web-guidance/` |
| 스킬 판 | `2026_11_16-268fb9ea`(`SKILL.md` 의 `--skill-version`) |
| 라이선스 | Apache-2.0 — 같은 폴더의 `LICENSE`(꾸러미의 것 그대로) |
| 넣은 것 | `SKILL.md` · `guides/` · `LICENSE`. 꾸러미의 실행 파일(`*.mjs` · `gen/`)은 넣지 않았다 — 명령은 `npx` 로 고정한 판을 받아 돈다. 그 실행 파일에 딸린 `THIRD_PARTY_NOTICES` 도 그래서 넣지 않았다 |

## 고친 곳

원본은 명령마다 판을 적지 않고 최신판을 부른다. 이 저장소에서는 다음 두 가지만 고쳤다(71개 파일 — 고친 파일 맨 위에 고친 사실을 적었다).

1. `modern-web-guidance@` 뒤의 판을 **`1.0.2`** 로 고정했다.
2. 명령 앞에 **`DISABLE_TELEMETRY=1`** 을 붙였다 — 이 판의 사용 통계는 검색어를 함께 보낸다.

그 밖의 글은 원본 그대로다. 안내서 예시 코드 속 CDN 주소(`unpkg` · `jsdelivr` 의 다른 꾸러미)는 판을 알 수 없어 고치지 않았다 — 우리 앱은 외부 CDN 을 쓰지 않는다.

`tests/arch/dev-tools.test.ts` 가 판을 적지 않은 명령 · 통계를 끄지 않은 명령이 없는지 본다.

## 쓰는 순서

설계 문서 · 시안 · 룰북이 먼저다. 이 안내서는 그다음 "같은 일을 더 표준에 가깝게" 찾는 데 쓴다. 안내서대로 하면 설계와 달라지는 곳은 코드를 바꾸지 않고 05-questions 로 묻는다(CLAUDE.md).

## 판 올리기

PR 로 한다. 새 판의 꾸러미에서 같은 폴더를 다시 가져와 위 두 가지를 다시 고치고, 바뀐 안내를 PR 에 적는다.
