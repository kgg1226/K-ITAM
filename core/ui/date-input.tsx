'use client'

import { useState } from 'react'
import { parseDateInput, showDate } from './date'
import { common } from '@/core/locales/ko'

/**
 * **날짜 입력 칸 하나**(03-decisions 9-5 · S-15, step-U U-12a). 브라우저 기본 날짜 칸(`<input type="date">`)은 OS 언어에 따라
 * `mm/dd/yyyy` 로 보이므로 쓰지 않는다 — `tests/arch/day.test.ts` 가 막는다. 보이는 꼴과 받는 꼴이 모두 `2026/11/25`(달 칸은 `2026/11`).
 *
 * - `value` · `onChange` 는 ISO(`2026-11-25`, 달은 `2026-11`)다. 비우면 `''`. API 로 보내는 값은 그대로 ISO 다.
 * - 읽을 수 없는 글자면 `onChange` 를 부르지 않고 칸을 틀림으로 표시한다(`setCustomValidity` — 저장을 막는다).
 * - GET 거르기 폼처럼 상태 없이 쓰려면 `name` 만 준다 — ISO 값을 숨은 칸으로 보낸다.
 */
export function DateInput({
  id, name, value, defaultValue, onChange, month = false, required, disabled, 'aria-describedby': describedBy, 'aria-label': label,
}: {
  id?: string
  name?: string
  value?: string
  defaultValue?: string
  onChange?: (iso: string) => void
  month?: boolean
  required?: boolean
  disabled?: boolean
  'aria-describedby'?: string
  'aria-label'?: string
}) {
  const shown = (iso: string) => (iso ? showDate(iso) : '')
  const outer = value ?? defaultValue ?? ''
  const [text, setText] = useState(shown(outer))
  const [iso, setIso] = useState(outer)
  // 밖에서 값이 바뀌면(폼 비우기 · 다른 행 고르기) 칸 글자도 따라간다 — 렌더 중에 맞추는 React 의 권장 꼴
  const [seen, setSeen] = useState(value)
  if (value !== undefined && value !== seen) {
    setSeen(value)
    setText(shown(value))
    setIso(value)
  }

  function change(e: React.ChangeEvent<HTMLInputElement>) {
    const t = e.target.value
    setText(t)
    const next = parseDateInput(t, { month })
    e.target.setCustomValidity(next === null ? (month ? common.dateMonthInvalid : common.dateInvalid) : '')
    if (next === null) return
    setIso(next)
    onChange?.(next)
  }

  return (
    <>
      <input
        id={id}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        className="date-input num"
        placeholder={month ? common.dateMonthPlaceholder : common.datePlaceholder}
        value={text}
        onChange={change}
        onBlur={() => { if (iso && parseDateInput(text, { month }) !== null) setText(shown(iso)) }}
        required={required}
        disabled={disabled}
        aria-describedby={describedBy}
        aria-label={label}
      />
      {name && <input type="hidden" name={name} value={iso} />}
    </>
  )
}
