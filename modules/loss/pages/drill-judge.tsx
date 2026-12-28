'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { ko } from '../locales/ko'

/**
 * 판정 대기 표의 훈련 행 끝 칸(03-flows 8 "훈련 신고의 자리와 규칙" · 리뷰 R-289) — 확인 항목이 체크박스이고 접힌 글은 "확인 항목 n / m"
 * (0 이면 회색, 주황 없음). 판정 때 체크한 수를 함께 보낸다. 덜 끝내도 판정할 수 있고, 떠나면 체크는 사라진다(안내 줄 없음).
 * 버튼 말 · 꼴 · 순서는 실제 사고와 같다(분실은 "분실 확정 · 종결 — 분실 아님", 다른 종류는 "조치 완료 · 종결 — 사고 아님")
 */
export function DrillJudge({ id, version, kind, judge }: { id: string; version: number; kind: string; judge: boolean }) {
  const router = useRouter()
  const items = ko.checklist[kind] ?? []
  const [checked, setChecked] = useState<boolean[]>(() => items.map(() => false))
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const n = checked.filter(Boolean).length

  async function send(result: 'CONFIRMED' | 'DISMISSED') {
    setBusy(true); setError('')
    const res = await fetch(`/api/loss/drills/${id}/judge`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ result, reason, version, checksDone: n }),
    })
    if (!res.ok) {
      const j = await res.json().catch(() => ({ message: ko.failed }))
      setError(j.message ?? ko.failed)
      setBusy(false)
      return
    }
    await router.refresh()
    setBusy(false)
  }

  const empty = reason.trim() === ''
  const loss = kind === 'LOSS'
  return (
    <>
      <details className={n === 0 ? 'incidents__checks incidents__checks--none' : 'incidents__checks'}>
        <summary className="tnum">{ko.drill.checks(n, items.length)}</summary>
        <ul className="incidents__drill-checks">
          {items.map((c, i) => (
            <li key={c}>
              <label>
                <input
                  type="checkbox" checked={checked[i]} disabled={!judge}
                  onChange={(e) => setChecked((all) => all.map((v, j) => (j === i ? e.target.checked : v)))}
                />
                <span>{c}</span>
              </label>
            </li>
          ))}
        </ul>
      </details>
      {judge ? (
        <div className="incidents__judge">
          <label>
            <span className="sr-only">{ko.lossReason}</span>
            <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder={ko.lossReason} maxLength={200} />
          </label>
          <button type="button" className="btn btn--sm btn--danger" disabled={busy || empty} onClick={() => send('CONFIRMED')}>{loss ? ko.lossConfirm : ko.incidentDone}</button>
          <button type="button" className="btn btn--sm" disabled={busy || empty} onClick={() => send('DISMISSED')}>{loss ? ko.lossDismiss : ko.incidentDismiss}</button>
          {error && <span className="field-error">{error}</span>}
        </div>
      ) : '—'}
    </>
  )
}
