'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import type { ContractCycle, ContractRowDto } from '../dto'
import { ko } from '../locales/ko'
import { autoContractMonths, maxContractMonths } from '../rules'
import { DateInput } from '@/core/ui/date-input'
import { isSendEnter } from '@/core/ui/enter-key'
import { DAY_RE } from '@/core/domain/day'
import { contractHref } from '@/core/ui/links'

type SoftwareOpt = { id: string; name: string; plans: { id: string; name: string }[] }
type AssetHit = { id: string; assetNo: string; name: string }

const CYCLES: ContractCycle[] = ['ANNUAL', 'MONTHLY', 'ONETIME']

/** 등록과 수정이 같은 폼을 쓴다. 환율 칸이 통화와 체크에 달려 있어 한 곳에 둔다. */
export function ContractForm({
  locale, software, contract, initial,
}: {
  locale: string
  software: SoftwareOpt[]
  /** 수정일 때만 들어온다. */
  contract?: ContractRowDto
  /** 등록 화면을 대상이 채워진 채 열 때(소프트웨어 상세의 "계약 추가", screens.md). */
  initial?: { softwareId: string; planId: string | null }
}) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const [f, setF] = useState({
    name: contract?.name ?? '',
    vendor: contract?.vendor ?? '',
    cycle: (contract?.cycle ?? 'ANNUAL') as ContractCycle,
    amount: contract?.amount ?? '',
    currency: contract?.currency ?? 'KRW',
    startDate: contract?.startDate ?? '',
    endDate: contract?.endDate ?? '',
    months: contract ? String(contract.months) : '',
    renewDate: contract?.renewDate ?? '',
    autoRenew: contract?.autoRenew ?? false,
    // 원화 계약은 DB CHECK 때문에 fxAuto 가 늘 false 다. 그 값을 물려받으면
    // 통화를 외화로 바꿀 때 자동 적용이 꺼진 채 열린다 — service 와 같은 기본을 쓴다.
    fxAuto: contract && contract.currency !== 'KRW' ? contract.fxAuto : true,
    fxRate: contract?.fxRate ?? '',
    fxSource: contract?.fxSource ?? '',
  })

  // targetId 가 자산·소프트웨어의 id 다. 조인 행 id 를 보내면 저장이 통째로 막힌다.
  const [softwareIds, setSoftwareIds] = useState<string[]>(
    contract?.targets.filter((t) => t.kind === 'SOFTWARE').map((t) => t.targetId)
      ?? (initial ? [initial.softwareId] : []),
  )
  // 소프트웨어 id → 그 소프트웨어의 한 플랜. 비우면 소프트웨어 전체를 덮는다(03-flows 13 "플랜별 갱신일").
  const [planBy, setPlanBy] = useState<Record<string, string>>(
    contract
      ? Object.fromEntries(
          contract.targets.filter((t) => t.kind === 'SOFTWARE' && t.planId).map((t) => [t.targetId, t.planId!]),
        )
      : initial?.planId ? { [initial.softwareId]: initial.planId } : {},
  )
  const [assets, setAssets] = useState<AssetHit[]>(
    contract?.targets
      .filter((t) => t.kind === 'ASSET')
      .map((t) => ({ id: t.targetId, assetNo: '', name: t.name })) ?? [],
  )
  const [assetQuery, setAssetQuery] = useState('')
  const [hits, setHits] = useState<AssetHit[]>([])

  const foreign = f.currency !== 'KRW'

  // 계약 개월 수(03-decisions 13-1) — 날짜로 센 자동값과 고칠 수 있는 상한. 날짜가 덜 찼으면 둘 다 없다
  const datesReady = DAY_RE.test(f.startDate) && DAY_RE.test(f.endDate) && f.endDate >= f.startDate
  const autoMonths = datesReady ? autoContractMonths(f.startDate, f.endDate) : null
  const differs = autoMonths !== null && f.months !== '' && Number(f.months) !== autoMonths

  /** 날짜를 바꾸면 계약 개월 수를 자동값으로 다시 채운다. 사람이 고친 값은 다음 날짜 변경까지 그대로 둔다. */
  function setDates(next: { startDate?: string; endDate?: string }) {
    const startDate = next.startDate ?? f.startDate
    const endDate = next.endDate ?? f.endDate
    const ready = DAY_RE.test(startDate) && DAY_RE.test(endDate) && endDate >= startDate
    setF({ ...f, startDate, endDate, months: ready ? String(autoContractMonths(startDate, endDate)) : f.months })
  }

  function toggleSoftware(id: string) {
    setSoftwareIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  /** 자산은 수가 많아 목록으로 못 보여준다. 찾아서 더한다. */
  async function searchAssets() {
    const q = assetQuery.trim()
    if (!q) {
      setHits([])
      return
    }
    const res = await fetch(`/api/lifecycle/assets?q=${encodeURIComponent(q)}`)
    if (!res.ok) {
      setHits([])
      return
    }
    const rows: { id: string; assetNo: string; name: string }[] = await res.json()
    setHits(rows.slice(0, 10))
  }

  function addAsset(a: AssetHit) {
    setAssets((prev) => (prev.some((x) => x.id === a.id) ? prev : [...prev, a]))
    setHits([])
    setAssetQuery('')
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')

    const body = {
      name: f.name.trim(),
      vendor: f.vendor.trim() || null,
      cycle: f.cycle,
      amount: f.amount.trim(),
      currency: f.currency,
      startDate: f.startDate,
      endDate: f.endDate,
      // 비우면 보내지 않는다 — service 가 날짜로 센 자동값을 쓴다
      ...(f.months.trim() ? { months: Number(f.months) } : {}),
      renewDate: f.renewDate || null,
      autoRenew: f.autoRenew,
      // 원화 계약에는 환율 칸을 아예 보내지 않는다. 보내면 service 가 막는다.
      ...(foreign
        ? {
            fxAuto: f.fxAuto,
            ...(f.fxAuto ? {} : { fxRate: f.fxRate.trim() || null, fxSource: f.fxSource.trim() || null }),
          }
        : {}),
      softwareIds,
      // 고른 소프트웨어의 플랜만 보낸다. 대상에서 뺀 소프트웨어의 플랜이 남아 있으면 service 가 막는다.
      planBySoftware: Object.fromEntries(Object.entries(planBy).filter(([sw, plan]) => plan && softwareIds.includes(sw))),
      assetIds: assets.map((a) => a.id),
      ...(contract ? { version: contract.version } : {}),
    }

    const res = await fetch(
      contract ? `/api/cost/contracts/${contract.id}` : '/api/cost/contracts',
      {
        method: contract ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      },
    )
    setBusy(false)
    if (!res.ok) {
      const j = await res.json().catch(() => ({ message: ko.failed }))
      setError(j.message ?? ko.failed)
      return
    }
    const id = contract ? contract.id : (await res.json()).id
    router.push(contractHref(locale, id))
  }

  return (
    <form className="contract-form" onSubmit={submit}>
      <div className="contract-form__grid">
        <div className="contract-form__wide">
          <label htmlFor="name">{ko.colContract}</label>
          <input
            id="name" required maxLength={120} value={f.name}
            onChange={(e) => setF({ ...f, name: e.target.value })}
          />
        </div>
        <div>
          <label htmlFor="vendor">{ko.colVendor}</label>
          <input
            id="vendor" maxLength={120} value={f.vendor}
            onChange={(e) => setF({ ...f, vendor: e.target.value })}
          />
        </div>
        <div>
          <label htmlFor="cycle">{ko.colCycle}</label>
          <select
            id="cycle" value={f.cycle}
            onChange={(e) => setF({ ...f, cycle: e.target.value as ContractCycle })}
          >
            {CYCLES.map((c) => (
              <option key={c} value={c}>
                {ko.contractCycle[c]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="amount">{ko.colAmount}</label>
          <input
            id="amount" required inputMode="decimal" placeholder="0" value={f.amount}
            onChange={(e) => setF({ ...f, amount: e.target.value })}
          />
        </div>
        <div>
          <label htmlFor="currency">{ko.fieldCurrency}</label>
          <input
            id="currency" required maxLength={3} value={f.currency}
            onChange={(e) => setF({ ...f, currency: e.target.value.toUpperCase() })}
          />
        </div>
        <div>
          <label htmlFor="startDate">{ko.fieldStart}</label>
          <DateInput id="startDate" required value={f.startDate} onChange={(v) => setDates({ startDate: v })} />
        </div>
        <div>
          <label htmlFor="endDate">{ko.fieldEnd}</label>
          <DateInput id="endDate" required value={f.endDate} onChange={(v) => setDates({ endDate: v })} />
        </div>
        <div>
          <label htmlFor="months">{ko.fieldMonths}</label>
          <input
            id="months" type="number" inputMode="numeric" className="num" required step={1} min={1}
            max={datesReady ? maxContractMonths(f.startDate, f.endDate) : undefined}
            value={f.months} aria-describedby="months-help"
            onChange={(e) => setF({ ...f, months: e.target.value })}
          />
          <small id="months-help">
            {differs ? <span className="contract-form__differ">{ko.monthsDiffer(autoMonths!)}</span> : ko.monthsHelp}
          </small>
        </div>
        <div>
          <label htmlFor="renewDate">{ko.colRenew}</label>
          <DateInput id="renewDate" value={f.renewDate} onChange={(v) => setF({ ...f, renewDate: v })} />
          <small>{ko.renewHelp}</small>
        </div>
        <label className="inline-check">
          <input
            type="checkbox" checked={f.autoRenew}
            onChange={(e) => setF({ ...f, autoRenew: e.target.checked })}
          />
          {ko.fieldAutoRenew}
        </label>
      </div>

      {foreign && (
        <fieldset className="contract-form__fx">
          <legend>{ko.fxLegend}</legend>
          <label className="inline-check">
            <input
              type="checkbox" checked={f.fxAuto}
              onChange={(e) => setF({ ...f, fxAuto: e.target.checked })}
            />
            {ko.fxAutoLabel}
          </label>
          {f.fxAuto ? (
            <p className="form-help">{ko.fxAutoHelp}</p>
          ) : (
            <div className="contract-form__grid">
              <div>
                <label htmlFor="fxRate">{ko.colFx}</label>
                <input
                  id="fxRate" required inputMode="decimal" value={f.fxRate}
                  onChange={(e) => setF({ ...f, fxRate: e.target.value })}
                />
              </div>
              <div>
                <label htmlFor="fxSource">{ko.fxSourceLabel}</label>
                <input
                  id="fxSource" value={f.fxSource}
                  onChange={(e) => setF({ ...f, fxSource: e.target.value })}
                />
              </div>
            </div>
          )}
        </fieldset>
      )}

      <fieldset className="contract-form__targets">
        <legend>{ko.colTarget}</legend>
        <p className="form-help">{ko.targetHelp}</p>

        <div className="contract-form__software">
          {software.length === 0 ? (
            <p className="empty">{ko.noSoftware}</p>
          ) : (
            software.map((s) => (
              <div key={s.id} className="contract-form__sw">
                <label className="inline-check">
                  <input
                    type="checkbox" checked={softwareIds.includes(s.id)}
                    onChange={() => toggleSoftware(s.id)}
                  />
                  {s.name}
                </label>
                {/* 고른 소프트웨어에 플랜이 있으면 한 플랜만 덮을지 고른다. 비우면 소프트웨어 전체. */}
                {softwareIds.includes(s.id) && s.plans.length > 0 && (
                  <select
                    aria-label={`${s.name} ${ko.targetPlan}`}
                    value={planBy[s.id] ?? ''}
                    onChange={(e) => setPlanBy((prev) => ({ ...prev, [s.id]: e.target.value }))}
                  >
                    <option value="">{ko.targetWholeSoftware}</option>
                    {s.plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                )}
              </div>
            ))
          )}
        </div>

        <div className="contract-form__assets">
          <label htmlFor="assetQuery">{ko.assetSearch}</label>
          <div className="contract-form__search">
            <input
              id="assetQuery" value={assetQuery} placeholder={ko.assetSearchHint}
              onChange={(e) => setAssetQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter') return
                // 이 칸은 계약 폼 안에 있다 — Enter 의 기본 동작(계약 폼 제출)은 조합 중이든 아니든 늘 막는다(리뷰 53)
                e.preventDefault()
                // 한글 조합 중의 Enter 는 글자 확정이라 찾지 않는다(isSendEnter)
                if (isSendEnter(e)) searchAssets()
              }}
            />
            <button type="button" className="btn" onClick={searchAssets}>
              {ko.search}
            </button>
          </div>
          {hits.length > 0 && (
            <ul className="contract-form__hits">
              {hits.map((a) => (
                <li key={a.id}>
                  <button type="button" className="btn" onClick={() => addAsset(a)}>
                    {a.assetNo} {a.name}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {assets.length > 0 && (
            <ul className="contract-form__picked">
              {assets.map((a) => (
                <li key={a.id}>
                  <span>{a.assetNo ? `${a.assetNo} ${a.name}` : a.name}</span>
                  <button
                    type="button" className="btn"
                    onClick={() => setAssets((prev) => prev.filter((x) => x.id !== a.id))}
                  >
                    {ko.unpick}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </fieldset>

      {error && <p className="field-error">{error}</p>}

      <div className="contract-form__tools">
        <button type="submit" className="btn btn--primary" disabled={busy}>
          {ko.save}
        </button>
        <button type="button" className="btn" onClick={() => router.back()}>
          {ko.cancel}
        </button>
      </div>
    </form>
  )
}
