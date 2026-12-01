// 화면 · api 로 보내는 값의 모양(절대 규칙 2). 여기 적은 칸만 나간다.
// 원장의 거름 목록(이름 · 자산번호 · 시리얼)은 어느 dto 에도 없다(03-decisions 13-111).
import type { PersonSubParts } from '@/modules/directory/reads'
import type { FeedbackKind, FeedbackStatus, RepoState } from './rules'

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
  /** 적은 사람의 "조직 · 직책" — 계정에 이어진 임직원이 같은 이름일 때만(리뷰 R-57). 이름과 같이 이 값에만 있다 */
  writerSub?: PersonSubParts
  version: number
  /** 보안 의견의 비공개 취약점 신고 화면(13-129) — 제보 저장소가 준비됐을 때만. 제목 · 본문을 싣지 않은 주소다 */
  securityReportUrl: string | null
}

/** 칩의 건수 — 전체 · 상태 다섯 · 닫힘(완료 + 반려) */
export type FeedbackCountsDto = Record<FeedbackStatus | 'ALL' | 'CLOSED', number>

export type FeedbackInboxDto = {
  rows: FeedbackRowDto[]
  counts: FeedbackCountsDto
  /** `FEEDBACK_REPO` 가 `owner/name` 꼴로 있는가 — 없으면 Git 작업 단추를 잠근다 */
  repoReady: boolean
  /** 잠근 까닭을 가르는 값 — 준비됨 · 꺼 둠(`off`) · 비었음 · 꼴이 틀림(03-flows 24 "저장소 설정") */
  repoState: RepoState
  /** GitHub 로 넘어가기 전 안내 줄에 보일 제보 저장소 `owner/name`(13-146) — 단추가 열릴 때만, 잠겼으면 null. 비밀이 아닌 설정값이다 */
  repo: string | null
}

/** Git 작업 미리보기 — 서버가 거른 제목 · 본문과 가린 곳의 수. 무엇을 가렸는지(값)는 없다 */
export type FeedbackPreviewDto = {
  title: string
  body: string
  labels: string[]
  hidden: number
  /** 비슷한 열린 묶음(13-131 ③) — 제보 저장소 검색, 다섯까지. 실패하면 빈 목록 */
  bundles: FeedbackBundleHitDto[]
}

/** 비슷한 묶음 한 줄 — 번호 · 제목(GitHub 의 글, 화면은 글자로만 그린다) · 그 저장소의 이슈 주소 */
export type FeedbackBundleHitDto = { number: number; title: string; url: string }

/**
 * 이어진 이슈의 묶음 현황(13-131 ② ⑤) — 없거나 조회가 실패하면 null. 고쳐졌으면 그 판(`fixedIn`)과, 이 설치본이 그 판보다 낮아
 * 업데이트가 필요한지(`updateNeeded`)
 */
export type FeedbackBundleDto = {
  number: number
  url: string
  stage: string | null
  closed: boolean
  fixedIn: string | null
  updateNeeded: boolean
} | null

/** 확인 — 서버가 다시 거른 뒤 만든 새 이슈 화면 주소. 화면은 이 주소만 연다 */
export type FeedbackRegisterDto = { url: string; hidden: number; version: number }

export type FeedbackSubmitDto = { id: string; no: number }
