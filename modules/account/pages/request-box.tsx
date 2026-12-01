'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { useParams, useRouter } from 'next/navigation'
import { seatOverAfter } from '@/core/domain/seat'
import { personHref, planEditHref } from '@/core/ui/links'
import { showDate } from '@/core/ui/date'
import { PersonSub } from '@/core/ui/person-sub'
import type { PendingRequestDto, ReclaimRowDto, RequestBoxDto } from '../dto'
import { ko } from '../locales/ko'
import { SeatOverBox, seatOverCost, useSeatAsk, type PlanPriceOpt } from './seat-over-box'

async function send(url: string, method: string, body: unknown): Promise<string | null> {
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  if (res.ok) return null
  const j = (await res.json().catch(() => null)) as { message?: string } | null
  return j?.message ?? ko.failed
}

/** 고를 플랜 — 좌석 수(`used` · `seatTotal`)는 이 사람에게 보일 때만 온다(`software.seats`). 단가는 `software.planPrice` 가 보일 때만(13-88) */
type Plan = { id: string; name: string; used?: number; seatTotal?: number | null; isDefault?: boolean } & PlanPriceOpt

/** 요청 한 줄의 처리 — 할당이면 플랜 · 로그인 아이디 · 좌석 소비를, 자기 요청이면 사유를 받는다(05-questions U5-5, 03-decisions 8-4). */
/**
 * 사람 이름 — id 가 오면(이름이 보일 때만) 임직원 상세로(step-U 연결 이동 표 "할당 요청"). 같은 이름이면 서버가 실은 "조직 · 직책" 을
 * 이름 옆에(리뷰 R-57) — 이름이 가려진 줄에는 오지 않는다
 */
function Who({ id, name, sub }: { id?: string; name: string; sub?: PendingRequestDto['personSub'] }): ReactNode {
  const locale = (useParams().locale as string) ?? 'ko'
  return (
    <>
      {id ? <Link href={personHref(locale, id)}>{name}</Link> : name}
      {sub && <PersonSub {...sub} locale={locale} />}
    </>
  )
}

function PendingRow({ r, plans, softwareId, canEditPlan }: { r: PendingRequestDto; plans: Plan[]; softwareId: string; canEditPlan: boolean }) {
  const router = useRouter()
  const locale = (useParams().locale as string) ?? 'ko'
  const [open, setOpen] = useState<'APPROVE' | 'REJECT' | null>(null)
  // 기본 플랜 하나뿐이면 플랜 고르기를 그리지 않고 기본 플랜으로 넣는다(03-decisions 13-127)
  const soloDefault = plans.length === 1 && plans[0]!.isDefault ? plans[0]! : null
  const [planId, setPlanId] = useState(r.planId ?? soloDefault?.id ?? '')
  const [loginId, setLoginId] = useState('')
  const [seat, setSeat] = useState(true)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const needNote = r.self

  // 요청을 받아들여 할당하면 상한을 넘게 되는가 — 넘으면 보내기 전에 묻는다(03-decisions 13-65 · 13-90). 한 사람 · 한 플랜이다.
  // 좌석 수가 숨김이면 미리 알 수 없다(13-91)
  const plan = plans.find((p) => p.id === planId)
  const over = open === 'APPROVE' && r.kind === 'ASSIGN' && plan && plan.used !== undefined && plan.seatTotal !== undefined
    ? seatOverAfter(plan.used, plan.seatTotal, seat ? 1 : 0)
    : null
  // 경고 상자는 "처리" 를 누른 그 고름에만 묶는다 — 플랜 · 좌석 칸을 바꾸면 닫힌다
  const [asked, setAsked] = useSeatAsk(`${open}|${planId}|${seat}`)
  const asking = over !== null && asked
  // 취소로 상자를 닫으면 초점을 "처리" 단추로 돌려준다
  const doBtn = useRef<HTMLButtonElement>(null)
  const backToDo = useRef(false)
  useEffect(() => {
    if (!asking && backToDo.current) {
      backToDo.current = false
      doBtn.current?.focus()
    }
  }, [asking])

  async function run(action: 'APPROVE' | 'REJECT') {
    setBusy(true)
    setError('')
    setAsked(false)
    const body = action === 'APPROVE' && r.kind === 'ASSIGN'
      ? { action, planId: planId || null, ...(loginId.trim() ? { loginId: loginId.trim() } : {}), consumesSeat: seat, note: note.trim() || null }
      : { action, note: note.trim() || null }
    const err = await send(`/api/account/requests/${r.id}/handle`, 'POST', body)
    setBusy(false)
    if (err) { setError(err); return }
    router.refresh()
  }

  return (
    <li className="req-row" data-request={r.id}>
      <span className="tag">{ko.requestKind[r.kind]}</span>
      {r.self && <span className="tag tag--quiet">{ko.selfRequest}</span>}
      {/* 직무 기본 라이선스로 시스템이 만든 요청(03-decisions 7-9) — 직무 이름 · 직무 지정일은 person.job 이 보일 때만(U8-3) */}
      {r.source === 'JOB_DEFAULT' && <span className="tag tag--pending">{ko.jobDefaultTag}</span>}
      <span className="req-row__who">
        <Who id={r.personId} name={r.personName} sub={r.personSub} />
        {r.job && <small className="req-row__job"> ({ko.jobDefaultWho(r.job.name, r.job.assignedOn && showDate(r.job.assignedOn))})</small>}
        {r.kind === 'ASSIGN' ? (r.planName ? ` · ${r.planName}` : '') : r.account ? ` · ${r.account.planName ?? ''} ${r.account.loginId ?? ''}` : ''}
        {r.reason && <small> — {r.reason}</small>}
      </span>
      <span className="req-row__actions">
        <button type="button" className="btn btn--sm" disabled={busy} onClick={() => setOpen(open === 'REJECT' ? null : 'REJECT')}>{ko.handleReject}</button>
        <button type="button" className="btn btn--sm" disabled={busy} onClick={() => setOpen(open === 'APPROVE' ? null : 'APPROVE')}>
          {r.kind === 'ASSIGN' ? ko.handleAssign : ko.handleRelease}
        </button>
      </span>
      {open && (
        <div className="req-row__form">
          {open === 'APPROVE' && r.kind === 'ASSIGN' && (
            <>
              {!soloDefault && (
                <label><span>{ko.requestPlan}</span>
                  <select value={planId} onChange={(e) => setPlanId(e.target.value)} disabled={busy}>
                    <option value="">{ko.noPlanOption}</option>
                    {plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                </label>
              )}
              <label><span>{ko.handleLogin}</span>
                <input value={loginId} onChange={(e) => setLoginId(e.target.value)} placeholder={ko.handleLoginHint} maxLength={120} disabled={busy} />
              </label>
              <label className="req-row__check">
                <input type="checkbox" checked={seat} onChange={(e) => setSeat(e.target.checked)} disabled={busy} /> {ko.handleSeat}
              </label>
            </>
          )}
          <label><span>{needNote ? ko.handleNoteSelf : ko.handleNote}</span>
            <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} disabled={busy} />
          </label>
          {!asking && (
            <button
              type="button" className="btn btn--primary btn--sm" ref={doBtn}
              disabled={busy || (needNote && !note.trim())}
              onClick={() => (open === 'APPROVE' && over ? setAsked(true) : void run(open))}
            >
              {open === 'REJECT' ? ko.handleReject : ko.handleDo}
            </button>
          )}
          {asking && over && plan && (
            <SeatOverBox
              lines={[{
                key: plan.id, name: plan.name, ...over, fixHref: canEditPlan ? planEditHref(locale, softwareId, plan.id) : undefined,
                cost: plan.used !== undefined && plan.seatTotal !== undefined
                  ? seatOverCost({ ...plan, used: plan.used, seatTotal: plan.seatTotal }, seat ? 1 : 0)
                  : undefined,
              }]}
              busy={busy}
              onCancel={() => { backToDo.current = true; setAsked(false) }}
              onGo={() => void run('APPROVE')}
            />
          )}
        </div>
      )}
      {error && <p className="field-error" role="alert">{error}</p>}
    </li>
  )
}

/** 퇴사자의 활성 계정 — 요청 줄을 만들지 않고 상자에 함께 보인다. 해제는 계정 해제와 같다(03-flows 10 · 21). */
function ReclaimRow({ r }: { r: ReclaimRowDto }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function release() {
    setBusy(true)
    setError('')
    const err = await send(`/api/account/accounts/${r.accountId}`, 'DELETE', { version: r.version })
    setBusy(false)
    if (err) { setError(err); return }
    router.refresh()
  }
  return (
    <li className="req-row">
      <span className="tag">{ko.handleRelease}</span>
      <span className="tag tag--quiet">{ko.reclaimTag}</span>
      <span className="req-row__who"><Who id={r.personId} name={r.personName} sub={r.personSub} />{r.planName ? ` · ${r.planName}` : ''} {r.loginId ?? ''}</span>
      <span className="req-row__actions">
        <button type="button" className="btn btn--sm" disabled={busy} onClick={release}>{ko.handleRelease}</button>
      </span>
      {error && <p className="field-error" role="alert">{error}</p>}
    </li>
  )
}

/** 사용 요청 · 반납 요청 — 관리 권한이 없는 사람에게 "계정 할당" 대신 보인다(screens.md "소프트웨어 상세"). 자기 것만. */
function RequestForm({ softwareId, box, plans }: { softwareId: string; box: RequestBoxDto; plans: Plan[] }) {
  const router = useRouter()
  const [kind, setKind] = useState<'ASSIGN' | 'RELEASE' | null>(null)
  const [planId, setPlanId] = useState('')
  const [accountId, setAccountId] = useState(box.myAccounts[0]?.id ?? '')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const [error, setError] = useState('')

  async function submit() {
    if (!kind) return
    setBusy(true)
    setError('')
    const err = await send('/api/account/requests', 'POST', {
      softwareId, kind, reason: reason.trim() || null,
      ...(kind === 'ASSIGN' ? { planId: planId || null } : { accountId }),
    })
    setBusy(false)
    if (err) { setError(err); return }
    setKind(null); setReason(''); setDone(true)
    router.refresh()
  }

  return (
    <div className="req-form">
      <button type="button" className="btn btn--sm" onClick={() => { setKind('ASSIGN'); setDone(false) }}>{ko.requestUse}</button>{' '}
      {box.myAccounts.length > 0 && (
        <button type="button" className="btn btn--sm" onClick={() => { setKind('RELEASE'); setDone(false) }}>{ko.requestReturn}</button>
      )}
      {kind && (
        <div className="req-row__form">
          {kind === 'ASSIGN' ? (
            // 기본 플랜 하나뿐이면 고를 플랜이 없다(13-127) — "아무 플랜" 으로 보내고 처리하는 사람이 기본 플랜으로 넣는다
            plans.length === 1 && plans[0]!.isDefault ? null : (
              <label><span>{ko.requestPlan}</span>
                <select value={planId} onChange={(e) => setPlanId(e.target.value)} disabled={busy}>
                  <option value="">{ko.requestPlanAny}</option>
                  {plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </label>
            )
          ) : (
            <label><span>{ko.requestAccount}</span>
              <select value={accountId} onChange={(e) => setAccountId(e.target.value)} disabled={busy}>
                {box.myAccounts.map((a) => <option key={a.id} value={a.id}>{[a.planName, a.loginId].filter(Boolean).join(' · ') || a.id.slice(0, 8)}</option>)}
              </select>
            </label>
          )}
          <label><span>{ko.requestReason}</span>
            <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder={ko.requestReasonPlaceholder} maxLength={200} disabled={busy} />
          </label>
          <button type="button" className="btn btn--primary btn--sm" disabled={busy} onClick={submit}>{ko.requestSend}</button>
        </div>
      )}
      {done && <p className="field-done" role="status">{ko.requestSent}</p>}
      {error && <p className="field-error" role="alert">{error}</p>}
    </div>
  )
}

/** 자기 대기 요청 취소(05-questions U5-6 · U5-8) — 대기 중일 때만 보인다 */
function CancelRequest({ id }: { id: string }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function cancel() {
    setBusy(true)
    setError('')
    const err = await send(`/api/account/requests/${id}`, 'DELETE', {})
    setBusy(false)
    if (err) { setError(err); return }
    router.refresh()
  }
  return (
    <>
      {' '}
      <button type="button" className="btn-link" disabled={busy} onClick={cancel}>{ko.requestCancel}</button>
      {error && <span className="field-error" role="alert"> {error}</span>}
    </>
  )
}

/**
 * 소프트웨어 상세의 요청 묶음(03-flows 21, screens.md "소프트웨어 상세"). 처리하는 사람(관리 책임자 · `software` 수정)에게는
 * 본문 맨 위의 **"처리 대기 중인 할당·해제 요청 n건"** 상자 — 요청과 퇴사자의 활성 계정을 함께, 줄마다 할당 · 해제 · 거절.
 * 그 밖의 사람에게는 상자 대신 "사용 요청" · "반납 요청" 과 자기 요청의 상태만 보인다.
 */
export function RequestBox({ softwareId, box, plans, canEditPlan = false }: {
  softwareId: string
  box: RequestBoxDto
  plans: Plan[]
  /** 좌석 초과 경고 상자의 "좌석 상한 고치기" 를 보일지 — `software` 수정 권한(03-decisions 13-89) */
  canEditPlan?: boolean
}) {
  const n = box.pending.length + box.reclaims.length
  return (
    <>
      {/* 처리 대기 상자는 요청 · 회수 대기가 있을 때만(13-119, 리뷰 R-47 — 예전 "요청 0건" 상자를 늘 그림) */}
      {box.canManage && n > 0 && (
        <section className="req-box" aria-label={ko.requestBoxTitle(n)}>
          <div className="req-box__head">
            <h2>{ko.requestBoxTitle(n)}</h2>
            <p>{ko.requestBoxHelp(box.managerName, box.managerSubText)}</p>
          </div>
          <ul>
            {box.pending.map((r) => <PendingRow key={r.id} r={r} plans={plans} softwareId={softwareId} canEditPlan={canEditPlan} />)}
            {box.reclaims.map((r) => <ReclaimRow key={r.accountId} r={r} />)}
          </ul>
        </section>
      )}
      {!box.canManage && <RequestForm softwareId={softwareId} box={box} plans={plans} />}
      {box.mine.length > 0 && (
        <section className="req-mine">
          <h3>{ko.myRequests}</h3>
          <ul>
            {box.mine.map((r) => (
              <li key={r.id}>
                <span className="tag">{ko.requestKind[r.kind]}</span>
                <span className={r.status === 'PENDING' ? 'tag tag--pending' : 'tag tag--quiet'}>{ko.requestStatus[r.status]}</span>
                {r.planName && <span> {r.planName}</span>}
                <small> {showDate(r.requestedAt, { time: false })}{r.handleNote ? ` — ${r.handleNote}` : ''}</small>
                {r.status === 'PENDING' && <CancelRequest id={r.id} />}
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  )
}
