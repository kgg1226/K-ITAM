'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import type { AttrType } from '../dto'
import { ko } from '../locales/ko'

type Props =
  | { mode: 'add'; classId: string; defId?: never }
  | { mode: 'remove'; defId: string; classId?: never }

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
      const j = await res.json().catch(() => ({ message: '처리하지 못했습니다.' }))
      setError(j.message ?? '처리하지 못했습니다.')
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
          onClick={() => send(`/api/classification/attr-defs/${props.defId}`, 'DELETE')}
        >
          {ko.remove}
        </button>
        {error && <p className="attr__error" role="alert">{error}</p>}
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
    <form className="attr__form" onSubmit={add}>
      <label htmlFor="key">키</label>
      <input id="key" value={key} onChange={(e) => setKey(e.target.value)} required placeholder="cpu_core" />

      <label htmlFor="label">라벨</label>
      <input id="label" value={label} onChange={(e) => setLabel(e.target.value)} required />

      <label htmlFor="type">타입</label>
      <select id="type" value={type} onChange={(e) => setType(e.target.value as AttrType)}>
        <option value="text">text</option>
        <option value="number">number</option>
        <option value="select">select</option>
        <option value="date">date</option>
        <option value="boolean">boolean</option>
      </select>

      {type === 'select' && (
        <>
          <label htmlFor="options">선택지 (쉼표로 구분)</label>
          <input id="options" value={options} onChange={(e) => setOptions(e.target.value)} required />
        </>
      )}

      <label className="attr__check">
        <input type="checkbox" checked={required} onChange={(e) => setRequired(e.target.checked)} />
        필수
      </label>

      <button type="submit" className="btn btn--primary" disabled={busy}>{ko.add}</button>
      {error && <p className="attr__error" role="alert">{error}</p>}
    </form>
  )
}
