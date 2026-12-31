# 검증 — 브라우저 자동 테스트

> v2.0 · 2026-12-31 · 파일별 설명 표를 삭제하고 작성 기준을 `docs/rulebook/05-test.md` "화면 테스트 작성 기준" 으로 이동했다. 이 문서는 실행 방법만 다룬다. 다른 절의 위치는 `verify.md` 의 "문서 구성" 표에 있다.

### 화면 왕복 — `npm run test:e2e`

직접 클릭해 확인한 결과는 저장소에 남지 않는다. 단계 4-D 에서 34건을 직접 확인하고도 치명 결함 두 건이 병합되었다(07-pitfalls 39). 화면의 동작은 `e2e/` 의 테스트로 고정한다.

```bash
npm run build && npm start &                                # 서버를 먼저 실행한다
npm run test:e2e                                            # 전체
npx playwright test --project=setup                         # 로그인 상태 저장(파일 하나만 실행하기 전에 한 번)
npx playwright test e2e/contract.spec.ts --project=screens --no-deps   # 변경한 화면의 파일만
```

**CI 가 PR · main 푸시마다 전체를 실행한다**(2026-12-28, 03-decisions 13-379 · 리뷰 R-311, `.github/workflows/ci.yml` 의 `e2e` 작업). 셋으로 나눠 각각 빈 DB 에 시드만 넣고 실행한다(`--shard=1/3` ~ `3/3`). 로컬에서는 변경한 화면의 파일만 실행해도 된다. 이때 `--no-deps` 를 생략하면 등록된 자료가 없는 DB 를 전제하는 `empty` 프로젝트가 먼저 실행된다. 실패를 건너뛰게 하거나 자동으로 다시 실행하지 않는다 — 간헐적으로 실패하는 테스트는 원인을 찾아 수정한다.

| 필요한 값 | 용도 | 없을 때 |
|---|---|---|
| `.env` 의 `SEED_ADMIN_PASSWORD` · `E2E_PASSWORD` · `E2E_NEW_PASSWORD` | 시드 계정의 로그인과 최초 비밀번호 변경. 코드에 기본값을 두지 않는다(07-pitfalls 47) | 실행되지 않는다 |
| 서버의 `FEEDBACK_REPO=example-owner/example-repo` | 의견함의 Git 작업. 테스트는 `E2E_FEEDBACK_REPO`(기본값 동일)와 비교한다(리뷰 R-46) | Git 작업 버튼이 비활성화되어 `feedback.spec.ts` 가 실패한다 |

시드 계정은 최초 로그인에서 비밀번호 변경이 강제되므로 `login()` 이 그 화면을 통과한다. 이 경로가 차단되면 처음 설치한 사람이 아무 작업도 할 수 없다.

파일은 이름 순서로 하나씩 실행된다. `account-unlinked.spec.ts` 는 시드 최고 관리자를 임직원과 연결하는 테스트보다 먼저 실행되어야 하므로 파일 이름을 변경하지 않는다.
