'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import type { SeatChecksDto } from '../dto'
import { ko } from '../locales/ko'

type Row = SeatChecksDto['rows'][number]

/**
 * 계정 관리 "확인 필요" 의 업무 도구 줄(screens 계정 관리 · 13-349 ⑤) — 공급자 배정 하나: 이메일 · 공급자 · 라이선스 이름 · 이유 태그
 * "사람 없음" · "이메일 중복"(회색). 줄 끝 기존 사람 선택 칸으로 [연결] — 연결하면 같은 이메일은 다시 묻지 않고, 같은 요청에서 할당한다.
 * 계정 표(조회 전용)의 열 그대로 그린다: 선택 · 사용자 · 소프트웨어 · 로그인 아이디 · 플랜 · 상태 · 행 끝
 */
export function SeatCheckRow({ row, people, showPerson, showSoftware }: {
  row: Row
  people: { id: string; label: string }[]
  showPerson: boolean
  showSoftware: boolean
}) {
  const router = useRouter()
  const [personId, setPersonId] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const pickId = `seat-pick-${row.provider}-${row.skuKey}-${row.email}`.replace(/[^a-zA-Z0-9_-]/g, '_')

  async function link() {
    if (!personId) return
    setBusy(true); setError('')
    const res = await fetch('/api/account/seat-sync/checks', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: row.email, personId }),
    }).catch(() => null)
    setBusy(false)
    if (!res?.ok) {
      const j = await res?.json().catch(() => null) as { message?: string } | null
      setError(j?.message ?? ko.failed)
      return
    }
    router.refresh()
  }

  return (
    <tr className="accounts__seat-row">
      <td />
      {showPerson && <td className="accounts__login" title={row.email}>{row.email}</td>}
      {showSoftware && <td>{row.providerLabel}</td>}
      {/* 로그인 아이디 칸 자리에 기존 사람 선택 칸 — 행 끝 칸은 버튼 하나 폭이라 선택 칸이 들어가지 않는다 */}
      <td>
        <label className="sr-only" htmlFor={pickId}>{ko.seatLinkPerson}</label>
        <select id={pickId} className="accounts__seat-pick" value={personId} disabled={busy} onChange={(e) => setPersonId(e.target.value)}
          aria-describedby={error ? `${pickId}-err` : undefined}>
          <option value="">{ko.seatLinkPerson}</option>
          {people.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
        </select>
        {error && <span id={`${pickId}-err`} className="field-error" role="alert">{error}</span>}
      </td>
      <td>{row.skuName}</td>
      <td className="accounts__status">
        <span className="tag tag--quiet" title={row.firstSeenOn ? row.firstSeenOn.replaceAll('-', '/') : undefined}>{ko.seatReason[row.reason]}</span>
      </td>
      <td className="num">
        <button type="button" className="btn" disabled={busy || !personId} onClick={link}>{ko.seatLink}</button>
      </td>
    </tr>
  )
}
