'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import type { AttrTemplateAttrDto, AttrTemplatePanelDto } from '../dto'
import { ko } from '../locales/ko'

function formatOf(a: AttrTemplateAttrDto): string {
  const base = a.type === 'select' ? ko.attrTplSelect((a.options ?? []).join(' · ')) : ko.attrTplType[a.type]
  return a.required ? `${base} · ${ko.required}` : base
}

/**
 * 기본 속성 템플릿(03-flows 23, 시안 Attributes). 평소에는 단추만 보이고, 누르면 오른쪽 패널이 열린다. 빈 분류에서는 단추 글자가
 * "기본 속성 템플릿에서 가져오기" 다. 이 분류나 상위에 같은 키가 있는 줄은 고를 수 없다. 고른 줄은 한 번에(한 트랜잭션) 추가된다.
 * `classification` 수정 권한이 없으면 화면이 이 조각을 그리지 않는다.
 */
export function AttrTemplatePanel({ panel, empty }: { panel: AttrTemplatePanelDto; empty: boolean }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [index, setIndex] = useState(panel.initial)
  /** 그 템플릿에서 고를 수 있는 키 — 이 분류나 상위에 같은 키가 없는 줄. */
  const freeOf = (i: number) => panel.templates[i]!.attrs.filter((a) => !(a.key in panel.existing)).map((a) => a.key)
  const tpl = panel.templates[index]!
  const free = freeOf(index)
  const [picked, setPicked] = useState<Set<string>>(() => new Set())
  // 추가한 뒤 새로 고친 목록에서 이미 있게 된 키는 고른 것에서 뺀다
  const chosen = free.filter((k) => picked.has(k))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  /**
   * 템플릿을 열거나 바꾸면 **아무 항목도 고르지 않은 채** 시작한다(03-flows 23 "패널을 열 때", 03-decisions 13-177 — 예전에는 모두 고른
   * 채로 열어 한 번 누르면 맞지 않는 속성까지 붙었다). 0개면 추가 단추가 잠긴다. "전체 선택" 은 그대로 둔다.
   */
  function show(i: number) {
    setIndex(i); setPicked(new Set()); setError('')
  }

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  function toggle(key: string) {
    setPicked((cur) => {
      const next = new Set(cur)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  async function add() {
    setBusy(true); setError('')
    const res = await fetch('/api/classification/attr-templates', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ classId: panel.classId, template: tpl.name, keys: chosen }),
    })
    setBusy(false)
    if (!res.ok) {
      const j = await res.json().catch(() => ({ message: ko.failed }))
      setError(j.message ?? ko.failed)
      return
    }
    setOpen(false)
    router.refresh()
  }

  return (
    <>
      <button type="button" className="btn" aria-expanded={open} aria-controls="attr-tpl" onClick={() => { if (!open) show(panel.initial); setOpen(!open) }}>
        {empty ? ko.attrTplOpenEmpty : ko.attrTplOpen}
      </button>
      {open && (
        <aside id="attr-tpl" className="attr-tpl" role="dialog" aria-label={ko.attrTplTitle}>
          <div className="attr-tpl__head">
            <strong>{ko.attrTplTitle}</strong>
            <span className="tag">{ko.attrTplTarget(panel.className)}</span>
            <button type="button" className="btn btn--sm" onClick={() => setOpen(false)}>{ko.attrTplClose}</button>
          </div>
          <div className="attr-tpl__body">
            <p className="form-help">{ko.attrTplHelp}</p>
            <div className="attr-tpl__chips" role="group" aria-label={ko.attrTplTitle}>
              {panel.templates.map((t, i) => (
                <button key={t.name} type="button" className={i === index ? 'attr-tpl__chip on' : 'attr-tpl__chip'} aria-pressed={i === index} onClick={() => show(i)}>
                  {t.name}
                </button>
              ))}
            </div>
            <div className="attr-tpl__sum">
              <strong>{tpl.name}</strong>
              <span className="form-help">{ko.attrTplCount(tpl.attrs.length, free.length)}</span>
              <button type="button" className="attr-tpl__all" disabled={free.length === 0} onClick={() => setPicked(new Set(free))}>{ko.attrTplAll}</button>
            </div>
            <fieldset className="attr-tpl__set">
              <legend className="sr-only">{ko.attrTplRows(tpl.name)}</legend>
              <ul className="attr-tpl__rows">
                {tpl.attrs.map((a) => {
                  const taken = a.key in panel.existing
                  const from = panel.existing[a.key]
                  return (
                    <li key={a.key} className={taken ? 'attr-tpl__row dis' : 'attr-tpl__row'}>
                      <input
                        type="checkbox" id={`tpl-${a.key}`} disabled={taken}
                        checked={!taken && picked.has(a.key)} onChange={() => toggle(a.key)}
                      />
                      <label htmlFor={`tpl-${a.key}`}>
                        <span>{a.label} <span className="attr-tpl__key">{a.key}</span></span>
                        <span className="form-help">{formatOf(a)}</span>
                      </label>
                      {taken ? <span className="tag">{from === null ? ko.attrTplExists : ko.attrTplInherited(from ?? '')}</span> : <span />}
                    </li>
                  )
                })}
              </ul>
            </fieldset>
            <p className="form-help">{ko.attrTplNote}</p>
            {error && <p className="attr-def__error" role="alert">{error}</p>}
          </div>
          <div className="attr-tpl__foot">
            <span className="form-help">{ko.attrTplPicked(chosen.length)}</span>
            <button type="button" className="btn" onClick={() => setOpen(false)}>{ko.attrTplCancel}</button>
            <button type="button" className="btn btn--primary" disabled={busy || chosen.length === 0} onClick={add}>{ko.attrTplAdd(chosen.length)}</button>
          </div>
        </aside>
      )}
    </>
  )
}
