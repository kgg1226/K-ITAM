'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import type { OrgNodeDto } from '../dto'
import { ko } from '../locales/ko'

type Flat = { node: OrgNodeDto; depth: number; siblings: OrgNodeDto[]; index: number }

function flatten(nodes: OrgNodeDto[], depth = 0): Flat[] {
  return nodes.flatMap((n, index) => [
    { node: n, depth, siblings: nodes, index },
    ...flatten(n.children, depth + 1),
  ])
}

/** `canDelete` — 조직 지우기는 `directory` 삭제다(05-questions U3-9). 고치기 · 옮기기는 수정이다. */
export function OrgEditor({ tree, canManage, canDelete }: { tree: OrgNodeDto[]; canManage: boolean; canDelete: boolean }) {
  const router = useRouter()
  const rows = flatten(tree)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [parentId, setParentId] = useState('')
  const [name, setName] = useState('')

  async function send(url: string, method: string, body?: unknown) {
    setBusy(true); setError('')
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
    if (await send('/api/directory/orgs', 'POST', { parentId: parentId || null, name })) setName('')
  }

  async function swap(row: Flat, delta: -1 | 1) {
    const other = row.siblings[row.index + delta]
    if (!other) return
    const a = row.node
    const ok = await send(`/api/directory/orgs/${a.id}`, 'PATCH', {
      version: a.version, sortOrder: other.sortOrder,
    })
    if (ok) {
      await send(`/api/directory/orgs/${other.id}`, 'PATCH', {
        version: other.version, sortOrder: a.sortOrder,
      })
    }
  }

  return (
    <>
      {rows.length === 0 ? (
        <p className="org__empty">{ko.orgEmpty}</p>
      ) : (
        <div className="org__scroll">
          <table className="org__table">
            <thead>
              <tr>
                <th>{ko.orgTitle}</th><th>{ko.colPeople}</th>
                {canManage && <th className="org__actions" aria-label={ko.actions} />}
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
                        <input aria-label={ko.orgTitle} value={draft} maxLength={60}
                          onChange={(e) => setDraft(e.target.value)} />
                      ) : n.name}
                    </td>
                    <td className="org__num">{n.peopleCount}</td>
                    {canManage && (
                      <td className="org__actions">
                        {open ? (
                          <>
                            <button type="button" className="btn btn--primary" disabled={busy}
                              onClick={async () => {
                                const ok = await send(`/api/directory/orgs/${n.id}`, 'PATCH',
                                  { version: n.version, name: draft })
                                if (ok) setEditing(null)
                              }}>{ko.save}</button>
                            <button type="button" className="btn" disabled={busy}
                              onClick={() => setEditing(null)}>{ko.cancel}</button>
                          </>
                        ) : (
                          <>
                            <button type="button" className="btn" aria-label={ko.up}
                              disabled={busy || row.index === 0}
                              onClick={() => swap(row, -1)}>↑</button>
                            <button type="button" className="btn" aria-label={ko.down}
                              disabled={busy || row.index === row.siblings.length - 1}
                              onClick={() => swap(row, 1)}>↓</button>
                            <button type="button" className="btn" disabled={busy}
                              onClick={() => { setEditing(n.id); setDraft(n.name); setError('') }}>
                              {ko.edit}
                            </button>
                            {canDelete && (
                              <button type="button" className="btn btn--danger" disabled={busy}
                                onClick={() => send(`/api/directory/orgs/${n.id}`, 'DELETE')}>
                                {ko.remove}
                              </button>
                            )}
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

      {error && <p className="org__error" role="alert">{error}</p>}

      {canManage && (
        <form className="org__form" onSubmit={add}>
          <div>
            <label htmlFor="parent">{ko.orgParent}</label>
            <select id="parent" value={parentId} onChange={(e) => setParentId(e.target.value)}>
              <option value="">{ko.orgRoot}</option>
              {rows.map(({ node, depth }) => (
                <option key={node.id} value={node.id}>
                  {' '.repeat(depth * 2)}{node.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="org-name">{ko.orgTitle}</label>
            <input id="org-name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={60} />
          </div>
          <button type="submit" className="btn btn--primary" disabled={busy}>{ko.add}</button>
        </form>
      )}
    </>
  )
}
