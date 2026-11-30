import type { PanelProps } from '@/core/slots'
import { FeedbackDialog } from './feedback-dialog'

/**
 * 머리 자리(`top.actions`)의 조각 — 프로필 바로 왼쪽의 "의견 보내기"(03-decisions 13-71, 그림 U8 ①). 로그인한 누구나 보인다
 * (`canSendFeedback`, slot 의 `can`). 창은 클라이언트 조각이 연다.
 */
export default function FeedbackButton(_props: PanelProps) {
  return <FeedbackDialog />
}
