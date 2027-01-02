'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { isSendEnter } from '@/core/ui/enter-key'
import type { AttrEditDto, AttrType, UseCountDto } from '../dto'
import { ko } from '../locales/ko'
import { attrEditButtonId } from './attr-row-actions'
import { FormGuard } from '@/core/ui/leave-guard'

const TYPES: AttrType[] = ['text', 'number', 'select', 'date', 'boolean']

type Option = UseCountDto & { value: string }

/**
 * **속성 수정 칸**(리뷰 R-43, 03-decisions 13-60 · 13-69 · 13-95, 기준 그림 U5). 숫자는 모두 서버가 적용 범위에서 센 것이다 —
 * 이 칸은 막는 까닭을 미리 보일 뿐이고, 같은 검사를 service 가 저장할 때 다시 한다(동시에 다른 사람이 자산을 고칠 수 있다).
 *
 * - 키는 잠금(가져오기 · 내보내기의 열 이름). 타입은 값이 있는 자산이 있으면 잠금 — 그 수는 폐기를 넣어 센다.
 * - 필수로 바꿀 수 없으면 체크칸을 `aria-disabled` 로 두고 막는 문구를 `aria-describedby` 로 잇는다 — `disabled` 는 Tab 으로 닿지 않아
 *   왜 못 바꾸는지 들을 수 없다(Modern Web Guidance "accessibility" — disabled vs aria-disabled).
 * - 선택지 순서는 끌어 옮기지 않고 위 · 아래 단추로 바꾼다(키보드로 된다). 옮긴 뒤 초점은 그 선택지의 같은 단추에 남고, 결과는
 *   숨긴 `role=status` 한 곳이 한 번 읽는다(Modern Web Guidance "dynamic-sort" — 줄은 key 로 옮겨 다시 만들지 않는다).
 * - 열리면 초점을 제목으로, 닫히면 그 줄의 "수정" 으로 돌려준다(WCAG 2.4.3).
 */
export function AttrEdit({ data, closeHref, emptyHref }: {
  data: AttrEditDto
  /** 수정 칸을 닫은 표 주소 */
  closeHref: string
  /** 값이 빈 자산만 걸러진 자산 목록(`?attrEmpty=`) */
  emptyHref: string
}) {
  const { def } = data
  const router = useRouter()
  const head = useRef<HTMLHeadingElement>(null)
  const [label, setLabel] = useState(def.label)
  const [type, setType] = useState<AttrType>(def.type)
  const [required, setRequired] = useState(def.required)
  const [order, setOrder] = useState(String(def.order))
  const [options, setOptions] = useState<Option[]>(data.optionUse)
  const [newOption, setNewOption] = useState('')
  const [optionError, setOptionError] = useState('')
  // 순서를 바꾼 결과를 한 번만 읽는다 — 목록에 aria-live 를 걸면 옮겨진 줄마다 읽는다(Modern Web Guidance "dynamic-sort")
  const [moveNote, setMoveNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  // 위 · 아래로 옮긴 뒤 초점을 돌려줄 단추("값:up" · "값:down")
  const moved = useRef<string | null>(null)
  const buttons = useRef(new Map<string, HTMLButtonElement>())

  useEffect(() => {
    head.current?.focus()
    const back = attrEditButtonId(def.id)
    return () => document.getElementById(back)?.focus()
  }, [def.id])

  useEffect(() => {
    if (!moved.current) return
    const [value, dir] = [moved.current.slice(0, moved.current.lastIndexOf(':')), moved.current.slice(moved.current.lastIndexOf(':') + 1)]
    moved.current = null
    // 맨 위 · 맨 아래에 닿아 그 단추가 꺼졌으면 반대쪽 단추로
    const el = buttons.current.get(`${value}:${dir}`)
    ;(el && !el.disabled ? el : buttons.current.get(`${value}:${dir === 'up' ? 'down' : 'up'}`))?.focus()
  }, [options])

  const typeLocked = data.valued.total > 0
  const valuedText = ko.attrCount(data.valued.total, data.valued.disposed)
  // 필수로 바꿀 수 없다 — 이미 필수면 풀 수는 있다
  const blocked = !def.required && data.requiredBlock !== null

  function move(i: number, dir: 'up' | 'down') {
    const j = dir === 'up' ? i - 1 : i + 1
    if (j < 0 || j >= options.length) return
    const next = [...options]
    ;[next[i], next[j]] = [next[j]!, next[i]!]
    moved.current = `${options[i]!.value}:${dir}`
    setOptions(next)
    setMoveNote(ko.attrOptionMoved(options[i]!.value, j + 1, next.length))
  }

  function addOption() {
    const v = newOption.trim()
    if (!v) { setOptionError(ko.attrOptionBlank); return }
    if (options.some((o) => o.value === v)) { setOptionError(ko.attrOptionDup(v)); return }
    setOptions([...options, { value: v, total: 0, disposed: 0 }])
    setNewOption('')
    setOptionError('')
  }

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (type === 'select' && options.length === 0) { setError(ko.attrOptionNone); return }
    setBusy(true)
    setError('')
    const res = await fetch(`/api/classification/attr-defs/${def.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        version: def.version, label, required, order: Number(order),
        ...(type !== def.type ? { type } : {}),
        ...(type === 'select' ? { options: options.map((o) => o.value) } : {}),
      }),
    })
    setBusy(false)
    if (!res.ok) {
      const j = await res.json().catch(() => ({ message: ko.failed }))
      setError(j.message ?? ko.failed)
      return
    }
    router.push(closeHref, { scroll: false })
    router.refresh()
  }

  return (
    <form className="side-card attr-edit" onSubmit={save} aria-labelledby="attr-edit-title">
      <FormGuard />
      <div className="side-card__head">
        <h2 id="attr-edit-title" ref={head} tabIndex={-1}>
          {ko.attrEditTitle}{' '}<span className="side-card__sub">{def.label}</span>
        </h2>
        <Link className="side-card__close" href={closeHref} scroll={false} data-leave-ok aria-label={ko.attrEditClose}>×</Link>
      </div>

      {/* 정의된 곳 · 적용 범위(13-69) — 수는 폐기 제외(13-45 · 13-95 조건 2) */}
      <div className="attr-edit__where">
        <p>
          <strong>{ko.attrDefinedAt}</strong> {data.definedAt.name}
          {' · '}{ko.attrScope(data.definedAt.name, data.scopeNames, data.liveCount)}
        </p>
        {data.others.length > 0 && <p>{ko.attrOthers(data.others, def.key)}</p>}
        <p className="attr-edit__note">{ko.attrScopeNote}</p>
      </div>

      <div>
        <label htmlFor="attr-edit-label">{ko.labelLabel}</label>
        <input id="attr-edit-label" value={label} onChange={(e) => setLabel(e.target.value)} required maxLength={60} />
      </div>

      <div>
        <label htmlFor="attr-edit-key">{ko.keyLabel}</label>
        <div className="attr-edit__locked">
          <input id="attr-edit-key" value={def.key} readOnly aria-describedby="attr-edit-key-why" />
          <span aria-hidden="true">{ko.attrLocked}</span>
        </div>
        <p id="attr-edit-key-why" className="attr-edit__help">{ko.attrKeyWhy}</p>
      </div>

      <div>
        <label htmlFor="attr-edit-type">{ko.typeLabel}</label>
        {typeLocked ? (
          <>
            <div className="attr-edit__locked">
              <input id="attr-edit-type" value={ko.attrTplType[def.type] ?? def.type} readOnly aria-describedby="attr-edit-type-why" />
              <span aria-hidden="true">{ko.attrLocked}</span>
            </div>
            <p id="attr-edit-type-why" className="attr-edit__help attr-edit__help--warn">{ko.attrTypeLocked(valuedText)}</p>
          </>
        ) : (
          <select id="attr-edit-type" value={type} onChange={(e) => setType(e.target.value as AttrType)}>
            {TYPES.map((t) => <option key={t} value={t}>{ko.attrTplType[t] ?? t}</option>)}
          </select>
        )}
      </div>

      <div>
        <label className="inline-check attr-edit__check" htmlFor="attr-edit-required">
          <input
            id="attr-edit-required" type="checkbox" checked={required}
            aria-disabled={blocked || undefined} aria-describedby={blocked ? 'attr-edit-required-why' : undefined}
            onChange={(e) => { if (!blocked) setRequired(e.target.checked) }}
          />
          {ko.required}
        </label>
        {blocked && (
          <>
            <p id="attr-edit-required-why" className="attr-edit__block">{data.requiredBlock}</p>
            <p className="attr-edit__help"><Link href={emptyHref}>{ko.attrEmptyLink(data.emptyCount)}</Link></p>
          </>
        )}
      </div>

      {type === 'select' && (
        <fieldset className="attr-edit__options" data-leave-value={options.map((o) => o.value).join('|')}>
          <legend>{ko.attrOptions}</legend>
          {options.length > 0 && (
            <ol className="attr-edit__option-list">
              {options.map((o, i) => (
                <li key={o.value}>
                  <span className="attr-edit__option-value">{o.value}</span>
                  <span className="attr-edit__option-count">{ko.attrCount(o.total, o.disposed)}</span>
                  <span className="attr-edit__option-tools">
                    <button
                      type="button" className="attr-edit__icon" aria-label={ko.attrOptionUp(o.value)} disabled={i === 0}
                      ref={(el) => { if (el) buttons.current.set(`${o.value}:up`, el); else buttons.current.delete(`${o.value}:up`) }}
                      onClick={() => move(i, 'up')}
                    >↑</button>
                    <button
                      type="button" className="attr-edit__icon" aria-label={ko.attrOptionDown(o.value)} disabled={i === options.length - 1}
                      ref={(el) => { if (el) buttons.current.set(`${o.value}:down`, el); else buttons.current.delete(`${o.value}:down`) }}
                      onClick={() => move(i, 'down')}
                    >↓</button>
                    {o.total > 0 ? (
                      // 쓰는 자산이 있는 선택지는 뺄 수 없다(13-60) — 수는 폐기를 넣어 센다(13-95)
                      <span className="attr-edit__lock">{ko.attrLocked}</span>
                    ) : (
                      <button
                        type="button" className="attr-edit__icon" aria-label={ko.attrOptionRemove(o.value)}
                        onClick={() => setOptions(options.filter((_, k) => k !== i))}
                      >×</button>
                    )}
                  </span>
                </li>
              ))}
            </ol>
          )}
          <div className="attr-edit__option-add">
            <label className="sr-only" htmlFor="attr-edit-new-option">{ko.attrOptionNew}</label>
            <input
              id="attr-edit-new-option" value={newOption} maxLength={60} placeholder={ko.attrOptionNew}
              onChange={(e) => setNewOption(e.target.value)}
              // 칸 안의 Enter 는 저장이 아니라 선택지 더하기다. 한글 조합 중의 Enter 는 글자 확정이라 보내지 않는다
              onKeyDown={(e) => { if (isSendEnter(e)) { e.preventDefault(); addOption() } }}
            />
            <button type="button" className="btn btn--sm" onClick={addOption}>{ko.attrOptionAdd}</button>
          </div>
          {optionError && <p className="attr-def__error" role="alert">{optionError}</p>}
          <p className="sr-only" role="status">{moveNote}</p>
        </fieldset>
      )}

      <div>
        <label htmlFor="attr-edit-order">{ko.attrOrder}</label>
        <input id="attr-edit-order" type="number" min={0} step={1} value={order} onChange={(e) => setOrder(e.target.value)} required />
      </div>

      {error && <p className="attr-def__error" role="alert">{error}</p>}
      <div className="side-card__actions">
        <Link className="btn" href={closeHref} scroll={false}>{ko.attrCancel}</Link>
        <button type="submit" className="btn btn--primary" disabled={busy}>{busy ? ko.attrSaving : ko.attrSave}</button>
      </div>
    </form>
  )
}
