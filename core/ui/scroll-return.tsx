'use client'

import { useEffect, useLayoutEffect, useRef } from 'react'
import { usePathname, useSearchParams } from 'next/navigation'

/** Navigation API 중 쓰는 부분 — 없는 브라우저에서는 아무것도 하지 않는다(지금과 같은 동작) */
type Nav = { currentEntry: { key: string } | null }
const entryKey = (): string | undefined => (window as unknown as { navigation?: Nav }).navigation?.currentEntry?.key

/** 방문 기록 항목마다 떠날 때의 스크롤 위치와 누른 링크 — 새로 고침하면 사라진다(페이지 안의 기억) */
const places = new Map<string, number>()
const links = new Map<string, string>()
const SYNC = 'k-itam:scroll-return-sync'

/**
 * 뒤로 · 앞으로 가기로 돌아온 화면의 스크롤 위치와 포커스를 복원한다(rulebook 04-ui "저장한 뒤의 화면" · 리뷰 R-413).
 * 저장한 뒤 `router.refresh()` 로 이전 화면을 비우면 뒤로 갈 때 서버에서 다시 받는 동안 상세 화면의 높이까지만 스크롤된다.
 * 그래서 떠날 때의 위치를 항목 키로 기록해 두고, 화면이 그려진 뒤(주소가 바뀐 렌더의 layout effect) 복원한다.
 * 그 전에 휠 · 터치 · 키보드를 사용했으면 사용자가 이동한 위치이므로 복원하지 않는다.
 * 누른 링크가 목록에 있으면 그 링크에, 없으면(삭제한 계약) 건수 줄(`.pager__sum`)에 포커스를 둔다 — 스크롤은 움직이지 않는다.
 */
export function ScrollReturn() {
  const path = usePathname()
  const search = useSearchParams().toString()
  const back = useRef<number | null>(null)
  const pointer = useRef(false)

  useEffect(() => {
    let key = entryKey()
    let quiet = false
    const onScroll = () => { if (key && !quiet) places.set(key, window.scrollY) }
    const onPop = () => {
      key = entryKey()
      back.current = key ? places.get(key) ?? null : null
      quiet = back.current !== null
    }
    const onInput = () => { back.current = null; quiet = false }
    const sync = () => { key = entryKey(); quiet = false }
    const onClick = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.('main a[href]')
      const now = entryKey()
      if (!a || !now) return
      links.set(now, a.getAttribute('href') ?? '')
      places.set(now, window.scrollY)
      // 마우스로 누른 링크(detail 1 이상)는 돌아왔을 때 포커스 테두리를 그리지 않는다. 키보드 Enter 는 detail 0
      pointer.current = e.detail > 0
    }
    document.addEventListener('click', onClick, true)
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('popstate', onPop)
    window.addEventListener('wheel', onInput, { passive: true })
    window.addEventListener('touchmove', onInput, { passive: true })
    window.addEventListener('keydown', onInput)
    window.addEventListener(SYNC, sync)
    return () => {
      document.removeEventListener('click', onClick, true)
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('popstate', onPop)
      window.removeEventListener('wheel', onInput)
      window.removeEventListener('touchmove', onInput)
      window.removeEventListener('keydown', onInput)
      window.removeEventListener(SYNC, sync)
    }
  }, [])

  useLayoutEffect(() => {
    const y = back.current
    back.current = null
    if (y !== null) {
      window.scrollTo(0, y)
      const key = entryKey()
      const href = key ? links.get(key) : undefined
      if (href && document.activeElement === document.body) {
        const link = document.querySelector<HTMLElement>(`main a[href="${CSS.escape(href)}"]`)
        const count = document.querySelector<HTMLElement>('main .pager__sum')
        const target = link ?? count
        if (target === count && count) count.tabIndex = -1
        // focusVisible 을 모르는 브라우저는 이 값을 무시하고 :focus-visible 판정(마지막 입력 방식)을 따른다
        target?.focus({ preventScroll: true, ...(pointer.current ? { focusVisible: false } : {}) } as FocusOptions)
      }
    }
    window.dispatchEvent(new Event(SYNC))
  }, [path, search])

  return null
}
