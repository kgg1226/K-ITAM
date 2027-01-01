'use client'

import { useId, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { kstToday } from '@/core/domain/day'
import type { PaymentDto } from '../dto'
import { ko } from '../locales/ko'
import { amount, rate, won } from '@/core/domain/money-view'
import { readMoneyInput } from '@/core/domain/money-input'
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
  /** 삭제 확인 창(screens/cost "결제 표", rulebook/04-ui "확인 창") — 네이티브 모달이라 닫으면 브라우저가 [삭제]로 포커스를 돌린다 */
  const dialog = useRef<HTMLDialogElement>(null)
  const [target, setTarget] = useState<PaymentDto | null>(null)
  const titleId = useId()
  const bodyId = useId()

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    // 표시 형식(쉼표 · 그 통화의 기호 · 원화의 "원" · 원 단위의 .00)을 해석해 보낸다. 해석할 수 없으면 그대로 보내 기존 문구로 거절된다
    // (rulebook/03-service "숫자 입력의 해석")
    const foreignText = readMoneyInput(f.amountForeign, { currency })
    const fxText = readMoneyInput(f.fxRate)
    const res = await fetch('/api/cost/payments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contractId,
        paidAt: f.paidAt,
        amountForeign: foreign && foreignText ? foreignText : null,
        currency: foreign && foreignText ? currency : null,
        fxRate: foreign && fxText ? fxText : null,
        fxSource: foreign && f.fxSource.trim() ? f.fxSource.trim() : null,
        amountKrw: readMoneyInput(f.amountKrw, { currency: 'KRW', whole: true }),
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

  function ask(p: PaymentDto) {
    setTarget(p)
    dialog.current?.showModal()
  }

  function onClose() {
    const d = dialog.current
    if (!d) return
    // Esc 는 값을 남기지 않고, 브라우저마다 지난 값을 지우는지가 달라 읽은 뒤 비운다(Modern Web Guidance `dialog`)
    const choice = d.returnValue
    d.returnValue = ''
    if (choice === 'delete' && target) void remove(target.id)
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
    <>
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
            <DateInput id="period" month value={f.period} onChange={(v) => setF({ ...f, period: v })} />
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
                <th className="payments__period">{ko.payPeriod}</th>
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
                    <td className="payments__period">{p.period ? showDate(p.period) : '—'}</td>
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
                    <td>
                      {/* 좁은 화면에서는 대상 월 열을 숨기고 메모 앞 태그로(screens/cost "결제 표") */}
                      {p.period && <span className="tag payments__period-tag">{showDate(p.period)}</span>}
                      {p.note ?? '—'}
                    </td>
                    {canDelete && (
                      <td>
                        <button
                          type="button" className="btn btn--danger" disabled={busy}
                          onClick={() => ask(p)}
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
    {/* 확인 창은 결제 구획 밖 — 구획 안의 제출 버튼 · 표와 섞이지 않게 */}
      <dialog ref={dialog} className="confirm-dialog" aria-labelledby={titleId} aria-describedby={bodyId} onClose={onClose}>
        {/* 1단계 제목은 화면 머리(page-head.tsx) 한 곳에만 둔다(tests/arch/day.test.ts) — 확인 창 제목은 h2 */}
        <h2 id={titleId} className="confirm-dialog__title">
          {target ? ko.paymentDeleteTitle(showDate(target.paidAt), won(target.amountKrw)) : ''}
        </h2>
        <p id={bodyId} className="confirm-dialog__body">
          {target?.period && <>{ko.paymentDeleteLinked(showDate(target.period))} </>}
          {ko.paymentDeleteFinal}
        </p>
        <form method="dialog" className="confirm-dialog__actions">
          {/* 파괴적 확인은 취소 쪽에 처음 포커스(rulebook/04-ui "확인 창", Modern Web Guidance `dialog`) */}
          <button type="submit" value="cancel" className="btn" autoFocus>{ko.cancel}</button>
          <button type="submit" value="delete" className="btn btn--danger">{ko.remove}</button>
        </form>
      </dialog>
    </>
  )
}
