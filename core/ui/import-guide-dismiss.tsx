'use client'

import { useEffect } from 'react'

/**
 * 숫자 태그 상자 닫기(리뷰 R-399, rulebook 04-ui "펼침 · 팝업") — Esc · 상자 밖 클릭으로 닫고, Esc 로 닫으면 포커스를 그 태그로 돌린다.
 * 다른 태그를 누르면 닫히는 것은 `<details name>` 이 맡는다. 태그 줄(`import-guide`)은 훅 없이 서버 화면에서도 그리므로 이 조각만 클라이언트다.
 */
export function ImportTagsDismiss({ listId }: { listId: string }) {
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
    document.addEventListener('keydown', onKey)
    document.addEventListener('mousedown', onDown)
    return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('mousedown', onDown) }
  }, [listId])
  return null
}
