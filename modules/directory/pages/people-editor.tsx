'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import type { PersonDto } from '../dto'
import { ko } from '../locales/ko'
import { REVERT_REASON_MAX } from '../rules'
import { showDate } from '@/core/ui/date'
import { assetListHref, orgHref, personHref } from '@/core/ui/links'
import { MoreMenu } from '@/core/ui/more-menu'

/**
 * 임직원 목록 표 — **목록은 보는 곳이다**(03-decisions 13-156). 조직 칸은 조직 화면 링크, 직무 칸은 글자다.
 * 이름 · 조직 · 직무는 임직원 상세의 "정보 수정" 한 곳에서 고친다(직무를 바꾸면 함께 바뀔 자산 수를 먼저 보인다).
 * 줄의 휴직 · 퇴사 처리 · 퇴사 되돌리기 · 파기 단추는 그대로다.
 */
export function PeopleEditor({
  locale, people, canManage, canMarkLeft, showEmail, showJob, showGrade = false, showAssets, checkView = false,
}: {
  locale: string
  people: PersonDto[]
  canManage: boolean
  canMarkLeft: boolean
  /** 정보 공개 범위 — 숨긴 열은 머리째 그리지 않는다(단계 U-4) */
  showEmail: boolean
  showJob: boolean
  /** 직무 값 뒤 "· n등급"(03-flows 6 · 13-301 · 리뷰 R-255) — 기능 "주요 직무자" 가 켜졌을 때만 */
  showGrade?: boolean
  /** 보유 자산 수 — `asset.holder` 가 숨김이면 열이 없다. 본인 줄의 수만 오는 사람에게도 열을 그리지 않는다 */
  showAssets: boolean
  /** 상태 "확인 필요" 로 거른 목록(03-flows 14-3 · 리뷰 R-300) — 이름 칸 끝 이유 태그 · 줄 끝 [대상 아님] */
  checkView?: boolean
}) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  // 파기는 되돌릴 수 없다 — 한 번 더 확인받는다(03-flows 18).
  const [disposing, setDisposing] = useState<string | null>(null)
  // 퇴사 되돌리기 — 파기 전에만, 사유를 받는다(01-structure R-23).
  const [reverting, setReverting] = useState<string | null>(null)
  const [reason, setReason] = useState('')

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
                {/* 열 폭은 열마다 지정한 클래스로(13-423 · 리뷰 R-379) — 공개 범위로 빠진 열이 있어도 뒤 열의 폭이 바뀌지 않는다. 메일은 이름 칸 둘째 줄 */}
                <th className="people__c-name">{ko.colName}</th><th className="people__c-org">{ko.colOrg}</th><th className="people__c-title">{ko.colPersonTitle}</th>
                {showJob && <th className="people__c-job">{ko.colRole}</th>}<th className="people__c-status">{ko.colStatus}</th>{showAssets && <th className="people__c-assets">{ko.colAssets}</th>}
                {canManage && <th className={checkView ? 'people__actions people__actions--check' : 'people__actions'}><span className="sr-only">{ko.actions}</span></th>}
              </tr>
            </thead>
            <tbody>
              {people.map((p) => (
                <tr key={p.id}>
                  {/* 말줄임하는 칸은 전체 글을 title 로(리뷰 R-63 라 · R-65 마). 메일은 이름 아래 둘째 줄에서 줄바꿈해 잘리지 않는다(R-379) */}
                  {/* 이름을 누르면 임직원 상세(단계 U-8) */}
                  <td title={p.syncCreatedDay ? `${p.name} · ${ko.peopleSync.autoTitle(showDate(p.syncCreatedDay))}` : p.name}>
                    <div className="people__name">
                    <Link href={personHref(locale, p.id)}>{p.name}</Link>
                    {/* 확인 필요 이유(03-flows 14-3) — 그 값으로 거른 목록에서만, 회색 태그 하나 */}
                    {checkView && p.syncCheck && (
                      <span className="tag tag--quiet">{ko.peopleSync.reason[p.syncCheck]}</span>
                    )}
                    {/* 외부 인력(03-flows 39 · 리뷰 R-254) — 이름 칸 끝 무채색 "외부", 종료 예정일이 지나면 주황. 날짜는 title */}
                    {p.employment === 'EXTERNAL' && (
                      <span className={`tag people__ext ${p.endsPast ? 'tag--late' : 'tag--quiet'}`} title={p.endsOn ? ko.endsTitle(showDate(p.endsOn)) : undefined}>{ko.externalTag}</span>
                    )}
                    </div>
                    {/* 메일은 이름 아래 둘째 줄(13-423) — 말줄임하지 않고 줄바꿈. 공개 범위 밖이면 줄을 그리지 않는다 */}
                    {showEmail && <span className="people__mail">{p.email}</span>}
                  </td>
                  {/* 조직 이름은 조직 화면으로(screens 임직원 목록) — 수정 권한이 있어도 고르기 칸을 그리지 않는다(13-156) */}
                  <td title={p.orgName ?? undefined}>{p.orgId && p.orgName ? <Link href={orgHref(locale, p.orgId)}>{p.orgName}</Link> : (p.orgName ?? '')}</td>
                  {/* 직책(리뷰 R-54) — 사람 원장이라 보조 글 대신 열. 고치기는 임직원 상세의 "정보 수정" 에서 */}
                  <td title={p.title ?? undefined}>{p.title ?? ''}</td>
                  {/* 직무는 글자(13-156) */}
                  {/* 직무 값 뒤 무채색 "· n등급"(13-301 ① — 태그 없음, 직무가 없으면 그리지 않음) */}
                  {showJob && (
                    <td title={p.jobRoleName ? (showGrade && p.jobGrade ? `${p.jobRoleName} · ${ko.gradeWord(p.jobGrade)}` : p.jobRoleName) : undefined}>
                      {p.jobRoleName ?? ''}
                      {/* 등급은 직무 이름 아래 둘째 줄 — 직무 칸이 좁아(R-216) 같은 줄에 두면 이름이 다 가려진다. 파기 예정일 태그(R-65 마)와 같은 꼴 */}
                      {showGrade && p.jobRoleName && p.jobGrade && <span className="people__grade">{ko.gradeWord(p.jobGrade)}</span>}
                    </td>
                  )}
                  {/* 퇴사의 파기됨 · 파기 예정일 꼬리표는 상태 아래 둘째 줄 — 말줄임 밖이라 날짜가 잘리지 않는다(R-65 마) */}
                  <td className="people__status" title={statusTitle(p)}>
                    {/* 상태는 한 단어 꼬리표(13-224) — 무채색, 퇴사는 옅게(시안 README 공통 6) */}
                    <span className={`people__state${p.status === 'LEFT' ? ' people__state--left' : ''}`}>{ko.personStatus[p.status]}</span>
                    {p.disposed ? (
                      <span className="tag tag--quiet">{ko.disposed}</span>
                    ) : (
                      p.retainUntil && <span className="tag">{ko.retainLabel} {showDate(p.retainUntil)}</span>
                    )}
                  </td>
                  {/* 보유 자산 n대 → 그 사람으로 거른 자산 목록(step-U 연결 이동 표). 0 이면 숫자만 */}
                  {showAssets && (
                    <td className="people__num">
                      {/* 숫자만 — 상한이 없는 수라 칸 · 게이지를 두지 않는다(03-decisions 13-251 보충) */}
                      {p.assetCount ? (
                        <Link href={assetListHref(locale, { holderId: p.id })} className="people__held">{p.assetCount}</Link>
                      ) : (p.assetCount ?? '')}
                    </td>
                  )}
                  {canManage && checkView && p.syncCheck && !p.disposed ? (
                    /*
                      "확인 필요" 보기의 줄 끝(13-357 ⑧) — 이유에 맞는 처리 버튼 하나("공급자에서 정지" 면 [퇴사 처리]) + [대상 아님].
                      [휴직] · [재직 복귀] 는 이 보기에서만 줄 ⋯ 메뉴로. 버튼 칸은 표 오른쪽 고정 · 줄바꿈 없음
                    */
                    <td className="people__actions people__actions--check">
                      {p.syncCheck === 'SUSPENDED' && p.status !== 'LEFT' && canMarkLeft && (
                        <Link className="btn btn--danger" href={`${personHref(locale, p.id)}?do=leave`}>{ko.markLeft}</Link>
                      )}
                      {/* [대상 아님](13-357 ⑦) — 확인 창 없이. 자동 등록 · 기록 없는 사람은 지우고, 그 밖은 확인 줄만 숨긴다. 결과는 아래 한 줄 */}
                      <button type="button" className="btn" disabled={busy}
                        onClick={async () => {
                          if (await send('/api/directory/people-sync/exclude', 'POST', { id: p.id })) setNotice(ko.peopleSync.excluded)
                        }}>{ko.peopleSync.exclude}</button>
                      {p.status !== 'LEFT' && (
                        <MoreMenu row label={`${p.name} ${ko.personMore}`} items={[p.status === 'ACTIVE'
                          ? { label: ko.markOnLeave, onSelect: () => { void patch(p, { status: 'ON_LEAVE' }) }, disabled: busy }
                          : { label: ko.markActive, onSelect: () => { void patch(p, { status: 'ACTIVE' }) }, disabled: busy }]} />
                      )}
                    </td>
                  ) : canManage && (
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
                      ) : (
                        <>
                          {p.status === 'ACTIVE' ? (
                            <button type="button" className="btn" disabled={busy}
                              onClick={() => patch(p, { status: 'ON_LEAVE' })}>{ko.markOnLeave}</button>
                          ) : (
                            <button type="button" className="btn" disabled={busy}
                              onClick={() => patch(p, { status: 'ACTIVE' })}>{ko.markActive}</button>
                          )}
                          {/*
                            퇴사 처리는 상세의 정리 상자 칸으로 간다(`?do=leave`, 03-decisions 13-161 · 리뷰 R-68) — 회수할 자산 · 해제할 계정 · 맡은 것을
                            한 화면에서 보고 처리한 뒤 파기 예정일을 넣는다. 목록에서 바로 퇴사시키던 칸은 그 칸 하나로 모았다
                          */}
                          {canMarkLeft && (
                            <Link className="btn btn--danger" href={`${personHref(locale, p.id)}?do=leave`}>{ko.markLeft}</Link>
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
