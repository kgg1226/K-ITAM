'use client'

import { useEffect, useRef } from 'react'

/**
 * 가로로 밀리는 줄(달별 막대 · 좁은 화면의 탭 줄)이 처음 보일 때 지금 칸(이번 달 · 지금 탭)이 보이는 위치에서 시작하게 한다.
 * 여러 화면이 같은 방법을 쓰므로 core 에 둔다(리뷰 R-204 — 비용 모듈에서 옮김).
 * 지원하는 브라우저는 CSS `scroll-initial-target: nearest`(이번 달 칸)가 맡고, 지원하지 않는 브라우저에서만 첫 그리기 뒤
 * 감싼 칸(`box`)을 지금 칸(`now`)이 보이는 가장 가까운 위치로 민다(Modern Web Guidance scroll-target-on-load — 점진적 향상 대체 수단).
 * `scrollIntoView` 를 쓰지 않는다 — 페이지 세로 위치가 바뀐다. 초점은 옮기지 않는다. 지금 칸이 없으면(기간 밖) 밀지 않는다.
 * 글이 없는 빈 표시 하나만 그린다 — 화면 읽기 프로그램에 읽히지 않는다.
 */
export function ScrollToNow({ box, now }: { box: string; now: string }) {
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (CSS.supports('scroll-initial-target', 'nearest')) return
    const el = ref.current?.closest<HTMLElement>(box)
    const cell = el?.querySelector<HTMLElement>(now)
    if (!el || !cell || el.scrollWidth <= el.clientWidth) return
    const b = el.getBoundingClientRect()
    const c = cell.getBoundingClientRect()
    if (c.right > b.right) el.scrollLeft += c.right - b.right
    else if (c.left < b.left) el.scrollLeft -= b.left - c.left
  }, [box, now])
  return <span ref={ref} hidden />
}
