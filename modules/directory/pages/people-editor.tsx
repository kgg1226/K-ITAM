'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import type { PersonDto } from '../dto'
import { ko } from '../locales/ko'
import { REVERT_REASON_MAX } from '../rules'
import { DateInput } from '@/core/ui/date-input'
import { showDate } from '@/core/ui/date'
import { assetListHref, orgHref, personHref } from '@/core/ui/links'

/**
 * 임직원 목록 표 — **목록은 보는 곳이다**(03-decisions 13-156). 조직 칸은 조직 화면 링크, 직무 칸은 글자다.
 * 이름 · 조직 · 직무는 임직원 상세의 "정보 수정" 한 곳에서 고친다(직무를 바꾸면 함께 바뀔 자산 수를 먼저 보인다).
 * 줄의 휴직 · 퇴사 처리 · 퇴사 되돌리기 · 파기 단추는 그대로다.
 */
export function PeopleEditor({
  locale, people, canManage, canMarkLeft, showEmail, showJob, showAssets,
}: {
  locale: string
  people: PersonDto[]
  canManage: boolean
  canMarkLeft: boolean
  /** 정보 공개 범위 — 숨긴 열은 머리째 그리지 않는다(단계 U-4) */
  showEmail: boolean
  showJob: boolean
  /** 보유 자산 수 — `asset.holder` 가 숨김이면 열이 없다. 본인 줄의 수만 오는 사람에게도 열을 그리지 않는다 */
  showAssets: boolean
}) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [leaving, setLeaving] = useState<string | null>(null)
  // 파기는 되돌릴 수 없다 — 한 번 더 확인받는다(03-flows 18).
  const [disposing, setDisposing] = useState<string | null>(null)
  // 퇴사 되돌리기 — 파기 전에만, 사유를 받는다(01-structure R-23).
  const [reverting, setReverting] = useState<string | null>(null)
  const [reason, setReason] = useState('')
  const [retainUntil, setRetainUntil] = useState('')

  async function send(url: string, method: string, body?: unknown) {
    setBusy(true); setError(''); setNotice('')
    const res = await fetch(url, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    })
    setBusy(false)
    if (!res.ok) {
      const j = await res.json().catch(() => ({ message: ko.failed }))
      setError(j.message ?? ko.failed)
      return null
    }
    router.refresh()
    return res.status === 204 ? {} : await res.json().catch(() => ({}))
  }

  /** 상태 칸의 전체 글 — 상태와 둘째 줄 꼬리표를 함께 */
  const statusTitle = (p: PersonDto) => [
    ko.personStatus[p.status],
    p.disposed ? ko.disposed : p.retainUntil ? `${ko.retainLabel} ${showDate(p.retainUntil)}` : '',
  ].filter(Boolean).join(' · ')

  const patch = (p: PersonDto, body: Record<string, unknown>) =>
    send(`/api/directory/people/${p.id}`, 'PATCH', { version: p.version, ...body })

  return (
    <>
      {people.length === 0 ? (
        <p className="people__empty">{ko.peopleEmpty}</p>
      ) : (
        <div className="people__scroll">
          <table className="people__table">
            <thead>
              <tr>
                <th>{ko.colName}</th>{showEmail && <th>{ko.colEmail}</th>}<th>{ko.colOrg}</th><th>{ko.colPersonTitle}</th>
                {showJob && <th>{ko.colRole}</th>}<th>{ko.colStatus}</th>{showAssets && <th>{ko.colAssets}</th>}
                {canManage && <th className="people__actions" aria-label={ko.actions} />}
              </tr>
            </thead>
            <tbody>
              {people.map((p) => (
                <tr key={p.id}>
                  {/* 말줄임하는 칸은 전체 글을 title 로(리뷰 R-63 라 · R-65 마). 메일은 칸을 넓히고 줄바꿈해 잘리지 않는다 */}
                  {/* 이름을 누르면 임직원 상세(단계 U-8) */}
                  <td title={p.name}><Link href={personHref(locale, p.id)}>{p.name}</Link></td>
                  {showEmail && <td className="people__mail">{p.email}</td>}
                  {/* 조직 이름은 조직 화면으로(screens 임직원 목록) — 수정 권한이 있어도 고르기 칸을 그리지 않는다(13-156) */}
                  <td title={p.orgName ?? undefined}>{p.orgId && p.orgName ? <Link href={orgHref(locale, p.orgId)}>{p.orgName}</Link> : (p.orgName ?? '')}</td>
                  {/* 직책(리뷰 R-54) — 사람 원장이라 보조 글 대신 열. 고치기는 임직원 상세의 "정보 수정" 에서 */}
                  <td title={p.title ?? undefined}>{p.title ?? ''}</td>
                  {/* 직무는 글자(13-156) */}
                  {showJob && <td title={p.jobRoleName ?? undefined}>{p.jobRoleName ?? ''}</td>}
                  {/* 퇴사의 파기됨 · 파기 예정일 꼬리표는 상태 아래 둘째 줄 — 말줄임 밖이라 날짜가 잘리지 않는다(R-65 마) */}
                  <td className="people__status" title={statusTitle(p)}>
                    {ko.personStatus[p.status]}
                    {p.disposed ? (
                      <span className="tag tag--quiet">{ko.disposed}</span>
                    ) : (
                      p.retainUntil && <span className="tag">{ko.retainLabel} {showDate(p.retainUntil)}</span>
                    )}
                  </td>
                  {/* 보유 자산 n대 → 그 사람으로 거른 자산 목록(step-U 연결 이동 표). 0 이면 숫자만 */}
                  {showAssets && (
                    <td className="people__num">
                      {p.assetCount ? <Link href={assetListHref(locale, { holderId: p.id })}>{p.assetCount}</Link> : (p.assetCount ?? '')}
                    </td>
                  )}
                  {canManage && (
                    <td className="people__actions">
                      {p.status === 'LEFT' ? (
                        canMarkLeft && !p.disposed && reverting === p.id ? (
                          <>
                            <input
                              className="people__reason"
                              aria-label={`${p.name} ${ko.revertReason}`} placeholder={ko.revertReason}
                              value={reason} maxLength={REVERT_REASON_MAX} onChange={(e) => setReason(e.target.value)}
                            />
                            <button
                              type="button" className="btn btn--primary" disabled={busy || !reason.trim()}
                              onClick={async () => {
                                if (await send(`/api/directory/people/${p.id}/revert-left`, 'POST', { version: p.version, reason })) {
                                  setReverting(null)
                                }
                              }}
                            >
                              {ko.revertConfirm}
                            </button>
                            <button type="button" className="btn" disabled={busy}
                              onClick={() => { setReverting(null); setNotice('') }}>{ko.cancel}</button>
                          </>
                        ) : canMarkLeft && p.disposable ? (
                          disposing === p.id ? (
                            <>
                              <span className="people__warn">{ko.disposeWarn}</span>
                              <button
                                type="button" className="btn btn--danger" disabled={busy}
                                onClick={async () => {
                                  if (await send(`/api/directory/people/${p.id}/dispose`, 'POST', { version: p.version })) setDisposing(null)
                                }}
                              >
                                {ko.disposeConfirm}
                              </button>
                              <button type="button" className="btn" disabled={busy}
                                onClick={() => setDisposing(null)}>{ko.cancel}</button>
                            </>
                          ) : (
                            <>
                              <button type="button" className="btn" disabled={busy}
                                onClick={() => { setReverting(p.id); setReason(''); setNotice(ko.revertWarn) }}>{ko.revertLeft}</button>
                              <button type="button" className="btn btn--danger" disabled={busy}
                                onClick={() => setDisposing(p.id)}>{ko.dispose}</button>
                            </>
                          )
                        ) : canMarkLeft && !p.disposed ? (
                          <button type="button" className="btn" disabled={busy}
                            onClick={() => { setReverting(p.id); setReason(''); setNotice(ko.revertWarn) }}>{ko.revertLeft}</button>
                        ) : null
                      ) : leaving === p.id ? (
                        <>
                          <DateInput aria-label={ko.retainLabel} value={retainUntil} onChange={setRetainUntil} />
                          <button
                            type="button" className="btn btn--danger" disabled={busy || !retainUntil}
                            onClick={async () => {
                              if (await patch(p, { status: 'LEFT', retainUntil })) setLeaving(null)
                            }}
                          >
                            {ko.save}
                          </button>
                          <button type="button" className="btn" disabled={busy}
                            onClick={() => setLeaving(null)}>{ko.cancel}</button>
                        </>
                      ) : (
                        <>
                          {p.status === 'ACTIVE' ? (
                            <button type="button" className="btn" disabled={busy}
                              onClick={() => patch(p, { status: 'ON_LEAVE' })}>{ko.markOnLeave}</button>
                          ) : (
                            <button type="button" className="btn" disabled={busy}
                              onClick={() => patch(p, { status: 'ACTIVE' })}>{ko.markActive}</button>
                          )}
                          {canMarkLeft && (
                            <button
                              type="button" className="btn btn--danger" disabled={busy}
                              onClick={() => {
                                setLeaving(p.id)
                                setRetainUntil('')
                                setNotice(ko.leftWarn)
                              }}
                            >
                              {ko.markLeft}
                            </button>
                          )}
                        </>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {notice && <p className="people__notice">{notice}</p>}
      {error && <p className="people__error" role="alert">{error}</p>}

      {/* 임직원 추가 폼은 머리 주 단추가 여는 칸으로 옮겼다(13-119, person-new.tsx) */}
    </>
  )
}
