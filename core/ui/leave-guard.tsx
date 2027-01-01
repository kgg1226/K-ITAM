'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { settingsText as t } from '@/core/locales/ko'
import { ConfirmDialog } from './confirm-dialog'

/**
 * 저장하지 않고 떠나려 하면 묻는다(screens "관리자 설정 › 알림 · 메신저" S-13 정본 Ex15 · "구성도 그리기").
 * - 이 앱 안의 링크를 누르면 — 이동을 멈추고 확인 창("계속 수정" · "저장하지 않고 이동")을 연다. 고른 링크로는 확인 뒤에 간다
 * - 새로 고침 · 창 닫기 · 바깥 주소 — 브라우저가 묻는다(`beforeunload`, 글은 브라우저가 정한다)
 * 확인 창은 공용 조각 `ConfirmDialog`(core/ui/confirm-dialog, 리뷰 R-389) — 네이티브 `<dialog>` 의 `showModal()`.
 */
export function LeaveGuard({ active, body }: { active: boolean; body: string }) {
  const router = useRouter()
  const [to, setTo] = useState<string | null>(null)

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
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    document.addEventListener('click', onClick, true)
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload)
      document.removeEventListener('click', onClick, true)
    }
  }, [active])

  return (
    <ConfirmDialog
      spec={to === null ? null : { title: t.leaveTitle, lines: [body], action: t.leaveGo, cancel: t.leaveStay, danger: true }}
      onClose={(ok) => { const next = to; setTo(null); if (ok && next) router.push(next) }}
    />
  )
}
