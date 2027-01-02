'use client'

import { useEffect, useRef, useState } from 'react'
import { parseDateInput, showDate } from './date'
import { Icon } from './nav-icon'
import { common } from '@/core/locales/ko'

/**
 * **날짜 입력 칸 하나**(03-decisions 9-5 · S-15 · 13-57, step-U U-12a, 리뷰 R-40). 모든 화면의 날짜 칸이 이 조각만 쓴다 —
 * `tests/arch/day.test.ts` 가 화면 파일의 맨 날짜 칸(`type="date"` · `"month"`)과 손으로 만든 날짜 칸을 막는다.
 *
 * - **글자로 친다** — 보이는 꼴과 받는 꼴이 모두 `2026/11/25`(달 칸은 `2026/11`). 브라우저 기본 날짜 칸은 OS 언어에 따라
 *   `mm/dd/yyyy` 로 보이므로 보이는 칸으로 쓰지 않는다.
 * - **옆의 달력 단추**가 브라우저 기본 달력을 연다(`showPicker()`, 13-40 크로미움 기준 · 라이브러리 없음). 연 · 월을 달력에서 바꾼다.
 *   달력은 숨은 날짜 칸 하나가 들고 있고, 고른 날은 글자 칸에 `2026/11/25` 로 적힌다. 숨은 칸은 Tab · 화면 읽기 프로그램에서 뺀다 —
 *   같은 값을 두 번 듣지 않게. 단추의 이름은 칸의 이름을 앞에 붙인 숨은 글자다("취득일 달력에서 고르기"). 칸을 <label> 로 감싸지
 *   않는다 — 감싼 label 의 글자에 단추 이름이 섞여 칸 이름이 길어진다(`for` 로 잇는다).
 * - `value` · `onChange` 는 ISO(`2026-11-25`, 달은 `2026-11`)다. 비우면 `''`. API 로 보내는 값은 그대로 ISO 다.
 * - **밖에서 채우기**(빠른 기간 단추 · 폼 비우기) — `value` 가 바뀌면 글자 · ISO 와 함께 틀림(`setCustomValidity` · `aria-invalid` ·
 *   손댄 표시)도 지운다. 밖의 값이 지금 값과 **같으면** 이 조각은 다시 채운 줄 모른다(틀린 글자를 친 뒤 지금 기간과 같은 "이번 달" 을
 *   누름) — 그런 단추를 둔 부모는 **채운 횟수를 React `key` 로 준다**(칸을 새로 그려 글자를 그 값으로 되돌린다, 리뷰 R-88).
 * - 읽을 수 없는 글자면 `onChange` 를 부르지 않고 칸을 틀림으로 표시한다(`setCustomValidity` — 저장을 막는다).
 * - `min`(ISO)을 주면 **그보다 이른 날을 받지 않는다** — 달력은 그 날 앞을 고를 수 없고(숨은 날짜 칸의 `min`), 글자로 친 이른 날은
 *   읽을 수 없는 글자와 같이 `onChange` 를 부르지 않고 칸을 틀림으로 둔다. 틀림 문장은 `minMessage` 다(없으면 날짜 틀림 문장).
 *   서버도 같은 규칙으로 다시 막는다 — 칸의 제약은 사용성일 뿐이다(Modern Web Guidance `forms` "Security vs UX").
 *   틀림을 보조 기술에 알리는 `aria-invalid` 는 칸을 벗어날 때 켜고, 고쳐지면 바로 끈다 — 치는 동안 매 글자마다 틀렸다고 하지 않는다.
 * - GET 거르기 폼처럼 상태 없이 쓰려면 `name` 만 준다 — ISO 값을 숨은 칸으로 보낸다. 달력에서 고르면 **곧바로 거른다**(03-decisions S-1
 *   "고르면 곧바로") — 숨은 ISO 칸을 먼저 고쳐 둔 뒤 변경이 폼(`AutoFilter`)으로 올라간다.
 * - 글자로 친 날짜는 Enter 로 거른다(screens "목록 거르기"). `commitOnLeave` 를 주면 **칸을 벗어날 때**(값이 바뀌었으면 — 브라우저의
 *   `change`) 거른다 — 폐기 목록의 기간(screens 폐기 목록 "Enter 없이 — 칸을 벗어나면 거른다", 리뷰 R-63 마). 읽을 수 없는 글자면
 *   보내지 않는다.
 */
export function DateInput({
  id, name, value, defaultValue, onChange, month = false, required, disabled, commitOnLeave = false, min, minMessage, placeholder,
  'aria-describedby': describedBy, 'aria-label': label, invalid = false,
}: {
  id?: string
  name?: string
  value?: string
  defaultValue?: string
  onChange?: (iso: string) => void
  month?: boolean
  required?: boolean
  disabled?: boolean
  /** 거르기 폼에서 Enter 없이 칸을 벗어날 때 거른다(`AutoFilter` 가 `data-commit` 칸의 `change` 를 받아 보낸다) */
  commitOnLeave?: boolean
  /** 가장 이른 날(ISO). 이보다 이른 날은 받지 않는다 — 달력에서 고를 수 없고, 글자로 치면 칸이 틀림이 된다 */
  min?: string
  /** `min` 보다 이른 날을 쳤을 때의 틀림 문장 — 서버가 같은 경우에 내는 문장과 맞춘다 */
  minMessage?: string
  /** 칸이 빌 때의 자리 글. 주지 않으면 꼴 예시("예: 2026/11/25"). 값을 채워 여는 칸은 `''` 로 지운다(퇴사 칸 파기 예정일, R-79) */
  placeholder?: string
  'aria-describedby'?: string
  'aria-label'?: string
  /** 밖에서 판정한 틀림(기간 역순 · 100년 초과, 13-425) — `aria-invalid="true"` 를 켠다. 칸의 테두리 색은 바꾸지 않는다 */
  invalid?: boolean
}) {
  const shown = (iso: string) => (iso ? showDate(iso) : '')
  const outer = value ?? defaultValue ?? ''
  const [text, setText] = useState(shown(outer))
  const [iso, setIso] = useState(outer)
  // 칸을 벗어날 때 본 틀림 — `aria-invalid`. 고쳐지면 치는 중에도 끈다. 손대지 않고 지나간 칸은 틀렸다고 하지 않는다(`:user-invalid` 와 같은 때)
  const [shownInvalid, setShownInvalid] = useState(false)
  const edited = useRef(false)
  const textRef = useRef<HTMLInputElement>(null)
  // 밖에서 값이 바뀌면(폼 비우기 · 빠른 기간 단추 · 다른 행 고르기) 칸 글자와 함께 틀림도 지운다 — 친 틀린 글자는 밖의 값으로
  // 덮였으므로 남은 틀림이 저장을 막으면 안 된다(리뷰 R-88). 글자 · ISO 는 렌더 중에 맞추는 React 의 권장 꼴, 칸의 틀림
  // (`setCustomValidity`)과 손댄 표시는 DOM · ref 라 그린 뒤에 지운다
  const [seen, setSeen] = useState(value)
  const [refilled, setRefilled] = useState(0)
  if (value !== undefined && value !== seen) {
    setSeen(value)
    setText(shown(value))
    setIso(value)
    setShownInvalid(false)
    setRefilled((n) => n + 1)
  }
  useEffect(() => {
    if (refilled === 0) return
    textRef.current?.setCustomValidity('')
    edited.current = false
  }, [refilled])
  const picker = useRef<HTMLInputElement>(null)
  const hidden = useRef<HTMLInputElement>(null)
  // 단추 이름에 붙일 칸 이름 — 칸에 이어진 <label>(for · 감싼 것)에서, 없으면 aria-label 에서
  const [field, setField] = useState(label ?? '')
  useEffect(() => {
    const own = textRef.current?.labels?.[0]?.textContent?.trim()
    if (own) setField(own)
  }, [])

  /** 받을 수 있는 날이면 ISO(비우면 `''`), 읽을 수 없거나 `min` 보다 이르면 null. 틀림 문장도 함께 */
  function judge(t: string): { next: string | null; message: string } {
    const next = parseDateInput(t, { month })
    if (next === null) return { next, message: month ? common.dateMonthInvalid : common.dateInvalid }
    if (next && min && next < min) return { next: null, message: minMessage ?? common.dateInvalid }
    return { next, message: '' }
  }

  function change(e: React.ChangeEvent<HTMLInputElement>) {
    const t = e.target.value
    setText(t)
    edited.current = true
    const { next, message } = judge(t)
    e.target.setCustomValidity(message)
    if (!message) setShownInvalid(false)
    if (next === null) return
    setIso(next)
    onChange?.(next)
  }

  /** 달력을 지금 값에서 연다. 달력을 열 수 없는 브라우저면 글자 칸으로 간다 — 글자로 쳐도 된다 */
  function open() {
    const el = picker.current
    if (!el) return
    el.value = iso
    try {
      el.showPicker()
    } catch {
      textRef.current?.focus()
    }
  }

  /** 달력에서 고른 날 — 글자 칸에 `2026/11/25` 로 적고 ISO 를 넘긴다. 지운 것(빈 값)은 받지 않는다 — 지우기는 글자 칸에서 */
  function picked(e: React.ChangeEvent<HTMLInputElement>) {
    const next = e.target.value
    // 지운 것 · 가장 이른 날보다 앞(숨은 칸의 `min` 이 막지만 브라우저가 받아 둔 값)은 받지 않는다
    if (!next || (min && next < min)) return
    // GET 폼은 이 변경이 폼으로 올라가자마자 보낸다 — 숨은 ISO 칸을 먼저(동기로) 고친다
    if (hidden.current) hidden.current.value = next
    textRef.current?.setCustomValidity('')
    setShownInvalid(false)
    setText(shown(next))
    setIso(next)
    onChange?.(next)
  }

  return (
    <span className="date-field">
      <input
        ref={textRef}
        id={id}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        className="date-input num"
        placeholder={placeholder ?? (month ? common.dateMonthPlaceholder : common.datePlaceholder)}
        value={text}
        onChange={change}
        onBlur={(e) => {
          // 받은 값이면 꼴을 맞춘다(20271203 → 2027/12/03). 이른 날 · 읽을 수 없는 글자는 친 그대로 둔다 — 앞 값으로 덮으면 친 것이 말없이 사라진다
          if (iso && judge(text).next !== null) setText(shown(iso))
          if (edited.current) setShownInvalid(!e.currentTarget.validity.valid)
        }}
        required={required}
        disabled={disabled}
        aria-invalid={invalid || shownInvalid || undefined}
        aria-describedby={describedBy}
        aria-label={label}
        data-commit={commitOnLeave ? '' : undefined}
      />
      {/* 이름은 단추 안의 숨은 글자다 — aria-label 로 두면 "레이블로 찾기"가 칸과 단추를 함께 잡는다 */}
      <button type="button" className="date-field__pick" onClick={open} disabled={disabled} title={common.datePick('')}>
        <Icon name="calendar" size={15} />
        <span className="sr-only">{common.datePick(field)}</span>
      </button>
      {/*
        달력을 들고 있는 숨은 날짜 칸 — 이 조각 안에서만 쓴다(가드가 화면 파일의 맨 날짜 칸을 막는다). 글자 칸 바로 아래에 붙여 달력이
        그 자리에서 열리게 하고, 보이지 않고 눌리지 않게 둔다. 폭 · 높이를 0 으로 두지 않는다 — 그리지 않는 칸은 달력을 열 수 없다
      */}
      <input
        ref={picker} type={month ? 'month' : 'date'} className="date-field__native" data-leave-skip tabIndex={-1} aria-hidden="true"
        min={min} onChange={picked} disabled={disabled}
        style={{
          position: 'absolute', left: 0, bottom: 0, width: '100%', height: 1, margin: 0, padding: 0, border: 0,
          opacity: 0, pointerEvents: 'none',
        }}
      />
      {name && <input ref={hidden} type="hidden" name={name} value={iso} />}
    </span>
  )
}
