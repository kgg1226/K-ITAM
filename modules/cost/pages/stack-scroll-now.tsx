import { ScrollToNow } from '@/core/ui/scroll-to-now'

/** 재무 개요 · 미사용 시트 비용의 달별 쌓인 막대(`FinStack`) — 이번 달은 마지막 칸(리뷰 R-141) */
export function StackScrollNow() {
  return <ScrollToNow box=".fin__chart" now=".fin-stack__col--now" />
}
