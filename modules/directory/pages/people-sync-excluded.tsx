'use client'
// "대상 아님 n개" 창(screens 외부 연동, 03-flows 14-3 · 리뷰 R-300) — 13-241 모달 조각(네이티브 dialog · showModal).
// 이름 · 이메일(가려 적고 원문은 title) · 둔 날 · 줄 끝 [복원]. 지운 사람은 이메일 기억을 지워 다음 수집이 다시 등록하고,
// 숨긴 확인 줄은 다시 띄운다(13-357 ⑦). 닫기 버튼 하나.
import { useId, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import type { PeopleSyncExcludedDto } from '../dto'
import { ko } from '../locales/ko'
import { showDate } from '@/core/ui/date'

const t = ko.peopleSync

export function PeopleSyncExcludedButton({ rows }: { rows: PeopleSyncExcludedDto[] }) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function restore(r: PeopleSyncExcludedDto) {
    setBusy(true); setError('')
    const body = r.kind === 'DELETED' ? { email: r.email } : { personId: r.personId, reason: r.reason }
    const res = await fetch('/api/directory/people-sync/restore', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    })
    setBusy(false)
    if (!res.ok) {
      const j = await res.json().catch(() => ({})) as { message?: string }
      setError(j.message ?? ko.failed)
      return
    }
    router.refresh()
  }

  return (
    <>
      <button type="button" className="sync-unknown__open" aria-haspopup="dialog" onClick={() => ref.current?.showModal()}>
        {t.excludedButton(rows.length)}
      </button>
      <dialog ref={ref} className="log-review__dialog sync-unknown__dialog" aria-labelledby={`${id}-t`}>
        <h2 id={`${id}-t`} className="log-review__dialog-title">{t.excludedTitle}</h2>
        <div className="table-scroll" role="region" aria-labelledby={`${id}-t`} tabIndex={0}>
          <table className="sync-unknown__table">
            <thead>
              <tr>
                <th scope="col">{t.colName}</th>
                <th scope="col">{t.colEmail}</th>
                <th scope="col">{t.colExcludedDay}</th>
                <th scope="col"><span className="sr-only">{t.restore}</span></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key}>
                  <td>{r.name}</td>
                  <td title={r.email}>{r.masked}</td>
                  <td className="tnum">{showDate(r.excludedDay)}</td>
                  <td><button type="button" className="btn btn--sm" disabled={busy} onClick={() => restore(r)}>{t.restore}</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {error && <p role="alert" className="field-error">{error}</p>}
        <div className="log-review__actions">
          <button type="button" className="btn" autoFocus onClick={() => ref.current?.close()}>{t.close}</button>
        </div>
      </dialog>
    </>
  )
}
