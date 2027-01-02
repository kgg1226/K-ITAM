'use client'

import { useId, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { DateInput } from '@/core/ui/date-input'
import { Switch } from '@/core/ui/switch'
import type { WorkLocationDto } from '@/modules/directory/reads'
import { ko } from '../locales/ko'

const t = ko.access
const METHODS = ['NOTICE', 'MAIL', 'SIGNED', 'OTHER'] as const
const SETTING = '/api/ip-guard/access-location/setting'
const PLACES = '/api/directory/work-locations'

async function failText(res: Response) {
  const j = await res.json().catch(() => ({ message: ko.failed }))
  return (j.message as string | undefined) ?? ko.failed
}

/**
 * 공지 세 칸(03-flows 30 "켜기") — 공지문 파일 · 공지일 · 공지 방법. **"켜기" 는 비활성으로 두지 않는다** — 누를 때 빈 칸 아래 붉은 한 줄
 * "필요합니다"(screens "접속 위치", 디자인 2026/12/17). 서버도 같은 판정으로 400. `replace` 는 켜진 뒤 공지문을 바꿔 올리는 같은 양식이다.
 */
export function AccessNoticeForm({ mode, today, date, method }: {
  mode: 'enable' | 'replace'; today: string; date: string | null; method: string | null
}) {
  const router = useRouter()
  const id = useId()
  const [open, setOpen] = useState(mode === 'enable')
  const [day, setDay] = useState(mode === 'replace' ? today : (date ?? ''))
  const [how, setHow] = useState(method ?? '')
  const [missing, setMissing] = useState<string[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const file = fileRef.current?.files?.[0]
    const empty = [...(!file ? ['file'] : []), ...(!day ? ['date'] : []), ...(!how ? ['method'] : [])]
    setMissing(empty); setError('')
    if (empty.length > 0) return
    const body = new FormData()
    body.set('file', file!)
    body.set('date', day)
    body.set('method', how)
    setBusy(true)
    const res = await fetch(SETTING, { method: 'POST', body })
    setBusy(false)
    if (!res.ok) { setError(await failText(res)); return }
    if (mode === 'replace') setOpen(false)
    router.refresh()
  }

  if (!open) {
    return <button type="button" className="btn btn--sm" onClick={() => setOpen(true)}>{t.noticeReplace}</button>
  }
  const err = (f: string) => (missing.includes(f) ? <p id={`${id}-${f}-err`} className="field-error">{t.required}</p> : null)
  return (
    <form className="access-setting__form" onSubmit={submit} noValidate>
      <div className="access-setting__field">
        <label htmlFor={`${id}-file`}>{t.noticeFile}</label>
        <input ref={fileRef} id={`${id}-file`} type="file" name="file" accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg"
          aria-invalid={missing.includes('file') || undefined} aria-describedby={`${id}-file-help${missing.includes('file') ? ` ${id}-file-err` : ''}`} />
        <span id={`${id}-file-help`} className="form-help">{t.noticeFileHelp}</span>
        {err('file')}
      </div>
      <div className="access-setting__field">
        <label htmlFor={`${id}-date`}>{t.noticeDate}</label>
        <DateInput id={`${id}-date`} value={day} onChange={setDay}
          aria-describedby={missing.includes('date') ? `${id}-date-err` : undefined} />
        {err('date')}
      </div>
      <div className="access-setting__field">
        <label htmlFor={`${id}-method`}>{t.noticeMethod}</label>
        <select id={`${id}-method`} className="input" value={how} onChange={(e) => setHow(e.target.value)}
          aria-invalid={missing.includes('method') || undefined} aria-describedby={missing.includes('method') ? `${id}-method-err` : undefined}>
          <option value="">—</option>
          {METHODS.map((m) => <option key={m} value={m}>{t.method[m]}</option>)}
        </select>
        {err('method')}
      </div>
      {error && <p className="field-error" role="alert">{error}</p>}
      <div className="access-setting__actions">
        {mode === 'replace' && <button type="button" className="btn" onClick={() => { setOpen(false); setMissing([]) }}>{t.cancel}</button>}
        <button type="submit" className="btn btn--primary" disabled={busy}>{mode === 'enable' ? t.turnOn : t.noticeReplaceSave}</button>
      </div>
    </form>
  )
}

/** "끄기" — 13-241 확인 창과 같은 틀(네이티브 dialog) + 사유(필수, 200자) */
export function AccessOff() {
  const router = useRouter()
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (!reason.trim()) { setError(ko.accessLocation.offReasonMissing); return }
    setBusy(true); setError('')
    const res = await fetch(SETTING, { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reason }) })
    setBusy(false)
    if (!res.ok) { setError(await failText(res)); return }
    ref.current?.close()
    router.refresh()
  }

  return (
    <>
      <button type="button" className="btn btn--sm access-setting__off" aria-haspopup="dialog"
        onClick={() => { setReason(''); setError(''); ref.current?.showModal() }}>{t.turnOff}</button>
      <dialog ref={ref} className="log-review__dialog" aria-labelledby={`${id}-title`}>
        <h2 id={`${id}-title`} className="log-review__dialog-title">{t.offTitle}</h2>
        <form onSubmit={save} className="log-review__form" noValidate>
          <label className="log-review__field" htmlFor={`${id}-reason`}>
            {t.offReason}
            <textarea id={`${id}-reason`} rows={3} maxLength={200} value={reason} required autoFocus
              aria-invalid={!!error || undefined} aria-describedby={error ? `${id}-err` : undefined}
              onChange={(e) => { setReason(e.target.value); if (error) setError('') }} />
          </label>
          {error && <p id={`${id}-err`} role="alert" className="field-error">{error}</p>}
          <div className="log-review__actions">
            <button type="button" className="btn" onClick={() => ref.current?.close()}>{t.cancel}</button>
            <button type="submit" className="btn btn--danger" disabled={busy}>{t.offConfirm}</button>
          </div>
        </form>
      </dialog>
    </>
  )
}

/** "도시도 판정" 스위치(기본 꺼짐) — 누르면 곧바로 저장 */
export function AccessCityCheck({ on }: { on: boolean }) {
  const router = useRouter()
  const [value, setValue] = useState(on)
  const [error, setError] = useState('')
  async function change(next: boolean) {
    setValue(next); setError('')
    const res = await fetch(SETTING, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cityCheck: next }) })
    if (!res.ok) { setValue(!next); setError(await failText(res)); return }
    router.refresh()
  }
  return (
    <p className="access-setting__city">
      <span>{t.cityCheck}</span>
      <Switch on={value} label={t.cityCheck} onChange={change} />
      {error && <span className="field-error" role="alert">{error}</span>}
    </p>
  )
}

/**
 * 근무지 목록 — 분류 화면 목록과 같은 꼴(추가 · 고치기 · 삭제). 쓰는 사람이 있으면 지우지 않고 숨긴다(03-flows 30) — 숨긴 줄은 꼬리표 "숨김"
 * 이고 삭제가 없다.
 */
export function WorkLocationList({ places, countries }: { places: WorkLocationDto[]; countries: { code: string; name: string }[] }) {
  const router = useRouter()
  const id = useId()
  const [editing, setEditing] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [country, setCountry] = useState('KR')
  const [city, setCity] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const label = (code: string) => countries.find((c) => c.code === code)?.name ?? code

  function startEdit(p: WorkLocationDto | null) {
    setEditing(p?.id ?? 'new'); setName(p?.name ?? ''); setCountry(p?.country ?? 'KR'); setCity(p?.city ?? ''); setError('')
  }

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (!name.trim()) { setError(t.required); return }
    setBusy(true); setError('')
    const res = editing === 'new'
      ? await fetch(PLACES, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, country, city: city || null }) })
      : await fetch(`${PLACES}/${editing}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, country, city: city || null }) })
    setBusy(false)
    if (!res.ok) { setError(await failText(res)); return }
    setEditing(null)
    router.refresh()
  }

  async function remove(p: WorkLocationDto) {
    setBusy(true); setError('')
    const res = await fetch(`${PLACES}/${p.id}`, { method: 'DELETE' })
    setBusy(false)
    if (!res.ok) { setError(await failText(res)); return }
    router.refresh()
  }

  const form = (
    <form className="access-setting__place-form" onSubmit={save} noValidate>
      <label htmlFor={`${id}-name`} className="sr-only">{t.placeName}</label>
      <input id={`${id}-name`} className="input" value={name} maxLength={40} placeholder={t.placeName} onChange={(e) => setName(e.target.value)} autoFocus />
      <label htmlFor={`${id}-country`} className="sr-only">{t.placeCountry}</label>
      <select id={`${id}-country`} className="input" value={country} onChange={(e) => setCountry(e.target.value)}>
        {countries.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
      </select>
      <label htmlFor={`${id}-city`} className="sr-only">{t.placeCity}</label>
      <input id={`${id}-city`} className="input" value={city} maxLength={60} placeholder={t.placeCity} onChange={(e) => setCity(e.target.value)} />
      <button type="button" className="btn btn--sm" onClick={() => setEditing(null)}>{t.cancel}</button>
      <button type="submit" className="btn btn--primary btn--sm" disabled={busy}>{t.placeSave}</button>
    </form>
  )

  return (
    <div className="access-setting__places">
      <ul className="access-setting__place-list">
        {places.map((p) => (
          <li key={p.id} className="access-setting__place">
            {editing === p.id ? form : (
              <>
                <span className="access-setting__place-name">{p.name}</span>
                <span className="access-setting__place-where">{label(p.country)}{p.city ? ` · ${p.city}` : ''}</span>
                <span className="access-setting__place-people num">{t.placePeople(p.people)}</span>
                {p.archived && <span className="tag">{t.placeHidden}</span>}
                <span className="access-setting__place-actions">
                  <button type="button" className="btn btn--sm" onClick={() => startEdit(p)}>{t.placeRename}</button>
                  {!p.archived && <button type="button" className="btn btn--sm" disabled={busy} onClick={() => remove(p)}>{t.placeDelete}</button>}
                </span>
              </>
            )}
          </li>
        ))}
        {editing === 'new' && <li className="access-setting__place">{form}</li>}
      </ul>
      {error && <p className="field-error" role="alert">{error}</p>}
      {editing === null && <button type="button" className="btn btn--sm" onClick={() => startEdit(null)}>{t.placeAdd}</button>}
    </div>
  )
}
