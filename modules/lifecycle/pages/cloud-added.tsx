'use client'

import { useId, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import type { CloudAddedDto, CloudLinkDto } from '@/core/app/cloud/read'
import { cloudText as t } from '@/core/locales/ko'
import { assetHref } from '@/core/ui/links'
import { ko } from '../locales/ko'

type One = Extract<CloudLinkDto, { kind: 'one' }>

/**
 * "새로 생김" 표와 "일괄 등록"(13-280 ① · 03-flows 31) — 고른 자원을 자원 ID 속성이 있는 분류의 자산으로 등록한다. 분류가 하나면 고르는 칸이
 * 없고, 둘 이상이면 버튼 옆에 선택 칸 하나(판단 — PR 에 적음). 분류가 없으면 버튼을 막고 까닭을 title 과 아래 한 줄로.
 * 등록하면 결과를 읽어 주고(role="status") 표를 다시 읽는다 — 등록한 자원은 표에서 빠진다.
 *
 * 연결 후보(13-313 · 리뷰 R-265, 기준 그림 cloud-link-1222 1안) — 후보가 있는 줄은 자원 ID 아래 둘째 줄 "연결 후보 · 자산번호 이름"(새 탭) ·
 * 체크 막힘 · 행 끝 [연결]. 이름 같은 자산이 둘 이상이면 회색 둘째 줄만. [연결] 은 네이티브 `<dialog>` 확인 창(13-241 창과 같은 틀) —
 * 이름 · 리전 · 계정 세 줄 "원장 값 = 자원 값", 취소 · 다른 자원 · 연결.
 */
export function CloudAddedTable({ rows, classes, locale, onlyLink = false }: {
  rows: CloudAddedDto[]; classes: { id: string; label: string }[]; locale: string; onlyLink?: boolean
}) {
  const router = useRouter()
  const dlg = useRef<HTMLDialogElement>(null)
  const id = useId()
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [classId, setClassId] = useState(classes[0]?.id ?? '')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [error, setError] = useState('')
  const [cur, setCur] = useState<{ resourceId: string; link: One } | null>(null)
  const [dlgError, setDlgError] = useState('')
  const locked = (r: CloudAddedDto) => r.link?.kind === 'one'
  const pickable = rows.filter((r) => !locked(r))
  const all = pickable.length > 0 && pickable.every((r) => picked.has(r.resourceId))
  const toggle = (rid: string) => setPicked((p) => { const n = new Set(p); if (n.has(rid)) n.delete(rid); else n.add(rid); return n })
  const plain = rows.length - rows.filter(locked).length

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

  function openLink(resourceId: string, link: One) {
    setCur({ resourceId, link }); setDlgError('')
    dlg.current?.showModal()
  }

  /** [연결] 은 POST, "다른 자원" 은 DELETE — 같은 주소 · 같은 본문 */
  async function decide(method: 'POST' | 'DELETE') {
    if (!cur) return
    setBusy(true); setDlgError('')
    const res = await fetch('/api/lifecycle/cloud/link', {
      method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ resourceId: cur.resourceId, assetId: cur.link.assetId }),
    })
    setBusy(false)
    if (!res.ok) {
      setDlgError((await res.json().catch(() => null))?.message ?? ko.failed)
      return
    }
    dlg.current?.close()
    setMsg(method === 'POST' ? t.linkDone(cur.link.assetNo) : t.linkOtherDone)
    setPicked((p) => { const n = new Set(p); n.delete(cur.resourceId); return n })
    router.refresh()
  }

  const noClass = classes.length === 0
  const val = (v: string) => v || t.linkEmpty
  return (
    <>
      <div className="cloud-check__head">
        <h2 className="import__sub">
          {onlyLink ? t.linkCount : t.added} <span className="count">{onlyLink ? rows.length : plain}</span>
        </h2>
        {!onlyLink && pickable.length > 0 && (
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
      {noClass && pickable.length > 0 && <p className="form-help">{t.noClass}</p>}
      {error && <p role="alert" className="field-error">{error}</p>}
      {rows.length === 0 ? (
        <p className="assets__empty">{onlyLink ? t.linkNone : t.addedNone}</p>
      ) : (
        <div className="assets__scroll" tabIndex={0} role="region" aria-label={t.added}>
          <table className="cloud-check__table">
            <thead>
              <tr>
                <th className="cloud-check__pick">
                  <input
                    type="checkbox" aria-label={t.colPick} checked={all} disabled={pickable.length === 0}
                    onChange={() => setPicked(all ? new Set() : new Set(pickable.map((r) => r.resourceId)))}
                  />
                </th>
                <th>{t.colId}</th><th>{t.colType}</th><th>{t.colRegion}</th><th>{t.colTags}</th>
                <th className="cloud-check__actcol"><span className="sr-only">{t.colAct}</span></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const one = r.link?.kind === 'one' ? r.link : null
                return (
                  <tr key={r.resourceId}>
                    <td className="cloud-check__pick">
                      <input
                        type="checkbox" aria-label={r.resourceId} checked={!one && picked.has(r.resourceId)} disabled={!!one}
                        title={one ? t.linkPickLocked : undefined} onChange={() => toggle(r.resourceId)}
                      />
                    </td>
                    <td className="cloud-check__id">
                      <span className="cloud-check__rid" title={r.resourceId}>{r.resourceId}</span>
                      {one && (
                        <span className="cloud-check__link">
                          {t.linkLine} ·{' '}
                          <a href={assetHref(locale, one.assetId)} target="_blank" rel="noopener">
                            <span className="mono">{one.assetNo}</span> {one.assetName}
                          </a>
                        </span>
                      )}
                      {r.link?.kind === 'many' && <span className="cloud-check__link">{t.linkSame(r.link.count)}</span>}
                    </td>
                    <td title={r.type}>{r.type}</td>
                    <td>{r.region}</td>
                    <td className={r.tags ? undefined : 'form-help'} title={r.tags || undefined}>{r.tags || t.noTags}</td>
                    <td className="cloud-check__actcol">
                      {one && (
                        <button type="button" className="btn btn--sm" aria-haspopup="dialog" onClick={() => openLink(r.resourceId, one)}>
                          {t.linkButton}
                        </button>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      <dialog ref={dlg} className="log-review__dialog cloud-link__dialog" aria-labelledby={`${id}-dlg`}>
        {cur && (
          <>
            <h2 id={`${id}-dlg`} className="log-review__dialog-title">{t.linkTitle(cur.link.assetName)}</h2>
            <dl className="cloud-link__rows">
              {([
                [t.linkRowName, cur.link.ledger.name, cur.link.resource.name],
                [t.linkRowRegion, cur.link.ledger.region, cur.link.resource.region],
                [t.linkRowAccount, cur.link.ledger.account, cur.link.resource.account],
              ] as const).map(([label, a, b]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd className="mono">{val(a)} = {val(b)}</dd>
                </div>
              ))}
            </dl>
            {dlgError && <p role="alert" className="field-error">{dlgError}</p>}
            <div className="log-review__actions">
              <button type="button" className="btn" onClick={() => dlg.current?.close()}>{t.linkCancel}</button>
              <button type="button" className="btn" disabled={busy} onClick={() => decide('DELETE')}>{t.linkOther}</button>
              <button type="button" className="btn btn--primary" disabled={busy} autoFocus onClick={() => decide('POST')}>{t.linkSave}</button>
            </div>
          </>
        )}
      </dialog>
    </>
  )
}
