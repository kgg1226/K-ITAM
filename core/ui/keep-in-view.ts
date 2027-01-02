'use client'

import { useLayoutEffect, useRef } from 'react'
import { popMaxWidth, popShift } from '@/core/domain/pop-edge'

/**
 * 펼치는 상자를 화면 안에 둔다(rulebook 04-ui "폰 너비", 리뷰 R-404) — 알림 목록 · ⋯ 메뉴 · 여러 개 선택 칸 · 사람 선택 칸이 같은 함수를 쓴다.
 * CSS 가 버튼에 맞춘 위치(`right: 0` 또는 `left: 0`)는 그대로 두고, 열릴 때 상자의 좌표를 재어 화면 밖으로 나간 만큼만 `translate` 로
 * 안쪽으로 이동한다. 폭이 화면 폭 - 32px 보다 크면 `max-width` 로 줄인다. 열고 닫는 움직임은 `transform`(위아래 6px)이라 겹치지 않는다.
 *
 * CSS 앵커 위치(`position-try-fallbacks`)는 Firefox 가 지원하지 않고, 반대쪽으로 뒤집을 뿐 "나간 만큼만 이동" 을 하지 못해 쓰지 않는다
 * (Modern Web Guidance `viewport-aware-dropdowns`). 왼쪽으로 나간 상자는 가로 스크롤을 만들지 않으므로 좌표로만 알 수 있다.
 */
export function useKeepInView<T extends HTMLElement>(open: boolean) {
  const ref = useRef<T>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    if (!open) { resetInView(el); return }
    return keepInView(el)
  }, [open])
  return ref
}

function resetInView(el: HTMLElement) { el.style.removeProperty('translate'); el.style.removeProperty('max-width') }

/**
 * `useKeepInView` 의 본체 — 훅을 쓸 수 없는 곳(서버 화면이 그린 `<details>` 의 상자, R-399 숫자 태그)은 열릴 때 이것을 직접 부른다.
 * 돌려준 함수를 부르면 관찰을 멈추고 위치를 원래대로 둔다.
 */
export function keepInView(el: HTMLElement): () => void {
  let last = -1
  const place = () => {
    resetInView(el)
    const vw = document.documentElement.clientWidth
    const max = popMaxWidth(vw)
    if (el.getBoundingClientRect().width > max) el.style.maxWidth = `${max}px`
    const r = el.getBoundingClientRect()
    const dx = popShift(r.left, r.right, vw)
    if (dx !== 0) el.style.setProperty('translate', `${dx}px 0`)
    last = r.width
  }
  place()
  // 내용이 늦게 채워져 폭이 바뀌면(사람 선택의 검색 결과) 다시 잰다. 폭이 그대로면 건너뛴다 — 다시 재며 바꾼 max-width 로 되풀이하지 않게
  const ro = new ResizeObserver(() => { if (el.getBoundingClientRect().width !== last) place() })
  ro.observe(el)
  window.addEventListener('resize', place)
  return () => { ro.disconnect(); window.removeEventListener('resize', place); resetInView(el) }
}
