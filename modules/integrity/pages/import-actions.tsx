'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import type { RevertPlanDto } from '../dto'
import { importFlowText } from '@/core/locales/ko'
import { ImportTags } from '@/core/ui/import-guide'
import { ko } from '../locales/ko'

async function message(res: Response) {
  const j = await res.json().catch(() => ({ message: ko.failed }))
  return (j.message as string | undefined) ?? ko.failed
}

export function UploadForm({ locale }: { locale: string }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setBusy(true); setError('')
    const res = await fetch('/api/import', { method: 'POST', body: new FormData(e.currentTarget) })
    if (!res.ok) { setError(await message(res)); setBusy(false); return }
    const { id } = await res.json()
    window.location.assign(`/${locale}/import/${id}`)
  }
  return (
    <form className="import__form" onSubmit={submit}>
      {/* 파일 칸 틀은 label 이 아니다 — 숫자 태그(details)를 누를 때 파일 선택 창이 열리지 않게(core/ui/import-flow 와 같은 꼴) */}
      <div className="import__drop">
        <span>{ko.uploadDrop}</span>
        <input type="file" name="file" accept=".csv,text/csv" required aria-label={ko.importFile} aria-describedby="asset-import-limit" />
        <ImportTags id="asset-import-limit" tags={ko.importGuide.tags} />
      </div>
      <button type="submit" className="btn btn--primary" disabled={busy}>{ko.importUpload}</button>
      {error && <p className="field-error" role="alert">{error}</p>}
    </form>
  )
}

export function ApplyBar({ batchId, version, created, updated, conflict, error: errorRows, locale }: {
  batchId: string; version: number; created: number; updated: number; conflict: number; error: number; locale: string
}) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const ready = created + updated
  async function send(action: 'apply' | 'discard') {
    if (action === 'apply' && !window.confirm(ko.importApplyConfirm(created, updated))) return
    setBusy(true); setError('')
    const res = await fetch(`/api/import/${batchId}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, version }),
    })
    if (!res.ok) { setError(await message(res)); setBusy(false); return }
    if (action === 'discard') window.location.assign(`/${locale}/import`)
    else { await router.refresh(); setBusy(false) }
  }
  return (
    <div className="import__apply">
      <p className="form-help">{ko.importDoneReady}</p>
      {/* 충돌 · 오류 행은 적용하지 않으므로 버튼에 뺄 행 수를 적는다(screens/integrity "가져오기 공통", 0 인 항목은 생략) */}
      <button type="button" className="btn btn--primary" disabled={busy || ready === 0} onClick={() => send('apply')}>
        {ready === 0 ? importFlowText.off : importFlowText.apply(
          [{ label: ko.importCountLabels[3], n: conflict }, { label: ko.importCountLabels[4], n: errorRows }], ready, ko.importUnit)}
      </button>
      <button type="button" className="btn" disabled={busy} onClick={() => send('discard')}>{ko.importDiscard}</button>
      {error && <p className="field-error" role="alert">{error}</p>}
    </div>
  )
}

/** 되돌리기 — 어떤 데이터로 돌아가는지 팝업으로 확인한 뒤 실행한다(screens "되돌리기"). */
export function RevertDialog({ batchId, version }: { batchId: string; version: number }) {
  const router = useRouter()
  const [plan, setPlan] = useState<RevertPlanDto | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function open() {
    setError('')
    const res = await fetch(`/api/import/${batchId}/revert`)
    if (!res.ok) { setError(await message(res)); return }
    setPlan(await res.json())
  }
  async function run() {
    setBusy(true); setError('')
    const res = await fetch(`/api/import/${batchId}/revert`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ version }),
    })
    if (!res.ok) { setError(await message(res)); setBusy(false); return }
    setPlan(null); await router.refresh(); setBusy(false)
  }

  if (!plan) {
    return (
      <span>
        <button type="button" className="btn btn--sm" onClick={open}>{ko.revertOpen}</button>
        {error && <span className="field-error">{error}</span>}
      </span>
    )
  }
  return (
    <div className="import__revert card" role="dialog" aria-label={ko.revertTitle}>
      <b>{ko.revertTitle}</b>
      <p className="form-help">{ko.revertHelp}</p>
      <p>{ko.revertWill(plan.revert.length)}</p>
      <ul>{plan.revert.map((a) => <li key={a.assetId}><span className="mono">{a.assetNo}</span> {a.name}</li>)}</ul>
      {plan.skip.length > 0 && (
        <>
          <p className="import__why import__why--error">{ko.revertSkip(plan.skip.length)}</p>
          <ul>{plan.skip.map((a) => <li key={a.assetId}><span className="mono">{a.assetNo}</span> {a.name} — {ko.revertSkipReason[a.reason]}</li>)}</ul>
        </>
      )}
      <div className="import__apply">
        <button type="button" className="btn btn--danger" disabled={busy || plan.revert.length === 0} onClick={run}>
          {plan.revert.length === 0 ? ko.revertNothing : ko.revertRun}
        </button>
        <button type="button" className="btn" disabled={busy} onClick={() => setPlan(null)}>{ko.revertCancel}</button>
      </div>
      {error && <p className="field-error" role="alert">{error}</p>}
    </div>
  )
}
