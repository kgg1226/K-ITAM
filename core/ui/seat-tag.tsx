import { seatClass, seatWidth } from '@/core/domain/seat'
import { common } from '@/core/locales/ko'

/**
 * 시트 칸(03-decisions 13-193 ①, screens "표기 다듬기") — "사용 n시트" 와 막대. **넘을 때만** 위험 꼬리표 "n시트 초과"(막대도 위험색),
 * **남을 때만** "미사용 n시트". 쓰는 시트가 보유와 같으면 아무 말도 붙이지 않는다(13-65). **상한 숫자는 적지 않는다** — 상한은 플랜 수정 칸에서만
 * 보인다(rulebook 04-ui "적게 적는다"). 상한이 없으면(`null`) 막대 없이 "사용 n시트"(n 은 이용자 수 — 03-flows 10 "상한 없는 플랜").
 * 플랜 요약 표(소프트웨어 상세)와 비교 탭 원형 그래프 범례가 같은 조각을 쓴다 — 화면마다 말을 따로 적지 않는다.
 *
 * 막대는 장식이다(`aria-hidden`) — 같은 뜻을 글자("사용 n시트" · 꼬리표)가 말한다(Modern Web Guidance accessibility — 색 · 그림만으로 뜻을 전하지 않는다).
 */
export function SeatUse({ used, total, over: overSum, idle: idleSum, className }: {
  used: number
  total: number | null
  /** 플랜 여럿을 더한 줄(비교 탭 범례) — 플랜마다 센 넘긴 시트 · 남은 시트의 합. 없으면 `used` · `total` 로 센다 */
  over?: number
  idle?: number
  className?: string
}) {
  const over = overSum ?? (total === null ? 0 : Math.max(0, used - total))
  const idle = idleSum ?? (total === null ? 0 : Math.max(0, total - used))
  return (
    <span className={className ? `seat-use ${className}` : 'seat-use'}>
      <span className="seat-use__used">{common.seatUsed(used)}</span>
      {total !== null && (
        <span className="seat__bar seat-use__bar" aria-hidden="true">
          <span className={seatClass(used, total)} style={{ width: `${seatWidth(used, total)}%` }} />
        </span>
      )}
      {over > 0 && <span className="tag tag--warn seat-use__over">{common.seatOver(over)}</span>}
      {idle > 0 && <span className="seat-use__idle">{common.seatIdle(idle)}</span>}
    </span>
  )
}
