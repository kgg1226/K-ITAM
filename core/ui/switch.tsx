'use client'

/**
 * 켜고 끄는 스위치 하나(시안의 초록 스위치, design-system "스위치"). 누르면 곧바로 `onChange` — 저장은 쓰는 쪽이 한다.
 * 옆 글자(`text`)는 지금 상태를 말로 적는다("보임 · 숨김" · "표시함 · 표시하지 않음"). 정보 공개 범위 · 일반 설정 › 화면 안내가 같이 쓴다.
 */
export function Switch({ on, label, text, describedBy, disabled = false, onChange }: {
  on: boolean
  /** 화면 읽기 프로그램이 읽을 이름 */
  label: string
  /** 이름 뒤에 읽을 설명의 id(내보내기의 마스킹 규칙 — 화면에는 title 로만 보인다) */
  describedBy?: string
  text?: string
  disabled?: boolean
  onChange: (next: boolean) => void
}) {
  return (
    <span className="switch-field">
      <button
        type="button" role="switch" aria-checked={on} aria-label={label} aria-describedby={describedBy} disabled={disabled}
        className={on ? 'switch on' : 'switch'} onClick={() => onChange(!on)}
      >
        <span className="switch__knob" />
      </button>
      {text && <span aria-hidden="true">{text}</span>}
    </span>
  )
}
