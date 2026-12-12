'use client'

import { useEffect, useRef } from 'react'

/**
 * 달별 쌓인 막대(`FinStack`)가 좁은 폭에서 가로로 밀릴 때, 처음 보일 때 이번 달(마지막 칸)이 보이는 위치에서 시작하게 한다(리뷰 R-141).
 * 지원하는 브라우저는 CSS `scroll-initial-target: nearest`(`.fin-stack__col--now`)가 맡고, 지원하지 않는 브라우저에서만 첫 그리기 뒤
 * 감싼 칸(`.fin__chart`)을 끝까지 민다(Modern Web Guidance scroll-target-on-load — 점진적 향상 대체 수단). 초점은 옮기지 않는다.
 * 글이 없는 빈 표시 하나만 그린다 — 화면 읽기 프로그램에 읽히지 않는다.
 */
export function StackScrollNow() {
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (CSS.supports('scroll-initial-target', 'nearest')) return
    const box = ref.current?.closest<HTMLElement>('.fin__chart')
    if (box && box.scrollWidth > box.clientWidth) box.scrollLeft = box.scrollWidth
  }, [])
  return <span ref={ref} hidden />
}
