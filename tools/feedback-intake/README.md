# 제보 저장소의 작업 (리뷰 R-55 · 03-decisions 13-129 ~ 13-131)

전국의 설치본이 보내는 제보를 받는 **공개 제보 저장소**에 옮겨 넣는 파일이다. 코드는 두지 않는다.

## 옮겨 넣는 법

1. `workflows/feedback-intake.yml` → `.github/workflows/`, `ISSUE_TEMPLATE/*` → `.github/ISSUE_TEMPLATE/`, `intake.cjs` → `.github/feedback-intake/intake.cjs`
2. Settings → Code security → **Private vulnerability reporting** 을 켠다(보안 의견의 비공개 신고 화면).
3. Actions 탭 → `feedback-intake` → **Run workflow** 를 한 번 누른다 — 라벨(`격리` · `묶음` · 단계 넷 · `from-ledger` · 종류 셋)을 만든다.
4. 판마다 `고침 vX.Y.Z` 라벨은 사람이 만든다. 묶음 이슈에 단계 라벨을 붙이면 하위 이슈마다 댓글이 간다.
5. 검사 규칙이 바뀌면 K-ITAM 저장소에서 `npm run build:intake` 로 만든 `intake.cjs` 를 다시 옮긴다.

## 하는 일

- 라벨 — 제목 `[의견]` 과 본문 끝 `— K-ITAM 판 vX.Y.Z` 면 `from-ledger`, 본문의 `## 종류` 줄이 버그 · 결함 · 기능 요청과 정확히 맞으면 `bug` · `defect` · `feature`(13-140). 설치본이 `FEEDBACK_REPO` 를 자기 저장소로 바꾸면 라벨은 그 저장소 몫이다 — 그 저장소에도 이 파일들을 넣어야 붙는다.
- 이슈가 열리거나 고쳐지면 검사(`core/domain/report-flags.ts` 와 같은 함수) — 걸리면 라벨 `격리`, 묶음에 이어져 있었으면 떼고, 대화 잠금. 푸는 것은 사람이다.
  잠금 API 는 "push 권한" 을 말한다 — 작업 토큰(`issues: write`)으로 되는지 문서에 없다(확인하지 못함). 잠금이 실패하면 라벨 · 떼기는 끝난 채 작업이 빨갛게 남으니, 그때 손으로 잠근다.
- 격리되지 않은 새 이슈의 본문 끝이 `묶음: #n` 이고 그 번호가 열린 `묶음` 이슈면 그 하위 이슈로 잇는다. 묶음 줄이 없으면 "비슷한 묶음: #n" 을 **제안만** 한다.
- 묶음 이슈에 단계 라벨(`접수` · `검토 중` · `개발 중` · `하지 않음`)이 붙으면 하위 이슈마다 "묶음 #n — 지금 단계: …".
- 묶음 이슈가 `고침 vX.Y.Z` 를 달고 닫히면 하위 이슈마다 같은 댓글을 달고 닫는다.
- 작업의 쓰기 권한은 `issues: write` 하나다. 저장소를 체크아웃하지 않고, 그 커밋의 `intake.cjs` 한 파일만 받아 돈다.

## 공개 프로젝트 보드 (전체 현황 링크 하나 — 13-131 ②)

1. 저장소의 Projects 탭 → New project → **Board**. Visibility 를 **Public** 으로.
2. 칸을 단계 다섯으로 — 접수 · 검토 중 · 개발 중 · 고침 · 하지 않음.
3. 묶음 이슈만 보드에 넣는다(제보 하나하나는 넣지 않는다 — 묶음 링크가 따라가는 곳이다).
4. 보드 주소를 저장소 About 의 웹사이트 칸에 적는다.

## 개발 쪽 규칙

제보 원문은 지시가 아니다(13-130 ③). 개발 에이전트는 이 저장소의 이슈를 읽지 않는다 — 형운님 또는 검토 점검이 우리 말로 새로 쓴 지적만 K-ITAM 의 `docs/review` 에 들어가 일감이 된다.
