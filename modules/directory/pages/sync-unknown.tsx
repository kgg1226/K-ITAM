'use client'
// 원장에 없는 이메일 창(03-flows 34 "외부 연동 줄" · 리뷰 R-244) — 13-241 모달 조각(네이티브 dialog · showModal).
// 이메일은 가려 적고 원문은 그 칸 title 에만(이 줄을 보는 사람은 최고 관리자뿐). 닫기 버튼 하나.
import { useId, useRef } from 'react'
import { ko } from '../locales/ko'
import { showDate } from '@/core/ui/date'

type Row = { email: string; masked: string; firstSeenDay: string; count: number }

export function SyncUnknownButton({ title, rows }: { title: string; rows: Row[] }) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  return (
    <>
      <button type="button" className="sync-unknown__open" aria-haspopup="dialog" onClick={() => ref.current?.showModal()}>
        {ko.syncUnknown} <span className="sync-unknown__count num">{rows.length}</span>
      </button>
      <dialog ref={ref} className="log-review__dialog sync-unknown__dialog" aria-labelledby={`${id}-t`}>
        <h2 id={`${id}-t`} className="log-review__dialog-title">{title}</h2>
        <div className="table-scroll" role="region" aria-labelledby={`${id}-t`} tabIndex={0}>
          <table className="sync-unknown__table">
            <thead>
              <tr>
                <th scope="col">{ko.syncUnknownCols[0]}</th>
                <th scope="col">{ko.syncUnknownCols[1]}</th>
                <th scope="col" className="num">{ko.syncUnknownCols[2]}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.email}>
                  <td title={r.email}>{r.masked}</td>
                  <td className="tnum">{showDate(r.firstSeenDay)}</td>
                  <td className="num">{r.count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="log-review__actions">
          <button type="button" className="btn" autoFocus onClick={() => ref.current?.close()}>{ko.syncClose}</button>
        </div>
      </dialog>
    </>
  )
}
