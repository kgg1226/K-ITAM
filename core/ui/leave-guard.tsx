'use client'

import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { useRouter } from 'next/navigation'
import { settingsText as t } from '@/core/locales/ko'
import { ConfirmDialog } from './confirm-dialog'

/**
 * 저장하지 않은 입력의 이동 확인(rulebook 04-ui "저장하지 않은 입력", 03-decisions 13-442 · 리뷰 R-407).
 * - 이 앱 안의 링크를 누르면 — 이동을 멈추고 확인 창("계속 수정" · "저장하지 않고 이동")을 연다. 고른 링크로는 확인 뒤에 간다
 * - 뒤로 가기 · 앞으로 가기 — Navigation API 의 `navigate` 이벤트(`traverse`)를 취소하고 같은 창을 연다. 이 API 가 없거나
 *   `cancelable` 이 거짓이면(주소를 직접 입력해 도착한 화면) 멈추지 않는다 — 문서가 바뀌는 경우는 `beforeunload` 가 묻는다
 * - 링크가 아닌 이동(전체 검색의 결과 · 목록의 필터 · 페이지당 건수)은 그 조각이 `leaveThen` 으로 묻는다
 * - 새로 고침 · 창 닫기 · 바깥 주소 — 브라우저가 묻는다(`beforeunload`, 글은 브라우저가 정한다)
 * - [취소] · × 는 묻지 않는다 — 링크에는 `data-leave-ok`, 버튼의 이동은 `leaveNow(…)` 로 감싼다
 * 확인 창은 공용 조각 `ConfirmDialog`(리뷰 R-389)이고, 폼 안에 그려도 폼이 겹치지 않게 문서 끝에 그린다(portal).
 */

/** 확인을 거쳐 이동한다 — 켜져 있는 확인 조각 가운데 마지막 것이 묻는다. 없으면 바로 `go` */
type Asker = (go: () => void) => void
const askers: Asker[] = []
/** 확인을 거쳤거나 [취소] 로 떠나는 중 — 이어지는 이동 한 번 · `beforeunload` 를 묻지 않는다 */
let free = false
let freeTimer: ReturnType<typeof setTimeout> | undefined

function setFree() {
  free = true
  clearTimeout(freeTimer)
  // 이동이 일어나지 않았으면(같은 주소 · 취소된 이동) 다음 이동부터 다시 묻는다
  freeTimer = setTimeout(() => { free = false }, 1500)
}

/** 링크가 아닌 이동을 확인을 거쳐 한다(전체 검색 · 필터 · 페이지당 건수) */
export function leaveThen(go: () => void) {
  const ask = askers.at(-1)
  if (ask && !free) ask(() => { setFree(); go() })
  else go()
}

/** 켜져 있는 확인이 있는가 — 폼 제출처럼 먼저 멈춰야 하는 이동(목록의 필터 폼)이 본다 */
export function leaveBlocked(): boolean {
  return askers.length > 0 && !free
}

/** 묻지 않고 떠난다 — [취소] 버튼의 `router.back()` · `router.replace()` 처럼 입력한 값을 버리겠다는 이동 */
export function leaveNow(go: () => void) {
  setFree()
  go()
}

type NavigateEventLike = Event & {
  navigationType?: string
  cancelable: boolean
  destination?: { key?: string; sameDocument?: boolean }
}
type NavigationLike = EventTarget & { traverseTo?: (key: string) => unknown }

function navigationOf(): NavigationLike | null {
  return (globalThis as { navigation?: NavigationLike }).navigation ?? null
}

const noSubscribe = () => () => {}

export function LeaveGuard({ active, body }: { active: boolean; body: string }) {
  const router = useRouter()
  const [go, setGo] = useState<(() => void) | null>(null)
  // 창은 문서 끝에 그리므로 브라우저에서만(서버 HTML 에는 없다)
  const mounted = useSyncExternalStore(noSubscribe, () => true, () => false)

  useEffect(() => {
    if (!active) return
    const ask: Asker = (next) => setGo(() => next)
    askers.push(ask)
    // 확인이 켜졌다는 표시 — 화면 테스트가 켜진 뒤에 뒤로 가기를 부른다(값 비교는 다음 프레임에 끝난다)
    document.documentElement.dataset.leaveGuard = 'on'
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (free) return
      e.preventDefault()
      e.returnValue = ''
    }
    // 문서 맨 위에서 캡처 단계로 먼저 받는다 — 링크 조각(next/link)의 이동이 시작되기 전에 멈추려고
    const onClick = (e: MouseEvent) => {
      if (askers.at(-1) !== ask) return // 여러 폼이 켜져 있어도 창은 하나
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.defaultPrevented) return
      const a = e.target instanceof Element ? e.target.closest('a[href]') : null
      if (!(a instanceof HTMLAnchorElement)) return
      if ((a.target && a.target !== '_self') || a.hasAttribute('download')) return
      if (a.closest('[data-leave-ok]')) { setFree(); return } // [취소] · × — 입력한 값을 버리겠다는 선택
      const url = new URL(a.href, window.location.href)
      if (url.origin !== window.location.origin) return // 바깥 주소는 beforeunload 가 묻는다
      if (url.pathname === window.location.pathname && url.search === window.location.search) return // 같은 화면 안 이동
      e.preventDefault()
      e.stopPropagation()
      const to = url.pathname + url.search + url.hash
      ask(() => { setFree(); router.push(to) })
    }
    // 뒤로 가기 · 앞으로 가기(README leave-guard-0102 4절) — 취소할 수 있을 때만 멈추고, 확인 뒤 같은 기록으로 간다
    const nav = navigationOf()
    const onNavigate = (raw: Event) => {
      const e = raw as NavigateEventLike
      if (askers.at(-1) !== ask) return
      if (free || e.navigationType !== 'traverse' || !e.cancelable) return
      const key = e.destination?.key
      if (!key || !nav?.traverseTo) return
      e.preventDefault()
      ask(() => { setFree(); nav.traverseTo?.(key) })
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    document.addEventListener('click', onClick, true)
    nav?.addEventListener('navigate', onNavigate)
    return () => {
      const i = askers.lastIndexOf(ask)
      if (i >= 0) askers.splice(i, 1)
      if (askers.length === 0) delete document.documentElement.dataset.leaveGuard
      window.removeEventListener('beforeunload', onBeforeUnload)
      document.removeEventListener('click', onClick, true)
      nav?.removeEventListener('navigate', onNavigate)
    }
  }, [active, router])

  // 묻는 동안만 그린다 — 닫힌 창의 버튼이 화면에 남지 않게(다른 폼의 제출 버튼과 섞이지 않게)
  if (!mounted || go === null) return null
  // portal 안의 이벤트도 React 에서는 부모로 올라간다 — 창의 `<form method="dialog">` 제출이 감싼 폼의 저장으로 가지 않게 여기서 멈춘다
  const stop = (e: { stopPropagation: () => void }) => e.stopPropagation()
  return createPortal(
    <div onSubmit={stop} onClick={stop} onKeyDown={stop} onChange={stop} onInput={stop}>
      <ConfirmDialog
        className="leave-dialog"
        spec={{ title: t.leaveTitle, lines: [body], action: t.leaveGo, cancel: t.leaveStay, danger: true }}
        onClose={(ok) => { const next = go; setGo(null); if (ok && next) next() }}
      />
    </div>,
    document.body,
  )
}

/** 저장에 성공해 화면에 남는 폼 — 지금 값을 새 처음 값으로 삼는다(`FormGuard`). 방금 제출한 폼만, 폼이 아닌 영역은 모두 */
const SAVED_EVENT = 'k-itam:form-saved'
export function formSaved() {
  window.dispatchEvent(new Event(SAVED_EVENT))
}

type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement

/**
 * 영역 안 입력 칸의 지금 값 — 버튼 · 검색 칸(사람 선택의 검색어) · `<dialog>` 안 · `data-leave-skip` 안은 뺀다.
 * 숨은 칸은 넣는다(사람 선택 · 날짜 조각이 고른 값을 숨은 칸에 둔다). 달력용 숨은 칸은 `data-leave-skip` 이다 — 열기만 해도 값이 들어간다.
 * 버튼으로 선택하는 값(사람 · 자산 선택, 점수, 선택지의 순서)은 그 조각이 `data-leave-value` 에 지금 값을 둔다. 빈 값은 비교하지 않는다 —
 * 접힌 칸을 펼치기만 한 것은 변경이 아니다(리뷰 R-410).
 */
export function fieldsSnapshot(scope: Element): string {
  const out: string[] = []
  scope.querySelectorAll<Field>('input, select, textarea').forEach((el) => {
    if (el.closest('dialog') || el.closest('[data-leave-skip]')) return
    const key = el.name || el.id
    if (el instanceof HTMLInputElement) {
      if (['button', 'submit', 'reset', 'image', 'search'].includes(el.type)) return
      if (el.type === 'checkbox' || el.type === 'radio') out.push(`${key}:${el.value}=${el.checked}`)
      else if (el.type === 'file') out.push(`${key}=${Array.from(el.files ?? []).map((f) => f.name).join('|')}`)
      else out.push(`${key}=${el.value}`)
    } else if (el instanceof HTMLSelectElement) {
      out.push(`${key}=${Array.from(el.selectedOptions).map((o) => o.value).join('|')}`)
    } else {
      out.push(`${key}=${el.value}`)
    }
  })
  scope.querySelectorAll<HTMLElement>('[data-leave-value]').forEach((el) => {
    if (el.closest('dialog') || el.closest('[data-leave-skip]')) return
    if (el.dataset.leaveValue) out.push(`@${el.dataset.leaveValue}`)
  })
  return out.join('\n')
}

/**
 * 폼 하나의 이동 확인 — 폼(없으면 바로 위 요소) 안에 둔다. 처음 값과 지금 값이 다를 때만 묻는다 — 바꾸지 않았거나 처음 값으로
 * 되돌렸으면 묻지 않는다. 저장에 성공해 떠나는 이동(`router.push`)은 링크 클릭이 아니라 묻지 않고, 화면에 남는 저장은 `formSaved()`.
 * 저장에 실패하면 처음 값을 바꾸지 않으므로 계속 묻는다.
 */
export function FormGuard({ body = t.leaveEdit }: { body?: string }) {
  const mark = useRef<HTMLSpanElement>(null)
  const [dirty, setDirty] = useState(false)

  useEffect(() => {
    const here = mark.current
    const scope = here?.closest('form') ?? here?.parentElement
    if (!scope) return
    let base = fieldsSnapshot(scope)
    let submittedAt = 0
    let frame = 0
    const check = () => {
      cancelAnimationFrame(frame)
      // 값이 바뀐 뒤 React 가 칸을 다시 그린 다음(분류를 바꾸면 속성 칸이 바뀐다)에 비교한다
      frame = requestAnimationFrame(() => setDirty(fieldsSnapshot(scope) !== base))
    }
    const onSubmit = () => { submittedAt = Date.now() }
    const onSaved = () => {
      if (scope instanceof HTMLFormElement && Date.now() - submittedAt > 60_000) return
      // 저장 뒤 비우는 폼(추가 상자)은 비운 값이 그려진 다음을 처음 값으로
      requestAnimationFrame(() => requestAnimationFrame(() => { base = fieldsSnapshot(scope); check() }))
    }
    const events = ['input', 'change', 'click', 'keyup'] as const
    for (const ev of events) scope.addEventListener(ev, check)
    scope.addEventListener('submit', onSubmit)
    window.addEventListener(SAVED_EVENT, onSaved)
    return () => {
      cancelAnimationFrame(frame)
      for (const ev of events) scope.removeEventListener(ev, check)
      scope.removeEventListener('submit', onSubmit)
      window.removeEventListener(SAVED_EVENT, onSaved)
    }
  }, [])

  return (
    <>
      <span ref={mark} hidden />
      <LeaveGuard active={dirty} body={body} />
    </>
  )
}
