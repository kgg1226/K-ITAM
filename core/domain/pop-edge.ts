/**
 * 펼치는 상자의 화면 안 배치(rulebook 04-ui "폰 너비", 리뷰 R-404). 버튼에 맞춘 위치를 기준으로, 화면 밖으로 나가는 만큼만 안쪽으로
 * 이동해 좌우 여백 `POP_MARGIN` 을 유지한다. 폭이 화면 폭에서 여백 두 배를 뺀 값보다 크면 그 값으로 줄인다. 순수 함수 — 측정과 적용은
 * `core/ui/keep-in-view.ts`.
 */

/** 화면 좌우 여백(px) */
export const POP_MARGIN = 16

/** 상자가 가질 수 있는 가장 큰 폭 */
export const popMaxWidth = (viewport: number, margin = POP_MARGIN): number => Math.max(0, viewport - margin * 2)

/**
 * 상자를 가로로 이동할 거리(px, 오른쪽이 +). `left` · `right` 는 화면 왼쪽에서 잰 상자의 양 끝(폭은 이미 `popMaxWidth` 이하)이다.
 * 화면 안이면 0, 왼쪽으로 나가면 +, 오른쪽으로 나가면 -. 양쪽 모두 나가면(폭이 너무 넓음) 왼쪽 끝을 맞춘다.
 */
export function popShift(left: number, right: number, viewport: number, margin = POP_MARGIN): number {
  if (left < margin) return margin - left
  if (right > viewport - margin) return Math.max(viewport - margin - right, margin - left)
  return 0
}

/** 클라우드 탭 목록 상자의 놓을 곳(screens asset-map "목록 상자") — 클릭한 상자의 오른쪽 → 왼쪽 → 바로 아래 */
export type SidePlace = { side: 'right' | 'left'; left: number } | { side: 'below'; left: number; width: number }

/**
 * `anchor` 는 클릭한 상자의 화면 좌표(왼쪽 · 오른쪽 끝), `width` 는 목록 상자의 폭. 반환하는 `left` 도 화면 좌표다.
 * 오른쪽 · 왼쪽 어디에도 들어가지 않으면 아래에 좌우 여백을 뺀 전체 폭으로 놓는다.
 */
export function sidePlace(anchor: { left: number; right: number }, width: number, viewport: number, gap = 8, margin = POP_MARGIN): SidePlace {
  const right = anchor.right + gap
  if (right + width <= viewport - margin) return { side: 'right', left: right }
  const left = anchor.left - gap - width
  if (left >= margin) return { side: 'left', left }
  return { side: 'below', left: margin, width: popMaxWidth(viewport, margin) }
}

/**
 * 목록 상자의 세로 위치(screens asset-map "목록 상자" — 페이지 끝이라 아래 공간이 부족할 때만 위로 이동). `top` 은 문서 기준으로 정한
 * 상자의 위쪽 끝, `height` 는 상자 높이, `pageBottom` 은 상자를 빼고 잰 문서의 높이다. 상자 아래 끝이 페이지 끝에서 여백 안에 들어오면
 * 그대로 두고, 넘으면 넘는 만큼만 올린다. 문서 위쪽 여백보다 위로는 올리지 않는다.
 */
export function popLift(top: number, height: number, pageBottom: number, margin = POP_MARGIN): number {
  const limit = pageBottom - margin
  if (top + height <= limit) return top
  return Math.max(margin, limit - height)
}
