'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { settingsText as t } from '@/core/locales/ko'

export type GuideStep = { title: string; body: string }

/**
 * 화면 안내(03-decisions U-23, rulebook 04-ui "펼침 · 팝업", 단계 U-6). 머리의 "사용 안내" 단추로 열고 닫는다.
 * "다시 보지 않기" 는 닫아 둔 목록(`user_pref.dismissedGuides`)에 열쇠를 넣고 닫는다 — 다음에 들어와도 닫혀 있다.
 * 일반 설정의 "모두 다시 보기" 가 그 목록을 비운다. 닫아 둔 안내도 단추로는 언제든 다시 연다.
 *
 * 여러 모듈 화면이 같은 모양을 써야 해서 core 에 둔다. 받는 것은 열쇠와 글뿐이다.
 */
export function ScreenGuide({
  guideKey, title, steps, dismissed,
}: { guideKey: string; title: string; steps: GuideStep[]; dismissed: boolean }) {
  const router = useRouter()
  const [open, setOpen] = useState(!dismissed)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function dismiss() {
    setBusy(true)
    setError('')
    const res = await fetch('/api/settings/guides', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: guideKey }),
    })
    setBusy(false)
    if (!res.ok) { setError(t.failed); return }
    setOpen(false)
    // 뒤로 가기로 돌아와도 숨긴 안내가 다시 보이지 않게(04-ui "저장한 뒤의 화면")
    router.refresh()
  }

  return (
    <div className="guide">
      <button type="button" className="btn btn--sm guide__toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
        {t.guideOpen}
      </button>
      {open && (
        <section className="guide__panel" aria-label={title}>
          <header className="guide__head">
            <b>{title}</b>
            <span className="form-help">{t.guideHint}</span>
            <button type="button" className="btn btn--sm" disabled={busy} onClick={dismiss}>{t.guideDismiss}</button>
            <button type="button" className="btn btn--sm" onClick={() => setOpen(false)}>{t.guideClose}</button>
          </header>
          <ol className="guide__steps">
            {steps.map((s) => (
              <li key={s.title}>
                <b>{s.title}</b>
                <span>{s.body}</span>
              </li>
            ))}
          </ol>
          {error && <p className="field-error" role="alert">{error}</p>}
        </section>
      )}
    </div>
  )
}
