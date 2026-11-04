'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import type { ClassNodeDto } from '../dto'
import { ko } from '../locales/ko'

type Flat = { node: ClassNodeDto; depth: number }

function flatten(nodes: ClassNodeDto[], depth = 0): Flat[] {
  return nodes.flatMap((n) => [{ node: n, depth }, ...flatten(n.children, depth + 1)])
}

export function ClassEditor({ tree, canManage }: { tree: ClassNodeDto[]; canManage: boolean }) {
  const router = useRouter()
  const rows = flatten(tree)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [parentId, setParentId] = useState<string>('')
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
      const j = await res.json().catch(() => ({ message: '처리하지 못했습니다.' }))
      setError(j.message ?? '처리하지 못했습니다.')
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

  return (
    <>
      {rows.length === 0 ? (
        <p className="cls__empty">{ko.classEmpty}</p>
      ) : (
        <div className="cls__scroll">
          <table className="cls__table">
            <thead>
              <tr>
                <th>분류</th><th>코드</th><th>단계</th>
                {canManage && <th aria-label="동작" />}
              </tr>
            </thead>
            <tbody>
              {rows.map(({ node, depth }) => (
                <tr key={node.id}>
                  <td style={{ paddingLeft: 10 + depth * 18 }}>{node.name}</td>
                  <td className="cls__code">{node.code}</td>
                  <td>{['', '대', '중', '소'][node.level]}</td>
                  {canManage && (
                    <td className="cls__actions">
                      <button
                        type="button"
                        className="btn btn--danger"
                        disabled={busy}
                        onClick={() => send(`/api/classification/classes/${node.id}`, 'DELETE')}
                      >
                        {ko.remove}
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {error && <p className="cls__error" role="alert">{error}</p>}

      {canManage && (
        <form className="cls__form" onSubmit={add}>
          <label htmlFor="parent">상위 분류</label>
          <select id="parent" value={parentId} onChange={(e) => setParentId(e.target.value)}>
            <option value="">(대분류로 추가)</option>
            {rows
              .filter(({ node }) => node.level < 3)
              .map(({ node, depth }) => (
                <option key={node.id} value={node.id}>
                  {' '.repeat(depth * 2)}{node.name}
                </option>
              ))}
          </select>

          <label htmlFor="name">이름</label>
          <input id="name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={60} />

          <label htmlFor="code">코드</label>
          <input
            id="code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())}
            required pattern="[A-Za-z]{2,4}" placeholder="NB"
          />

          <button type="submit" className="btn btn--primary" disabled={busy}>{ko.add}</button>
        </form>
      )}
    </>
  )
}
