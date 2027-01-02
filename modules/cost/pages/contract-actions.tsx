'use client'

import { createContext, useContext, useEffect, useRef, useState, type MouseEvent, type ReactNode, type RefObject } from 'react'
import { useRouter } from 'next/navigation'
import { kstToday } from '@/core/domain/day'
import type { ContractRowDto } from '../dto'
import { accrualMonths, terminationBar, type TerminationCell } from '../rules'
import { ko } from '../locales/ko'
import { DateInput } from '@/core/ui/date-input'
import { contractListHref } from '@/core/ui/links'

/**
 * 해지·보관·삭제. 셋이 하는 일이 다르므로 한 버튼에 묶지 않는다 — 03-flows 12.
 * 해지는 비용을 0 으로 만들고, 보관은 치우기만 하고, 삭제는 결제가 없을 때만 된다.
 *
 * **단추는 머리, 확인 칸은 머리 아래**(2026-12-04, 03-decisions 13-174 ③ · screens "계약 상세의 머리", 리뷰 R-85) — 확인 칸을
 * 단추 줄 안에서 열면 머리가 갈라져 제목 폭 · 단추 자리가 바뀐다. 그래서 단추(`ContractActions`)와 확인 칸(`ContractConfirm`)을
 * 따로 그리고, 둘이 `ContractActionsScope` 의 상태 하나를 나눈다. 셋 다 확인 칸을 연다 — 보관 해제만 확인 없이 한 번에.
 * 칸이 열리면 초점은 칸의 첫 단추로 — 삭제 칸만 "취소" 로(13-175). 닫히면 연 단추로 돌아간다(연 단추가 사라졌으면 — 해지 뒤 — 결과 문장으로).
 */
type Asking = '' | 'terminate' | 'archive' | 'delete'

type Shared = {
  contract: ContractRowDto
  paidPeriods: string[]
  canDelete: boolean
  busy: boolean
  asking: Asking
  on: string
  setOn: (v: string) => void
  done: string
  error: string
  open: (kind: Exclude<Asking, ''>, e: MouseEvent<HTMLButtonElement>) => void
  close: (to?: 'opener' | 'note') => void
  terminate: () => void
  archive: (next: boolean) => void
  remove: () => void
  /** 칸이 열리면 초점을 받을 단추 — 칸의 첫 단추, 삭제 칸은 "취소"(13-175) */
  first: RefObject<HTMLButtonElement | null>
  /** 연 단추가 사라졌을 때 초점을 받을 결과 문장 */
  note: RefObject<HTMLParagraphElement | null>
}

const Scope = createContext<Shared | null>(null)

function useScope(): Shared {
  const s = useContext(Scope)
  if (!s) throw new Error('ContractActionsScope 밖에서 썼습니다.')
  return s
}

export function ContractActionsScope({
  locale, contract, canDelete, paidPeriods, children,
}: {
  locale: string
  contract: ContractRowDto
  /** 결제가 붙은 달(YYYY-MM) — 해지 창 열두 달 막대(리뷰 R-305) */
  paidPeriods: string[]
  /** 지우기는 `cost` 삭제 권한이 있을 때만 보인다(07-permissions — 해지 · 보관은 수정). */
  canDelete: boolean
  children: ReactNode
}) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState('')
  const [asking, setAsking] = useState<Asking>('')
  const [on, setOn] = useState(kstToday())
  const opener = useRef<HTMLButtonElement | null>(null)
  /** 칸이 닫힌 뒤 초점을 둘 곳 — 연 단추, 또는 그 단추가 사라지는 해지 뒤의 결과 문장 */
  const giveBack = useRef<'' | 'opener' | 'note'>('')
  const first = useRef<HTMLButtonElement | null>(null)
  const note = useRef<HTMLParagraphElement | null>(null)

  // 칸이 열리면 첫 단추로(삭제 칸은 "취소")
  useEffect(() => {
    if (asking !== '') first.current?.focus()
  }, [asking])

  // 칸이 닫히고 단추가 풀린 뒤 — 단추가 잠겨 있으면 초점을 받지 못하므로 busy 가 풀릴 때까지 기다린다.
  // 해지 뒤에는 "해지 처리" 단추가 다시 그려질 때 사라지므로 결과 문장으로 간다(다시 그리기를 기다리지 않고 미리 정한다)
  useEffect(() => {
    if (asking !== '' || busy || !giveBack.current) return
    const to = giveBack.current
    giveBack.current = ''
    if (to === 'note') note.current?.focus()
    else opener.current?.focus()
  }, [asking, busy])

  function open(kind: Exclude<Asking, ''>, e: MouseEvent<HTMLButtonElement>) {
    opener.current = e.currentTarget
    setError('')
    setAsking(kind)
  }

  function close(to: 'opener' | 'note' = 'opener') {
    giveBack.current = to
    setAsking('')
  }

  async function send(path: string, init: RequestInit) {
    setBusy(true)
    setError('')
    const res = await fetch(path, {
      ...init,
      headers: { 'Content-Type': 'application/json' },
    })
    if (!res.ok) {
      setBusy(false)
      const j = await res.json().catch(() => ({ message: ko.failed }))
      setError(j.message ?? ko.failed)
      return null
    }
    return res
  }

  async function terminate() {
    const res = await send(`/api/cost/contracts/${contract.id}/state`, {
      method: 'POST',
      body: JSON.stringify({ version: contract.version, action: 'TERMINATE', on }),
    })
    if (!res) return
    const r = await res.json()
    close('note')
    // 몇 달이 0 이 되고 몇 달이 남았는지 함께 알린다 — 결제가 붙은 달은 남는다.
    setDone(
      r.keptPaid > 0
        ? ko.terminatedWithKept(r.zeroed, r.keptPaid)
        : ko.terminatedPlain(r.zeroed),
    )
    // 새 version 이 닿은 뒤에 버튼을 푼다. 먼저 풀면 이어 누른 보관이 낡은 값으로 나간다.
    await router.refresh()
    setBusy(false)
  }

  async function archive(next: boolean) {
    const res = await send(`/api/cost/contracts/${contract.id}/state`, {
      method: 'POST',
      body: JSON.stringify({ version: contract.version, action: 'ARCHIVE', archived: next }),
    })
    if (!res) return
    setDone('')
    if (next) close()
    await router.refresh()
    setBusy(false)
  }

  async function remove() {
    const res = await send(`/api/cost/contracts/${contract.id}`, { method: 'DELETE' })
    if (res) { router.replace(contractListHref(locale)); router.refresh() }
    setBusy(false)
  }

  const value: Shared = {
    contract, paidPeriods, canDelete, busy, asking, on, setOn, done, error,
    open, close, terminate, archive, remove, first, note,
  }
  return <Scope.Provider value={value}>{children}</Scope.Provider>
}

/** 머리의 단추 — 해지 처리 · 보관(또는 보관 해제) · 삭제. 머리 단추 줄(`.contract__tools`)에 그대로 놓인다. */
export function ContractActions() {
  const { contract, canDelete, busy, open, archive } = useScope()
  return (
    <>
      {!contract.terminatedAt && (
        <button type="button" className="btn" disabled={busy} onClick={(e) => open('terminate', e)}>
          {ko.terminate}
        </button>
      )}
      {/* 보관은 확인 칸을 열고, 보관 해제는 한 번에(13-174 ③) */}
      {contract.archivedAt ? (
        <button type="button" className="btn" disabled={busy} onClick={() => archive(false)}>
          {ko.unarchive}
        </button>
      ) : (
        <button type="button" className="btn" disabled={busy} onClick={(e) => open('archive', e)}>
          {ko.archive}
        </button>
      )}
      {canDelete && contract.paymentCount === 0 && (
        <button type="button" className="btn btn--danger" disabled={busy} onClick={(e) => open('delete', e)}>
          {ko.remove}
        </button>
      )}
    </>
  )
}

/**
 * 머리 바로 아래, 본문 폭의 확인 칸과 결과 문장. 칸이 열려도 머리의 단추 자리 · 제목 폭은 그대로다.
 * 확인 단추는 칸의 문장을 `aria-describedby` 로 가리킨다 — 초점이 옮겨 갈 때 단추 이름만 읽히지 않게.
 */
export function ContractConfirm() {
  const { contract, paidPeriods, busy, asking, on, setOn, done, error, close, terminate, archive, remove, first, note } = useScope()
  if (asking === '' && !done && !error) return null
  return (
    <div className="contract__ask">
      {asking === 'terminate' && (
        <div className="contract__confirm">
          <label htmlFor="termOn">{ko.terminateOn}</label>
          <DateInput id="termOn" value={on} onChange={setOn} />
          <TerminationBar cells={terminationBar(accrualMonths(contract.startDate, contract.months), paidPeriods, on)} on={on} />
          <div className="contract__actions-row">
            <button ref={first} type="button" className="btn btn--primary" disabled={busy} onClick={terminate} aria-describedby="termHelp">
              {ko.terminate}
            </button>
            <button type="button" className="btn" onClick={() => close()}>
              {ko.cancel}
            </button>
          </div>
        </div>
      )}

      {asking === 'archive' && (
        <div className="contract__confirm">
          {/* 한 줄 "✕ 갱신 목록 · ✕ 만료 알림 · ✓ 비용"(리뷰 R-305) — 읽히는 문장 · title 은 원래 문장 */}
          <p id="archiveHelp" className="contract__archive-line" title={ko.archiveHelp}>
            <span className="sr-only">{ko.archiveHelp}</span>
            <span aria-hidden="true">
              <span className="contract__off">✕</span> {ko.archiveOffRenew} · <span className="contract__off">✕</span> {ko.archiveOffExpiry} · <span className="contract__keep">✓</span> {ko.archiveKeepCost}
            </span>
          </p>
          <div className="contract__actions-row">
            <button ref={first} type="button" className="btn btn--primary" disabled={busy} onClick={() => archive(true)} aria-describedby="archiveHelp">
              {ko.archive}
            </button>
            <button type="button" className="btn" onClick={() => close()}>
              {ko.cancel}
            </button>
          </div>
        </div>
      )}

      {asking === 'delete' && (
        <div className="contract__confirm">
          <p id="deleteHelp">{ko.deleteHelp}</p>
          <div className="contract__actions-row">
            <button type="button" className="btn btn--danger" disabled={busy} onClick={remove} aria-describedby="deleteHelp">
              {ko.remove}
            </button>
            {/* 삭제는 되돌릴 수 없어 초점은 "취소" 에서 시작한다(13-175) — 머리 "삭제" 를 누른 손놀림이 칸의 "삭제" 로 이어지지 않게 */}
            <button ref={first} type="button" className="btn" onClick={() => close()} aria-describedby="deleteHelp">
              {ko.cancel}
            </button>
          </div>
        </div>
      )}

      {done && <p ref={note} className="field-done" role="status" tabIndex={-1}>{done}</p>}
      {error && <p className="field-error" role="alert">{error}</p>}
    </div>
  )
}

/**
 * 해지 창 열두 달 막대(리뷰 R-305, screens 계약 13-374 ③) — 결제가 붙은 달 ✓ · 해지 달까지 유지(달 숫자) · 다음 달부터 0.
 * 칸 값은 `terminationBar`(다시 만들기와 같은 규칙)에서 온다. 읽히는 문장 · title 은 예전 안내 문장이고, 확인 버튼이 이 막대를 가리킨다.
 */
function TerminationBar({ cells, on }: { cells: TerminationCell[]; on: string }) {
  if (cells.length === 0) return <p id="termHelp">{ko.terminateHelp}</p>
  const month = (p: string) => Number(p.slice(5, 7))
  const cut = /^\d{4}-\d{2}-\d{2}$/.test(on) ? cells.findIndex((c) => c.period === on.slice(0, 7)) : -1
  return (
    <div id="termHelp" className="term-bar" role="img" aria-label={ko.terminateHelp} title={ko.terminateHelp}>
      <ol className="term-bar__cells">
        {cells.map((c) => (
          <li key={c.period} className={`term-bar__cell term-bar__cell--${c.state}`}
            title={`${c.period.replace('-', '/')} · ${c.state === 'paid' ? ko.termBarPaid : c.state === 'keep' ? ko.termBarKeep : ko.termBarZero}`}>
            {c.state === 'paid' ? '✓' : c.state === 'keep' ? month(c.period) : ko.termBarZero}
          </li>
        ))}
      </ol>
      <div className="term-bar__axis tnum">
        <span>{ko.termBarMonth(month(cells[0]!.period))}</span>
        {cut !== -1 && (
          <span className="term-bar__cut" style={{ left: `${((cut + 0.5) / cells.length) * 100}%` }}>{ko.termBarCut(month(cells[cut]!.period))}</span>
        )}
        <span>{ko.termBarMonth(month(cells.at(-1)!.period))}</span>
      </div>
    </div>
  )
}
