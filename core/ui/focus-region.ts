/**
 * 줄의 단추로 처리하고 다시 그리면 그 줄(과 단추)이 사라진다 — 초점이 body 로 떨어지지 않게 단추를 품은 구역(`data-focus-region`)의
 * 제목(`data-focus-title`, `tabIndex={-1}`)으로 옮긴다(Modern Web Guidance `accessibility` "Manage focus correctly to and from updated
 * content"). 퇴사 정리 상자(03-decisions 13-161 · 리뷰 R-68)처럼 **아래 층 화면이 구역을, 위 층 조각이 줄을** 그릴 때 쓴다 — 둘이 서로를
 * import 하지 않고 이 이름 둘로만 만난다. 구역 밖에서 부르면 아무것도 하지 않는다.
 */
export function focusRegionTitle(from: Element | null | undefined): void {
  from?.closest('[data-focus-region]')?.querySelector<HTMLElement>('[data-focus-title]')?.focus()
}
