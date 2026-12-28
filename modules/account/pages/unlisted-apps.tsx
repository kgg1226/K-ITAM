'use client'
// 소프트웨어 목록 위 "원장에 없는 앱 n" 접힌 구획(screens "원장에 없는 앱" · 03-flows 47 · 13-359 ④ · 리뷰 R-301, 기준 그림 saas-discovery-1224 1안).
// - 접힘은 네이티브 `details`(찾기로도 열린다). 정기 점검 재검토 줄 링크(`?apps=open`)로 오면 펼친 채.
// - 줄 = 앱 · 사용자(관리자 전체 동의면 "전체") · 처음 보인 날(시각은 title) · 공급자 회색 태그 · 줄 끝 [소프트웨어로 등록] · [대상 아님].
// - [대상 아님]은 확인 창 없이 바로 숨긴다. 복원은 화면 머리 ⋯ "대상 아님 n개 보기"(`?apps=hidden`) 하나로 — 이 구획이 대상 아님 줄만
//   펼친 채 열리고 줄 끝 [복원] · 머리 [닫기](13-359 ⑦). 구획 아래 "대상 아님 n" 링크는 두지 않는다.
// - [소프트웨어로 등록]은 13-241 모달 조각(네이티브 dialog · showModal) — 기존 소프트웨어 선택 칸 먼저, 비슷한 이름을 맨 위에(자동으로 잇지 않는다),
//   마지막 값 "새로 등록" 이면 같은 창 안에 등록 폼(이름 미리 채움) — 저장하면 등록과 잇기가 한 요청.
import { useEffect, useId, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import type { UnlistedAppRowDto, UnlistedAppsDto } from '../dto'
import { ko } from '../locales/ko'
import { showDate } from '@/core/ui/date'
import { SoftwareForm } from './software-form'

const t = ko.unlistedApps
const NEW = '__new'

/**
 * `hidden` 이면 대상 아님 줄만 펼친 채(⋯ 메뉴로 온 경우, `closeHref` 는 질의 값을 지운 주소). 아니면 판정 안 한 줄 — 0 이면 그리지 않는다
 */
export function UnlistedApps({ data, open, hidden, closeHref, showPrice }: {
  data: UnlistedAppsDto; open: boolean; hidden: boolean; closeHref: string; showPrice: boolean
}) {
  const id = useId()
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [target, setTarget] = useState<UnlistedAppRowDto | null>(null)

  async function post(path: 'exclude' | 'restore', r: UnlistedAppRowDto) {
    setBusy(true); setError('')
    const res = await fetch(`/api/account/unlisted-apps/${path}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ provider: r.provider, appKey: r.appKey }),
    })
    setBusy(false)
    if (!res.ok) {
      const j = await res.json().catch(() => ({})) as { message?: string }
      setError(j.message ?? t.failed)
      return
    }
    router.refresh()
  }

  const cols = (
    <thead>
      <tr>
        <th scope="col">{t.app}</th>
        <th scope="col" className="num">{t.users}</th>
        <th scope="col">{t.firstSeen}</th>
        <th scope="col">{t.provider}</th>
        {data.canEdit && <th scope="col"><span className="sr-only">{t.link}</span></th>}
      </tr>
    </thead>
  )
  const cells = (r: UnlistedAppRowDto) => (
    <>
      <th scope="row" className="unlisted__name">{r.name}</th>
      <td className="num">{r.users === null ? t.allUsers : r.users}</td>
      <td className="tnum" title={showDate(r.firstSeenAt)}>{showDate(r.firstSeenDay)}</td>
      <td><span className="tag tag--quiet">{t.providerLabel[r.provider] ?? r.provider}</span></td>
    </>
  )

  if (hidden && data.excluded.length > 0) {
    return (
      <details className="unlisted unlisted--hidden" open>
        <summary className="unlisted__summary">{t.excludedToggle(data.excluded.length)}</summary>
        <div className="table-scroll" role="region" aria-labelledby={`${id}-cap`} tabIndex={0}>
          <table className="unlisted__table unlisted__table--excluded">
            <caption id={`${id}-cap`} className="sr-only">{t.excludedToggle(data.excluded.length)}</caption>
            {cols}
            <tbody>
              {data.excluded.map((r) => (
                <tr key={r.appKey} data-app={r.appKey}>
                  {cells(r)}
                  {data.canEdit && (
                    <td className="unlisted__act">
                      <button type="button" className="btn btn--sm" disabled={busy} onClick={() => post('restore', r)}>{t.restore}</button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Link href={closeHref} className="unlisted__close">{t.close}</Link>
        {error && <p role="alert" className="field-error">{error}</p>}
      </details>
    )
  }
  if (data.rows.length === 0) return null

  return (
    <>
      <details className="unlisted" open={open}>
        <summary className="unlisted__summary">{t.summary(data.rows.length)}</summary>
        <div className="table-scroll" role="region" aria-labelledby={`${id}-cap`} tabIndex={0}>
          <table className="unlisted__table">
            <caption id={`${id}-cap`} className="sr-only">{t.summary(data.rows.length)}</caption>
            {cols}
            <tbody>
              {data.rows.map((r) => (
                <tr key={r.appKey} data-app={r.appKey}>
                  {cells(r)}
                  {data.canEdit && (
                    <td className="unlisted__act">
                      <button type="button" className="btn btn--sm" aria-haspopup="dialog" disabled={busy} onClick={() => setTarget(r)}>{t.link}</button>
                      <button type="button" className="btn btn--sm" disabled={busy} onClick={() => post('exclude', r)}>{t.exclude}</button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {error && <p role="alert" className="field-error">{error}</p>}
      </details>
      {target && data.canEdit && (
        <LinkDialog key={target.appKey} app={target} software={data.software} showPrice={showPrice} onClose={() => setTarget(null)} />
      )}
    </>
  )
}

/** [소프트웨어로 등록] 창 — 열리면 곧바로 showModal, 닫히면 부모가 내린다 */
function LinkDialog({ app, software, showPrice, onClose }: {
  app: UnlistedAppRowDto; software: { id: string; name: string }[]; showPrice: boolean; onClose: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  const router = useRouter()
  const similarIds = new Set(app.similar.map((s) => s.id))
  const rest = software.filter((s) => !similarIds.has(s.id))
  const [pick, setPick] = useState(app.similar[0]?.id ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const d = ref.current
    if (d && !d.open) d.showModal()
  }, [])

  async function connect(e: React.FormEvent) {
    e.preventDefault()
    if (!pick || pick === NEW) return
    setBusy(true); setError('')
    const res = await fetch('/api/account/unlisted-apps/link', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider: app.provider, appKey: app.appKey, softwareId: pick }),
    })
    setBusy(false)
    if (!res.ok) {
      const j = await res.json().catch(() => ({})) as { message?: string }
      setError(j.message ?? t.failed)
      return
    }
    ref.current?.close()
    router.refresh()
  }

  return (
    <dialog ref={ref} className="log-review__dialog unlisted__dialog" aria-labelledby={`${id}-t`} onClose={onClose}>
      <h2 id={`${id}-t`} className="log-review__dialog-title">{t.dialogTitle(app.name)}</h2>
      <form onSubmit={connect} className="unlisted__pick">
        <label htmlFor={`${id}-pick`}>{t.pickLabel}</label>
        <select id={`${id}-pick`} value={pick} onChange={(e) => setPick(e.target.value)} autoFocus required>
          <option value="" disabled>—</option>
          {app.similar.map((s) => <option key={s.id} value={s.id}>{s.name}{t.similar}</option>)}
          {rest.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          <option value={NEW}>{t.newOne}</option>
        </select>
        {pick !== NEW && (
          <div className="log-review__actions">
            <button type="button" className="btn" onClick={() => ref.current?.close()}>{t.cancel}</button>
            <button type="submit" className="btn btn--primary" disabled={busy || !pick}>{t.connect}</button>
          </div>
        )}
      </form>
      {pick === NEW && (
        <div className="unlisted__new">
          <SoftwareForm
            showPrice={showPrice} prefill={{ name: app.name }} unlistedApp={{ provider: app.provider, appKey: app.appKey }}
            onDone={() => ref.current?.close()}
          />
          <div className="log-review__actions">
            <button type="button" className="btn" onClick={() => ref.current?.close()}>{t.cancel}</button>
          </div>
        </div>
      )}
      {error && <p role="alert" className="field-error">{error}</p>}
    </dialog>
  )
}
