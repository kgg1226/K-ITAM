'use client'

import { useId, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ko } from '../locales/ko'
import { PersonPick, type PickPerson } from '@/core/ui/person-pick'
import { PeoplePick } from './shared-card'
import { FormGuard } from '@/core/ui/leave-guard'

/**
 * 공용 계정 등록 칸 — 머리의 "공용 계정 등록" 이 `?new=1` 로 연다(소프트웨어 등록 · 계정 할당과 같은 방식). 사람에게 묶이지 않는 계정이라
 * **책임자와 접근 가능자 명단이 반드시 있어야 한다** — 03-flows 11. 없으면 저장을 보내지 않는다. 세 줄(사용할 계정 · 책임자 · 접근 가능자)마다
 * 뜻을 한 줄로 적고, 책임자를 고르면 등록한 뒤 무엇이 진행되는지 그 아래에 보인다(03-flows 21 "공용 계정을 만들 때").
 */
export function SharedNew({ software, pickSource, responsibleSource, mine, closeHref }: {
  software: { id: string; name: string }[]
  /** 접근 가능자 후보 주소 */
  pickSource: string
  /** 책임자 후보 주소 — 로그인 계정이 이어진 재직 · 휴직자(검색형 한 사람 칸, 13-362 ②) */
  responsibleSource: string
  /** 만드는 사람의 임직원 id. 임직원과 연결되지 않은 최고 관리자면 `null` — 고른 사람이 바로 책임자가 된다 */
  mine: string | null
  closeHref: string
}) {
  const router = useRouter()
  const id = useId()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [softwareId, setSoftwareId] = useState('')
  const [responsible, setResponsible] = useState<PickPerson | null>(null)
  const [loginId, setLoginId] = useState('')
  const [access, setAccess] = useState<PickPerson[]>([])

  const next = !responsible ? ''
    : mine === null ? ko.sharedDirect(responsible.name)
      : responsible.id === mine ? ko.sharedSelf : ko.sharedAsk(responsible.name)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!softwareId) return setError(ko.pickSoftware)
    if (!responsible) return setError(ko.responsibleRequired)
    if (access.length === 0) return setError(ko.accessRequired)

    setBusy(true)
    setError('')
    const res = await fetch('/api/account/accounts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        softwareId,
        planId: null,
        personId: null,
        isAdmin: true,
        consumesSeat: false,
        isShared: true,
        sharedAccountResponsibleId: responsible.id,
        loginId: loginId.trim() || null,
        access: access.map((p) => p.id),
      }),
    })
    setBusy(false)
    if (!res.ok) {
      const j = await res.json().catch(() => ({ message: ko.failed }))
      setError(j.message ?? ko.failed)
      return
    }
    router.push(closeHref, { scroll: false })
    router.refresh()
  }

  return (
    <form className="shared-new" onSubmit={submit} aria-labelledby={`${id}-title`} noValidate>
      <FormGuard />
      <h2 id={`${id}-title`} className="shared-new__title">{ko.addShared}</h2>
      <div className="shared-new__row" role="group" aria-labelledby={`${id}-account`} aria-describedby={`${id}-account-help`}>
        <div className="shared-new__name">
          <b id={`${id}-account`}>{ko.sharedNewAccount}</b>
          <small id={`${id}-account-help`}>{ko.sharedNewAccountHelp}</small>
        </div>
        <div className="shared-new__pair">
          <select id="shared-sw" className="input" aria-label={ko.colSoftware} value={softwareId} onChange={(e) => setSoftwareId(e.target.value)}>
            <option value="">{ko.sharedNewSoftware}</option>
            {software.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <input
            id="shared-login" className="input" aria-label={ko.colLoginId} placeholder={ko.colLoginId} maxLength={120} autoComplete="off"
            value={loginId} onChange={(e) => setLoginId(e.target.value)}
          />
        </div>
      </div>
      <div className="shared-new__row">
        <div className="shared-new__name">
          <label htmlFor="shared-responsible">{ko.colResponsible}</label>
          <small>{ko.sharedNewResponsibleHelp}</small>
        </div>
        <div>
          <PersonPick
            id="shared-responsible" source={responsibleSource} value={null} label={ko.colResponsible} describedBy="shared-responsible-help"
            onChange={(p) => { setResponsible(p); setError('') }}
          />
          <p id="shared-responsible-help" className="form-help" role="status">{next}</p>
        </div>
      </div>
      <div className="shared-new__row">
        <div className="shared-new__name">
          <b>{ko.accessList}</b>
          <small>{ko.sharedNewAccessHelp}</small>
        </div>
        {/* 이관 요청 상자와 같은 조각 — 검색형 여러 사람 칸(13-362) */}
        <PeoplePick source={pickSource} picked={access} onChange={setAccess} disabled={busy} />
      </div>

      {error && <p className="field-error" role="alert">{error}</p>}
      <div className="shared-new__end">
        <Link className="btn" href={closeHref} scroll={false} data-leave-ok>{ko.cancel}</Link>
        <button type="submit" className="btn btn--primary" disabled={busy}>{ko.sharedNewSave}</button>
      </div>
    </form>
  )
}
