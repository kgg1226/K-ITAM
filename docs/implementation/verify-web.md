# 검증 — 자동 웹 점검과 웹 접근성

> v1.0 · 2026-12-31 · `verify-e2e.md` 에서 분리했다. 다른 절의 위치는 `verify.md` 의 "문서 구성" 표에 있다.

## 자동 웹 점검 (13-308)

CI 의 "자동 웹 점검" 단계와 같은 스크립트를 로컬에서 실행한다. Docker 가 되는 환경에서, 빌드한 앱을 실행한 뒤:

```
npm run build && npm start &
bash .github/scripts/websec.sh http://localhost:3000 /tmp/websec-out
```

| 확인 | 이렇게 보인다 |
|---|---|
| 끝 줄 | "웹 점검 결과 — 경고 종류: 높음 n · 중간 n · 낮음 n · 정보 n" 뒤 "통과" 또는 실패 목록. 30초 안팎 |
| 높은 위험이 예외 목록 밖에 있을 때 | 규칙 번호 · 이름 · 주소 다섯 개까지 기재하고 **종료 코드 1** |
| 서버를 실행하지 않고 돌림 | 도구가 접속하지 못해 "웹 점검 도구가 오류로 끝났습니다(종료 코드 3)" 로 **실패** — 통과로 넘어가지 않는다. 보고서가 비면 판정도 "점검한 사이트가 없습니다" 로 실패한다 |

도구 이미지는 `ghcr.io` 와 Docker Hub(`zaproxy/zap-stable`)에 같은 digest 로 있다. 스크립트는 Docker Hub 이름을 쓴다. 결과 폴더(`report.html` · `report.json`)는 저장소에 넣지 않는다. 기록은 `docs/implementation/security-check.md`.

## 웹 접근성 (13-298)

단계를 닫기 전과 화면을 변경한 PR 에서 한 번 실행한다. 화면 60개를 세 모양(1440 라이트 · 390 라이트 · 1440 다크)으로 열어 axe 규칙(WCAG 2.0 · 2.1 A · AA, 2.2 AA)의 위반 노드를 집계한다. **위반 수가 데이터에 따라 달라지므로 측정 조건을 지킨다** — 빈 DB 에 시드와 예시 데이터를 넣고 운영 빌드로 실행한다.

```
npx prisma migrate deploy && npm run db:seed && node --import tsx scripts/seed-demo-cost.ts
npm run build && npm start &
E2E_A11Y=1 npx playwright test e2e/a11y.spec.ts --project=screens
```

| 확인 | 이렇게 보인다 |
|---|---|
| 끝 줄 | "웹 접근성 — 화면 60개 × 3 모양, 위반 노드 n(기준선 n)". 3분 안팎 |
| 기준선보다 늘어남 | "화면 · 모양 · 규칙: 기준 → 지금" 목록과 함께 **실패**. 새 화면은 기준선 0 에서 시작한다 |
| 기준선보다 줄어듦 | 통과하고 줄어든 곳을 기재한다. `A11Y_WRITE=1` 을 지정해 다시 실행하면 `e2e/a11y-baseline.json` 의 수치를 낮춘다(늘어난 곳이 있으면 쓰지 않는다) |
| 직무 그림 예외 | 라벨에 직무명 · 인원이 없으면 예외가 성립하지 않아 **실패** |

`E2E_A11Y` 없이 실행하는 `npm run test:e2e` 에서는 이 테스트를 건너뛴다(데이터가 다른 DB 에서 수치가 맞지 않음). 이번 측정 전체는 `test-results/a11y-now.json` 에 남는다(저장소에 넣지 않음). 예외는 `allowed` 에 규칙 · 선택자 · 결정 번호를 함께 기재한 것만 둔다. 색 대비(`color-contrast`)는 예외로 두지 않는다.
