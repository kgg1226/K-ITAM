import type { EndpointStatusDto } from '@/core/app/endpoint/read'
import { endpointBreaches } from '@/core/app/endpoint/read'
import { endpointText as t } from '@/core/locales/ko'
import { showDate } from './date'

/**
 * 자산 상세 OS 칸 아래 "보안 상태" 한 줄의 값(03-decisions 13-278 ④ · 리뷰 R-231, 기준 그림 `mockup/endpoint-security-1217/`).
 * 모두 지키면 "준수 · 날짜 확인"("준수" 만 청록), 어기면 어긴 항목만 주황, 마지막 확인 90일 넘으면 "확인 90일 지남" 주황. 붉은색은 쓰지 않는다.
 * 마지막 수집 시각은 title 로만. 줄을 그릴지(연동 · 기록 있음)는 부르는 쪽이 정한다.
 */
export function EndpointLine({ s }: { s: EndpointStatusDto }) {
  const breaches = endpointBreaches(s)
  const parts: React.ReactNode[] = []
  if (breaches.length === 0) parts.push(<b key="ok" className="endpoint-line__ok">{t.ok}</b>)
  for (const b of breaches) parts.push(<span key={b} className="endpoint-line__warn">{t.breach[b]}</span>)
  if (s.stale) parts.push(<span key="stale" className="endpoint-line__warn">{s.lastSeenDay ? t.stale : t.neverSeen}</span>)
  else if (s.lastSeenDay) parts.push(<span key="day" className="num">{t.checked(showDate(s.lastSeenDay))}</span>)
  return (
    <span className="endpoint-line" title={t.collectedTitle(showDate(s.collectedAt, { time: true }))}>
      {parts.flatMap((p, i) => (i === 0 ? [p] : [<span key={`d${i}`} aria-hidden="true"> · </span>, p]))}
    </span>
  )
}
