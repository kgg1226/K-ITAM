// 다른 모듈의 **화면**에 끼울 수 있는 UI 조각을 공개하는 창구.
//
// `reads.ts` 가 서버 데이터의 공개 면이라면 여기는 화면 조각의 공개 면이다.
// 층 방향은 똑같다 — 낮은 층의 `ui` 만 쓴다. 소프트웨어 현황·상세 화면은
// 좌석과 비용을 함께 보여주는 조합 화면이라 cost(층 2)가 소유하는데,
// 거기에 들어갈 소프트웨어·플랜·계정 등록 폼은 account(층 1)의 것이다.
//
// 등록만을 위한 화면을 새로 만들지 않는다는 screens.md 의 약속을 지키면서
// 모듈 경계를 넘지 않으려면 이 창구가 필요하다.

export { SoftwareNew } from './pages/software-new'
export { SoftwareEdit } from './pages/software-edit'
export { SoftwareSeatAuto } from './pages/software-seat-auto'
// 소프트웨어 목록 위 "원장에 없는 앱" 구획(03-flows 47 · 리뷰 R-301) — 목록 화면은 cost 가 그린다
// 화면 머리 ⋯ "대상 아님 n개 보기"(13-359 ⑦) 문구도 함께 — 목록 화면이 그린다
export { UnlistedApps } from './pages/unlisted-apps'
export { UNLISTED_APPS_WORDS } from './pages/unlisted-apps-words'
// 소프트웨어 수정 칸의 내년 예상 인상률 재료(리뷰 R-101) — 셈과 금액 판정은 cost 가 하고 칸만 account 가 그린다
export type { SoftwareRaiseField } from './pages/software-form'
// 플랜 추가 · 수정 · 삭제 칸 — 소프트웨어 상세의 오른쪽 영역에 열린다(03-decisions 13-66, 리뷰 R-37)
export { PlanForm } from './pages/plan-form'
export { AssignBlock } from './pages/assign-block'
// 계정 표는 하나다 — 계정 관리와 소프트웨어 상세가 함께 쓴다(04-usage-feedback 18 · 19 · 20).
export { AccountRows } from './pages/account-rows'
// 관리 책임자 머리 · 이관 확인 상자 · 할당 · 해제 요청 묶음(03-flows 21, 단계 U-5) — 소프트웨어 상세(cost)가 끼운다
export { ManagerHead, ManagerTransferBox } from './pages/manager-head'
export { RequestBox } from './pages/request-box'
// 도입 보안 검토 머리 조각 · 기록 칸(03-flows 35 · 리뷰 R-239) — 소프트웨어 상세(cost)가 끼운다
export { SoftwareReviewMark } from './pages/software-review'
export { SoftwareReviewForm } from './pages/software-review-form'
// 계정 하나 해제 단추 — 퇴사 정리 상자의 "해제할 계정" 줄(03-decisions 13-179, 리뷰 R-94). 줄마다 월 비용을 붙여 cost 가 그 묶음을 그린다
export { ReleaseButton } from './pages/release-button'
// 소프트웨어 목록 "보안 검토" 선택 칸의 말(03-flows 35 · 리뷰 R-239) — 목록(cost)이 그린다
export { SOFTWARE_REVIEW_WORDS } from './pages/software-review'
// 관리자 설정 › 외부 연동 카드의 업무 도구 줄 "Google Workspace" · "Microsoft 365"(13-349 ③ · 리뷰 R-293) — 설정 화면(core)이 카드 끝에 끼운다
export { SeatSyncLines } from './pages/seat-sync-lines'
// 같은 카드의 "Microsoft" 줄 하나(13-383 ③ · 리뷰 R-316) — Intune · Microsoft 365 가 같은 연결 정보, 아래 갈래 넷
export { MicrosoftLine } from './pages/microsoft-line'
