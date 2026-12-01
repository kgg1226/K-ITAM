'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import type { AttrDefDto } from '@/modules/classification/reads'
import type { AssetDetailDto, ManagerCandidateDto } from '../dto'
import { ko } from '../locales/ko'
import { managerText } from '@/core/locales/ko'
import { personOptionLabel } from '@/core/domain/person-sub'
import { DateInput } from '@/core/ui/date-input'
import { assetHref, assetListHref } from '@/core/ui/links'

type ClassOpt = { id: string; name: string; code: string }

/** 등록과 수정이 같은 폼을 쓴다. 입력칸 구성이 분류에 달려 있어 한 곳에 둔다. */
export function AssetForm({
  locale, classes, asset, defs, managerCandidates = null,
}: {
  locale: string
  classes: ClassOpt[]
  /** 수정일 때만 들어온다. */
  asset?: AssetDetailDto
  defs: AttrDefDto[]
  /**
   * 관리 책임자로 고를 수 있는 사람 — **최고 관리자에게만** 온다(03-flows 21 "자산 등록 · 수정 칸에서 지정할 때", 리뷰 R-53). 없으면
   * 고르기 칸을 그리지 않는다. 서버도 최고 관리자가 아니면 그 값을 거절한다 — 칸을 숨긴 것만으로 막지 않는다.
   */
  managerCandidates?: ManagerCandidateDto[] | null
}) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [classId, setClassId] = useState(asset?.classId ?? '')
  const [attrDefs, setAttrDefs] = useState<AttrDefDto[]>(defs)
  const [attrs, setAttrs] = useState<Record<string, unknown>>(asset?.attrs ?? {})
  // 수정에서만 — 자산번호를 직접 고치거나, 분류를 바꿨을 때 새 번호를 받는다(03-flows "자산번호를 바꿀 때").
  const [assetNo, setAssetNo] = useState(asset?.assetNo ?? '')
  const [reissue, setReissue] = useState(false)
  const classChanged = Boolean(asset) && (classId || null) !== (asset?.classId ?? null)
  const noTyped = Boolean(asset) && assetNo.trim() !== asset?.assetNo
  // 관리 책임자 고르기 — 비우면 등록은 "나중에 지정", 수정은 "바꾸지 않음". 수정에서 사람을 고르면 사유가 필수다(상세의 "변경" 과 같다)
  const [managerId, setManagerId] = useState('')
  const [managerReason, setManagerReason] = useState('')
  // 지금 맡은 사람 · 대기 중인 사람은 고르기에서 뺀다 — 골라도 바뀌는 것이 없다
  const managerChoices = (managerCandidates ?? []).filter((c) => c.id !== asset?.manager?.id && c.id !== asset?.managerPending?.id)
  const [f, setF] = useState({
    name: asset?.name ?? '',
    serial: asset?.serial ?? '',
    model: asset?.model ?? '',
    osProduct: asset?.osProduct ?? '',
    osRelease: asset?.osRelease ?? '',
    osEdition: asset?.osEdition ?? '',
    warrantyUntil: asset?.warrantyUntil ?? '',
    eolUntil: asset?.eolUntil ?? '',
  })

  /** 분류를 고르면 그 분류의 입력칸을 가져온다 — docs/screens.md. */
  async function pickClass(next: string) {
    setClassId(next)
    if (!next) { setAttrDefs([]); return }
    const res = await fetch(`/api/classification/attr-defs?classId=${next}`)
    setAttrDefs(res.ok ? await res.json() : [])
  }

  function setAttr(key: string, v: unknown) {
    setAttrs((prev) => ({ ...prev, [key]: v }))
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true); setError('')
    const body = {
      name: f.name,
      serial: f.serial.trim() || null,
      classId: classId || null,
      attrs,
      model: f.model.trim() || null,
      osProduct: f.osProduct.trim() || null,
      osRelease: f.osRelease.trim() || null,
      osEdition: f.osEdition.trim() || null,
      warrantyUntil: f.warrantyUntil || null,
      eolUntil: f.eolUntil || null,
      ...(managerId ? { manager: { personId: managerId, ...(asset ? { reason: managerReason } : {}) } } : {}),
      ...(asset
        ? {
            version: asset.version,
            // 바꾼 것만 보낸다. 새 번호는 분류를 바꿨고 번호를 직접 고치지 않았을 때만.
            ...(noTyped ? { assetNo: assetNo.trim() } : {}),
            ...(classChanged && reissue && !noTyped ? { reissueAssetNo: true } : {}),
          }
        : {}),
    }
    const res = await fetch(
      asset ? `/api/lifecycle/assets/${asset.id}` : '/api/lifecycle/assets',
      {
        method: asset ? 'PATCH' : 'POST',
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
    const id = asset ? asset.id : (await res.json()).id
    router.push(assetHref(locale, id))
  }

  return (
    <form className="asset-form" onSubmit={submit}>
      <div className="asset-form__grid">
        {asset && (
          <div>
            <label htmlFor="assetNo">{ko.fieldAssetNo}</label>
            <input id="assetNo" value={assetNo} required maxLength={60}
              onChange={(e) => setAssetNo(e.target.value)} />
            {noTyped && <p className="form-help">{ko.assetNoHelp}</p>}
          </div>
        )}
        <div>
          <label htmlFor="class">{ko.fieldClass}</label>
          <select id="class" value={classId} onChange={(e) => pickClass(e.target.value)}>
            <option value="">—</option>
            {classes.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.code})</option>)}
          </select>
          {classChanged && (
            <div className="asset-form__reissue">
              <label className="inline-check">
                <input type="checkbox" checked={reissue && !noTyped} disabled={noTyped}
                  onChange={(e) => setReissue(e.target.checked)} />
                {ko.reissueAssetNo}
              </label>
              <p className="form-help">{noTyped ? ko.reissueBlocked : ko.reissueHelp}</p>
            </div>
          )}
        </div>
        <div>
          <label htmlFor="name">{ko.fieldName}</label>
          <input id="name" value={f.name} required maxLength={120}
            onChange={(e) => setF({ ...f, name: e.target.value })} />
        </div>
        <div>
          <label htmlFor="serial">{ko.fieldSerial}</label>
          <input id="serial" value={f.serial}
            onChange={(e) => setF({ ...f, serial: e.target.value })} />
        </div>
        <div>
          <label htmlFor="model">{ko.fieldModel}</label>
          <input id="model" value={f.model}
            onChange={(e) => setF({ ...f, model: e.target.value })} />
        </div>
        <div>
          <label htmlFor="osProduct">{ko.fieldOsProduct}</label>
          <input id="osProduct" value={f.osProduct} placeholder="macos / windows / ubuntu"
            onChange={(e) => setF({ ...f, osProduct: e.target.value })} />
        </div>
        <div>
          <label htmlFor="osRelease">{ko.fieldOsRelease}</label>
          <input id="osRelease" value={f.osRelease} placeholder="26 / 11-25h2"
            onChange={(e) => setF({ ...f, osRelease: e.target.value })} />
        </div>
        <div>
          <label htmlFor="osEdition">{ko.fieldOsEdition}</label>
          <input id="osEdition" value={f.osEdition} placeholder="home / pro"
            onChange={(e) => setF({ ...f, osEdition: e.target.value })} />
        </div>
        <div>
          <label htmlFor="warranty">{ko.fieldWarranty}</label>
          <DateInput id="warranty" value={f.warrantyUntil} onChange={(v) => setF({ ...f, warrantyUntil: v })} />
        </div>
        <div>
          <label htmlFor="eol">{ko.fieldEol}</label>
          <DateInput id="eol" value={f.eolUntil} onChange={(v) => setF({ ...f, eolUntil: v })} />
        </div>
        {managerCandidates && (
          // 관리 책임자(03-decisions 13-98 · 리뷰 R-53) — 고른 사람이 이관을 확인해야 맡는다. 설명 글은 칸에 aria-describedby 로 잇는다
          <div className="asset-form__manager">
            <label htmlFor="manager">{managerText.label}</label>
            <select
              id="manager" value={managerId} onChange={(e) => setManagerId(e.target.value)}
              aria-describedby={asset ? 'manager-now manager-help' : 'manager-help'}
            >
              <option value="">{asset ? ko.formManagerKeep : ko.formManagerLater}</option>
              {managerChoices.map((c) => <option key={c.id} value={c.id}>{personOptionLabel(c)}</option>)}
            </select>
            {asset && <p className="form-help" id="manager-now">{ko.formManagerNow(asset.manager?.name ?? null, asset.managerPending?.name ?? null)}</p>}
            <p className="form-help" id="manager-help">{ko.formManagerHelp}</p>
            {asset && managerId && (
              <div className="asset-form__manager-reason">
                <label htmlFor="manager-reason">{managerText.reason}</label>
                <input
                  id="manager-reason" required maxLength={200} autoComplete="off" value={managerReason}
                  placeholder={managerText.reasonPlaceholder} onChange={(e) => setManagerReason(e.target.value)}
                />
              </div>
            )}
          </div>
        )}
      </div>

      {attrDefs.length > 0 && (
        <>
          <h2 className="asset-form__sub">{ko.attrsTitle}</h2>
          <div className="asset-form__grid">
            {attrDefs.map((d) => {
              const id = `attr-${d.key}`
              const v = attrs[d.key]
              return (
                <div key={d.key}>
                  <label htmlFor={id}>
                    {d.label}{d.required && ' *'}
                    {d.inherited && <span className="tag">상위</span>}
                  </label>
                  {d.type === 'select' ? (
                    <select id={id} value={(v as string) ?? ''} required={d.required}
                      onChange={(e) => setAttr(d.key, e.target.value)}>
                      <option value="">—</option>
                      {(d.options ?? []).map((o) => <option key={o} value={o}>{o}</option>)}
                    </select>
                  ) : d.type === 'boolean' ? (
                    <input id={id} type="checkbox" checked={Boolean(v)}
                      onChange={(e) => setAttr(d.key, e.target.checked)} />
                  ) : d.type === 'date' ? (
                    // 날짜 속성도 날짜 칸 하나(03-decisions 13-57, 리뷰 R-40) — 값은 예전 날짜 칸과 같은 ISO(`2026-11-25`), 비우면 ''
                    <DateInput id={id} required={d.required} value={(v as string) ?? ''} onChange={(iso) => setAttr(d.key, iso)} />
                  ) : (
                    <input
                      id={id}
                      type={d.type === 'number' ? 'number' : 'text'}
                      value={(v as string | number) ?? ''}
                      required={d.required}
                      onChange={(e) =>
                        setAttr(d.key, d.type === 'number'
                          ? (e.target.value === '' ? null : Number(e.target.value))
                          : e.target.value)
                      }
                    />
                  )}
                </div>
              )
            })}
          </div>
        </>
      )}

      {error && <p className="asset-form__error" role="alert">{error}</p>}

      <div className="asset-form__buttons">
        <button type="submit" className="btn btn--primary" disabled={busy}>{ko.save}</button>
        <button type="button" className="btn" disabled={busy}
          onClick={() => router.push(asset ? assetHref(locale, asset.id) : assetListHref(locale))}>
          {ko.cancel}
        </button>
      </div>
    </form>
  )
}
