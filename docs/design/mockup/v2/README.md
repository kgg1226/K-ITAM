# 화면 시안 v1.6

> v1.6 · 2026-11-23 · 형운님이 디자인 캔버스에서 검토를 마친 화면 시안입니다. 이 폴더의 화면이 **단계 U 의 정본**입니다.

## 이 폴더를 쓰는 법

| 원칙 | 내용 |
|---|---|
| 정본 | 색·글꼴·간격·문구는 이 폴더의 HTML 을 따릅니다. `../app.html` 은 단계 D 까지의 정본이며 이번 단계부터 참고용입니다 |
| 예시 데이터 | 화면의 이름·이메일·금액은 모두 지어낸 값입니다. 코드나 시드에 옮기지 않습니다 |
| 보는 방법 | PNG 를 먼저 보고, 간격이나 색 값이 필요하면 HTML 을 엽니다. HTML 은 인터넷에서 Pretendard 글꼴을 받아 그립니다 |
| 움직임 | 캔버스에서 눌러 볼 수 있던 화면(대시보드의 비교 기준·프로필 메뉴, 소프트웨어 목록의 할당 창, 속성 정의의 사용 안내)은 기본 상태 하나로 굳혀 저장했습니다. 동작은 `docs/screens.md` 가 정본입니다 |
| 어긋날 때 | 이 시안과 `docs/screens.md` 가 다르면 `docs/screens.md` 를 따릅니다. 시안은 모양, 문서는 규칙입니다 |

## 화면 목록

| 화면 | HTML | 이미지 |
|---|---|---|
| 0. 정할 것 9건 — 1안 · 2안 · 3안 (댓글로 골라 주십시오) | [`Decisions.html`](Decisions.html) | [`Decisions.png`](Decisions.png) |
| 1. 대시보드 — 오늘 할 일 · 소프트웨어·하드웨어 비용 비교 | [`Main.html`](Main.html) | [`Main.png`](Main.png) |
| 1-1. 대시보드 비용 카드 — 탭 4개 미리보기 | [`CostTabs.html`](CostTabs.html) | [`CostTabs.png`](CostTabs.png) |
| 2. 소프트웨어 목록 — 요약 · 좌석 · 목록에서 할당 | [`Software.html`](Software.html) | [`Software.png`](Software.png) |
| 3. 소프트웨어 상세 — 탭 · 플랜별 계정 · 여러 명 해제 | [`SoftwareDetail.html`](SoftwareDetail.html) | [`SoftwareDetail.png`](SoftwareDetail.png) |
| 4. 자산 상세 — 자산번호 수정 · 이력의 수행자 이름 | [`AssetDetail.html`](AssetDetail.html) | [`AssetDetail.png`](AssetDetail.png) |
| 5. 속성 정의 — 화면 안내 · 미리보기 | [`Attributes.html`](Attributes.html) | [`Attributes.png`](Attributes.png) |
| 6. 자산 목록 — 분류·상태 필터 · 여러 건 처리 | [`AssetList.html`](AssetList.html) | [`AssetList.png`](AssetList.png) |
| 6-1. 자산 › CSV 가져오기 — 분류별 예시 파일 (속성 열 자동 구성) | [`ImportCsv.html`](ImportCsv.html) | [`ImportCsv.png`](ImportCsv.png) |
| 7. 임직원 상세 — 여러 라이선스 한 번에 부여 | [`EmployeeDetail.html`](EmployeeDetail.html) | [`EmployeeDetail.png`](EmployeeDetail.png) |
| 8. 분류 — 상위 분류 변경 · 자산번호 규칙 | [`Classes.html`](Classes.html) | [`Classes.png`](Classes.png) |
| 9. 변경 이력 — 수행자 이름·이메일 | [`AuditLog.html`](AuditLog.html) | [`AuditLog.png`](AuditLog.png) |
| 10. 로그인 이력 — 허용 IP 아닌 접속 실패 포함 | [`LoginLog.html`](LoginLog.html) | [`LoginLog.png`](LoginLog.png) |
| 11. 알림함 — 종 버튼의 전체 보기 | [`Inbox.html`](Inbox.html) | [`Inbox.png`](Inbox.png) |
| 12. 계정 — 퇴사자·주인 없는 계정 | [`Accounts.html`](Accounts.html) | [`Accounts.png`](Accounts.png) |
| 13. 내보내기 — 심사용 기록 | [`Export.html`](Export.html) | [`Export.png`](Export.png) |
| 14. 조직 — 조직도 · 구성원 | [`Org.html`](Org.html) | [`Org.png`](Org.png) |
| 15. 직무 및 보안 등급 — 직무별 CIA 점수 · 기본 라이선스 | [`JobGrade.html`](JobGrade.html) | [`JobGrade.png`](JobGrade.png) |
| 16. 일반 설정 — 개인 설정만 (모든 사용자) | [`Settings.html`](Settings.html) | [`Settings.png`](Settings.png) |
| 17. 관리자 설정 — 부여받은 권한의 항목만 표시 (예: 자산 담당자 홍길동) | [`AdminSettings.html`](AdminSettings.html) | [`AdminSettings.png`](AdminSettings.png) |
| 18. 최고 관리자 설정 — 사용자별 권한 | [`SuperAdminUsers.html`](SuperAdminUsers.html) | [`SuperAdminUsers.png`](SuperAdminUsers.png) |
| 19. 최고 관리자 설정 — 권한 그룹 (직접 구성) | [`SuperAdminGroups.html`](SuperAdminGroups.html) | [`SuperAdminGroups.png`](SuperAdminGroups.png) |
| 20. 최고 관리자 설정 — 정보 공개 범위 | [`SuperAdminVisibility.html`](SuperAdminVisibility.html) | [`SuperAdminVisibility.png`](SuperAdminVisibility.png) |

`Decisions` 는 화면이 아니라 **결정 대기 9건의 1안 · 2안 · 3안**입니다(03-decisions ⑦). 고른 안이 정해지기 전에는 그 안을 만들지 않습니다(`docs/implementation/step-U.md` "결정 대기").
