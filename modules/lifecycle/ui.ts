// 다른 모듈의 **화면**에 끼울 수 있는 UI 조각을 공개하는 창구(rulebook 01 — reads.ts 와 짝).
//
// 첨부는 lifecycle 의 표다. 계약 상세(cost, 층 2)가 계약서 첨부를 보여 주려면 이 조각을 쓴다 —
// cost 가 attachment 표를 직접 읽으면 층 가드에 걸린다(step-8 "첨부 자리").

export { AttachmentPanel } from './pages/attachment-panel'

// 자산 상세 "끝나는 날" 의 한 줄(03-decisions 13-97 · 리뷰 R-52). 보안 지원 종료 줄은 eol(층 2)이 조각 자리 `asset.endDates` 에
// 그린다 — 세 줄이 같은 모양이 되도록 이 조각을 쓴다.
export { EndDateRow, EndDay } from './pages/end-date-row'
