# 문서 안내

자산 원장(asset-ledger) 저장소의 문서 모음. **작업을 시작하기 전에 해당 문서를 먼저 읽는다.**

## 무엇부터 읽나

| 상황 | 읽을 것 |
|---|---|
| 이 프로젝트를 처음 봄 | `design/01-overview.md` → `roadmap.md` |
| 다음에 뭘 만들지 모름 | `roadmap.md` |
| 테이블을 만들거나 고침 | `design/02-data-model.md` + `rulebook/02-data.md` |
| 기능 동작이 궁금함 | `design/03-flows.md` |
| 누가 무엇을 할 수 있는지 | `design/07-permissions.md` |
| 코드를 어디에 둘지 모름 | `design/04-architecture.md` + `rulebook/01-structure.md` |
| service·api 를 씀 | `design/04-architecture.md` + `rulebook/03-service.md` |
| 화면을 만듦 | `screens.md` + `design-system.md` + `rulebook/04-ui.md` |
| 색·테마·폰트를 건드림 | `design-system.md` (정본은 화면 시안 `docs/design/mockup/app.html`) |
| 테스트를 씀 | `rulebook/05-test.md` |
| 배포·백업·스케줄 | `design/05-operations.md` |
| AWS 보안그룹·IAM·S3 (ISMS-P 2.10.2) | `design/08-cloud.md` |
| 라이브러리를 추가하려 함 | `design/06-tech-choices.md` |
| 이름을 정함 | `rulebook/06-glossary.md` |
| 막힘 | `rulebook/07-pitfalls.md` |
| 리뷰 지적을 고침 | `review/01-structure.md` |

## 문서 두 종류

- **`design/`** — 왜 이렇게 되어 있는지. 바꾸려면 먼저 여기를 고친다.
- **`rulebook/`** — 어떻게 써야 하는지. 코드를 쓸 때 지킬 것.

설계와 다르게 가야 할 이유가 생기면 **코드를 먼저 바꾸지 않는다.** 설계 문서를 고치고, 룰북을 고치고, 그다음 코드로 간다.

## 코드를 쓸 때

`docs/implementation/step-1.md` 에 단계 1 의 전체 코드가 있다. 단계 2 이후는 `roadmap.md` 를 보고 이 문서들을 근거로 직접 만든다.

단계를 닫기 전에 `docs/implementation/verify.md` 대로 한 번 돌린다. `tsc`·단위 테스트·빌드가 통과한 코드도 실제로는 동작하지 않을 수 있다 — 1단계에서 그런 결함이 5건 나왔다.
