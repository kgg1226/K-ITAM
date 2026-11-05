'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import type { AttrDefDto, AttrType } from '../dto'
import { ko } from '../locales/ko'

type Props =
  | { mode: 'add'; classId: string; def?: never }
  | { mode: 'remove'; def: AttrDefDto; classId?: never }

const TYPES: AttrType[] = ['text', 'number', 'select', 'date', 'boolean']

export function AttrEditor(props: Props) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [key, setKey] = useState('')
  const [label, setLabel] = useState('')
  const [type, setType] = useState<AttrType>('text')
  const [required, setRequired] = useState(false)
  const [options, setOptions] = useState('')

  async function send(url: string, method: string, body?: unknown) {
    setBusy(true)
    setError('')
    const res = await fetch(url, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    })
    setBusy(false)
    if (!res.ok) {
      const j = await res.json().catch(() => ({ message: ko.failed }))
      setError(j.message ?? ko.failed)
      return false
    }
    router.refresh()
    return true
  }

  if (props.mode === 'remove') {
    return (
      <>
        <button
          type="button" className="btn btn--danger" disabled={busy}
          onClick={() => send(`/api/classification/attr-defs/${props.def.id}`, 'DELETE')}
        >
          {ko.remove}
        </button>
        {error && <p className="attr-def__error" role="alert">{error}</p>}
      </>
    )
  }

  async function add(e: React.FormEvent) {
    e.preventDefault()
    const ok = await send('/api/classification/attr-defs', 'POST', {
      classId: props.classId,
      key, label, type, required,
      options: type === 'select'
        ? options.split(',').map((s) => s.trim()).filter(Boolean)
        : null,
    })
    if (ok) { setKey(''); setLabel(''); setOptions('') }
  }

  return (
    <form className="attr-def__form" onSubmit={add}>
      <div>
        <label htmlFor="key">{ko.keyLabel}</label>
        <input id="key" value={key} onChange={(e) => setKey(e.target.value)} required placeholder="cpu_core" />
      </div>
      <div>
        <label htmlFor="label">{ko.labelLabel}</label>
        <input id="label" value={label} onChange={(e) => setLabel(e.target.value)} required />
      </div>
      <div>
        <label htmlFor="type">{ko.typeLabel}</label>
        <select id="type" value={type} onChange={(e) => setType(e.target.value as AttrType)}>
          {TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
      </div>

      {type === 'select' && (
        <div>
          <label htmlFor="options">{ko.optionsLabel}</label>
          <input id="options" value={options} onChange={(e) => setOptions(e.target.value)} required />
        </div>
      )}

      <label className="attr-def__check">
        <input type="checkbox" checked={required} onChange={(e) => setRequired(e.target.checked)} />
        {ko.required}
      </label>

      <button type="submit" className="btn btn--primary" disabled={busy}>{ko.add}</button>
      {error && <p className="attr-def__error" role="alert">{error}</p>}
    </form>
  )
}
