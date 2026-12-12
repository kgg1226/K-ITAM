'use client'

// 관리 책임자 머리 · 이관 확인 상자 — 소프트웨어 · 하드웨어 자산이 같은 모양이다(screens.md "소프트웨어 상세" — "자산 상세 ·
// 공용 계정도 같다", 03-flows 21). 같은 층 모듈(account · lifecycle)은 서로를 import 하지 못하므로 core 에 하나만 둔다.
// 객체를 가진 모듈이 자기 api 주소(`base`)와 서버가 고른 칸(`view`)을 넘긴다 — 판정은 서버가 했다.
import { useState, type ReactNode } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { personHref } from '@/core/ui/links'
import { managerText as t } from '@/core/locales/ko'
import { personOptionLabel } from '@/core/domain/person-sub'
import type { PersonSubParts } from '@/core/app/person/same-name'
import { PersonSub } from './person-sub'

async function send(url: string, method: string, body?: unknown): Promise<string | null> {
  const res = await fetch(url, {
    method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (res.ok) return null
  const j = (await res.json().catch(() => null)) as { message?: string } | null
  return j?.message ?? t.failed
}

/** 서버가 정한 관리 책임자 칸. `manager` 가 없으면(undefined) 공개 범위로 숨긴 것 — 줄째 그리지 않는다. */
export type ManagerView = {
  /**
   * `id` 는 이름을 싣는 판정이 함께 싣는다 — 있으면 이름이 임직원 상세로 가는 링크(step-U U-12k). `sub` 는 같은 이름의 사람이 둘
   * 이상일 때만 서버가 싣는 "조직 · 직책"(screens "사람 이름 옆 보조 글", 리뷰 R-57) — 있으면 "(조직)" 자리에 그린다(조직을 두 번 쓰지 않는다)
   */
  manager?: { id?: string; name: string; orgName: string | null; left: boolean; sub?: PersonSubParts } | null
  /** 이관 대기 — `sub` 는 위와 같다 */
  managerPending?: { name: string; sub?: PersonSubParts } | null
  can: { assignManager: boolean; acceptManager: boolean }
}

export type ManagerCandidate = { id: string; name: string; orgName: string | null; title?: string | null }

/**
 * 머리의 "관리 책임자 {이름} ({조직}) · 변경"(screens.md). "변경" 은 최고 관리자에게만 — 사람과 사유를 받아 **이관 대기**에
 * 넣는다. 받는 사람이 확인하기 전까지 "이관 대기 — {이름}" 을 함께 보이고, 최고 관리자는 그 지정을 거둘 수 있다.
 */
export function ManagerHead({ base, view, candidates, locale, lead, card }: {
  base: string
  view: ManagerView
  candidates: ManagerCandidate[] | null
  /** 이름 링크의 언어. 없으면 글자로 둔다 */
  locale?: string
  /** 같은 줄 앞에 둘 것 — 자산 상세의 "사용자 {이름}"(03-decisions 13-98 · 리뷰 R-53). 뒤에 " · " 로 잇는다 */
  lead?: ReactNode
  /**
   * 요약 카드 안에 그린다(자산 상세 인포그래픽형, 리뷰 R-153 · 시안 `AssetDetailInfo`). 이름을 큰 숫자 자리(28px)에, 조직 · 꼬리표 · 변경을
   * 그 아래 작은 줄에 둔다. 관리 책임자가 없으면 "없음"(주황, 지정 필요 — 시안 README 공통 판단 6)과 지정 버튼 "관리 책임자 지정"
   */
  card?: boolean
}) {
  const router = useRouter()
  const [open, setOpen] = useState<'assign' | 'cancel' | null>(null)
  const [personId, setPersonId] = useState('')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  if (view.manager === undefined && !view.can.assignManager) return null

  async function run(method: 'POST' | 'DELETE') {
    setBusy(true)
    setError('')
    const err = await send(base, method, method === 'POST' ? { personId, reason } : { reason })
    setBusy(false)
    if (err) { setError(err); return }
    setOpen(null); setPersonId(''); setReason('')
    router.refresh()
  }

  const m = view.manager
  const name = m?.id && locale ? <Link href={personHref(locale, m.id)}><b>{m.name}</b></Link> : <b>{m ? m.name : t.none}</b>
  // 같은 이름이면 "(조직)" 자리에 "조직 · 직책"(screens "사람 이름 옆 보조 글", 리뷰 R-57) — 조직을 두 번 쓰지 않는다
  const org = m?.sub ? <PersonSub {...m.sub} locale={locale} /> : m?.orgName && <span className="mgr-head__org">{card ? m.orgName : ` (${m.orgName})`}</span>
  const tags = (
    <>
      {m?.left && <span className="tag tag--warn">{t.left}</span>}
      {view.managerPending && (
        <span className="tag tag--pending">
          {t.pending(view.managerPending.name)}
          {view.managerPending.sub && <PersonSub {...view.managerPending.sub} locale={locale} />}
        </span>
      )}
    </>
  )
  const buttons = view.can.assignManager && (
    <>
      {' '}
      <button type="button" className="btn-link" aria-expanded={open === 'assign'} onClick={() => setOpen(open === 'assign' ? null : 'assign')}>
        {card && !m ? t.assignFirst : t.change}
      </button>
      {view.managerPending && (
        <>
          {' · '}
          <button type="button" className="btn-link" aria-expanded={open === 'cancel'} onClick={() => setOpen(open === 'cancel' ? null : 'cancel')}>{t.cancel}</button>
        </>
      )}
    </>
  )
  return (
    <div className={card ? 'mgr-head mgr-head--card' : 'mgr-head'}>
      {card ? (
        <>
          <p className="mgr-head__big">{m ? name : <span className="is-warn">{t.none}</span>}</p>
          <p className="mgr-head__line">{org}{tags}{buttons}</p>
        </>
      ) : (
        <>
          {lead && <>{lead}<span className="mgr-head__sep" aria-hidden="true">·</span></>}
          <span className="mgr-head__label">{t.label}</span>{' '}
          {name}
          {org}
          {tags}
          {buttons}
        </>
      )}
      {open === 'assign' && candidates && (
        <div className="mgr-form">
          <label>
            <span>{t.pick}</span>
            <select value={personId} onChange={(e) => setPersonId(e.target.value)} disabled={busy}>
              <option value="">{t.pickNone}</option>
              {candidates.map((c) => (
                <option key={c.id} value={c.id}>{personOptionLabel(c) /* "이름 (조직 · 직책)" — 같은 이름을 가른다(13-99 · R-54) */}</option>
              ))}
            </select>
          </label>
          <label>
            <span>{t.reason}</span>
            <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t.reasonPlaceholder} maxLength={200} disabled={busy} />
          </label>
          <p className="form-help">{t.pickHelp}</p>
          <button type="button" className="btn btn--primary btn--sm" disabled={busy || !personId || !reason.trim()} onClick={() => run('POST')}>
            {t.assign}
          </button>
        </div>
      )}
      {open === 'cancel' && (
        <div className="mgr-form">
          <label>
            <span>{t.cancelReason}</span>
            <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} disabled={busy} />
          </label>
          <button type="button" className="btn btn--sm" disabled={busy || !reason.trim()} onClick={() => run('DELETE')}>{t.cancel}</button>
        </div>
      )}
      {error && <p className="field-error" role="alert">{error}</p>}
    </div>
  )
}

/**
 * "관리 책임 이관 요청 — 거절 · 이관 확인" 상자. 대기 칸이 자기 사람일 때만 서버가 `can.acceptManager` 를 참으로 보낸다
 * (03-decisions 8-3). `body` 는 그 객체를 맡으면 무엇을 하게 되는지 — 객체마다 다르다.
 */
export function ManagerTransferBox({ base, view, body }: { base: string; view: ManagerView; body: string }) {
  const router = useRouter()
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  if (!view.can.acceptManager) return null

  async function run(path: 'accept' | 'reject') {
    setBusy(true)
    setError('')
    const err = await send(`${base}/${path}`, 'POST', path === 'reject' ? { note: note.trim() || null } : {})
    setBusy(false)
    if (err) { setError(err); return }
    router.refresh()
  }

  return (
    <section className="mgr-transfer" aria-label={t.transferTitle}>
      <b>{t.transferTitle}</b>
      <p>{body}</p>
      <input
        value={note} onChange={(e) => setNote(e.target.value)} placeholder={t.transferRejectNote}
        aria-label={t.transferRejectNote} maxLength={200} disabled={busy}
      />
      <button type="button" className="btn btn--sm" disabled={busy} onClick={() => run('reject')}>{t.transferReject}</button>
      <button type="button" className="btn btn--primary btn--sm" disabled={busy} onClick={() => run('accept')}>{t.transferAccept}</button>
      {error && <p className="field-error" role="alert">{error}</p>}
    </section>
  )
}
