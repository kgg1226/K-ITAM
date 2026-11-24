'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import type { ClassMoveImpactDto, ClassNodeDto, MovedAttrDto } from '../dto'
import { ko } from '../locales/ko'

type Flat = { node: ClassNodeDto; depth: number; siblings: ClassNodeDto[]; index: number }

function flatten(nodes: ClassNodeDto[], depth = 0): Flat[] {
  return nodes.flatMap((n, index) => [
    { node: n, depth, siblings: nodes, index },
    ...flatten(n.children, depth + 1),
  ])
}

/** 이 분류와 그 아래 분류 전체의 id. 옮길 자리 목록에서 뺀다 — 자기 하위 아래로는 옮길 수 없다. */
function subtreeIds(n: ClassNodeDto): Set<string> {
  return new Set([n.id, ...n.children.flatMap((c) => [...subtreeIds(c)])])
}

const pathText = (path: string[]) => (path.length === 0 ? ko.moveRoot : path.join(' > '))

/** 옮기면 바뀌는 속성 한 묶음. 비었으면 "없음". */
function AttrLines({ title, items, unit }: { title: string; items: MovedAttrDto[]; unit: string }) {
  return (
    <div className="classification__impact-group">
      <p className="classification__impact-title">{title}</p>
      {items.length === 0 ? (
        <p className="classification__impact-none">{ko.moveNone}</p>
      ) : (
        <ul>
          {items.map((a) => (
            <li key={a.key}>
              {a.label} <span className="classification__code">({a.key})</span>
              {a.assets > 0 && <> — {a.assets}{unit}</>}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** `canDelete` — 분류 지우기는 `classification` 삭제다(05-questions U3-9). 고치기 · 옮기기는 수정이다. */
export function ClassEditor({ tree, canManage, canDelete }: { tree: ClassNodeDto[]; canManage: boolean; canDelete: boolean }) {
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
  // 옮기기(03-flows 20) — 옮길 분류, 고른 새 상위('' 는 맨 위, null 은 아직 고르지 않음), 미리보기.
  const [moving, setMoving] = useState<ClassNodeDto | null>(null)
  const [moveTo, setMoveTo] = useState<string | null>(null)
  const [impact, setImpact] = useState<ClassMoveImpactDto | null>(null)
  const [notice, setNotice] = useState('')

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

  function startMove(n: ClassNodeDto) {
    setMoving(n); setMoveTo(null); setImpact(null); setError(''); setNotice('')
  }

  /** 새 상위를 고르면 미리보기를 불러온다. 바꾸는 것은 없다. */
  async function pickTarget(n: ClassNodeDto, to: string) {
    setMoveTo(to); setImpact(null); setError('')
    const res = await fetch(`/api/classification/classes/${n.id}/move?parentId=${encodeURIComponent(to)}`)
    if (!res.ok) {
      const j = await res.json().catch(() => ({ message: ko.failed }))
      setError(j.message ?? ko.failed)
      return
    }
    setImpact(await res.json())
  }

  async function confirmMove(n: ClassNodeDto, i: ClassMoveImpactDto) {
    const ok = await send(`/api/classification/classes/${n.id}/move`, 'POST', {
      version: i.version, parentId: moveTo === '' ? null : moveTo,
    })
    if (ok) { setMoving(null); setImpact(null); setNotice(ko.moveDone) }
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
                              onClick={() => startEdit(n)}>{ko.edit}</button>
                            <button type="button" className="btn" disabled={busy}
                              onClick={() => startMove(n)}>{ko.move}</button>
                            {canDelete && (
                              <button type="button" className="btn btn--danger" disabled={busy}
                                onClick={() => send(`/api/classification/classes/${n.id}`, 'DELETE')}>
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

      {canManage && moving && (
        <section className="classification__move" aria-label={`${moving.name} ${ko.moveTitle}`}>
          <h2>{moving.name} <span className="classification__code">({moving.code})</span> {ko.moveTitle}</h2>
          <div>
            <label htmlFor="move-to">{ko.moveTo}</label>
            <select
              id="move-to" value={moveTo ?? '-'} disabled={busy}
              onChange={(e) => pickTarget(moving, e.target.value)}
            >
              <option value="-" disabled>—</option>
              <option value="">{ko.moveToRoot}</option>
              {rows
                .filter(({ node }) => !subtreeIds(moving).has(node.id))
                .map(({ node, depth }) => (
                  <option key={node.id} value={node.id}>
                    {' '.repeat(depth * 2)}{node.name} ({node.code})
                  </option>
                ))}
            </select>
          </div>
          {!impact ? (
            <p className="classification__impact-none">{ko.movePick}</p>
          ) : (
            <div className="classification__impact">
              <dl>
                <dt>{ko.parentLabel}</dt>
                <dd>{pathText(impact.fromParentPath)} → {pathText(impact.toParentPath)}</dd>
                <dt>{ko.moveLevel}</dt>
                <dd>{ko.levels[impact.fromLevel]} → {ko.levels[impact.toLevel]}</dd>
                <dt>{ko.moveChildren}</dt>
                <dd>{impact.childClasses}</dd>
                <dt>{ko.moveAssets}</dt>
                <dd>{impact.assets}</dd>
              </dl>
              {impact.blocked ? (
                <p className="classification__error" role="alert">{ko.moveBlocked[impact.blocked]}</p>
              ) : (
                <>
                  <AttrLines title={ko.moveRemoved} items={impact.removed} unit={ko.moveRemovedCount} />
                  <AttrLines title={ko.moveNewlyRequired} items={impact.newlyRequired} unit={ko.moveNewlyRequiredCount} />
                  <AttrLines title={ko.moveTypeChanged} items={impact.typeChanged} unit={ko.moveRemovedCount} />
                  <p className="classification__impact-none">{ko.moveKeep}</p>
                </>
              )}
            </div>
          )}
          <div className="classification__move-actions">
            <button
              type="button" className="btn btn--primary"
              disabled={busy || !impact || impact.blocked !== null}
              onClick={() => impact && confirmMove(moving, impact)}
            >
              {ko.classMoveConfirm}
            </button>
            <button type="button" className="btn" disabled={busy}
              onClick={() => { setMoving(null); setImpact(null) }}>{ko.cancel}</button>
          </div>
        </section>
      )}

      {notice && <p className="classification__notice" role="status">{notice}</p>}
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
