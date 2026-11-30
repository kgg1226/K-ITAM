import { seatState } from '@/core/domain/seat'
import { common } from '@/core/locales/ko'

/**
 * 좌석 상태 꼬리표 — 쓰는 좌석이 보유 좌석보다 많으면 "1석 초과"(경고), 그 밖에는 그리지 않는다. 쓰는 좌석이 보유와 같은 것은
 * 알리지 않는다(03-decisions ⑩ 용어 · 13-65 · 06-glossary). 소프트웨어 현황 · 플랜 블록이 같은 조각을 쓴다 — 화면마다 말을 따로 적지 않는다.
 * 상한이 없으면(`null`) 넘칠 수 없으므로 그리지 않는다. 상한 0 에 한 명이라도 있으면 초과다(03-flows 10).
 */
export function SeatTag({ used, total }: { used: number; total: number | null }) {
  const s = seatState(used, total)
  if (s.kind === 'over') {
    return <span className="tag tag--warn" title={common.seatOverName}>{common.seatOver(s.over)}</span>
  }
  return null
}
