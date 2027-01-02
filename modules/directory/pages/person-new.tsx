'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { NewPanel } from '@/core/ui/new-panel'
import { DateInput } from '@/core/ui/date-input'
import { ko } from '../locales/ko'
import { FormGuard, formSaved } from '@/core/ui/leave-guard'

type Opt = { id: string; name: string; depth?: number }

/**
 * **임직원 추가 칸**(2026-12-01, 03-decisions 13-119, 리뷰 R-47) — 예전에는 목록 아래에 늘 펼쳐져 있던 폼이다. 이제 머리의 주 단추
 * "임직원 추가" 가 `?new=1` 로 머리 바로 아래에 연다. 이름 · 이메일 · 조직 · 직무, 보내는 api 와 권한은 예전 폼 그대로다.
 * 부르는 쪽(목록 화면)이 주 단추와 같은 권한 판정(`canManageDirectory`)으로 이 칸을 그린다 — 권한 없이 `?new=1` 이면 그리지 않는다.
 * 저장하면 이름 · 이메일을 비우고 칸은 연 채로 둔다 — 여럿을 이어 넣을 수 있게.
 */
export function PersonNew({ orgs, roles, closeHref }: { orgs: Opt[]; roles: Opt[]; closeHref: string }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  const [orgId, setOrgId] = useState('')
  const [roleId, setRoleId] = useState('')
  const [title, setTitle] = useState('')
  // 고용 형태(03-flows 39 · 리뷰 R-254) — 외부 인력이면 소속 업체 · 종료 예정일 칸이 열린다
  const [employment, setEmployment] = useState<'EMPLOYEE' | 'EXTERNAL'>('EMPLOYEE')
  const [vendor, setVendor] = useState('')
  const [endsOn, setEndsOn] = useState('')

  async function add(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true); setError('')
    const res = await fetch('/api/directory/people', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email, name, orgId: orgId || null, jobRoleId: roleId || null, title: title.trim() || null, employment,
        ...(employment === 'EXTERNAL' ? { vendor: vendor.trim() || null, endsOn: endsOn || null } : {}),
      }),
    })
    setBusy(false)
    if (!res.ok) {
      const j = await res.json().catch(() => ({ message: ko.failed }))
      setError(j.message ?? ko.failed)
      return
    }
    setEmail(''); setName('')
    formSaved()
    router.refresh()
  }

  return (
    <NewPanel id="person-new" title={ko.personAdd} closeHref={closeHref} closeLabel={ko.personAddClose}>
      <form className="people__form" onSubmit={add}>
        <FormGuard />
        <div>
          <label htmlFor="name">{ko.colName}</label>
          <input id="name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={60} />
        </div>
        <div>
          <label htmlFor="email">{ko.colEmail}</label>
          <input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </div>
        <div>
          <label htmlFor="org">{ko.colOrg}</label>
          <select id="org" value={orgId} onChange={(e) => setOrgId(e.target.value)}>
            <option value="">—</option>
            {orgs.map((o) => (
              <option key={o.id} value={o.id}>
                {' '.repeat((o.depth ?? 0) * 2)}{o.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          {/* 직책(리뷰 R-54) — 자유 입력, 비워도 됨, 40자. 도움말은 칸의 설명으로 잇는다(글은 폼 맨 아래 한 줄) */}
          <label htmlFor="title">{ko.colPersonTitle}</label>
          <input id="title" value={title} maxLength={40} autoComplete="organization-title" aria-describedby="title-help"
            onChange={(e) => setTitle(e.target.value)} />
        </div>
        <div>
          <label htmlFor="role">{ko.colRole}</label>
          <select id="role" value={roleId} onChange={(e) => setRoleId(e.target.value)}>
            <option value="">—</option>
            {roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="employment">{ko.employmentLabel}</label>
          <select id="employment" value={employment} onChange={(e) => setEmployment(e.target.value as 'EMPLOYEE' | 'EXTERNAL')}>
            <option value="EMPLOYEE">{ko.employment.EMPLOYEE}</option>
            <option value="EXTERNAL">{ko.employment.EXTERNAL}</option>
          </select>
        </div>
        {employment === 'EXTERNAL' && (
          <>
            <div>
              <label htmlFor="vendor">{ko.vendorLabel}</label>
              <input id="vendor" value={vendor} maxLength={60} autoComplete="organization" onChange={(e) => setVendor(e.target.value)} />
            </div>
            <div>
              <label htmlFor="ends-on">{ko.endsLabel}</label>
              <DateInput id="ends-on" value={endsOn} onChange={setEndsOn} />
            </div>
          </>
        )}
        <button type="submit" className="btn btn--primary" disabled={busy}>{ko.add}</button>
        {/* 칸 옆에 두면 한 줄 폼(flex)에서 칸들 사이로 끼어든다 — 폼 폭 전체의 아랫줄 */}
        <p id="title-help" className="form-help">{ko.titleHelp}</p>
      </form>
      {error && <p className="people__error" role="alert">{error}</p>}
    </NewPanel>
  )
}
