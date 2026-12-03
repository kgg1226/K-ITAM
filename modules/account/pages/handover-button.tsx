'use client'

import { useId, useState } from 'react'
import { useRouter } from 'next/navigation'
import { managerText as t } from '@/core/locales/ko'
import { personOptionLabel } from '@/core/domain/person-sub'
import { focusRegionTitle } from '@/core/ui/focus-region'
import type { ManagerCandidateDto } from '../dto'
import { ko } from '../locales/ko'

/**
 * 퇴사 정리 상자 "맡은 것" 줄의 "인수자 지정"(03-decisions 13-161 · 리뷰 R-68). 누르면 그 줄 아래에 넘겨받을 사람 · 사유를 받고, 소프트웨어 상세
 * · 공용 계정 화면의 "변경" 과 **같은 요청**(`POST {base}` — 관리 책임자 · 공용계정 책임자 지정)을 보낸다. 지정은 이관 대기에 넣는 것이고
 * 받는 사람이 "이관 확인" 을 눌러야 맡는다 — 그때까지 줄은 "이관 대기 — 이름" 으로 남는다. 사유는 api 가 받는 그대로 필수이고
 * "퇴사 정리" 를 미리 적어 둔다. 되면 상자를 다시 그리고 초점을 상자 제목으로 옮긴다.
 */
export function HandoverButton({ base, candidates, labelledBy }: {
  /** 그 객체의 지정 api — `/api/account/software/{id}/manager` · `/api/account/accounts/{id}/responsible` */
  base: string
  candidates: ManagerCandidateDto[]
  /** 줄의 이름(소프트웨어 · 공용 계정) id — 단추 이름이 "인수자 지정 {이름}" 으로 들린다 */
  labelledBy: string
}) {
  const router = useRouter()
  const id = useId()
  const [open, setOpen] = useState(false)
  const [personId, setPersonId] = useState('')
  const [reason, setReason] = useState<string>(ko.handoverDefaultReason)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const at = e.currentTarget
    setBusy(true); setError('')
    const res = await fetch(base, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ personId, reason }),
    })
    setBusy(false)
    if (!res.ok) {
      const j = (await res.json().catch(() => null)) as { message?: string } | null
      setError(j?.message ?? t.failed)
      return
    }
    setOpen(false); setPersonId('')
    focusRegionTitle(at)
    router.refresh()
  }

  return (
    <>
      <button
        id={id} type="button" className="btn btn--sm" aria-labelledby={`${id} ${labelledBy}`}
        aria-expanded={open} aria-controls={`${id}-form`} onClick={() => setOpen(!open)}
      >
        {ko.handover}
      </button>
      {open && (
        <form id={`${id}-form`} className="offboard__form mgr-form" onSubmit={submit}>
          {/* 칸과 이름은 for/id 로 잇는다 — 감싸기만으로는 음성 제어 도구가 칸을 못 찾는다(Modern Web Guidance `accessibility`) */}
          <label htmlFor={`${id}-pick`}>{t.pick}</label>
          <select
            id={`${id}-pick`} value={personId} onChange={(e) => setPersonId(e.target.value)} disabled={busy} required
            aria-describedby={`${id}-help`}
          >
            <option value="">{t.pickNone}</option>
            {candidates.map((c) => <option key={c.id} value={c.id}>{personOptionLabel(c)}</option>)}
          </select>
          <label htmlFor={`${id}-reason`}>{t.reason}</label>
          <input id={`${id}-reason`} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} disabled={busy} required />
          <p id={`${id}-help`} className="form-help">{t.pickHelp}</p>
          <button type="submit" className="btn btn--primary btn--sm" disabled={busy || !personId || !reason.trim()}>{t.assign}</button>
        </form>
      )}
      {error && <p className="field-error" role="alert">{error}</p>}
    </>
  )
}
