'use client'

import { useId, useState } from 'react'
import { PersonSub } from '@/core/ui/person-sub'
import { useRouter } from 'next/navigation'
import { ManagerHead, type ManagerCandidate } from '@/core/ui/manager'
import { managerText } from '@/core/locales/ko'
import { showDate } from '@/core/ui/date'
import type { AccessRecordDto, AccountDto } from '../dto'
import { ko } from '../locales/ko'

export type PersonOpt = { id: string; name: string; orgName?: string | null; title?: string | null }

async function send(url: string, body: unknown): Promise<string | null> {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  if (res.ok) return null
  const j = (await res.json().catch(() => null)) as { message?: string } | null
  return j?.message ?? ko.failed
}

/**
 * 접근 가능자 고르기 — 기록 · 이관 확인 · 공용계정 등록이 같은 모양을 쓴다(리뷰 R-76 라). 사람을 고르는 칸이라 "조직 · 직책" 을
 * 늘 붙인다(03-decisions 13-99) — 이름표 안에 두어 화면 낭독기도 같은 이름 둘을 이름표로 가른다. 이름표는 감싸기에 더해 `for` 로도
 * 잇는다(음성 입력 도구가 `for`/`id` 를 읽는다).
 */
export function PeoplePick({ people, picked, onToggle, disabled }: {
  people: PersonOpt[]; picked: string[]; onToggle: (id: string) => void; disabled: boolean
}) {
  const base = useId()
  return (
    <div className="shared-card__people">
      {people.map((p) => (
        <label key={p.id} className="inline-check" htmlFor={`${base}-${p.id}`}>
          <input
            id={`${base}-${p.id}`} type="checkbox" checked={picked.includes(p.id)} onChange={() => onToggle(p.id)} disabled={disabled}
          />
          {p.name}
          <PersonSub orgName={p.orgName} title={p.title} />
        </label>
      ))}
    </div>
  )
}

function useToggle() {
  const [picked, setPicked] = useState<string[]>([])
  const toggle = (id: string) => setPicked((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  return { picked, toggle, clear: () => setPicked([]) }
}

/**
 * "관리 책임 이관 요청" 상자 — 대기 칸이 자기 사람일 때만(03-decisions 8-3). 공용 계정은 **접근 가능자 명단을 함께 적어야**
 * 확인한다(03-flows 11, 05-questions U5-9 (ㄱ)).
 */
function SharedTransferBox({ account, people }: { account: AccountDto; people: PersonOpt[] }) {
  const router = useRouter()
  const { picked, toggle } = useToggle()
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const base = `/api/account/accounts/${account.id}/responsible`

  async function run(path: 'accept' | 'reject') {
    if (path === 'accept' && picked.length === 0) { setError(ko.accessRequired); return }
    setBusy(true)
    setError('')
    const err = await send(`${base}/${path}`, path === 'accept' ? { access: picked } : { note: note.trim() || null })
    setBusy(false)
    if (err) { setError(err); return }
    router.refresh()
  }

  return (
    <section className="mgr-transfer" aria-label={managerText.transferTitle}>
      <b>{managerText.transferTitle}</b>
      {/* 지정한 사람을 따른다 — 최고 관리자 · 공용 계정을 만든 사람(리뷰 R-76 나) */}
      <p>{account.shared?.pending?.byCreator ? ko.sharedTransferBodyByCreator : ko.sharedTransferBody}</p>
      <fieldset className="shared-card__pick">
        <legend>{ko.accessList}</legend>
        <PeoplePick people={people} picked={picked} onToggle={toggle} disabled={busy} />
      </fieldset>
      <input
        value={note} onChange={(e) => setNote(e.target.value)} placeholder={managerText.transferRejectNote}
        aria-label={managerText.transferRejectNote} maxLength={200} disabled={busy}
      />
      <button type="button" className="btn btn--sm" disabled={busy} onClick={() => run('reject')}>{managerText.transferReject}</button>
      <button type="button" className="btn btn--primary btn--sm" disabled={busy} onClick={() => run('accept')}>{managerText.transferAccept}</button>
      {error && <p className="field-error" role="alert">{error}</p>}
    </section>
  )
}

/**
 * 공용계정 한 장. 책임자는 머리의 "관리 책임자 · 변경"(최고 관리자 지정 → 받는 사람의 이관 확인, 단계 U-5b)으로만 바뀐다.
 * 접근 가능자 명단은 시점마다 쌓이고 지난 명단을 덮어쓰지 않으므로 같은 사람이 여러 번 나온다(03-flows 11).
 */
export function SharedCard({
  account, people, records, candidates, locale,
}: {
  locale: string
  account: AccountDto
  people: PersonOpt[]
  /** `null` 이면 이 사람에게 명단이 숨김이다 — "접근 가능자" 줄을 그리지 않는다(03-decisions 13-171 ②, 리뷰 R-76 다) */
  records: AccessRecordDto[] | null
  /** 최고 관리자에게만 — 책임자로 고를 수 있는 사람(로그인 계정이 이어진 재직 · 휴직자) */
  candidates: ManagerCandidate[] | null
}) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const { picked, toggle, clear } = useToggle()
  const shared = account.shared ?? { pending: null, can: { record: false, assignManager: false, acceptManager: false } }

  /**
   * **가장 최근 한 묶음만** 고른다. 기록은 시점별로 쌓이므로 전부 합치면
   * 한 번이라도 명단에 올랐던 사람이 영영 남아, 접근을 뗀 사람이 접근자로 보인다.
   * ISMS-P 2.5.2 는 시점 스냅샷으로 소명하는 구조다 — 합집합은 소명을 뒤집는다.
   *
   * `listAccessRecords` 가 `recordedAt desc` 로 주므로 첫 행과 같은 시각만 남긴다.
   */
  const at = records?.[0]?.recordedAt ?? null
  const latest = at === null || !records ? [] : records.filter((r) => r.recordedAt === at)

  /** 명단만 기록한다 — `software` 수정 또는 이 계정의 관리 책임자(07-permissions, 단계 U-5b) */
  async function record() {
    if (picked.length === 0) { setError(ko.accessRequired); return }
    setBusy(true)
    setError('')
    const err = await send(`/api/account/accounts/${account.id}/shared`, { personIds: picked })
    setBusy(false)
    if (err) { setError(err); return }
    setOpen(false)
    clear()
    router.refresh()
  }

  return (
    <article className="shared-card">
      <div className="shared-card__head">
        <span className="shared-card__name">{account.softwareName}</span>
        <span className="shared__id">{account.loginId ?? '—'}</span>
        <span className={`tag${account.status === 'ACTIVE' ? '' : ' tag--warn'}`}>
          {ko.accountStatus[account.status]}
        </span>
      </div>

      <ManagerHead
        base={`/api/account/accounts/${account.id}/responsible`}
        view={{
          // 같은 이름일 때만 "조직 · 직책"(리뷰 R-57) — 서버가 판정해 실었다
          manager: account.sharedAccountResponsibleName
            ? {
                id: account.sharedAccountResponsibleId ?? undefined, name: account.sharedAccountResponsibleName, orgName: null, left: false,
                ...(account.responsibleSub ? { sub: account.responsibleSub } : {}),
              }
            : null,
          managerPending: shared.pending,
          can: { assignManager: shared.can.assignManager, acceptManager: shared.can.acceptManager },
        }}
        candidates={candidates}
        locale={locale}
      />
      {shared.can.acceptManager && <SharedTransferBox account={account} people={people} />}

      {/* 명단이 숨김이면(`null`) 줄을 그리지 않는다 — "아직 기록된 명단이 없습니다." 는 볼 수 있고 기록이 없을 때만(13-171 ②) */}
      {records && (
        <dl className="shared-card__facts">
          <div>
            <dt>
              {ko.accessList}
              {/* 어느 시점 명단인지 적지 않으면 무엇을 소명하는 기록인지 알 수 없다. */}
              {at && <span className="shared-card__at">{showDate(at, { time: false })}</span>}
            </dt>
            <dd>
              {latest.length === 0 ? (
                <span className="shared-card__none">{ko.noAccessYet}</span>
              ) : (
                latest.map((r) => (
                  <span key={r.id} className="tag tag--quiet">
                    {r.personName}
                    {/* 같은 이름일 때만 "조직 · 직책"(리뷰 R-57) */}
                    {r.personSub && <PersonSub {...r.personSub} locale={locale} />}
                  </span>
                ))
              )}
            </dd>
          </div>
          {records.length > latest.length && (
            <div>
              <dt>{ko.accessHistory}</dt>
              <dd>
                <details className="shared-card__history">
                  <summary>{ko.accessHistoryCount(records.length - latest.length)}</summary>
                  <ul>
                    {records.slice(latest.length).map((r) => (
                      <li key={r.id}>
                        <span className="shared-card__at">{showDate(r.recordedAt, { time: false })}</span>
                        {r.personName}
                        {r.personSub && <PersonSub {...r.personSub} locale={locale} />}
                      </li>
                    ))}
                  </ul>
                </details>
              </dd>
            </div>
          )}
        </dl>
      )}

      {shared.can.record && (
        <button type="button" className="btn" onClick={() => setOpen(!open)}>
          {open ? ko.cancel : ko.recordAccess}
        </button>
      )}

      {open && (
        <div className="shared-card__form">
          <fieldset>
            <legend>{ko.accessList}</legend>
            <p className="form-help">{ko.recordAccessHelp}</p>
            <PeoplePick people={people} picked={picked} onToggle={toggle} disabled={busy} />
          </fieldset>
          {error && <p className="field-error">{error}</p>}
          <button type="button" className="btn btn--primary" disabled={busy} onClick={record}>
            {ko.save}
          </button>
        </div>
      )}
    </article>
  )
}
