'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { kstToday } from '@/core/domain/day'
import type { PaymentDto } from '../dto'
import { ko } from '../locales/ko'
import { amount, rate, won } from '@/core/domain/money-view'
import { DateInput } from '@/core/ui/date-input'
import { showDate } from '@/core/ui/date'

const EMPTY = {
  paidAt: '',
  amountKrw: '',
  amountForeign: '',
  fxRate: '',
  fxSource: '',
  note: '',
  period: '',
}

/**
 * 결제 목록과 등록 폼. 환불은 음수로 적는다 — 전표와 줄이 1:1 로 맞는다.
 * 달을 적으면 그 월 환산 행에 결제가 매이고, 그 행은 다시 만들 때 남는다.
 */
export function PaymentBlock({
  locale: _locale, contractId, currency, payments, canWrite, canDelete,
}: {
  locale: string
  contractId: string
  currency: string
  payments: PaymentDto[]
  canWrite: boolean
  /** 결제 지우기 — `cost` 삭제(07-permissions). 등록은 수정이다. */
  canDelete: boolean
}) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [f, setF] = useState({ ...EMPTY, paidAt: kstToday() })
  const foreign = currency !== 'KRW'

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    const res = await fetch('/api/cost/payments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contractId,
        paidAt: f.paidAt,
        amountForeign: foreign && f.amountForeign.trim() ? f.amountForeign.trim() : null,
        currency: foreign && f.amountForeign.trim() ? currency : null,
        fxRate: foreign && f.fxRate.trim() ? f.fxRate.trim() : null,
        fxSource: foreign && f.fxSource.trim() ? f.fxSource.trim() : null,
        amountKrw: f.amountKrw.trim(),
        note: f.note.trim() || null,
        period: f.period.trim() || null,
      }),
    })
    setBusy(false)
    if (!res.ok) {
      const j = await res.json().catch(() => ({ message: ko.failed }))
      setError(j.message ?? ko.failed)
      return
    }
    setF({ ...EMPTY, paidAt: kstToday() })
    setOpen(false)
    router.refresh()
  }

  async function remove(id: string) {
    setBusy(true)
    setError('')
    const res = await fetch(`/api/cost/payments/${id}`, { method: 'DELETE' })
    setBusy(false)
    if (!res.ok) {
      const j = await res.json().catch(() => ({ message: ko.failed }))
      setError(j.message ?? ko.failed)
      return
    }
    router.refresh()
  }

  return (
    <section className="contract__block">
      <h2>
        {ko.paymentTitle}
        <span className="count">{payments.length}</span>
        {canWrite && (
          <button type="button" className="btn" onClick={() => setOpen(!open)}>
            {open ? ko.cancel : ko.add}
          </button>
        )}
      </h2>

      {open && (
        <form className="payment-form" onSubmit={submit}>
          <div>
            <label htmlFor="paidAt">{ko.colPaidAt}</label>
            <DateInput id="paidAt" required value={f.paidAt} onChange={(v) => setF({ ...f, paidAt: v })} />
          </div>
          {foreign && (
            <>
              <div>
                <label htmlFor="amountForeign">{currency}</label>
                <input
                  id="amountForeign" inputMode="decimal" value={f.amountForeign}
                  onChange={(e) => setF({ ...f, amountForeign: e.target.value })}
                />
              </div>
              <div>
                <label htmlFor="payFx">{ko.colFx}</label>
                <input
                  id="payFx" inputMode="decimal" value={f.fxRate}
                  onChange={(e) => setF({ ...f, fxRate: e.target.value })}
                />
              </div>
              <div>
                <label htmlFor="payFxSrc">{ko.fxOn}</label>
                <input
                  id="payFxSrc" value={f.fxSource}
                  onChange={(e) => setF({ ...f, fxSource: e.target.value })}
                />
              </div>
            </>
          )}
          <div>
            <label htmlFor="amountKrw">{ko.colAmountKrw}</label>
            <input
              id="amountKrw" required inputMode="numeric" placeholder="0" value={f.amountKrw}
              onChange={(e) => setF({ ...f, amountKrw: e.target.value })}
            />
          </div>
          <div>
            <label htmlFor="period">{ko.payPeriod}</label>
            <input
              id="period" placeholder="2026-03" value={f.period}
              onChange={(e) => setF({ ...f, period: e.target.value })}
            />
          </div>
          <div className="payment-form__wide">
            <label htmlFor="payNote">{ko.payNote}</label>
            <input
              id="payNote" value={f.note}
              onChange={(e) => setF({ ...f, note: e.target.value })}
            />
          </div>
          <p className="payment-form__help">{ko.refundNote}</p>
          <button type="submit" className="btn btn--primary" disabled={busy}>
            {ko.save}
          </button>
        </form>
      )}

      {error && <p className="field-error">{error}</p>}

      {payments.length === 0 ? (
        <p className="empty">{ko.paymentEmpty}</p>
      ) : (
        <div className="table-scroll">
          <table className="payments">
            <thead>
              <tr>
                <th>{ko.colPaidAt}</th>
                <th className="num">{ko.colAmountKrw}</th>
                {foreign && <th>{ko.colFx}</th>}
                <th>{ko.payNote}</th>
                {canDelete && (
                  <th>
                    <span className="sr-only">{ko.remove}</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {payments.map((p) => {
                const refund = BigInt(p.amountKrw) < 0n
                return (
                  <tr key={p.id}>
                    <td className="nowrap">{showDate(p.paidAt)}</td>
                    <td className={`num${refund ? ' is-refund' : ''}`}>
                      {won(p.amountKrw)}
                      {refund && <span className="tag tag--warn">{ko.refund}</span>}
                    </td>
                    {foreign && (
                      <td>
                        {p.amountForeign
                          ? `${amount(p.amountForeign, p.currency)} × ${p.fxRate ? rate(p.fxRate) : '—'}`
                          : '—'}
                      </td>
                    )}
                    <td>{p.note ?? '—'}</td>
                    {canDelete && (
                      <td>
                        <button
                          type="button" className="btn btn--danger" disabled={busy}
                          onClick={() => remove(p.id)}
                        >
                          {ko.remove}
                        </button>
                      </td>
                    )}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
