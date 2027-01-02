# 분실로 확정한 자산 — 기준 그림

> v1.0 · 2027-01-02 · 03-decisions 13-461 · 리뷰 R-428. main `f52de7a8` 빌드, Chromium, 예시 데이터. 왼쪽(붉은 점선)은 현재, 오른쪽(청록 실선)은 변경 후이며 테두리는 비교용 표시다. 변경 후는 실제 화면의 요소를 변경해 캡처했다. 디자인 합의 2027-01-02.

| 그림 | 위치 |
|---|---|
| `leave.png` · `leave-390.png` | 조직 › 임직원 › 임직원 상세 › ⋯ › 퇴사 처리. 분실로 확정한 노트북 1대를 사용 중인 사람 |
| `asset.png` | 자산 › 자산 상세. 사용 중 · 반출 중 · 분실로 확정한 노트북 |

규칙은 `docs/flows/loss.md` 8 "분실로 확정한 자산", 화면은 `docs/screens/lifecycle.md` · `docs/screens/directory.md` 에 있다.

- [폐기] 는 기존 위험 버튼(`btn btn--danger`)이며 지금의 폐기 입력 구역(자산번호 · 시리얼의 재입력, 사유)을 연다. 폐기 권한이 없으면 버튼이 없고 그 위치를 비워 둔다.
- 퇴사 정리의 분실 자산 행은 자산번호 링크 · 이름 · "분실" 태그만 표시한다. 분실 자산만 있으면 "회수할 자산 0" 이고 [퇴사 확정] 을 사용할 수 있다.
- 대시보드의 "초기화 필요" · "보안 미준수" 항목은 건수와 클릭해 여는 목록의 건수가 같아야 한다. 초기화 필요 알림의 링크도 같다. 자산 목록의 상태 필터와 도넛은 운영 상태를 기준으로 하므로 분실 자산을 계속 포함한다. 대시보드와 알림에서 이동할 때만 분실 자산을 제외하는 조건을 주소로 전달하고, 목록에는 기존 결과 문장과 "필터 해제" 로 표시한다.
- 일괄 처리에서 분실 자산을 선택하면 기존의 거절 안내를 사용한다.
- 서버가 거절할 때의 문장은 기존 `TransitionDenied` 의 사고 상태 문장을 사용한다.

## 수정할 위치

| 구분 | 파일 |
|---|---|
| 판정 함수 | `core/domain/asset/rules.ts`(`blocksLeave` · `assertAction` · `repairIn` · `carryIn` · `extendCarry` · `extendLoan` · `dispose`), `core/domain/asset/incident.ts`(되찾음) |
| 조회 조건 | `modules/lifecycle/rules.ts` `warrantyDueWhere`, `modules/lifecycle/reads.ts` `listLoanDue` · `listCarryDue` · `listAuditTargetIds`, `modules/lifecycle/service.ts` `countWipeRequired` · `runWipeRequiredReminder` · `listAssetViolationsTx`, `core/app/endpoint/read.ts` `ENDPOINT_FAIL_WHERE`, `modules/directory/service.ts` `LEAVE_BLOCKING_ASSETS`, 보안 지원 종료의 대상(`modules/eol`) |
| 화면 | `modules/lifecycle/pages/asset-detail.tsx` · `asset-actions.tsx` · `asset-table.tsx`, 퇴사 정리(`leaveAssetsOf`), `modules/inventory-audit` 의 회차 표 |
| CSV | `modules/integrity/rules.ts` `planTransition` |

- 초기화 필요였던 마지막 자산을 분실로 확정하면 남아 있는 초기화 필요 알림을 처리 완료로 변경한다(다른 경로로 0대가 되었을 때와 같은 처리).
- 분실을 확정한 시점에 퇴사 정리 화면을 열어 둔 경우에도 서버가 같은 판정을 사용하므로 결과가 일치한다.

## 테스트 항목

- 단위: 사고 상태 네 가지 × 운영 상태 다섯 가지에서 허용하는 동작, 분실 외 종류의 사고.
- DB: 분실 자산만 있는 사람의 퇴사 처리, 사용 중 · 수리 중인 분실 자산의 폐기, 되찾은 뒤의 운영 상태(사용자가 재직 · 퇴사), 만료 · 지연 · 초기화 필요 · 보안 위반 · 보안 지원 종료의 건수, 회차의 시작 · 진행 중 확정 · 마감 · 되찾음, 분실 의심과 조사 중은 제외되지 않음, 숨긴 동작의 api 요청 거절, 일괄 처리와 CSV 의 거절.
- e2e: 퇴사 정리와 자산 상세의 표시, 대시보드 건수와 목록 건수의 일치.
