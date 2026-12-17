import { seatClass, seatWidth } from '@/core/domain/seat'

/**
 * 좌석 사용률 게이지(design-system "좌석 사용률 막대", 03-decisions 13-251 · 리뷰 R-189) — 시트를 칸 하나씩 채우던 격자를 대신한다.
 * 바탕 `--a200`, 채움 `--u0` ~ `--u4`(사용률 구간), 상한을 넘으면 끝까지 채우고 `--u4`. 상한이 없는 플랜은 그리지 않는다(부르는 쪽이 `n / 무제한`).
 *
 * `label` 을 주면 그림 하나로 읽힌다(`role="img"`). 같은 뜻을 옆 글자가 이미 말하면 `label` 없이 장식으로 숨긴다.
 * `thick` 은 카드의 대표 그림(대시보드 "시트 사용") — 높이 8px, 그 밖은 4px.
 */
export function SeatGauge({ used, total, label, thick, className }: {
  used: number
  total: number
  label?: string
  thick?: boolean
  className?: string
}) {
  const cls = ['seat__bar', thick ? 'seat__bar--thick' : '', className ?? ''].filter(Boolean).join(' ')
  return (
    <span className={cls} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      <span className={seatClass(used, total)} style={{ width: `${seatWidth(used, total)}%` }} />
    </span>
  )
}
