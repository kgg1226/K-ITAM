'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import type { CloudAddedDto } from '@/core/app/cloud/read'
import { cloudText as t } from '@/core/locales/ko'
import { ko } from '../locales/ko'

/**
 * "새로 생김" 표와 "일괄 등록"(13-280 ① · 03-flows 31) — 고른 자원을 자원 ID 속성이 있는 분류의 자산으로 등록한다. 분류가 하나면 고르는 칸이
 * 없고, 둘 이상이면 버튼 옆에 선택 칸 하나(판단 — PR 에 적음). 분류가 없으면 버튼을 막고 까닭을 title 과 아래 한 줄로.
 * 등록하면 결과를 읽어 주고(role="status") 표를 다시 읽는다 — 등록한 자원은 표에서 빠진다.
 */
export function CloudAddedTable({ rows, classes }: { rows: CloudAddedDto[]; classes: { id: string; label: string }[] }) {
  const router = useRouter()
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [classId, setClassId] = useState(classes[0]?.id ?? '')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [error, setError] = useState('')
  const all = rows.length > 0 && picked.size === rows.length
  const toggle = (id: string) => setPicked((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n })

  async function register() {
    setBusy(true); setError(''); setMsg('')
    const res = await fetch('/api/lifecycle/cloud/register', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ classId, resourceIds: [...picked] }),
    })
    setBusy(false)
    if (!res.ok) {
      setError((await res.json().catch(() => null))?.message ?? ko.failed)
      return
    }
    const r = (await res.json()) as { created: number }
    setPicked(new Set())
    setMsg(t.registered(r.created))
    router.refresh()
  }

  const noClass = classes.length === 0
  return (
    <>
      <div className="cloud-check__head">
        <h2 className="import__sub">{t.added} <span className="count">{rows.length}</span></h2>
        {rows.length > 0 && (
          <div className="cloud-check__act">
            {classes.length > 1 && (
              <select aria-label={t.registerClass} value={classId} onChange={(e) => setClassId(e.target.value)}>
                {classes.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
              </select>
            )}
            <button
              type="button" className="btn btn--primary btn--sm" onClick={register}
              disabled={busy || picked.size === 0 || noClass} title={noClass ? t.noClass : undefined}
            >
              {t.register}{picked.size > 0 ? ` ${picked.size}` : ''}
            </button>
          </div>
        )}
      </div>
      <p className="form-help" role="status">{msg}</p>
      {noClass && rows.length > 0 && <p className="form-help">{t.noClass}</p>}
      {error && <p role="alert" className="field-error">{error}</p>}
      {rows.length === 0 ? (
        <p className="assets__empty">{t.addedNone}</p>
      ) : (
        <div className="assets__scroll" tabIndex={0} role="region" aria-label={t.added}>
          <table className="cloud-check__table">
            <thead>
              <tr>
                <th className="cloud-check__pick">
                  <input
                    type="checkbox" aria-label={t.colPick} checked={all}
                    onChange={() => setPicked(all ? new Set() : new Set(rows.map((r) => r.resourceId)))}
                  />
                </th>
                <th>{t.colId}</th><th>{t.colType}</th><th>{t.colRegion}</th><th>{t.colTags}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.resourceId}>
                  <td className="cloud-check__pick">
                    <input type="checkbox" aria-label={r.resourceId} checked={picked.has(r.resourceId)} onChange={() => toggle(r.resourceId)} />
                  </td>
                  <td className="cloud-check__id" title={r.resourceId}>{r.resourceId}</td>
                  <td>{r.type}</td>
                  <td>{r.region}</td>
                  <td className={r.tags ? undefined : 'form-help'} title={r.tags || undefined}>{r.tags || t.noTags}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}
