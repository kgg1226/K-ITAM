'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import type { ClassNodeDto } from '../dto'
import { ko } from '../locales/ko'

type Flat = { node: ClassNodeDto; depth: number; siblings: ClassNodeDto[]; index: number }

function flatten(nodes: ClassNodeDto[], depth = 0): Flat[] {
  return nodes.flatMap((n, index) => [
    { node: n, depth, siblings: nodes, index },
    ...flatten(n.children, depth + 1),
  ])
}

export function ClassEditor({ tree, canManage }: { tree: ClassNodeDto[]; canManage: boolean }) {
  const router = useRouter()
  const rows = flatten(tree)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [editing, setEditing] = useState<string | null>(null)
  const [draftName, setDraftName] = useState('')
  const [draftCode, setDraftCode] = useState('')
  const [parentId, setParentId] = useState('')
  const [name, setName] = useState('')
  const [code, setCode] = useState('')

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
    const ok = await send('/api/classification/classes', 'POST', {
      parentId: parentId || null,
      name,
      code: code.toUpperCase(),
    })
    if (ok) { setName(''); setCode('') }
  }

  function startEdit(n: ClassNodeDto) {
    setEditing(n.id)
    setDraftName(n.name)
    setDraftCode(n.code)
    setError('')
  }

  async function saveEdit(n: ClassNodeDto) {
    const ok = await send(`/api/classification/classes/${n.id}`, 'PATCH', {
      version: n.version,
      name: draftName,
      code: draftCode.toUpperCase(),
    })
    if (ok) setEditing(null)
  }

  /** 형제와 order 를 맞바꾼다. version 을 각각 넘기므로 남이 먼저 고쳤으면 막힌다. */
  async function swap(row: Flat, delta: -1 | 1) {
    const other = row.siblings[row.index + delta]
    if (!other) return
    const a = row.node
    if (await send(`/api/classification/classes/${a.id}`, 'PATCH', { version: a.version, order: other.order })) {
      await send(`/api/classification/classes/${other.id}`, 'PATCH', { version: other.version, order: a.order })
    }
  }

  return (
    <>
      {rows.length === 0 ? (
        <p className="classification__empty">{ko.classEmpty}</p>
      ) : (
        <div className="classification__scroll">
          <table className="classification__table">
            <thead>
              <tr>
                <th>{ko.colClass}</th>
                <th>{ko.colCode}</th>
                <th>{ko.colLevel}</th>
                {canManage && <th className="classification__actions" aria-label={ko.actions} />}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const n = row.node
                const open = editing === n.id
                return (
                  <tr key={n.id}>
                    <td style={{ paddingLeft: 10 + row.depth * 18 }}>
                      {open ? (
                        <input
                          aria-label={ko.nameLabel} value={draftName}
                          onChange={(e) => setDraftName(e.target.value)} maxLength={60}
                        />
                      ) : n.name}
                    </td>
                    <td className="classification__code">
                      {open ? (
                        <input
                          aria-label={ko.codeLabel} value={draftCode}
                          onChange={(e) => setDraftCode(e.target.value.toUpperCase())}
                          pattern="[A-Za-z]{2,4}"
                        />
                      ) : n.code}
                    </td>
                    <td>{ko.levels[n.level]}</td>
                    {canManage && (
                      <td className="classification__actions">
                        {open ? (
                          <>
                            <button type="button" className="btn btn--primary" disabled={busy}
                              onClick={() => saveEdit(n)}>{ko.save}</button>
                            <button type="button" className="btn" disabled={busy}
                              onClick={() => setEditing(null)}>{ko.cancel}</button>
                          </>
                        ) : (
                          <>
                            <button type="button" className="btn" disabled={busy || row.index === 0}
                              aria-label={ko.up} onClick={() => swap(row, -1)}>↑</button>
                            <button type="button" className="btn"
                              disabled={busy || row.index === row.siblings.length - 1}
                              aria-label={ko.down} onClick={() => swap(row, 1)}>↓</button>
                            <button type="button" className="btn" disabled={busy}
                              onClick={() => startEdit(n)}>{ko.rename}</button>
                            <button type="button" className="btn btn--danger" disabled={busy}
                              onClick={() => send(`/api/classification/classes/${n.id}`, 'DELETE')}>
                              {ko.remove}
                            </button>
                          </>
                        )}
                      </td>
                    )}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {error && <p className="classification__error" role="alert">{error}</p>}

      {canManage && (
        <form className="classification__form" onSubmit={add}>
          <div>
            <label htmlFor="parent">{ko.parentLabel}</label>
            <select id="parent" value={parentId} onChange={(e) => setParentId(e.target.value)}>
              <option value="">{ko.parentRoot}</option>
              {rows
                .filter(({ node }) => node.level < 3)
                .map(({ node, depth }) => (
                  <option key={node.id} value={node.id}>
                    {' '.repeat(depth * 2)}{node.name}
                  </option>
                ))}
            </select>
          </div>
          <div>
            <label htmlFor="name">{ko.nameLabel}</label>
            <input id="name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={60} />
          </div>
          <div>
            <label htmlFor="code">{ko.codeLabel}</label>
            <input
              id="code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())}
              required pattern="[A-Za-z]{2,4}" placeholder="NB"
            />
          </div>
          <button type="submit" className="btn btn--primary" disabled={busy}>{ko.add}</button>
        </form>
      )}
    </>
  )
}
