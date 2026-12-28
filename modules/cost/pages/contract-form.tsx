'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import type { CloudAccountOptionsDto, ContractCycle, ContractRowDto, FxPreviewDto, PreviousChoiceDto, RenewDraftDto } from '../dto'
import { ko } from '../locales/ko'
import { autoContractMonths, contractTermKey, maxContractMonths } from '../rules'
import {
  CONTRACT_TERM_DEFAULT, CONTRACT_TERM_OTHER, contractTermKind, termEndDay, termOf, type ContractTermKind,
} from '@/core/domain/contract-term'
import { showDate } from '@/core/ui/date'
import { DateInput } from '@/core/ui/date-input'
import { isSendEnter } from '@/core/ui/enter-key'
import { DAY_RE } from '@/core/domain/day'
import { contractHref } from '@/core/ui/links'
import { amount as amountText, rate as rateText } from '@/core/domain/money-view'
import { daysBetween } from '@/core/domain/day'

type SoftwareOpt = { id: string; name: string; plans: { id: string; name: string }[] }
type AssetHit = { id: string; assetNo: string; name: string }

const CYCLES: ContractCycle[] = ['ANNUAL', 'MONTHLY', 'ONETIME']

/** 등록과 수정이 같은 폼을 쓴다. 환율 칸이 통화와 체크에 달려 있어 한 곳에 둔다. */
/** 기간 단추 넷 — 1개월 · 1년 · 기타 · 직접(13-67 · 13-217) */
type TermKind = ContractTermKind | 'DIRECT'
const TERM_KINDS: TermKind[] = ['MONTH', 'YEAR', 'OTHER', 'DIRECT']

export function ContractForm({
  locale, software, contract, initial, lastTerms = {}, renew, previousChoices, cloud = null,
}: {
  locale: string
  software: SoftwareOpt[]
  /** 수정일 때만 들어온다. */
  contract?: ContractRowDto
  /** 등록 화면을 대상이 채워진 채 열 때(소프트웨어 상세의 "계약 추가", screens.md). */
  initial?: { softwareId: string; planId: string | null }
  /**
   * 새 계약의 기간 기본값 — 대상 열쇠(`contractTermKey`) → 지난 계약의 기간(직접이면 null). 갱신은 새 계약 추가다(리뷰 R-39).
   * 열쇠가 없으면(지난 계약 없음) 연간.
   */
  lastTerms?: Record<string, number | null>
  /**
   * 갱신 — 앞 계약 값을 채운 등록 화면(`?renewFrom=`, 03-decisions 13-166, 리뷰 R-72). 대상 · 이름 · 거래처 · 주기 · 금액 · 통화 · 자동 갱신 ·
   * 기간이 채워지고 금액은 고칠 수 있다(칸 아래 "지난 계약 ₩…"). 저장하면 새 계약의 `previousId` 가 앞 계약이다.
   */
  renew?: RenewDraftDto
  /** 수정 화면 "이전 계약" 고르기 칸의 선택지 — 같은 대상의 계약(R-72). 없으면 칸을 그리지 않는다 */
  previousChoices?: PreviousChoiceDto[]
  /** "연동 계정" 칸의 값(13-344 · 리뷰 R-288) — AWS 읽기 연결이 꺼져 있으면 null 이고 칸을 그리지 않는다 */
  cloud?: CloudAccountOptionsDto | null
}) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  // 고칠 계약 · 갱신으로 채울 값 · 빈 등록 — 셋 가운데 하나에서 시작한다
  const from = contract ?? renew
  const [f, setF] = useState({
    name: from?.name ?? '',
    vendor: from?.vendor ?? '',
    cycle: (from?.cycle ?? 'ANNUAL') as ContractCycle,
    amount: from?.amount ?? '',
    currency: from?.currency ?? 'KRW',
    startDate: from?.startDate ?? '',
    endDate: from?.endDate ?? '',
    months: from ? String(from.months) : '',
    // 갱신은 앞 계약의 갱신일 간격을 이은 값(13-174 ②)
    renewDate: contract?.renewDate ?? renew?.renewDate ?? '',
    autoRenew: from?.autoRenew ?? false,
    // 원화 계약은 DB CHECK 때문에 fxAuto 가 늘 false 다. 그 값을 물려받으면
    // 통화를 외화로 바꿀 때 자동 적용이 꺼진 채 열린다 — service 와 같은 기본을 쓴다.
    // 갱신은 앞 계약의 환율 방식 · 환율을 잇지 않고 자동 적용으로 연다(13-174 ② — 1년 전 환율이 조용히 남지 않게)
    fxAuto: contract && contract.currency !== 'KRW' ? contract.fxAuto : true,
    fxRate: contract?.fxRate ?? '',
    fxSource: contract?.fxSource ?? '',
    // 이전 계약(R-72) — 고칠 때만 고른다. 빈 값은 사슬에서 뺀다
    previousId: contract?.previousId ?? '',
    // 연동 계정 — 저장된 값, 없으면 미리 선택(거래처 AWS 월간 계약 하나 · 연결 안 된 계정 하나일 때 그 계약에만)
    cloudAccountId: contract?.cloudAccountId ?? (contract && cloud?.suggest?.contractId === contract.id ? cloud.suggest.accountId : ''),
  })

  /** 대상의 지난 계약 기간 — 없으면 연간(03-flows 12 "계약 기간과 종료일") */
  const lastTermOf = (softwareId: string | undefined, planId: string | null): number | null => {
    if (!softwareId) return CONTRACT_TERM_DEFAULT
    const key = contractTermKey(softwareId, planId)
    return key in lastTerms ? lastTerms[key]! : CONTRACT_TERM_DEFAULT
  }
  // 기간(개월 수) — 저장하지 않는다. 고친 계약은 날짜 · 개월 수로 되짚고(02-data-model contract), 새 계약은 지난 계약의 기간. null 이면 "직접"
  const [term, setTerm] = useState<number | null>(() =>
    from
      ? termOf(from.startDate, from.endDate, from.months)
      : lastTermOf(initial?.softwareId, initial?.planId ?? null),
  )
  // 사람이 기간을 고르면 대상을 바꿔도 기본값으로 되돌리지 않는다. 갱신은 앞 계약과 같은 길이로 채웠으니 손댄 것으로 본다
  const [termTouched, setTermTouched] = useState(Boolean(from))
  // "기타" 목록에서 마지막으로 고른 것 — 기타를 다시 누르면 그 값
  const [other, setOther] = useState(term !== null && contractTermKind(term) === 'OTHER' ? term : CONTRACT_TERM_OTHER[0]!)
  // 기간으로 채운 값을 한 번 읽는다(기간을 고를 때만 — 글자를 칠 때마다 읽지 않는다)
  const [termNote, setTermNote] = useState('')

  // targetId 가 자산·소프트웨어의 id 다. 조인 행 id 를 보내면 저장이 통째로 막힌다.
  const [softwareIds, setSoftwareIds] = useState<string[]>(
    contract?.targets.filter((t) => t.kind === 'SOFTWARE').map((t) => t.targetId)
      ?? renew?.softwareIds
      ?? (initial ? [initial.softwareId] : []),
  )
  // 소프트웨어 id → 그 소프트웨어의 한 플랜. 비우면 소프트웨어 전체를 덮는다(03-flows 13 "플랜별 갱신일").
  const [planBy, setPlanBy] = useState<Record<string, string>>(
    contract
      ? Object.fromEntries(
          contract.targets.filter((t) => t.kind === 'SOFTWARE' && t.planId).map((t) => [t.targetId, t.planId!]),
        )
      : renew ? renew.planBySoftware
        : initial?.planId ? { [initial.softwareId]: initial.planId } : {},
  )
  const [assets, setAssets] = useState<AssetHit[]>(
    contract?.targets
      .filter((t) => t.kind === 'ASSET')
      .map((t) => ({ id: t.targetId, assetNo: '', name: t.name }))
      ?? renew?.assets.map((a) => ({ id: a.id, assetNo: '', name: a.name }))
      ?? [],
  )
  const [assetQuery, setAssetQuery] = useState('')
  const [hits, setHits] = useState<AssetHit[]>([])

  const foreign = f.currency !== 'KRW'

  // 환율 태그 "기준일 · 값"(리뷰 R-305) — 저장 때 쓸 고시를 미리 읽는다. 기준일은 갱신일, 없으면 시작일(03-flows 13)
  const fxBase = f.renewDate && DAY_RE.test(f.renewDate) ? f.renewDate : f.startDate
  const fxWanted = foreign && f.fxAuto && /^[A-Z]{3}$/.test(f.currency) && DAY_RE.test(fxBase)
  const [fx, setFx] = useState<FxPreviewDto | null>(null)
  useEffect(() => {
    if (!fxWanted) return
    let live = true
    const t = setTimeout(async () => {
      const res = await fetch(`/api/cost/fx?currency=${encodeURIComponent(f.currency)}&on=${fxBase}`).catch(() => null)
      const next: FxPreviewDto | null = res?.ok ? await res.json() : null
      if (live) setFx(next)
    }, 250)
    return () => {
      live = false
      clearTimeout(t)
    }
  }, [fxWanted, f.currency, fxBase])
  const fxShown = fxWanted && fx?.baseDay === fxBase ? fx : null

  // 계약 개월 수(03-decisions 13-1) — 날짜로 센 자동값과 고칠 수 있는 상한. 날짜가 덜 찼으면 둘 다 없다
  const datesReady = DAY_RE.test(f.startDate) && DAY_RE.test(f.endDate) && f.endDate >= f.startDate
  const autoMonths = datesReady ? autoContractMonths(f.startDate, f.endDate) : null
  const differs = autoMonths !== null && f.months !== '' && Number(f.months) !== autoMonths
  // 종료일 · 계약 개월 수가 지금 기간으로 채워진 그대로인가 — 두 칸 이름 옆 "자동" 꼬리표
  const termEnd = term !== null && DAY_RE.test(f.startDate) ? termEndDay(f.startDate, term) : null
  const endAuto = termEnd !== null && f.endDate === termEnd
  const monthsAuto = endAuto && f.months === String(term)
  const termKind: TermKind = term === null ? 'DIRECT' : contractTermKind(term)

  /** 시작일 · 기간으로 종료일과 계약 개월 수를 채운다. 기간이 "직접" 이거나 시작일이 덜 찼으면 날짜로 센 자동값만 다시 센다 */
  function fillByTerm(startDate: string, next: number | null, announce: boolean) {
    const end = next !== null && DAY_RE.test(startDate) ? termEndDay(startDate, next) : null
    if (end === null) {
      const ready = DAY_RE.test(startDate) && DAY_RE.test(f.endDate) && f.endDate >= startDate
      setF({ ...f, startDate, months: ready ? String(autoContractMonths(startDate, f.endDate)) : f.months })
      return
    }
    setF({ ...f, startDate, endDate: end, months: String(next) })
    if (announce) setTermNote(ko.termFilled(showDate(end), next!))
  }

  function pickTerm(next: number | null) {
    setTerm(next)
    setTermTouched(true)
    if (next !== null && contractTermKind(next) === 'OTHER') setOther(next)
    fillByTerm(f.startDate, next, true)
  }

  function pickKind(k: TermKind) {
    pickTerm(k === 'MONTH' ? 1 : k === 'YEAR' ? 12 : k === 'OTHER' ? other : null)
  }

  /** 대상이 바뀌면 — 기간을 아직 손대지 않은 새 계약은 그 대상의 지난 계약 기간으로 */
  function retarget(ids: string[], plans: Record<string, string>) {
    if (termTouched || contract) return
    const first = ids[0]
    const next = lastTermOf(first, first ? (plans[first] ?? null) : null)
    if (next === term) return
    setTerm(next)
    if (next !== null && contractTermKind(next) === 'OTHER') setOther(next)
    fillByTerm(f.startDate, next, false)
  }

  /** 날짜를 바꾸면 계약 개월 수를 자동값으로 다시 채운다. 사람이 고친 값은 다음 날짜 변경까지 그대로 둔다. */
  function setDates(next: { startDate?: string; endDate?: string }) {
    // 시작일을 바꾸면 기간으로 종료일을 다시 센다
    if (next.startDate !== undefined && term !== null) {
      fillByTerm(next.startDate, term, false)
      return
    }
    // 종료일을 기간으로 센 날과 다르게 고치면 "직접"(13-56)
    if (next.endDate !== undefined && term !== null && next.endDate !== termEnd) {
      setTerm(null)
      setTermTouched(true)
    }
    const startDate = next.startDate ?? f.startDate
    const endDate = next.endDate ?? f.endDate
    const ready = DAY_RE.test(startDate) && DAY_RE.test(endDate) && endDate >= startDate
    setF({ ...f, startDate, endDate, months: ready ? String(autoContractMonths(startDate, endDate)) : f.months })
  }

  function toggleSoftware(id: string) {
    const ids = softwareIds.includes(id) ? softwareIds.filter((x) => x !== id) : [...softwareIds, id]
    setSoftwareIds(ids)
    retarget(ids, planBy)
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
      // 갱신 사슬(R-72) — 갱신 등록은 앞 계약을, 수정은 "이전 계약" 칸을 바꿨을 때만 보낸다
      ...(renew ? { previousId: renew.previous.id } : {}),
      ...(contract && (f.previousId || null) !== contract.previousId ? { previousId: f.previousId || null } : {}),
      // 연동 계정 — 칸이 보일 때(월간)만 값을, 월간이 아니게 바꾸면 연결을 푼다
      ...(cloud ? { cloudAccountId: f.cycle === 'MONTHLY' ? f.cloudAccountId || null : null } : {}),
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
      {renew && <RenewBars renew={renew} startDate={f.startDate} endDate={f.endDate} months={Number(f.months) || 0} renewDate={f.renewDate} />}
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
        {cloud && f.cycle === 'MONTHLY' && (
          <div>
            <label htmlFor="cloudAccount">{ko.cloudAccountLabel}</label>
            <select
              id="cloudAccount" className="tnum" value={f.cloudAccountId}
              onChange={(e) => setF({ ...f, cloudAccountId: e.target.value })}
            >
              <option value="">{ko.cloudAccountNone}</option>
              {cloud.options.map((o) => {
                const other = o.takenId !== null && o.takenId !== contract?.id
                return (
                  <option key={o.accountId} value={o.accountId} disabled={other}
                    title={other ? `${o.accountId} · ${ko.cloudAccountTakenTitle(o.takenBy ?? '')}` : o.accountId}>
                    {ko.cloudAccountOption(o.alias, o.accountId.slice(-4))}
                  </option>
                )
              })}
            </select>
          </div>
        )}
        <div>
          <label htmlFor="amount">{ko.colAmount}</label>
          <input
            id="amount" required inputMode="decimal" placeholder="0" value={f.amount}
            aria-describedby={renew ? 'amount-last' : undefined}
            onChange={(e) => setF({ ...f, amount: e.target.value })}
          />
          {/* 갱신 — 미리 채운 금액은 고칠 수 있고, 지난 계약의 금액을 칸 아래에 둔다(13-166 "금액이 달라지면?") */}
          {renew && <small id="amount-last">{ko.renewLastAmount(amountText(renew.previous.amount, renew.previous.currency))}</small>}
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
        {/*
          기간(03-flows 12, 13-56 · 13-67) — 서로 배타인 넷은 늘 보이는 라디오 묶음(단추 모양, 화살표로 옮김). 기타만 고르기 칸을 연다.
          기간을 고르면 종료일 · 계약 개월 수를 채우고 한 번 읽는다(role=status)
        */}
        <fieldset className="contract-form__wide contract-form__term" title={ko.termTitle}>
          <legend>{ko.fieldTerm}</legend>
          <div className="contract-form__term-row">
            <div className="seg">
              {TERM_KINDS.map((k) => (
                <span key={k} className="seg__item">
                  <input
                    type="radio" id={`term-${k}`} name="contract-term" checked={termKind === k} onChange={() => pickKind(k)}
                  />
                  <label htmlFor={`term-${k}`}>
                    {k === 'MONTH' ? ko.termMonth : k === 'YEAR' ? ko.termYear : k === 'OTHER' ? ko.termOther : ko.termDirect}
                  </label>
                </span>
              ))}
            </div>
            {termKind === 'OTHER' && (
              <select aria-label={ko.termOtherPick} value={term ?? other} onChange={(e) => pickTerm(Number(e.target.value))}>
                {CONTRACT_TERM_OTHER.map((m) => <option key={m} value={m}>{ko.termName(m)}</option>)}
              </select>
            )}
          </div>
          <p className="sr-only" role="status">{termNote}</p>
        </fieldset>
        <div>
          {/* "자동" 꼬리표는 칸 이름 밖에 두고 설명으로 잇는다 — 이름에 넣으면 칸 이름이 "종료일 자동" 이 된다 */}
          <div className="contract-form__label">
            <label htmlFor="endDate">{ko.fieldEnd}</label>
            {endAuto && <span id="end-auto" className="tag tag--auto">{ko.termAuto}</span>}
          </div>
          <DateInput
            id="endDate" required value={f.endDate} onChange={(v) => setDates({ endDate: v })}
            aria-describedby={endAuto ? 'end-auto' : undefined}
          />
        </div>
        <div>
          <div className="contract-form__label">
            <label htmlFor="months">{ko.fieldMonths}</label>
            {monthsAuto && <span id="months-auto" className="tag tag--auto">{ko.termAuto}</span>}
          </div>
          <input
            id="months" type="number" inputMode="numeric" className="num" required step={1} min={1}
            max={datesReady ? maxContractMonths(f.startDate, f.endDate) : undefined}
            value={f.months} aria-describedby={monthsAuto ? 'months-auto months-help' : 'months-help'}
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
        {/* 같은 줄 이웃 칸은 이름표 · 입력 칸 · 도움말 세 줄이다 — 체크 칸을 입력 칸 높이에 맞춘다(리뷰 R-171) */}
        <label className="contract-form__check">
          <input
            type="checkbox" checked={f.autoRenew}
            onChange={(e) => setF({ ...f, autoRenew: e.target.checked })}
          />
          {ko.fieldAutoRenew}
        </label>
        {/* 이전 계약(13-166 ②) — 예전 계약을 갱신 사슬에 잇는다. 같은 대상의 계약만, 비울 수 있다 */}
        {contract && previousChoices && (
          <div className="contract-form__wide">
            <label htmlFor="previousId">{ko.fieldPrevious}</label>
            <select
              id="previousId" value={f.previousId} title={ko.previousHelp}
              onChange={(e) => setF({ ...f, previousId: e.target.value })}
            >
              <option value="">{ko.previousNone}</option>
              {previousChoices.map((p) => (
                <option key={p.id} value={p.id}>{`${p.name} · ${showDate(p.startDate)} ~ ${showDate(p.endDate)}`}</option>
              ))}
            </select>
          </div>
        )}
      </div>

      {foreign && (
        <fieldset className="contract-form__fx">
          <legend>{ko.fxLegend}</legend>
          <div className="contract-form__fx-row">
            <label className="inline-check" title={ko.fxAutoTitle}>
              <input
                type="checkbox" checked={f.fxAuto}
                onChange={(e) => setF({ ...f, fxAuto: e.target.checked })}
              />
              {ko.fxAutoLabel}
            </label>
            {/* 기준일 · 값 태그 — 7일 넘은 고시 · 고시 없음은 그때만 붉은 오류 한 줄(저장 때와 같은 문장) */}
            {f.fxAuto && fxShown && !fxShown.blocked && fxShown.rate && fxShown.on && (
              <span className="tag tag--quiet tnum" title={ko.fxTagTitle(showDate(fxShown.on))}>
                {ko.fxTag(showDate(fxShown.baseDay), rateText(fxShown.rate))}
              </span>
            )}
          </div>
          {f.fxAuto && fxShown?.blocked && <p className="field-error">{fxShown.blocked}</p>}
          {f.fxAuto ? null : (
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
                    onChange={(e) => {
                      const plans = { ...planBy, [s.id]: e.target.value }
                      setPlanBy(plans)
                      retarget(softwareIds, plans)
                    }}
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

/**
 * 갱신 두 막대(리뷰 R-305, screens 계약 13-374 ③ · 기준 그림 infographic-1226/contract.png) — 앞 계약 · 이 계약 기간을 날 수 비율로 나란히,
 * 이 계약 막대에 갱신일 주황 핀(`title`). 머리 설명 문단 대신이고, 채운 칸 목록은 "앞 계약에서 채운 칸 7" 태그 `title`.
 * 이 계약 쪽은 폼 값을 그대로 따라간다(날짜를 고치면 막대도 바뀐다).
 */
function RenewBars({ renew, startDate, endDate, months, renewDate }: {
  renew: RenewDraftDto; startDate: string; endDate: string; months: number; renewDate: string
}) {
  const prev = renew.previous
  const prevMonths = autoContractMonths(prev.startDate, prev.endDate)
  const ready = DAY_RE.test(startDate) && DAY_RE.test(endDate) && endDate >= startDate
  const days = (a: string, b: string) => Math.max(daysBetween(a, b) + 1, 1)
  const prevDays = days(prev.startDate, prev.endDate)
  const curDays = ready ? days(startDate, endDate) : prevDays
  const pin = ready && DAY_RE.test(renewDate) && renewDate >= startDate && renewDate <= endDate
    ? (daysBetween(startDate, renewDate) / Math.max(curDays - 1, 1)) * 100
    : null
  const fields = ko.renewFilledFields.join(' · ')
  const label = ko.renewBarsLabel(
    `${showDate(prev.startDate)} ~ ${showDate(prev.endDate)}`, prevMonths,
    ready ? `${showDate(startDate)} ~ ${showDate(endDate)}` : '—', months,
    pin !== null ? showDate(renewDate) : null,
  )
  return (
    <div className="renew-bars">
      <p className="renew-bars__head">
        <span>{ko.renewBarsHead}</span>
        <span className="tag tag--quiet" title={ko.renewFilledTitle(fields)}>{ko.renewFilled(ko.renewFilledFields.length)}</span>
      </p>
      <div className="renew-bars__track" role="img" aria-label={label}>
        <div className="renew-bars__part" style={{ flexGrow: prevDays }}>
          <span className="renew-bars__name">{ko.renewBarPrev(prevMonths)}</span>
          <span className="renew-bars__bar renew-bars__bar--prev" />
          <span className="renew-bars__day tnum">{showDate(prev.startDate)}</span>
        </div>
        <div className="renew-bars__part" style={{ flexGrow: curDays }}>
          <span className="renew-bars__name renew-bars__name--cur">{ko.renewBarThis(months)}</span>
          <span className="renew-bars__bar renew-bars__bar--cur">
            {pin !== null && <span className="renew-bars__pin" style={{ left: `${pin}%` }} title={ko.renewPinTitle(showDate(renewDate))} />}
          </span>
          <span className="renew-bars__days tnum">
            <span>{ready ? showDate(startDate) : '—'}</span>
            <span>{ready ? showDate(endDate) : ''}</span>
          </span>
        </div>
      </div>
    </div>
  )
}
