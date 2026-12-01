// 화면 · api 로 보내는 값의 모양(절대 규칙 2). 여기 적은 칸만 나간다.
// 원장의 거름 목록(이름 · 자산번호 · 시리얼)은 어느 dto 에도 없다(03-decisions 13-111).
import type { FeedbackKind, FeedbackStatus } from './rules'

/** 의견함 목록 한 줄 — 적은 사람은 **직무만**(03-decisions 13-114) */
export type FeedbackRowDto = {
  id: string
  no: number
  kind: FeedbackKind
  title: string
  /** 적은 때의 직무. 없으면 null — 화면은 "직무 없음" */
  writerJob: string | null
  status: FeedbackStatus
  /** 붙여 넣은 이슈의 번호와 주소. 없으면 null */
  issueNumber: number | null
  issueUrl: string | null
  /** ISO 시각 */
  createdAt: string
}

/** 의견 상세 — 이름은 이 값에만 있다(13-114). Git 작업 미리보기 · 새 창 주소에는 들어가지 않는다 */
export type FeedbackDetailDto = FeedbackRowDto & {
  happened: string
  expected: string | null
  screenPath: string | null
  rejectReason: string | null
  writerName: string | null
  version: number
}

/** 칩의 건수 — 전체 · 상태 다섯 · 닫힘(완료 + 반려) */
export type FeedbackCountsDto = Record<FeedbackStatus | 'ALL' | 'CLOSED', number>

export type FeedbackInboxDto = {
  rows: FeedbackRowDto[]
  counts: FeedbackCountsDto
  /** `FEEDBACK_REPO` 가 `owner/name` 꼴로 있는가 — 없으면 Git 작업 단추를 잠근다 */
  repoReady: boolean
}

/** Git 작업 미리보기 — 서버가 거른 제목 · 본문과 가린 곳의 수. 무엇을 가렸는지(값)는 없다 */
export type FeedbackPreviewDto = {
  title: string
  body: string
  labels: string[]
  hidden: number
}

/** 확인 — 서버가 다시 거른 뒤 만든 새 이슈 화면 주소. 화면은 이 주소만 연다 */
export type FeedbackRegisterDto = { url: string; hidden: number; version: number }

export type FeedbackSubmitDto = { id: string; no: number }
