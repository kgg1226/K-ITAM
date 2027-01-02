'use client'

import { useEffect } from 'react'
import { keepInView } from './keep-in-view'

/**
 * 숫자 태그 상자 닫기(리뷰 R-399, rulebook 04-ui "펼침 · 팝업") — Esc · 상자 밖 클릭으로 닫고, Esc 로 닫으면 포커스를 그 태그로 돌린다.
 * 다른 태그를 누르면 닫히는 것은 `<details name>` 이 맡는다. 태그 줄(`import-guide`)은 훅 없이 서버 화면에서도 그리므로 이 조각만 클라이언트다.
 * 열린 상자는 R-404 의 공용 위치 함수(`keepInView`)로 화면 안에 둔다 — 태그 왼쪽 끝에 맞추고 나간 만큼만 안쪽으로, 좌우 여백 16px
 * (pop-edge-0102 배치 규칙). details 의 `toggle` 은 버블링하지 않으므로 캡처 단계에서 듣는다.
 */
export function ImportTagsPop({ listId }: { listId: string }) {
  useEffect(() => {
    const opened = () => document.getElementById(listId)?.querySelector<HTMLDetailsElement>('details.import-guide__more[open]') ?? null
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      const d = opened()
      if (!d) return
      d.open = false
      d.querySelector('summary')?.focus()
    }
    const onDown = (e: MouseEvent) => {
      const d = opened()
      if (d && e.target instanceof Node && !d.contains(e.target)) d.open = false
    }
    const list = document.getElementById(listId)
    const placed = new Map<HTMLDetailsElement, () => void>()
    const onToggle = (e: Event) => {
      const d = e.target
      if (!(d instanceof HTMLDetailsElement) || !d.classList.contains('import-guide__more')) return
      placed.get(d)?.()
      placed.delete(d)
      const box = d.querySelector<HTMLElement>(':scope > ul')
      if (d.open && box) placed.set(d, keepInView(box))
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('mousedown', onDown)
    list?.addEventListener('toggle', onToggle, true)
    return () => {
      document.removeEventListener('keydown', onKey); document.removeEventListener('mousedown', onDown)
      list?.removeEventListener('toggle', onToggle, true)
      for (const stop of placed.values()) stop()
    }
  }, [listId])
  return null
}
