'use client'

import { Fragment, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import type { DuplicateAssetDto } from '@/core/domain/errors'
import type { AttrDefDto } from '@/modules/classification/reads'
import type { AssetDetailDto } from '../dto'
import { ko } from '../locales/ko'
import { domainCheckText, managerText } from '@/core/locales/ko'
import { DOMAIN_EXPIRES_KEY, DOMAIN_KEYS, autoKeysOf } from '@/core/domain/domain-check'
import { OS_DETAIL_MAX } from '@/core/domain/asset/os-detail'
import { openOs, osSubmit, withDetail, type OsPick, type OsProductChoice } from '@/core/domain/os-choice'
import { OsPickFields, osDetailHint } from '@/core/ui/os-pick'
import { showDate } from '@/core/ui/date'
import { PersonPick } from '@/core/ui/person-pick'
import { DateInput } from '@/core/ui/date-input'
import { AcquiredOnBridge, AssetNewFieldErrorContext } from '@/core/ui/asset-new-bridge'
import { eolPrefill } from '../rules'
import { assetHref, assetListHref } from '@/core/ui/links'
import { FormGuard } from '@/core/ui/leave-guard'

/** `lifeYears` — 분류 내용연수(상위에서 물려받은 값, 등록에서만). 취득일과 함께 내용연수 만료를 미리 채운다(13-198) */
type ClassOpt = { id: string; name: string; code: string; lifeYears?: number | null }

/** 등록과 수정이 같은 폼을 쓴다. 입력칸 구성이 분류에 달려 있어 한 곳에 둔다. */
/** 설치 위치 속성 열쇠(03-flows 23 · 26, 리뷰 R-268) — service `INSTALL_LOCATION_KEY` 와 같다 */
const INSTALL_LOCATION_ATTR = 'install_location'

/** 보호설비 마지막 점검일 열쇠(03-flows 23 · 26, 리뷰 R-269) — 정기 점검 완료가 채우는 자동값 */
const LAST_INSPECTED_KEY = 'last_inspected'

export function AssetForm({
  locale, classes, asset, defs, managerSource = null, hiddenAttrKeys = [], locations = [], noClass, osChoices = [], children,
}: {
  locale: string
  /** OS 선택지(docs/screens/lifecycle.md "OS 선택", 13-450 · 리뷰 R-420) — 비었으면 지금처럼 세 칸을 직접 입력한다 */
  osChoices?: readonly OsProductChoice[]
  /**
   * 등록에서만(13-396 ③ · 리뷰 R-344) — 분류 없이 저장을 누를 때의 확인 한 줄과 등록된 분류가 없을 때의 "분류 추가" 링크.
   * `gen` 은 자산번호 양식이 `{분류}` 로 시작하는지, `addHref` 는 분류 수정 권한이 있을 때만 온다(없으면 링크 없이 글만)
   */
  noClass?: { gen: boolean; addHref: string | null }
  /** 설치 위치 목록의 이름(03-flows 26 · 리뷰 R-268) — 하나라도 있으면 속성 `install_location` 칸이 자유 글 대신 선택 칸 */
  locations?: readonly string[]
  classes: ClassOpt[]
  /** 수정일 때만 들어온다. */
  asset?: AssetDetailDto
  defs: AttrDefDto[]
  /** 화면에서 내린 속성 — PC 관리 프로그램을 연동하면 `disk_enc`(13-278). 값은 그대로 들고 간다(attrs 를 통째로 보낸다) */
  hiddenAttrKeys?: readonly string[]
  /**
   * 관리 책임자로 고를 수 있는 사람 — **최고 관리자에게만** 온다(03-flows 21 "자산 등록 · 수정 칸에서 지정할 때", 리뷰 R-53). 없으면
   * 고르기 칸을 그리지 않는다. 서버도 최고 관리자가 아니면 그 값을 거절한다 — 칸을 숨긴 것만으로 막지 않는다.
   */
  /** 관리 책임자 후보 주소(검색형 사람 선택, 13-362 · 리뷰 R-280) — 지정할 수 있을 때만. 없으면 칸이 없다 */
  managerSource?: string | null
  /**
   * 등록 칸 안의 위 층 조각(core 의 자리 `asset.new` — cost 의 "취득일", 03-decisions 13-198 · 리뷰 R-112). 이 화면은 조각을 모르고,
   * 조각이 폼에 실은 `extra.<모듈 id>` 값만 함께 보낸다. 적은 취득일은 `AcquiredOnBridge` 로 받아 내용연수 만료를 미리 채운다
   */
  children?: ReactNode
}) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  // 조각의 칸이 틀렸을 때 — 400 의 `field` 와 몇 번째 오류인지(13-427 · R-384). 조각이 자기 칸이면 표시 · 초점을 맡는다
  const [fieldError, setFieldError] = useState<{ field: string | null; seq: number }>({ field: null, seq: 0 })
  // 자산번호 · 시리얼이 겹쳤다 — 409 가 실어 온 기존 자산(리뷰 R-65 다). 안내 줄 아래 "기존 자산으로 이동" · "그대로 편집"
  const [dup, setDup] = useState<DuplicateAssetDto | null>(null)
  const [classId, setClassId] = useState(asset?.classId ?? '')
  // 분류 없이 저장을 누름(13-396 ③) — 한 줄과 버튼 이름을 바꾸고, 바뀐 이름이 그려진 뒤의 제출만 저장한다(Enter 연타로 확인 없이 저장되지 않게)
  const [noClassAsk, setNoClassAsk] = useState(false)
  const noClassArmed = useRef(false)
  useEffect(() => { noClassArmed.current = noClassAsk }, [noClassAsk])
  const noClassWarnId = useId()
  const asking = !!noClass && noClassAsk && !classId
  const [attrDefs, setAttrDefs] = useState<AttrDefDto[]>(defs)
  const shownDefs = attrDefs.filter((d) => !hiddenAttrKeys.includes(d.key))
  const [attrs, setAttrs] = useState<Record<string, unknown>>(asset?.attrs ?? {})
  // 도메인 · 인증서 자동 확인(03-flows 33 · R-237) — 분류에 두 날짜 속성이 있을 때만. 켜면 자동 칸은 글자, 끄면 마지막 값을 채운 입력 칸
  const [domainAuto, setDomainAuto] = useState(asset?.domainCheck?.auto ?? true)
  const domainKeys = shownDefs.filter((d) => (DOMAIN_KEYS as readonly string[]).includes(d.key)).map((d) => d.key)
  const domainRdap = asset?.classId === (classId || null) ? asset?.domainCheck?.rdap ?? null : null
  const autoKeys = autoKeysOf({ keys: domainKeys, auto: domainAuto, rdap: domainRdap })
  // 수정에서만 — 자산번호를 직접 고치거나, 분류를 바꿨을 때 새 번호를 받는다(03-flows "자산번호를 바꿀 때").
  const [assetNo, setAssetNo] = useState(asset?.assetNo ?? '')
  const [reissue, setReissue] = useState(false)
  const classChanged = Boolean(asset) && (classId || null) !== (asset?.classId ?? null)
  const noTyped = Boolean(asset) && assetNo.trim() !== asset?.assetNo
  // 관리 책임자 고르기 — 비우면 등록은 "나중에 지정", 수정은 "바꾸지 않음". 수정에서 사람을 고르면 사유가 필수다(상세의 "변경" 과 같다)
  // 교체 안 함 — 수정에서만(리뷰 R-99). 등록은 늘 꺼진 채로 만든다
  const [noReplace, setNoReplace] = useState(asset?.noReplace ?? false)
  const [managerId, setManagerId] = useState('')
  const [managerReason, setManagerReason] = useState('')
  // 지금 맡은 사람 · 대기 중인 사람은 후보에서 뺀다 — 골라도 바뀌는 것이 없다
  const managerSkip = [asset?.manager?.id, asset?.managerPending?.id].filter((v): v is string => Boolean(v))
  const [f, setF] = useState({
    name: asset?.name ?? '',
    serial: asset?.serial ?? '',
    model: asset?.model ?? '',
    osProduct: asset?.osProduct ?? '',
    osDetail: asset?.osDetail ?? '',
    osRelease: asset?.osRelease ?? '',
    osEdition: asset?.osEdition ?? '',
    warrantyUntil: asset?.warrantyUntil ?? '',
    eolUntil: asset?.eolUntil ?? '',
  })
  // OS 선택(13-450 · R-420) — 연 상태를 남겨 두고, OS 를 변경하지 않은 저장은 저장된 글자를 그대로 보낸다(flows/eol "OS 를 변경하지 않은 저장")
  const storedOs = { osProduct: asset?.osProduct ?? null, osRelease: asset?.osRelease ?? null, osEdition: asset?.osEdition ?? null }
  const [openedOs] = useState<OsPick>(() => openOs(osChoices, storedOs))
  const [os, setOs] = useState<OsPick>(openedOs)
  const picking = osChoices.length > 0
  // 내용연수 만료 미리 채움(13-198) — 분류 · 취득일이 모두 있으면 취득일 + 분류 연수. 사람이 칸을 고친 뒤에는 다시 채우지 않는다.
  // 취득일 칸이 없는 사람(조각이 그려지지 않음)은 취득일이 오지 않아 채우지 않는다
  const [acquiredOn, setAcquiredOn] = useState('')
  const [eolTouched, setEolTouched] = useState(false)
  // 채운 횟수 — 날짜 칸을 새로 그려 글자를 채운 값으로 맞춘다(DateInput 의 "밖에서 채우기")
  const [eolFills, setEolFills] = useState(0)
  function prefill(nextClassId: string, nextAcquiredOn: string) {
    const years = classes.find((c) => c.id === nextClassId)?.lifeYears ?? null
    const v = eolPrefill({ acquiredOn: nextAcquiredOn, years, touched: eolTouched })
    if (v === null || v === f.eolUntil) return
    setF((prev) => ({ ...prev, eolUntil: v }))
    setEolFills((n) => n + 1)
  }

  /** 분류를 고르면 그 분류의 입력칸을 가져온다 — docs/screens.md. */
  async function pickClass(next: string) {
    setClassId(next)
    setNoClassAsk(false)
    if (!asset) prefill(next, acquiredOn)
    if (!next) { setAttrDefs([]); return }
    const res = await fetch(`/api/classification/attr-defs?classId=${next}`)
    setAttrDefs(res.ok ? await res.json() : [])
  }

  /** 겹친 칸 — 고칠 칸임을 읽어 주고 안내 줄과 잇는다(aria-invalid · aria-describedby) */
  function dupMark(field: DuplicateAssetDto['field']) {
    return dup?.field === field ? { 'aria-invalid': true, 'aria-describedby': 'asset-form-error' } : {}
  }

  /** "그대로 편집" — 겹친 칸으로 초점을 옮기고 글자를 골라 둔다. 안내 줄은 남긴다 */
  function keepEditing() {
    if (!dup) return
    const el = document.getElementById(dup.field)
    if (el instanceof HTMLInputElement) { el.focus(); el.select() }
  }

  function setAttr(key: string, v: unknown) {
    setAttrs((prev) => ({ ...prev, [key]: v }))
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (noClass && !asset && !classId && !noClassArmed.current) { setNoClassAsk(true); return }
    setBusy(true); setError(''); setDup(null)
    const extra = asset ? undefined : extrasOf(e.currentTarget as HTMLFormElement)
    const body = {
      name: f.name,
      serial: f.serial.trim() || null,
      classId: classId || null,
      attrs,
      model: f.model.trim() || null,
      ...(picking
        ? osSubmit(openedOs, os, storedOs)
        : { osProduct: f.osProduct.trim() || null, osRelease: f.osRelease.trim() || null, osEdition: f.osEdition.trim() || null }),
      osDetail: f.osDetail.trim() || null,
      warrantyUntil: f.warrantyUntil || null,
      eolUntil: f.eolUntil || null,
      ...(managerId ? { manager: { personId: managerId, ...(asset ? { reason: managerReason } : {}) } } : {}),
      ...(extra ? { extra } : {}),
      ...(domainKeys.length > 0 ? { domainAuto } : {}),
      ...(asset
        ? {
            version: asset.version,
            noReplace,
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
      const j: { message?: string; duplicate?: DuplicateAssetDto; field?: string } = await res.json().catch(() => ({ message: ko.failed }))
      setError(j.message ?? ko.failed)
      setDup(j.duplicate ?? null)
      setFieldError((prev) => ({ field: j.field ?? null, seq: prev.seq + 1 }))
      return
    }
    const id = asset ? asset.id : (await res.json()).id
    router.push(assetHref(locale, id))
    router.refresh()
  }

  /** OS 상세 버전(screens/lifecycle "OS 상세 버전", 13-444 · R-414) — 영문이 섞이므로 inputmode 를 주지 않는다. 기록일은 서버가 정한다 */
  function osDetailField(placeholder: string | undefined, onChange: (v: string) => void) {
    return (
      <div>
        <label htmlFor="osDetail">{ko.fieldOsDetail}</label>
        <input id="osDetail" value={f.osDetail} maxLength={OS_DETAIL_MAX} placeholder={placeholder}
          autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false}
          onChange={(e) => onChange(e.target.value)} />
      </div>
    )
  }

  return (
    <form className="asset-form" onSubmit={submit}>
      <FormGuard />
      <div className="asset-form__grid">
        {asset && (
          <div>
            <label htmlFor="assetNo">{ko.fieldAssetNo}</label>
            <input id="assetNo" value={assetNo} required maxLength={60} {...dupMark('assetNo')}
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
          {noClass && classes.length === 0 && (
            <p className="form-help">
              {ko.noClassList}
              {noClass.addHref && <> <Link className="asset-form__class-add" href={noClass.addHref}>{ko.noClassAdd}</Link></>}
            </p>
          )}
          {asking && <p id={noClassWarnId} className="field-warn" role="alert">{ko.noClassWarn(noClass.gen)}</p>}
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
          <input id="serial" value={f.serial} maxLength={120} {...dupMark('serial')}
            onChange={(e) => setF({ ...f, serial: e.target.value })} />
        </div>
        <div>
          <label htmlFor="model">{ko.fieldModel}</label>
          <input id="model" value={f.model} maxLength={120}
            onChange={(e) => setF({ ...f, model: e.target.value })} />
        </div>
        {picking ? (
          <OsPickFields choices={osChoices} pick={os} onPick={setOs} detail={f.osDetail}
            onDetail={(v) => setF((prev) => ({ ...prev, osDetail: v }))}
            ids={{ product: 'osProduct', release: 'osRelease', edition: 'osEdition' }}
            labels={{ product: ko.fieldOsProduct, release: ko.fieldOsRelease, edition: ko.fieldOsEdition }}
            detailSlot={osDetailField(osDetailHint(os), (v) => { setF({ ...f, osDetail: v }); setOs(withDetail(osChoices, os, v)) })} />
        ) : (
          // 종료일 표가 비어 있음 — 선택 칸 없이 지금의 입력 칸 세 개(screens/lifecycle "OS 선택")
          <>
            <div>
              <label htmlFor="osProduct">{ko.fieldOsProduct}</label>
              <input id="osProduct" value={f.osProduct} maxLength={60} placeholder="macos / windows / ubuntu"
                onChange={(e) => setF({ ...f, osProduct: e.target.value })} />
            </div>
            {osDetailField(ko.osDetailPlaceholder, (v) => setF({ ...f, osDetail: v }))}
            <div>
              <label htmlFor="osRelease">{ko.fieldOsRelease}</label>
              <input id="osRelease" value={f.osRelease} maxLength={60} placeholder="26 / 11-25h2"
                onChange={(e) => setF({ ...f, osRelease: e.target.value })} />
            </div>
            <div>
              <label htmlFor="osEdition">{ko.fieldOsEdition}</label>
              <input id="osEdition" value={f.osEdition} maxLength={60} placeholder="home / pro"
                onChange={(e) => setF({ ...f, osEdition: e.target.value })} />
            </div>
          </>
        )}
        {!asset && children && (
          // 등록 칸 안의 조각 — 취득일(cost). 날짜 칸 차례(취득일 → 무상 수리 만료 → 내용연수 만료)에 둔다
          <AcquiredOnBridge.Provider value={(iso) => { setAcquiredOn(iso); prefill(classId, iso) }}>
            <AssetNewFieldErrorContext.Provider value={{ ...fieldError, describedBy: 'asset-form-error', clear: () => setError('') }}>
              {children}
            </AssetNewFieldErrorContext.Provider>
          </AcquiredOnBridge.Provider>
        )}
        <div>
          <label htmlFor="warranty">{ko.fieldWarranty}</label>
          <DateInput id="warranty" value={f.warrantyUntil} onChange={(v) => setF({ ...f, warrantyUntil: v })} />
        </div>
        <div>
          <label htmlFor="eol">{ko.fieldEol}</label>
          <DateInput key={eolFills} id="eol" value={f.eolUntil} onChange={(v) => { setEolTouched(true); setF({ ...f, eolUntil: v }) }} />
        </div>
        {asset && (
          <div>
            <label className="inline-check">
              <input id="noReplace" type="checkbox" checked={noReplace} aria-describedby="noReplace-help"
                onChange={(e) => setNoReplace(e.target.checked)} />
              {ko.noReplace}
            </label>
            <p className="form-help" id="noReplace-help">{ko.noReplaceHelp}</p>
          </div>
        )}
        {managerSource && (
          // 관리 책임자(03-decisions 13-98 · 리뷰 R-53) — 고른 사람이 이관을 확인해야 맡는다. 설명 글은 칸에 aria-describedby 로 잇는다.
          // 수정 칸의 지금 값은 고르기 칸 위 한 줄(screens 자산 등록 · 수정 관리 책임자 표, 리뷰 R-80 나) — 칸 아래는 도움말 한 줄
          <div className="asset-form__manager">
            <label htmlFor="manager">{managerText.label}</label>
            {asset && <p className="form-help asset-form__now" id="manager-now">{ko.formManagerNow(asset.manager?.name ?? null, asset.managerPending?.name ?? null)}</p>}
            <PersonPick
              id="manager" source={managerSource} value={null} skip={managerSkip} label={managerText.label}
              emptyLabel={asset ? ko.formManagerKeep : ko.formManagerLater}
              describedBy={asset ? 'manager-now manager-help' : 'manager-help'}
              onChange={(p) => setManagerId(p?.id ?? '')}
            />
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

      {shownDefs.length > 0 && (
        <>
          <h2 className="asset-form__sub">{ko.attrsTitle}</h2>
          <div className="asset-form__grid">
            {shownDefs.map((d) => {
              const id = `attr-${d.key}`
              const v = attrs[d.key]
              const auto = autoKeys.includes(d.key)
              // RDAP 없는 도메인 — 도메인 만료일만 직접 입력(라벨 title)
              const manualTitle = domainAuto && d.key === DOMAIN_EXPIRES_KEY && domainRdap === false ? domainCheckText.noRdap : undefined
              return (
                <Fragment key={d.key}>
                {d.key === domainKeys[0] && (
                  // 두 날짜 칸 바로 위 한 줄(설명 문장 없음 — 대상은 title)
                  <div className="asset-form__auto-row">
                    <label className="inline-check" title={domainCheckText.autoTitle}>
                      <input id="domainAuto" type="checkbox" checked={domainAuto} onChange={(e) => setDomainAuto(e.target.checked)} />
                      {domainCheckText.auto}
                    </label>
                  </div>
                )}
                <div>
                  <label htmlFor={auto || d.key === LAST_INSPECTED_KEY ? undefined : id} title={manualTitle}>
                    {d.label}{d.required && ' *'}
                    {d.inherited && <span className="tag">{ko.inheritedTag}</span>}
                  </label>
                  {d.key === LAST_INSPECTED_KEY ? (
                    // 보호설비 마지막 점검일 — 자동값(정기 점검 완료가 채운다). 입력 칸 없이 글자, 저장도 받지 않는다(service keepAutoAttrs)
                    <p className="asset-form__auto-value" id={id} title={ko.inspect.sourceTitle}>
                      {showDate(typeof v === 'string' ? v : null)}
                    </p>
                  ) : auto ? (
                    // 켜짐 — 입력 칸 대신 글자. 저장도 이 칸의 값을 받지 않는다(service keepAutoAttrs)
                    <p className="asset-form__auto-value" id={id}
                      title={domainCheckText.sourceTitle(asset?.domainCheck?.checkedAt ? showDate(asset.domainCheck.checkedAt) : null)}>
                      {showDate(typeof v === 'string' ? v : null, { empty: domainCheckText.notYetValue })}
                    </p>
                  ) : d.key === INSTALL_LOCATION_ATTR && locations.length > 0 ? (
                    <select id={id} value={(v as string) ?? ''} required={d.required}
                      onChange={(e) => setAttr(d.key, e.target.value)}>
                      <option value="">—</option>
                      {locations.map((o) => <option key={o} value={o}>{o}</option>)}
                    </select>
                  ) : d.type === 'select' ? (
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
                </Fragment>
              )
            })}
          </div>
        </>
      )}

      {error && <p className="asset-form__error" id="asset-form-error" role="alert">{error}</p>}
      {dup && (
        // 겹친 자산 — 그 자산으로 갈지, 이 칸을 고칠지(screens "자산 등록·수정", 리뷰 R-65 다). 폐기한 자산이어도 상세로 간다
        <div className="asset-form__dup">
          {/* 겹친 기존 자산으로 가기는 입력한 값을 쓰지 않겠다는 선택 — [취소] 와 같이 묻지 않는다(rulebook 04-ui "저장하지 않은 입력") */}
          <Link className="btn" href={assetHref(locale, dup.id)} data-leave-ok>{ko.dupGoExisting} · {dup.assetNo}</Link>
          <button type="button" className="btn" onClick={keepEditing}>{ko.dupKeepEditing}</button>
        </div>
      )}

      <div className="asset-form__buttons">
        {/* 초점이 남는 버튼이 경고 한 줄을 설명으로 읽게 한다 — 보일 때만 연결(MWG select-menu-interaction "aria-describedby only while … shown") */}
        <button type="submit" className="btn btn--primary" disabled={busy} aria-describedby={asking ? noClassWarnId : undefined}>{asking ? ko.noClassSave : ko.save}</button>
        <button type="button" className="btn" disabled={busy}
          onClick={() => router.push(asset ? assetHref(locale, asset.id) : assetListHref(locale))}>
          {ko.cancel}
        </button>
      </div>
    </form>
  )
}

/**
 * 폼 안의 `extra.<모듈 id>` 이름 칸을 모은다 — 위 층 모듈의 조각(`asset.new`)이 적은 값을 실어 둔 숨은 칸이다(03-decisions 13-198).
 * 값은 JSON 문자열이고 이 화면은 뜻을 모른다. 읽을 수 없는 값은 그대로 보내 서버의 갈고리가 막게 한다(직무 추가 칸과 같다)
 */
function extrasOf(form: HTMLFormElement): Record<string, unknown> | undefined {
  const out: Record<string, unknown> = {}
  for (const [name, value] of new FormData(form)) {
    if (!name.startsWith('extra.') || typeof value !== 'string') continue
    try { out[name.slice('extra.'.length)] = JSON.parse(value) } catch { out[name.slice('extra.'.length)] = value }
  }
  return Object.keys(out).length > 0 ? out : undefined
}
