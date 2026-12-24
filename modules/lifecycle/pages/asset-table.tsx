'use client'

import Link from 'next/link'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { BulkBar } from '@/core/ui/bulk-bar'
import { EXPORT_PICK_QUERY, saveExportPick } from '@/core/ui/export-pick'
import { showDate } from '@/core/ui/date'
import type { AssetRowDto } from '../dto'
import { BULK_STATUS_ACTIONS, dayClass, daysLeftText, type BulkStatusAction } from '../rules'
import { ko } from '../locales/ko'
import { sendAction, type ActionBody } from './action-send'
import { assetHref, classHref, personHref } from '@/core/ui/links'
import { cloudText, endpointText, managerText, publicText } from '@/core/locales/ko'
import { PublicCandidateLine } from './public-candidate'
import { SiteWorkDialog, type SiteWorkProps } from './site-work-form'
import { PersonSub } from '@/core/ui/person-sub'
import { personOptionLabel, withPersonSub } from '@/core/domain/person-sub'

type Person = { id: string; name: string; orgName?: string | null; title?: string | null; noPledge?: boolean }
/** 고른 자산 — id → 자산번호. 다른 쪽에서 고른 자산은 지금 표에 없으므로 결과에 보일 번호를 들고 있는다 */
type Picked = Record<string, string>
type Outcome = { id: string; assetNo: string; elsewhere: boolean; ok: boolean; message?: string }
type Result = { label: string | null; outcomes: Outcome[] }

/** 꼬리표 칸의 전체 글(사고 상태 · 실사 미확인) — 둘 다 없으면 title 을 달지 않는다(리뷰 R-89 다) */
function tagsTitle(r: Pick<AssetRowDto, 'incidentStatus' | 'auditUnchecked' | 'carry' | 'securityFail' | 'cloudMissing'>): string | undefined {
  const words = [
    r.incidentStatus !== 'NONE' ? ko.incidentStatus[r.incidentStatus] : undefined, r.auditUnchecked ? ko.auditTag : undefined,
    r.carry === 'LATE' ? ko.carry.tagLate : r.carry === 'OUT' ? ko.carry.tagOut : undefined,
    r.securityFail ? endpointText.tagFail : undefined,
    r.cloudMissing ? cloudText.tagMissing : undefined,
  ]
  return words.filter(Boolean).join(' · ') || undefined
}

/**
 * 자산 목록 표 — 행 선택 · 일괄 처리 막대(03-decisions ⑩ S-5 · 13-10 ~ 13-13, step-U U-12c, 시안 Ex02).
 *
 * - 체크칸은 **동작을 할 수 있는 자산**(`canAct` — `asset` 수정 또는 그 자산의 관리 책임자)에만 그린다. 하나도 없으면 체크칸 열이 없다.
 * - **고른 행은 쪽을 넘겨도 남는다**(13-13) — 쪽 이동 · 쪽 크기 바꾸기는 같은 화면을 다시 그릴 뿐이라 이 상태가 남는다.
 *   막대에 "다른 쪽에서 고른 m대 포함" 을 보인다. **거르기를 바꾸면 선택이 풀린다** — 목록(`asset-list.tsx`)이 거르기 조건으로 열쇠를 준다.
 *   머리 체크칸은 **지금 쪽**의 고를 수 있는 줄만 고르고 푼다.
 * - 막대의 단추: **사용자 지정**(사람 하나) · **상태 변경**(회수 접수 · 초기화 완료 · 수리 입고 · 수리 완료 — 폐기 없음, 13-10).
 *   위치 변경은 없다(13-11). **선택 항목 내보내기 →**(`export` 수정이 있을 때만)는 고른 자산 id 를 이 창에 두고 내보내기
 *   화면으로 간다(13-12, 단계 U-12i — `core/ui/export-pick.ts`). 내려받기는 그 화면 한 곳에서만 한다.
 * - 일괄 처리는 **건마다** 동작 api 를 부르고(한 건 = 트랜잭션 하나, 권한 · 시작할 수 있는 상태는 api 가 건마다 본다),
 *   한 대가 막혀도 나머지는 처리한 뒤 **건별 결과를 자산번호로** 보인다 — 다른 쪽에서 고른 자산은 지금 표에 없어서다.
 *   막힌 자산은 고른 채로 남겨 까닭을 보고 다시 할 수 있게 한다.
 */
export function AssetTable({ rows, locale, people, canExport = false, siteWork = null, empty }: {
  rows: AssetRowDto[]
  locale: string
  /** 사용자 지정에서 고를 사람. 사용자 칸이 숨김이라 받지 못했으면 null — 그때는 단추를 그리지 않는다 */
  people: Person[] | null
  /** "선택 항목 내보내기 →" 를 그릴지 — `export` 수정(07-permissions) */
  canExport?: boolean
  /** "작업 기록"(03-flows 45 · R-276)을 그릴지와 그 창의 값 — 기능이 꺼졌으면 null */
  siteWork?: SiteWorkProps | null
  /** 줄이 없을 때 표 자리에 둘 것 — 거른 0건인지 · 등록할 수 있는지는 목록 화면이 안다(리뷰 R-89 가, `ListEmpty`) */
  empty: ReactNode
}) {
  const router = useRouter()
  const pickable = rows.filter((r) => r.canAct)
  const selectable = pickable.length > 0
  const [picked, setPicked] = useState<Picked>({})
  // 고른 자산 가운데 작업 기록 대상(서버 · 네트워크) — 다른 쪽에서 고른 자산도 고를 때 본 값을 기억한다
  const [siteOk, setSiteOk] = useState<Record<string, true>>({})
  const [open, setOpen] = useState<'assign' | 'status' | null>(null)
  const [holderId, setHolderId] = useState('')
  const [action, setAction] = useState<BulkStatusAction | ''>('')
  // 사용자가 없는 수리 건도 있으므로 회수 절차 쪽을 먼저 둔다 — 사용 중으로 돌리려면 사용자가 있어야 한다
  const [repairTo, setRepairTo] = useState<'IN_USE' | 'WIPE_REQUIRED'>('WIPE_REQUIRED')
  const [progress, setProgress] = useState<{ done: number; all: number } | null>(null)
  const [result, setResult] = useState<Result | null>(null)

  // 다시 그려진 뒤(router.refresh) 지금 쪽에서 동작할 수 없게 된 줄은 선택에서 뺀다. 다른 쪽 줄은 api 가 건마다 다시 본다
  const here = new Set(rows.map((r) => r.id))
  const blocked = new Set(rows.filter((r) => !r.canAct).map((r) => r.id))
  const ids = Object.keys(picked).filter((id) => !blocked.has(id))
  const elsewhere = ids.filter((id) => !here.has(id)).length
  const onPage = pickable.filter((r) => r.id in picked).length
  const allPicked = selectable && onPage === pickable.length
  const head = useRef<HTMLInputElement>(null)
  useEffect(() => { if (head.current) head.current.indeterminate = onPage > 0 && !allPicked }, [onPage, allPicked])

  const markSite = (list: readonly AssetRowDto[], on: boolean) => setSiteOk((m) => {
    const n = { ...m }
    for (const r of list) {
      if (on && r.siteWork) n[r.id] = true
      else delete n[r.id]
    }
    return n
  })
  const toggle = (r: AssetRowDto) => {
    markSite([r], !(r.id in picked))
    setPicked((p) => {
      const n = { ...p }
      if (r.id in n) delete n[r.id]
      else n[r.id] = r.assetNo
      return n
    })
  }
  // 지금 쪽만 — 다른 쪽에서 고른 자산은 건드리지 않는다
  const toggleAll = () => { markSite(pickable, !allPicked); setPicked((p) => {
    const n = { ...p }
    for (const r of pickable) {
      if (allPicked) delete n[r.id]
      else n[r.id] = r.assetNo
    }
    return n
  }) }
  // 일괄 작업 기록은 고른 자산이 모두 대상일 때만(03-flows 45 "기록")
  const allSite = ids.length > 0 && ids.every((id) => siteOk[id])
  const close = () => { setOpen(null); setHolderId(''); setAction('') }
  const clear = () => { setPicked({}); close() }

  async function run(body: ActionBody, label: string | null) {
    const targets = ids
      .map((id) => ({ id, assetNo: picked[id]!, elsewhere: !here.has(id) }))
      .sort((a, b) => a.assetNo.localeCompare(b.assetNo))
    const out: Outcome[] = []
    setResult(null)
    for (const [i, t] of targets.entries()) {
      setProgress({ done: i, all: targets.length })
      const res = await sendAction(t.id, body)
      out.push(res.ok ? { ...t, ok: true } : { ...t, ok: false, message: res.message })
    }
    setProgress(null)
    setResult({ label, outcomes: out })
    const failed = out.filter((o) => !o.ok)
    setPicked(Object.fromEntries(failed.map((o) => [o.id, o.assetNo])))
    if (failed.length === 0) close()
    router.refresh()
  }

  const runStatus = () => {
    if (!action) return
    const body: ActionBody = action === 'REPAIR_OUT' ? { action, repairTo } : { action }
    const label = action === 'REPAIR_OUT' ? `${ko.action.REPAIR_OUT}(${ko.opStatus[repairTo]})` : ko.action[action]
    return run(body, label)
  }

  /** 고른 자산(다른 쪽 포함)을 이 창에 두고 내보내기 화면으로(13-12) — 내려받기는 그 화면 한 곳에서만 */
  function exportPicked() {
    saveExportPick(ids)
    router.push(`/${locale}/exports?${new URLSearchParams(EXPORT_PICK_QUERY)}`)
  }

  const done = result?.outcomes.filter((o) => o.ok) ?? []
  const failed = result?.outcomes.filter((o) => !o.ok) ?? []
  const noText = (o: Outcome) => (o.elsewhere ? `${o.assetNo} · ${ko.bulkOtherPage}` : o.assetNo)
  const busy = progress !== null

  return (
    <>
      {ids.length > 0 && (
        <BulkBar count={ids.length} note={elsewhere > 0 ? ko.bulkElsewhere(elsewhere) : undefined} onClear={clear}>
          {open === null && people && people.length > 0 && (
            <button type="button" className="btn" onClick={() => setOpen('assign')}>{ko.bulkAssign}</button>
          )}
          {open === null && (
            <button type="button" className="btn" onClick={() => setOpen('status')}>{ko.bulkStatus}</button>
          )}
          {open === null && siteWork && (
            <SiteWorkDialog {...siteWork} ids={ids} button={ko.siteWork.bulk} disabled={!allSite} disabledTitle={ko.siteWork.bulkOnly}
              onDone={() => { setPicked({}); setSiteOk({}) }} />
          )}
          {open === null && canExport && (
            <button type="button" className="btn" onClick={exportPicked}>{ko.bulkExport}</button>
          )}
          {open === 'assign' && people && (
            <span className="bulk-bar__form">
              <label htmlFor="bulk-holder" className="sr-only">{ko.bulkAssignTo}</label>
              <select id="bulk-holder" value={holderId} onChange={(e) => setHolderId(e.target.value)} disabled={busy}>
                <option value="">{ko.bulkAssignPick}</option>
                {people.map((p) => <option key={p.id} value={p.id}>{personOptionLabel(p)}</option>)}
              </select>
              {people.find((p) => p.id === holderId)?.noPledge && <span className="assign-pledge" role="status">{ko.holderNoPledge}</span>}
              <button type="button" className="btn btn--primary" disabled={!holderId || busy}
                onClick={() => run({ action: 'ASSIGN', holderId }, null)}>
                {ko.bulkAssignRun}
              </button>
              <button type="button" className="btn" disabled={busy} onClick={close}>{ko.cancel}</button>
            </span>
          )}
          {open === 'status' && (
            <span className="bulk-bar__form">
              <label htmlFor="bulk-action" className="sr-only">{ko.bulkStatusTo}</label>
              <select id="bulk-action" value={action} disabled={busy}
                onChange={(e) => setAction(e.target.value as BulkStatusAction | '')}>
                <option value="">{ko.bulkStatusPick}</option>
                {BULK_STATUS_ACTIONS.map((a) => <option key={a} value={a}>{ko.action[a]}</option>)}
              </select>
              {action === 'REPAIR_OUT' && (
                <>
                  <label htmlFor="bulk-repair-to" className="sr-only">{ko.repairTo}</label>
                  <select id="bulk-repair-to" value={repairTo} disabled={busy}
                    onChange={(e) => setRepairTo(e.target.value as 'IN_USE' | 'WIPE_REQUIRED')}>
                    <option value="WIPE_REQUIRED">{ko.opStatus.WIPE_REQUIRED}</option>
                    <option value="IN_USE">{ko.opStatus.IN_USE}</option>
                  </select>
                </>
              )}
              <button type="button" className="btn btn--primary" disabled={!action || busy} onClick={runStatus}>
                {ko.bulkStatusRun}
              </button>
              <button type="button" className="btn" disabled={busy} onClick={close}>{ko.cancel}</button>
            </span>
          )}
        </BulkBar>
      )}
      {open === 'assign' && ids.length > 0 && <p className="form-help">{ko.bulkAssignHelp}</p>}
      {open === 'status' && ids.length > 0 && (
        <p className="form-help">{ko.bulkStatusHelp}{action === 'WIPE_DONE' ? ` ${ko.wipeNote}` : ''}</p>
      )}
      <div role="status" className="bulk-result">
        {progress && <p className="form-help">{ko.bulkRunning(progress.done, progress.all)}</p>}
        {result && done.length > 0 && (
          <div className="field-done">
            <p>{result.label === null ? ko.bulkDone(done.length) : ko.bulkStatusDone(result.label, done.length)}</p>
            <ul className="bulk-result__list">
              {done.map((o) => <li key={o.id}>{noText(o)}</li>)}
            </ul>
          </div>
        )}
        {result && failed.length > 0 && (
          <div className="field-error">
            <p>{result.label === null ? ko.bulkFailed(failed.length) : ko.bulkStatusFailed(failed.length)}</p>
            <ul className="bulk-result__list">
              {failed.map((o) => <li key={o.id}>{ko.bulkFailedOne(noText(o), o.message ?? ko.failed)}</li>)}
            </ul>
          </div>
        )}
      </div>

      {rows.length === 0 ? empty : (
        // 열이 늘어 좁은 화면에서 옆으로 넘친다 — 키보드로도 밀 수 있게 이름 있는 영역 · Tab 한 번(Modern Web Guidance "responsive-table", 리뷰 R-53)
        <div className="assets__scroll" role="region" aria-label={ko.listTitle} tabIndex={0}>
          <table className={selectable ? 'assets__table assets__table--pick' : 'assets__table'}>
            <thead>
              <tr>
                {selectable && (
                  <th className="assets__pick">
                    <input ref={head} type="checkbox" checked={allPicked} onChange={toggleAll} aria-label={ko.pickAllAssets} />
                  </th>
                )}
                <th>{ko.colNo}</th><th>{ko.colName}</th><th>{ko.colClass}</th>
                <th>{ko.colHolder}</th><th>{managerText.label}</th><th>{ko.colOpStatus}</th><th>{ko.colTags}</th>
                <th>{ko.colWarranty}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const on = r.canAct && r.id in picked
                return (
                  <tr key={r.id} className={on ? 'is-picked' : undefined}>
                    {selectable && (
                      <td className="assets__pick">
                        {r.canAct && (
                          <input type="checkbox" checked={on} onChange={() => toggle(r)} aria-label={ko.pickAsset(r.assetNo)} />
                        )}
                      </td>
                    )}
                    <td className="assets__no">
                      <Link href={assetHref(locale, r.id)}>{r.assetNo}</Link>
                    </td>
                    {/* 말줄임하는 칸은 전체 글을 title 로(리뷰 R-63 라 · R-65 마) — 글은 DOM 에 그대로라 화면 읽기 · 찾기 · 복사는 전체를 본다 */}
                    <td title={r.name}>
                      {r.name}
                      {/* 외부 공개(03-flows 42 · 13-319 ①, 기준 그림 public-servers-1222) — 이름 바로 뒤. 무채색, 관리 · DB 포트가 모든 주소에 열렸으면 주황. title 은 짧은 근거 */}
                      {r.publicTag && (
                        <> <span className={`tag${r.publicTag.wide ? ' tag--late' : ''}`} title={publicText.why[r.publicTag.why]}>{publicText.tag}</span></>
                      )}
                      {/* 약한 설정(03-flows 26 · 13-320 ① · R-272, 기준 그림 wireless-1222) — 주황 태그 하나, 무엇이 약한지는 title */}
                      {r.weakTitle && <> <span className="tag tag--late" title={r.weakTitle}>{ko.wireless.tag}</span></>}
                      {/* 인터넷 통제(03-flows 26 · 13-322 · R-274) — 무채색, 가장 최근 확인에서 이상 있음이면 주황. title 은 대상 이유 */}
                      {r.internetTag && <> <span className={`tag${r.internetTag.issue ? ' tag--late' : ''}`} title={r.internetTag.title}>{ko.internet.tag}</span></>}
                      {/* 외부 공개 후보(03-flows 42 · 13-319 ②) — 이름 아래 둘째 줄 "외부 공개 후보 · IP" + 확인 · 아님 */}
                      {r.publicCandidates?.map((ip) => <PublicCandidateLine key={ip} assetId={r.id} ip={ip} canAct={r.canAct} />)}
                    </td>
                    <td title={r.classPath}>{r.classId ? <Link href={classHref(locale, r.classId)}>{r.classPath}</Link> : r.classPath}</td>
                    {/* 숨김이면 칸이 오지 않는다 — 본인 자산만 이름이 있다. id 는 이름과 같은 판정으로 온다 */}
                    <td title={r.holderName ? withPersonSub(r.holderName, r.holderSub) : undefined}>
                      {r.holderId && r.holderName ? <Link href={personHref(locale, r.holderId)}>{r.holderName}</Link> : (r.holderName ?? '')}
                      {/* 공용(03-flows 6 "공용 배정" · R-273) — "공용 · 재무팀", 조직은 둘째 글자색 */}
                      {!r.holderId && r.sharedOrgName && <>{ko.sharedHolder} · <span className="assets__shared-org">{r.sharedOrgName}</span></>}
                      {/* 같은 이름일 때만 "조직 · 직책"(13-135 · R-54) — 서버가 판정해 실었다 */}
                      {r.holderSub && <PersonSub {...r.holderSub} locale={locale} />}
                    </td>
                    {/* 관리 책임자(03-decisions 13-98 · 리뷰 R-53) — 없으면 "없음", 이관 대기면 그 아래 작게. 이름은 늘 보인다(상세 머리와 같은 판정) */}
                    <td className="assets__manager" title={r.manager ? withPersonSub(r.manager.name, r.managerSub) : undefined}>
                      {r.manager ? <Link href={personHref(locale, r.manager.id)}>{r.manager.name}</Link> : <span className="assets__none">{managerText.none}</span>}
                      {r.managerSub && <PersonSub {...r.managerSub} locale={locale} />}
                      {r.managerPending && <small className="assets__pending">{managerText.pending(r.managerPending.name)}</small>}
                    </td>
                    {/* 운영 상태 · 꼬리표도 좁은 폭에서 잘릴 수 있는 칸이라 전체 글을 title 로(리뷰 R-63 의 규칙 · R-89 다) */}
                    <td title={ko.opStatus[r.opStatus]}>
                      <span className={`chip chip--${r.opStatus.toLowerCase()}`}>{ko.opStatus[r.opStatus]}</span>
                    </td>
                    <td title={tagsTitle(r)}>
                      {r.incidentStatus !== 'NONE' && (
                        <span className={`chip chip--${r.incidentStatus.toLowerCase()}`}>{ko.incidentStatus[r.incidentStatus]}</span>
                      )}
                      {r.auditUnchecked && <span className="tag">{ko.auditTag}</span>}
                      {/* 반출 태그(13-256 ②) — 자산 상세 머리와 같은 말 · 색 */}
                      {r.carry && <span className={`tag${r.carry === 'LATE' ? ' tag--late' : ''}`}>{r.carry === 'LATE' ? ko.carry.tagLate : ko.carry.tagOut}</span>}
                      {/* 보안 미준수(13-278 ④) — 주황. 누르면 걸러지는 칩이 아니라 태그 */}
                      {r.securityFail && <span className="tag tag--late">{endpointText.tagFail}</span>}
                      {/* 목록에 없음(13-280 ④) — 클라우드 목록 대조에서 자원 ID 가 빠졌다. 주황 태그 */}
                      {r.cloudMissing && <span className="tag tag--late">{cloudText.tagMissing}</span>}
                    </td>
                    <td className="assets__num">
                      {r.warrantyUntil ? (
                        <>
                          {showDate(r.warrantyUntil)}
                          <small className={`dday ${dayClass(r.warrantyDays)}`}>{daysLeftText(ko.dayEvent.expire, r.warrantyDays, ko.warrantyEnded)}</small>
                        </>
                      ) : ''}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}
