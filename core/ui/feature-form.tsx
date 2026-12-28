'use client'

// 관리자 설정 › 기능(screens "관리자 설정" 기능 줄, 03-decisions 13-341 · 13-345 · 리뷰 R-287, 기준 그림 feature-toggle-1222).
// 체크박스를 누르면 바로 바뀌지 않고 확인 창이 열린다 — 끌 때는 사라지는 것의 숫자 줄 · 보관 안내 줄 · 변경 사유, 켤 때는 변경 사유만.
// 창은 네이티브 dialog(showModal) — 다른 설정의 끄기 창(13-241 틀)과 같은 꼴이다.
// 예외 — "임직원 자동 반영" 을 처음 켤 때(03-flows 14-3 · 13-357 ③ · 리뷰 R-300): 같은 창에서 서버가 회사 계정 목록을 읽어
// "등록 예정 n명 · 조직 없음 m명" · 이름 다섯 줄 · 외 n명 · [목록 다운로드]를 보이고, [등록]이 기능을 켜며 같은 판정을 저장까지 한다.
// 연결 정보가 없거나 읽지 못하면 그 한 줄(주황)만 두고 [등록]은 꺼진다.

import { useId, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import type { FeatureRowDto, FeaturesDto } from '@/core/app/settings/features'
import { common } from '@/core/locales/ko'

const t = common.features
const API = '/api/settings/features'
/** 처음 켤 때의 확인(directory) — 기능이 꺼진 동안 부르므로 기능 주소 밖이다 */
const SYNC_API = '/api/directory/people-sync-setup'

type SyncPreview =
  | { state: 'LOADING' }
  | { state: 'NO_CONN' | 'FAILED' }
  | { state: 'OK'; create: number; noOrg: number; names: { name: string; orgName: string | null }[]; more: number }

function lockTitle(r: FeatureRowDto): string {
  if (r.locked === 'basic') return t.basicTitle
  if (r.locked === 'used') return t.usedTitle(r.usedBy.map((x) => t.name[x]).join(' · '))
  return t.desc[r.id] ?? ''
}

export function FeatureForm({ dto }: { dto: FeaturesDto }) {
  const router = useRouter()
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  const [target, setTarget] = useState<FeatureRowDto | null>(null)
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [preview, setPreview] = useState<SyncPreview | null>(null)

  function ask(r: FeatureRowDto) {
    setTarget(r); setReason(''); setError('')
    const first = r.firstConfirm === true && !r.on
    setPreview(first ? { state: 'LOADING' } : null)
    ref.current?.showModal()
    if (first) {
      fetch(SYNC_API).then(async (res) => setPreview(res.ok ? await res.json() as SyncPreview : { state: 'FAILED' }))
        .catch(() => setPreview({ state: 'FAILED' }))
    }
  }

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (!target) return
    if (!reason.trim()) { setError(t.reasonMissing); return }
    setBusy(true); setError('')
    const res = preview
      ? await fetch(SYNC_API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reason }) })
      : await fetch(API, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: target.id, on: !target.on, reason }),
      })
    setBusy(false)
    if (!res.ok) {
      const j = await res.json().catch(() => ({})) as { message?: string }
      setError(j.message ?? t.unknown)
      return
    }
    ref.current?.close()
    router.refresh()
  }

  const turningOff = target?.on ?? false
  const name = target ? t.name[target.id] ?? target.id : ''
  const purge = target ? t.purge[target.id] : undefined

  return (
    <section className="card features" aria-labelledby={`${id}-head`}>
      <h2 id={`${id}-head`} className="sr-only">{t.label}</h2>
      {dto.groups.map((g) => (
        <fieldset key={g.group} className="features__group">
          <legend className="features__legend">{t.group[g.group]}</legend>
          {g.rows.length > 0 && <ul className="features__list">
            {g.rows.map((r) => (
              <li key={r.id}>
                <label className="features__item" title={lockTitle(r)}>
                  <input
                    type="checkbox" checked={r.on} disabled={r.locked !== null}
                    aria-haspopup="dialog"
                    onChange={(e) => { e.preventDefault(); ask(r) }}
                  />
                  <span>{t.name[r.id] ?? r.id}</span>
                </label>
              </li>
            ))}
          </ul>}
        </fieldset>
      ))}

      <dialog ref={ref} className="log-review__dialog" aria-labelledby={`${id}-title`}>
        <h2 id={`${id}-title`} className="log-review__dialog-title">{turningOff ? t.offTitle(name) : t.onTitle(name)}</h2>
        {turningOff && target && (
          <>
            <p className="features__counts">{t.counts(target.footprint)}</p>
            <p className="features__keep" title={purge}>{t.keep}</p>
          </>
        )}
        {preview && (
          <div className="features__sync" aria-live="polite">
            {preview.state === 'LOADING' && <p className="features__keep">{t.syncLoading}</p>}
            {(preview.state === 'NO_CONN' || preview.state === 'FAILED') && (
              <p className="features__sync-fail">{preview.state === 'NO_CONN' ? t.syncNoConn : t.syncFailed}</p>
            )}
            {preview.state === 'OK' && (
              <>
                <p className="features__counts">{t.syncCounts(preview.create, preview.noOrg)}</p>
                {preview.names.length > 0 && (
                  <ul className="features__sync-names">
                    {preview.names.map((n, i) => (
                      <li key={i}>{n.name} · {n.orgName ?? <span className="features__sync-none">{t.syncNoOrg}</span>}</li>
                    ))}
                    {preview.more > 0 && <li className="features__sync-none">{t.syncMore(preview.more)}</li>}
                  </ul>
                )}
                {preview.create > 0 && <a className="btn btn--sm" href={`${SYNC_API}/file`} download>{t.syncDownload}</a>}
              </>
            )}
          </div>
        )}
        <form onSubmit={save} className="log-review__form" noValidate>
          <label className="log-review__field" htmlFor={`${id}-reason`}>
            {t.reason}
            <textarea id={`${id}-reason`} rows={3} maxLength={200} value={reason} required autoFocus placeholder={t.reasonPlaceholder}
              aria-invalid={!!error || undefined} aria-describedby={error ? `${id}-err` : undefined}
              onChange={(e) => { setReason(e.target.value); if (error) setError('') }} />
          </label>
          {error && <p id={`${id}-err`} role="alert" className="field-error">{error}</p>}
          <div className="log-review__actions">
            <button type="button" className="btn" onClick={() => ref.current?.close()}>{t.cancel}</button>
            <button type="submit" className="btn btn--primary" disabled={busy || (preview !== null && preview.state !== 'OK')}>
              {preview ? t.syncRegister : turningOff ? t.off : t.on}
            </button>
          </div>
        </form>
      </dialog>
    </section>
  )
}
