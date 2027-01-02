'use client'

// OS 선택 칸(docs/screens/lifecycle.md "OS 선택" · docs/screens/eol.md "설치 가능한 최신 OS 의 선택", 03-decisions 13-450 · 리뷰 R-420).
// 자산 등록 · 수정(OS · 버전 · 에디션, 사이에 상세 버전)과 모델별 설치 가능한 최신 OS(OS · 버전)가 함께 쓴다. 상태의 규칙은 core/domain/os-choice.

import { useRef, type ReactNode } from 'react'
import {
  detailMismatch, showsEdition, switchProduct, toFree, versionOf, withRelease, type OsPick, type OsProductChoice,
} from '@/core/domain/os-choice'
import { isOsEdition } from '@/core/domain/os-name'
import { osEditionText, osPickText } from '@/core/locales/ko'

const FREE = '__free'

export type OsPickIds = { product: string; release: string; edition?: string }
export type OsPickLabels = { product: string; release: string; edition?: string }

/**
 * 선택 칸 줄. 각 칸은 폼 격자의 칸 하나(`div`)다 — 부르는 쪽의 격자에 그대로 놓인다.
 * `detail` 은 OS 와 버전 사이의 칸(자산의 상세 버전). `edition` 라벨이 없으면 에디션 칸이 없다(설치 가능한 최신 OS).
 * 선택지가 비었으면 부르지 않는다 — 부르는 쪽이 지금의 입력 칸을 그린다(종료일 표가 비어 있음)
 */
export function OsPickFields({
  choices, pick, onPick, detail = '', onDetail, detailSlot, ids, labels, required = false,
}: {
  choices: readonly OsProductChoice[]
  pick: OsPick
  onPick: (next: OsPick) => void
  /** 상세 버전의 지금 값 — OS 를 선택하면 이 값으로 버전을 다시 선택한다 */
  detail?: string
  /** OS 를 다른 OS 로 변경해 상세 버전을 비우거나 다시 표시할 때 — 상세 버전 칸이 있는 화면만 */
  onDetail?: (detail: string) => void
  detailSlot?: ReactNode
  ids: OsPickIds
  labels: OsPickLabels
  required?: boolean
}) {
  const freeName = useRef<HTMLInputElement>(null)
  const free = pick.mode === 'free'
  const product = choices.find((c) => c.product === pick.product) ?? null
  const version = versionOf(choices, pick.product, pick.release)
  const mismatch = labels.edition ? detailMismatch(choices, pick, detail) : null
  const withEdition = !!labels.edition && showsEdition(choices, pick)
  const warnId = `${ids.release}-warn`

  function pickProduct(v: string) {
    if (v === FREE) {
      onPick(toFree(pick, detail))
      // 선택 칸 아래에 나타나는 OS 이름 칸으로 포커스를 이동한다 — 그려진 뒤에
      requestAnimationFrame(() => freeName.current?.focus())
      return
    }
    const next = switchProduct(choices, pick, v, detail)
    onPick(next.pick)
    if (next.detail !== detail) onDetail?.(next.detail)
  }

  return (
    <>
      <div>
        <label htmlFor={ids.product}>{labels.product}</label>
        <select id={ids.product} value={free ? FREE : pick.product} required={required}
          onChange={(e) => pickProduct(e.target.value)}>
          <option value="">{osPickText.none}</option>
          {choices.map((c) => <option key={c.product} value={c.product}>{c.name}</option>)}
          <option value={FREE}>{osPickText.free}</option>
        </select>
        {free && (
          <input ref={freeName} className="os-pick__name" aria-label={osPickText.freeName} value={pick.product}
            maxLength={60} required={required} onChange={(e) => onPick({ ...pick, product: e.target.value })} />
        )}
      </div>
      {detailSlot}
      <div>
        <label htmlFor={ids.release}>
          {labels.release}
          {pick.auto && <> <span className="tag tag--quiet">{osPickText.auto}</span></>}
        </label>
        {free ? (
          <input id={ids.release} value={pick.release} maxLength={60} required={required}
            onChange={(e) => onPick({ ...pick, release: e.target.value })} />
        ) : (
          <select id={ids.release} value={pick.release} disabled={!product} required={required}
            aria-describedby={mismatch ? warnId : undefined}
            onChange={(e) => onPick(withRelease(choices, pick, e.target.value))}>
            <option value="">{osPickText.none}</option>
            {product?.versions.map((v) => <option key={v.release} value={v.release}>{v.name}</option>)}
          </select>
        )}
        {mismatch && <p className="field-warn" id={warnId}>{osPickText.mismatch(mismatch.name)}</p>}
      </div>
      {withEdition && ids.edition && (
        <div>
          <label htmlFor={ids.edition}>{labels.edition}</label>
          {free ? (
            <input id={ids.edition} value={pick.edition} maxLength={60}
              onChange={(e) => onPick({ ...pick, edition: e.target.value })} />
          ) : (
            <select id={ids.edition} value={pick.edition} disabled={!version || version.editions.length === 0}
              onChange={(e) => onPick({ ...pick, edition: e.target.value })}>
              <option value="">{osPickText.none}</option>
              {version?.editions.map((ed) => (
                <option key={ed} value={ed}>{isOsEdition(ed) ? osEditionText[ed] : ed}</option>
              ))}
            </select>
          )}
        </div>
      )}
      {/* 에디션 구분이 없는 버전 — 칸을 표시하지 않고 자리만 남긴다. 맨 끝 칸이므로 뒤의 칸 위치가 변경되지 않는다 */}
      {!!labels.edition && !withEdition && <div className="os-pick__gap" aria-hidden="true" />}
    </>
  )
}

/** 상세 버전 칸 안의 글 — OS 에 따라 변경한다. 직접 입력은 없다 */
export function osDetailHint(pick: OsPick): string | undefined {
  if (pick.mode === 'free') return undefined
  return osPickText.detailHint[pick.product] ?? osPickText.detailHint.windows
}
