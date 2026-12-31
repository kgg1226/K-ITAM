import { requireCtx } from '@/core/auth/require-ctx'
import { orNotFound, uuidOr404 } from '@/core/http/page-guard'
import { showDate } from '@/core/ui/date'
import { kstToday } from '@/core/domain/day'
import { getNetworkDraw } from '../service'
import { NetworkDrawEditor } from './network-draw-editor'
import { ko } from '../locales/ko'

/** 브라우저 탭 제목 — 화면 머리와 같은 상수(rulebook 04-ui "브라우저 탭 제목", 13-404 · 리뷰 R-357) */
export const metadata = { title: ko.drawTitle }

/**
 * 구성도 그리기(screens "구성도 그리기", 03-flows 48). 최고 관리자만 — 아니면 404. `?from=` 은 이어 그릴 버전이다.
 * 저장하면 지금 버전 업로드와 같은 api 로 새 버전이 된다(기존 버전은 그대로).
 */
export default async function NetworkDrawPage(props: { params: Promise<{ locale: string }>; searchParams: Promise<{ from?: string }> }) {
  const [{ locale }, q, ctx] = await Promise.all([props.params, props.searchParams, requireCtx()])
  const from = q.from ? uuidOr404(q.from) : undefined
  const view = await orNotFound(getNetworkDraw(ctx, from))
  return <NetworkDrawEditor view={view} locale={locale} day={showDate(kstToday())} />
}
