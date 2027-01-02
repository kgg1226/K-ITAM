'use client'

import Link from 'next/link'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { showDate } from '@/core/ui/date'
import { PersonSub } from '@/core/ui/person-sub'
import { assetHref, personHref } from '@/core/ui/links'
import type { AuditItemDto } from '../dto'
import { ko } from '../locales/ko'
import { AuditControls } from './audit-actions'

/**
 * 열린 회차의 상단 줄 · 표(screens/inventory-audit "페이지 나눔", 리뷰 R-380). 줄 끝 [확인] 은 표 전체를 다시 받지 않고 그 줄과
 * 확인 건수만 바꾼다 — 쪽과 스크롤 위치가 그대로다. 건수 칸은 `role="status"` 라 바뀐 값을 읽어 준다.
 * 서버가 새 값을 주면(자산번호 칸 확인 · 쪽 이동) `snapshot` 이 바뀌고, 화면에서 바꾼 줄은 그때 버린다. `key` 로 조각 전체를
 * 새로 그리지 않는다 — 자산번호 칸이 다시 마운트되어 입력 초점을 잃는다(R-95).
 */
export function OpenRoundBoard({
  snapshot, roundId, name, version, total, excluded, excludedLost = 0, auto = 0, checked, pending, items, onlyPending, run, locale, page, prevHref, shared, noForm, filter, pager,
}: {
  /** 서버 값의 식별자 — 바뀌면 화면에서 확인한 줄을 버린다 */
  snapshot: string
  roundId: string
  name: string
  version: number
  total: number
  /** 회차를 시작한 뒤 폐기해 건수에서 뺀 수 — 숫자의 title 로만(13-428) */
  excluded: number
  /** 회차를 시작한 뒤 분실로 확정해 건수에서 뺀 수 — 같은 title(13-461 · 리뷰 R-428) */
  excludedLost?: number
  /** 자동으로 확인한 자산 수 — "(자동 n대)"(리뷰 R-435) */
  auto?: number
  checked: number
  pending: number
  /** 이 쪽의 줄 */
  items: AuditItemDto[]
  onlyPending: boolean
  run: boolean
  locale: string
  page: number
  /** 앞 쪽 주소 — "아직 확인하지 않은 것만" 에서 이 쪽이 비면 간다 */
  prevHref: string
  shared: ReactNode
  noForm: ReactNode
  filter: ReactNode
  pager: ReactNode
}) {
  const router = useRouter()
  // 이 화면에서 확인한 줄 — 항목 id → 확인 시각
  const [done, setDone] = useState<ReadonlyMap<string, string>>(new Map())
  const [seen, setSeen] = useState(snapshot)
  if (seen !== snapshot) {
    // 렌더 중 상태 조정(React 문서 "props 가 바뀔 때 상태 조정") — 서버가 센 건수에 이미 들어간 줄을 이중으로 더하지 않는다
    setSeen(snapshot)
    setDone(new Map())
  }
  const dirty = useRef(false)
  useEffect(() => () => {
    if (!dirty.current) return
    dirty.current = false
    router.refresh()
  }, [router, snapshot])
  const nowChecked = checked + done.size
  const nowPending = Math.max(0, pending - done.size)
  const rows = onlyPending ? items.filter((i) => !done.has(i.id)) : items

  function onChecked(itemId: string, checkedAt: string) {
    const next = new Map(done).set(itemId, checkedAt)
    setDone(next)
    dirty.current = true
    // "아직 확인하지 않은 것만" 에서 이 쪽의 마지막 줄을 확인하면 — 앞 쪽이 있으면 그리로, 첫 쪽이면 남은 줄을 다시 받는다
    if (onlyPending && items.every((i) => next.has(i.id))) {
      if (page > 1) router.replace(prevHref, { scroll: false })
      else router.refresh()
    }
  }

  return (
    <>
      <div className="audit__bar">
        <div>
          <b>{name}</b>
          <span className="audit__progress num" role="status" title={excluded + excludedLost > 0 ? ko.auditExcluded(excluded, excludedLost) : undefined}>{ko.auditProgressAuto(nowChecked, total, auto)}</span>
        </div>
        {run && <AuditControls roundId={roundId} version={version} pending={nowPending} />}
      </div>
      {shared}
      {noForm}
      {nowPending === 0 && <p className="field-done">{ko.auditDone}</p>}
      {filter}
      {/* 긴 이름이 표를 밀지 않는다(리뷰 R-80 가 — R-77 나와 같은 꼴). 자산번호 · 확인 칸은 정한 폭, 이름 · 사용자는 한 줄 말줄임과
          title(전체 글은 누르면 자산 · 임직원 상세). 좁은 화면은 감싸개가 가로로 스크롤한다 — 키보드로도 밀 수 있게 초점을 받는다 */}
      <div className="table-scroll" role="region" aria-label={name} tabIndex={0}>
        <table className="audit__table">
          <AuditCols />
          <thead>
            <tr>
              <th scope="col">{ko.auditColNo}</th><th scope="col">{ko.auditColAsset}</th>
              <th scope="col">{ko.colHolder}</th><th scope="col">{ko.auditColStatus}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((i) => {
              const at = done.get(i.id)
              const status = at ? 'CHECKED' : i.status
              const checkedAt = at ?? i.checkedAt
              return (
                <tr key={i.id} className={`audit__row--${status.toLowerCase()}`}>
                  <AuditRowHead item={i} locale={locale} />
                  <td>
                    {status === 'PENDING' ? (run ? <RowCheck itemId={i.id} onChecked={onChecked} /> : <span className="tag">{ko.auditStatus[status]}</span>) : (
                      <span className="audit__check">
                        {/* 자동으로 확인한 줄은 "확인함 · 날짜" — 시각은 회차 시작 · 매일 작업의 시각이라 싣지 않고, 태그 두 개가 확인 칸 한 줄에 든다 */}
                        <span className="tag">{ko.auditStatus[status]}{checkedAt && ` · ${showDate(!at && i.auto ? checkedAt.slice(0, 10) : checkedAt)}`}</span>
                        {/* 자동으로 확인한 줄 — 회색 태그 "자동" 과 근거(screens/inventory-audit "자동 확인", 리뷰 R-435) */}
                        {!at && i.auto && <span className="tag tag--quiet" title={ko.auditAutoTitle(i.auto.provider, showDate(i.auto.seenOn))}>{ko.auditAutoTag}</span>}
                      </span>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {pager}
    </>
  )
}

/** 줄 끝 [확인] — 성공하면 확인 시각을 부르는 쪽에 넘긴다(표를 다시 받지 않는다) */
function RowCheck({ itemId, onChecked }: { itemId: string; onChecked: (itemId: string, checkedAt: string) => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function check() {
    setBusy(true); setError('')
    const res = await fetch('/api/audit/check', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ itemId }) })
    const j = await res.json().catch(() => ({ message: ko.failed }))
    setBusy(false)
    if (!res.ok) { setError(j.message ?? ko.failed); return }
    onChecked(itemId, j.checkedAt)
  }
  return (
    <span className="audit__check">
      <button type="button" className="btn btn--sm" disabled={busy} onClick={check}>{ko.auditCheck}</button>
      {error && <span className="field-error">{error}</span>}
    </span>
  )
}

/** 줄의 앞 세 칸 — 자산번호 · 이름 · 사용자(같은 이름이면 "조직 · 직책", 리뷰 R-57). 열린 회차 · 지난 회차 표가 같이 쓴다 */
export function AuditRowHead({ item: i, locale }: { item: AuditItemDto; locale: string }) {
  return (
    <>
      <td className="audit__no"><Link className="mono" href={assetHref(locale, i.assetId)}>{i.assetNo}</Link></td>
      <td className="audit__clip" title={i.name}>{i.name}</td>
      <td className="audit__clip" title={i.holderName ?? undefined}>
        {i.holderId && i.holderName ? <Link href={personHref(locale, i.holderId)}>{i.holderName}</Link> : (i.holderName ?? '—')}
        {/* 같은 이름일 때만 "조직 · 직책"(리뷰 R-57) — 표 칸이라 이름 아래 둘째 줄 */}
        {i.holderSub && <PersonSub {...i.holderSub} locale={locale} />}
      </td>
    </>
  )
}

/** 열 폭 — 자산번호 · 확인은 정한 폭, 이름 · 사용자가 남은 폭을 나눈다. 머리 줄이 없는 지난 회차 표도 같은 폭이다(`table-layout: fixed`). */
export function AuditCols() {
  return (
    <colgroup>
      <col className="audit__col-no" />
      <col />
      <col />
      <col className="audit__col-check" />
    </colgroup>
  )
}

/**
 * 메뉴 · 필터로 들어와 주소에 정렬 기준 시각이 없으면 서버가 쓴 시각을 주소에 넣는다 — 자산 상세를 보고 뒤로 돌아와도 같은 순서다
 * (screens/inventory-audit "자동 확인", 리뷰 R-435). 기록을 새로 쌓지 않고 지금 주소를 바꾼다
 */
export function KeepAuditAt({ at }: { at: string }) {
  useEffect(() => {
    const u = new URL(window.location.href)
    if (u.searchParams.get('at')) return
    u.searchParams.set('at', at)
    window.history.replaceState(window.history.state, '', u.pathname + u.search)
  }, [at])
  return null
}
