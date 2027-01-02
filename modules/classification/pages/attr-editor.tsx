'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import type { AttrType } from '../dto'
import { ko } from '../locales/ko'
import { FormGuard, formSaved } from '@/core/ui/leave-guard'

// 지우기는 줄 끝 ⋯ 안으로 옮겼다(`attr-row-actions.tsx`, 리뷰 R-43). 이 조각은 아래의 "속성 추가" 폼이다.
type Props = { mode: 'add'; classId: string }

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

  async function add(e: React.FormEvent) {
    e.preventDefault()
    const ok = await send('/api/classification/attr-defs', 'POST', {
      classId: props.classId,
      key, label, type, required,
      options: type === 'select'
        ? options.split(',').map((s) => s.trim()).filter(Boolean)
        : null,
    })
    if (ok) { setKey(''); setLabel(''); setOptions(''); formSaved() }
  }

  return (
    <form className="attr-def__form" onSubmit={add}>
      <FormGuard />
      <div>
        <label htmlFor="key">{ko.keyLabel}</label>
        {/* 서버와 같은 규칙으로 미리 막는다(분류 코드 칸과 같은 꼴, 리뷰 R-77 마) — 규칙은 칸 아래 도움말 한 줄 */}
        <input id="key" value={key} onChange={(e) => setKey(e.target.value)} required placeholder="cpu_core"
          pattern="[a-z][a-z0-9_]{0,29}" maxLength={30} aria-describedby="key-help" />
        <p id="key-help" className="attr-def__help">{ko.attrKeyRule}</p>
      </div>
      <div>
        <label htmlFor="label">{ko.labelLabel}</label>
        <input id="label" value={label} onChange={(e) => setLabel(e.target.value)} required maxLength={60} />
      </div>
      <div>
        <label htmlFor="type">{ko.typeLabel}</label>
        <select id="type" value={type} onChange={(e) => setType(e.target.value as AttrType)}>
          {TYPES.map((t) => <option key={t} value={t}>{ko.attrTplType[t] ?? t}</option>)}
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
