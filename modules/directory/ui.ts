// 다른 곳의 **화면**에 끼울 수 있는 UI 조각을 공개하는 창구(rulebook 01 — reads.ts 와 짝).
//
// 관리자 설정 › 외부 연동 카드는 core 의 화면이고, 보안 교육 이수 · 서약 자동 수집 줄은 directory 의 원장을 읽는다(03-flows 34 · 리뷰 R-244).
// 설정 화면이 이 조각을 받아 카드 끝에 끼운다.

export { TrainingSyncLines } from './pages/sync-lines'
// 임직원 자동 반영(03-flows 14-3 · 리뷰 R-300) — 업무 도구 줄 아래 "임직원 수집" 한 줄 · "대상 아님 n개" 창
export { PeopleSyncLine, PeopleSyncBranch, peopleStatusOf } from './pages/people-sync-line'
