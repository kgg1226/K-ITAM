'use client'

import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { common } from '@/core/locales/ko'

/**
 * 확인 창 한 장의 내용(rulebook 04-ui "확인 창", 03-decisions 13-431 · 리뷰 R-389). 화면마다의 조건과 문장은
 * `docs/design/mockup/confirm-0101/README.md` 에 있다.
 */
export type ConfirmSpec = {
  /** 대상 이름을 포함한 질문 한 문장 */
  title: string
  /** 달라지는 것 0 ~ 2줄(숫자는 요청할 때 서버가 계산한다). 위치 합침처럼 더 적는 확인은 그 화면이 정한다 */
  lines?: readonly string[]
  /** 실행 버튼의 이름 — 동작 이름("확인" 을 쓰지 않는다) */
  action: string
  /** 삭제하거나 기존 값을 무효로 하는 동작 — `btn--danger` */
  danger?: boolean
  /** 취소 버튼의 이름. 기본 "취소" */
  cancel?: string
  /** 닫은 뒤 포커스를 돌려줄 요소의 id — 창을 연 버튼이 ⋯ 메뉴 안에 있어 닫히면 사라질 때 ⋯ 버튼을 준다 */
  returnFocus?: string
}

/**
 * 확인 창 조각 하나 — 네이티브 `<dialog>` 를 `showModal()` 로 연다. 포커스 가두기 · Esc · 배경 막기를 브라우저가 한다
 * (Modern Web Guidance `dialog`). 처음 포커스는 [취소], Esc 는 취소, 닫으면 창을 연 버튼으로 포커스가 돌아간다.
 * `spec` 이 있으면 열고, 닫히면 `onClose(실행했는지)` 를 부른다. `children` 은 영향 줄 아래에 더 적는 한 줄(위치 합침의 경고).
 */
export function ConfirmDialog({ spec, onClose, className, bodyClass, children }: {
  spec: ConfirmSpec | null
  onClose: (ok: boolean) => void
  /** 창에 더하는 클래스(화면별 폭 · 테스트 선택자) */
  className?: string
  /** 영향 줄 목록에 더하는 클래스 */
  bodyClass?: string
  children?: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const opener = useRef<Element | null>(null)
  const titleId = useId()
  const bodyId = useId()

  useEffect(() => {
    const d = ref.current
    if (!spec || !d || d.open) return
    opener.current = document.activeElement
    d.showModal()
  }, [spec])

  function close() {
    const d = ref.current
    if (!d) return
    // Esc 는 값을 남기지 않고, 브라우저마다 지난 값을 지우는지가 달라 읽은 뒤 비운다(Modern Web Guidance `dialog`)
    const ok = d.returnValue === 'ok'
    d.returnValue = ''
    const back = (spec?.returnFocus ? document.getElementById(spec.returnFocus) : null) ?? opener.current
    onClose(ok)
    if (back instanceof HTMLElement && back.isConnected) back.focus()
  }

  const lines = spec?.lines ?? []
  const body = [`confirm-dialog__body`, bodyClass].filter(Boolean).join(' ')
  return (
    <dialog
      ref={ref} className={['confirm-dialog', className].filter(Boolean).join(' ')}
      aria-labelledby={titleId} aria-describedby={lines.length > 0 ? bodyId : undefined} onClose={close}
    >
      {/* 1단계 제목은 화면 머리(page-head.tsx) 한 곳에만 둔다(tests/arch/day.test.ts) — 확인 창 제목은 h2 */}
      <h2 id={titleId} className="confirm-dialog__title">{spec?.title}</h2>
      {lines.length === 1 && <p id={bodyId} className={body}>{lines[0]}</p>}
      {lines.length > 1 && (
        <ul id={bodyId} className={`${body} confirm-dialog__lines`}>
          {lines.map((l) => <li key={l}>{l}</li>)}
        </ul>
      )}
      {children}
      <form method="dialog" className="confirm-dialog__actions">
        {/* 안전한 쪽에 처음 포커스(Modern Web Guidance `dialog` — 파괴적 확인은 취소 쪽에 autofocus) */}
        <button type="submit" value="cancel" className="btn" autoFocus>{spec?.cancel ?? common.cancel}</button>
        <button type="submit" value="ok" className={spec?.danger ? 'btn btn--danger' : 'btn btn--primary'}>{spec?.action}</button>
      </form>
    </dialog>
  )
}

/**
 * 확인 창을 약속으로 — `ask(spec)` 가 창을 열고, 닫히면 실행했는지를 돌려준다. `dialog` 를 화면에 한 번 그린다.
 */
export function useConfirm(): { ask: (spec: ConfirmSpec) => Promise<boolean>; dialog: ReactNode } {
  const [spec, setSpec] = useState<ConfirmSpec | null>(null)
  const resolve = useRef<((ok: boolean) => void) | null>(null)
  const ask = useCallback((s: ConfirmSpec) => new Promise<boolean>((r) => { resolve.current = r; setSpec(s) }), [])
  const onClose = useCallback((ok: boolean) => {
    resolve.current?.(ok)
    resolve.current = null
    setSpec(null)
  }, [])
  return { ask, dialog: <ConfirmDialog spec={spec} onClose={onClose} /> }
}

/** 서버가 확인을 요구한 409 의 본문(`NeedsConfirm`) — 영향 줄 */
export type ConfirmNeeded = { confirm: { lines: string[] } }

/**
 * 영향이 있으면 확인하고 보낸다(리뷰 R-389). 먼저 확인 표시 없이 보내고, 서버가 409 와 영향 줄을 돌려주면 창을 연다. [취소]면 null,
 * 실행하면 확인 표시를 붙여 다시 보낸 응답. 영향이 0이면 서버가 바로 처리하므로 창이 열리지 않는다.
 */
export async function sendWithConfirm(
  send: (confirmed: boolean) => Promise<Response>,
  ask: (lines: string[]) => Promise<boolean>,
): Promise<Response | null> {
  const first = await send(false)
  if (first.status !== 409) return first
  const body = (await first.clone().json().catch(() => null)) as Partial<ConfirmNeeded> | null
  if (!body?.confirm) return first
  return (await ask(body.confirm.lines)) ? send(true) : null
}

/** 확인 표시를 붙인 주소 — 서버는 `?confirm=1` 을 읽는다(`confirmedOf`) */
export const withConfirm = (url: string, confirmed: boolean) => (confirmed ? `${url}${url.includes('?') ? '&' : '?'}confirm=1` : url)
