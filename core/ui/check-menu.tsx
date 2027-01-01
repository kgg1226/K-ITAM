'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { common } from '@/core/locales/ko'
import { useKeepInView } from './keep-in-view'

export type CheckOption = { value: string; label: string }

/**
 * **체크가 있는 펼침 목록**(03-decisions 13-7, R-36) — 목록 화면의 고르기 칸을 대신한다. 여러 값을 함께 고르고, 고른 값은 OR(하나라도 맞음)로
 * 묶는다. 고르기 칸으로 남은 줄은 모두 값이 하나뿐인 줄이라 OR 로 잠근다(screens "필터 여러 개 고르기").
 *
 * 즉시 반영 폼(`AutoFilter`) 안에 둔다. 체크할 때마다 보내면 목록이 닫혀 여럿을 고를 수 없으므로 **목록을 닫을 때 한 번 보낸다**
 * (바깥을 누르거나 Esc · 다시 누름) — 바뀐 것이 없으면 보내지 않는다. 체크 칸은 같은 이름을 되풀이해 `name=a&name=b` 로 간다.
 * 아무것도 고르지 않았을 때 기본값으로 돌아가면 안 되는 줄(계정 상태)은 `emptyToken` 을 숨은 칸으로 보낸다.
 */
export function CheckMenu({ name, label, options, selected, allLabel, emptyToken }: {
  name: string
  label: string
  options: CheckOption[]
  selected: readonly string[]
  /** 아무것도 고르지 않았을 때 단추에 보일 말(대개 "전체") */
  allLabel: string
  emptyToken?: string
}) {
  const [picked, setPicked] = useState<string[]>([...selected])
  const root = useRef<HTMLDetailsElement>(null)
  const [open, setOpen] = useState(false)
  const panel = useKeepInView<HTMLDivElement>(open)
  const labelId = useId()
  const initial = useRef([...selected].sort().join('\u0000'))

  const summary = (() => {
    const names = options.filter((o) => picked.includes(o.value)).map((o) => o.label)
    if (names.length === 0) return allLabel
    if (names.length <= 2) return names.join(' · ')
    return common.filterOp.menuMore(names[0]!, names.length - 1)
  })()

  useEffect(() => {
    const el = root.current
    if (!el) return
    const close = () => { if (el.open) el.open = false }
    const onDown = (e: MouseEvent) => { if (!el.contains(e.target as Node)) close() }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close() }
    // 닫힐 때 한 번 보낸다 — 바뀐 것이 없으면 그대로 둔다
    const onToggle = () => {
      setOpen(el.open)
      if (el.open) return
      const now = [...el.querySelectorAll<HTMLInputElement>('input[type=checkbox]:checked')].map((i) => i.value).sort().join('\u0000')
      if (now !== initial.current) el.closest('form')?.requestSubmit()
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    el.addEventListener('toggle', onToggle)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
      el.removeEventListener('toggle', onToggle)
    }
  }, [])

  return (
    <div className="check-menu" role="group" aria-labelledby={labelId} data-defer-submit>
      <span id={labelId} className="check-menu__label">{label}</span>
      <details ref={root} className="check-menu__box">
        {/* 글은 안쪽 칸이 말줄임한다 — 펼침 단추는 flex 라 제 글을 말줄임하지 못한다(design-system 필터 줄, 리뷰 R-91 나) */}
        <summary className="check-menu__btn" aria-label={`${label}: ${summary}`} title={summary}>
          <span className="check-menu__text">{summary}</span>
        </summary>
        <div ref={panel} className="check-menu__panel">
          <p className="check-menu__note">{common.filterOp.menuNote}</p>
          {options.map((o) => (
            <label key={o.value} className="check-menu__item">
              <input
                type="checkbox" name={name} value={o.value} checked={picked.includes(o.value)}
                onChange={(e) => setPicked((p) => (e.target.checked ? [...p, o.value] : p.filter((v) => v !== o.value)))}
              />
              <span>{o.label}</span>
            </label>
          ))}
        </div>
      </details>
      {emptyToken && picked.length === 0 && <input type="hidden" name={name} value={emptyToken} />}
    </div>
  )
}
