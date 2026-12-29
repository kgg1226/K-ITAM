'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { settingsText as t } from '@/core/locales/ko'

/**
 * 저장하지 않고 떠나려 하면 묻는다(screens "관리자 설정 › 알림 · 메신저" S-13 정본 Ex15 · "구성도 그리기").
 * - 이 앱 안의 링크를 누르면 — 이동을 멈추고 확인 창("계속 수정" · "저장하지 않고 이동")을 연다. 고른 링크로는 확인 뒤에 간다
 * - 새로 고침 · 창 닫기 · 바깥 주소 — 브라우저가 묻는다(`beforeunload`, 글은 브라우저가 정한다)
 * 확인 창은 네이티브 `<dialog>` 를 `showModal()` 로 연다 — 포커스 가두기 · Esc · 배경 막기를 브라우저가 한다(Modern Web Guidance `dialog`).
 */
export function LeaveGuard({ active, body }: { active: boolean; body: string }) {
  const router = useRouter()
  const ref = useRef<HTMLDialogElement>(null)
  const [to, setTo] = useState<string | null>(null)
  const titleId = useId()
  const bodyId = useId()

  useEffect(() => {
    if (!active) return
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ''
    }
    // 문서 맨 위에서 캡처 단계로 먼저 받는다 — 링크 조각(next/link)의 이동이 시작되기 전에 멈추려고
    const onClick = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
      const a = e.target instanceof Element ? e.target.closest('a[href]') : null
      if (!(a instanceof HTMLAnchorElement)) return
      if ((a.target && a.target !== '_self') || a.hasAttribute('download')) return
      const url = new URL(a.href, window.location.href)
      if (url.origin !== window.location.origin) return // 바깥 주소는 beforeunload 가 묻는다
      if (url.pathname === window.location.pathname && url.search === window.location.search) return // 같은 화면 안 이동
      e.preventDefault()
      e.stopPropagation()
      setTo(url.pathname + url.search + url.hash)
      ref.current?.showModal()
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    document.addEventListener('click', onClick, true)
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload)
      document.removeEventListener('click', onClick, true)
    }
  }, [active])

  function onClose() {
    const dialog = ref.current
    if (!dialog) return
    // Esc 는 값을 남기지 않고, 브라우저마다 지난 값을 지우는지가 달라 읽은 뒤 비운다(Modern Web Guidance `dialog`)
    const choice = dialog.returnValue
    dialog.returnValue = ''
    if (choice === 'leave' && to) router.push(to)
  }

  return (
    <dialog ref={ref} className="confirm-dialog" aria-labelledby={titleId} aria-describedby={bodyId} onClose={onClose}>
      {/* 1단계 제목은 화면 머리(page-head.tsx) 한 곳에만 둔다(tests/arch/day.test.ts) — 확인 창 제목은 h2 */}
      <h2 id={titleId} className="confirm-dialog__title">{t.leaveTitle}</h2>
      <p id={bodyId} className="confirm-dialog__body">{body}</p>
      <form method="dialog" className="confirm-dialog__actions">
        {/* 안전한 쪽에 처음 포커스(Modern Web Guidance `dialog` — 파괴적 확인은 취소 쪽에 autofocus) */}
        <button type="submit" value="stay" className="btn" autoFocus>{t.leaveStay}</button>
        <button type="submit" value="leave" className="btn btn--danger">{t.leaveGo}</button>
      </form>
    </dialog>
  )
}
