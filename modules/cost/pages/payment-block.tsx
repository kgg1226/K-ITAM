'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { kstToday } from '@/core/domain/day'
import type { PaymentDto } from '../dto'
import { ko } from '../locales/ko'

const won = (v: string) => Number(v).toLocaleString('ko-KR')

/**
 * 환율은 소수 여섯 자리까지 그대로 보여준다. `toLocaleString` 의 기본은 세 자리라
 * `1466.666667` 이 `1,466.667` 로 깎였다 — **보여준 환율로 보여준 금액이 나오지 않는다.**
 * 03-flows 13: 어느 환율을 썼는지 모르면 금액을 소명할 수 없다.
 */
const rate = (v: string) => Number(v).toLocaleString('ko-KR', { maximumFractionDigits: 6 })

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
  locale: _locale, contractId, currency, payments, canWrite,
}: {
  locale: string
  contractId: string
  currency: string
  payments: PaymentDto[]
  canWrite: boolean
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
            <input
              id="paidAt" type="date" required value={f.paidAt}
              onChange={(e) => setF({ ...f, paidAt: e.target.value })}
            />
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
                {canWrite && (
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
                    <td className="nowrap">{p.paidAt}</td>
                    <td className={`num${refund ? ' is-refund' : ''}`}>
                      {won(p.amountKrw)}
                      {refund && <span className="tag tag--warn">{ko.refund}</span>}
                    </td>
                    {foreign && (
                      <td>
                        {p.amountForeign
                          ? `${won(p.amountForeign)} ${p.currency ?? ''} × ${p.fxRate ? rate(p.fxRate) : '—'}`
                          : '—'}
                      </td>
                    )}
                    <td>{p.note ?? '—'}</td>
                    {canWrite && (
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
