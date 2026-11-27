'use client'

import Link from 'next/link'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { BulkBar } from '@/core/ui/bulk-bar'
import { showDate } from '@/core/ui/date'
import type { AssetRowDto } from '../dto'
import { dayClass, dayText } from '../rules'
import { ko } from '../locales/ko'
import { sendAction } from './action-send'

type Person = { id: string; name: string }
type Outcome = { id: string; assetNo: string; ok: boolean; message?: string }

/**
 * 자산 목록 표 — 행 선택 · 일괄 처리 막대(03-decisions ⑩ S-5, step-U U-12c, 시안 Ex02).
 *
 * - 체크칸은 **동작을 할 수 있는 자산**(`canAct` — `asset` 수정 또는 그 자산의 관리 책임자)에만 그린다. 하나도 없으면 체크칸 열이 없다.
 * - 고르는 범위는 **지금 쪽 안**이다 — 쪽을 넘기거나 거르기를 바꾸면 화면이 새로 그려져 선택이 풀린다(05-questions U12-9 (가) 권고).
 * - 막대의 단추는 지금 **사용자 지정** 하나다. 상태 변경 · 위치 변경 · 선택 항목 내보내기는 U12-6 ~ U12-8 의 답을 기다린다.
 * - 일괄 처리는 **건마다** 동작 api 를 부르고(한 건 = 트랜잭션 하나), 한 대가 막혀도 나머지는 처리한 뒤 건별 결과를 보인다.
 *   막힌 자산은 고른 채로 남겨 이유를 보고 다시 할 수 있게 한다.
 */
export function AssetTable({ rows, locale, people }: {
  rows: AssetRowDto[]
  locale: string
  /** 사용자 지정에서 고를 사람. 사용자 칸이 숨김이라 받지 못했으면 null — 그때는 단추를 그리지 않는다 */
  people: Person[] | null
}) {
  const router = useRouter()
  const pickable = rows.filter((r) => r.canAct)
  const selectable = pickable.length > 0
  const [picked, setPicked] = useState<string[]>([])
  const [assignOpen, setAssignOpen] = useState(false)
  const [holderId, setHolderId] = useState('')
  const [progress, setProgress] = useState<{ done: number; all: number } | null>(null)
  const [outcomes, setOutcomes] = useState<Outcome[]>([])

  // 다시 그려진 뒤(router.refresh) 사라진 줄은 선택에서 뺀다
  const pickedHere = picked.filter((id) => pickable.some((r) => r.id === id))
  const allPicked = selectable && pickable.every((r) => pickedHere.includes(r.id))
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]))
  const toggleAll = () => setPicked(allPicked ? [] : pickable.map((r) => r.id))
  const clear = () => { setPicked([]); setAssignOpen(false); setHolderId('') }

  async function assign() {
    if (!holderId) return
    const targets = rows.filter((r) => pickedHere.includes(r.id))
    const out: Outcome[] = []
    setOutcomes([])
    for (const [i, r] of targets.entries()) {
      setProgress({ done: i, all: targets.length })
      const res = await sendAction(r.id, { action: 'ASSIGN', holderId })
      out.push(res.ok ? { id: r.id, assetNo: r.assetNo, ok: true } : { id: r.id, assetNo: r.assetNo, ok: false, message: res.message })
    }
    setProgress(null)
    setOutcomes(out)
    const failed = out.filter((o) => !o.ok).map((o) => o.id)
    setPicked(failed)
    if (failed.length === 0) { setAssignOpen(false); setHolderId('') }
    router.refresh()
  }

  const ok = outcomes.filter((o) => o.ok).length
  const failed = outcomes.filter((o) => !o.ok)

  return (
    <>
      {pickedHere.length > 0 && (
        <BulkBar count={pickedHere.length} onClear={clear}>
          {people && people.length > 0 && !assignOpen && (
            <button type="button" className="btn" onClick={() => setAssignOpen(true)}>{ko.bulkAssign}</button>
          )}
          {people && assignOpen && (
            <span className="bulk-bar__form">
              <label htmlFor="bulk-holder" className="sr-only">{ko.bulkAssignTo}</label>
              <select id="bulk-holder" value={holderId} onChange={(e) => setHolderId(e.target.value)} disabled={progress !== null}>
                <option value="">{ko.bulkAssignPick}</option>
                {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
              <button type="button" className="btn btn--primary" disabled={!holderId || progress !== null} onClick={assign}>
                {ko.bulkAssignRun}
              </button>
              <button type="button" className="btn" disabled={progress !== null} onClick={() => { setAssignOpen(false); setHolderId('') }}>
                {ko.cancel}
              </button>
            </span>
          )}
        </BulkBar>
      )}
      {assignOpen && pickedHere.length > 0 && <p className="form-help">{ko.bulkAssignHelp}</p>}
      <div role="status" className="bulk-result">
        {progress && <p className="form-help">{ko.bulkRunning(progress.done, progress.all)}</p>}
        {ok > 0 && <p className="field-done">{ko.bulkDone(ok)}</p>}
        {failed.length > 0 && (
          <div className="field-error">
            <p>{ko.bulkFailed(failed.length)}</p>
            <ul className="bulk-result__list">
              {failed.map((o) => <li key={o.id}>{ko.bulkFailedOne(o.assetNo, o.message ?? ko.failed)}</li>)}
            </ul>
          </div>
        )}
      </div>

      <div className="assets__scroll">
        <table className={selectable ? 'assets__table assets__table--pick' : 'assets__table'}>
          <thead>
            <tr>
              {selectable && (
                <th className="assets__pick">
                  <input type="checkbox" checked={allPicked} onChange={toggleAll} aria-label={ko.pickAllAssets} />
                </th>
              )}
              <th>{ko.colNo}</th><th>{ko.colName}</th><th>{ko.colClass}</th>
              <th>{ko.colHolder}</th><th>{ko.colOpStatus}</th><th>{ko.colTags}</th>
              <th>{ko.colWarranty}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const on = pickedHere.includes(r.id)
              return (
                <tr key={r.id} className={on ? 'is-picked' : undefined}>
                  {selectable && (
                    <td className="assets__pick">
                      {r.canAct && (
                        <input type="checkbox" checked={on} onChange={() => toggle(r.id)} aria-label={ko.pickAsset(r.assetNo)} />
                      )}
                    </td>
                  )}
                  <td className="assets__no">
                    <Link href={`/${locale}/assets/${r.id}`}>{r.assetNo}</Link>
                  </td>
                  <td>{r.name}</td>
                  <td>{r.classPath}</td>
                  {/* 숨김이면 칸이 오지 않는다 — 본인 자산만 이름이 있다 */}
                  <td>{r.holderName ?? ''}</td>
                  <td>
                    <span className={`chip chip--${r.opStatus.toLowerCase()}`}>{ko.opStatus[r.opStatus]}</span>
                  </td>
                  <td>
                    {r.incidentStatus !== 'NONE' && (
                      <span className={`chip chip--${r.incidentStatus.toLowerCase()}`}>{ko.incidentStatus[r.incidentStatus]}</span>
                    )}
                    {r.auditUnchecked && <span className="tag">{ko.auditTag}</span>}
                  </td>
                  <td className="assets__num">
                    {r.warrantyUntil ? (
                      <>
                        {showDate(r.warrantyUntil)}
                        <small className={`dday ${dayClass(r.warrantyDays)}`}>{dayText(r.warrantyDays, ko.warrantyEnded)}</small>
                      </>
                    ) : ''}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </>
  )
}
