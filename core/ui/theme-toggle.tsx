'use client'
import { useState } from 'react'
import type { Theme } from '@/core/domain/theme'
import { frameText } from '@/core/locales/ko'

const CHOICES: { value: Theme; label: string }[] = [
  { value: 'light', label: frameText.themes.light },
  { value: 'dark', label: frameText.themes.dark },
  { value: 'system', label: frameText.themes.system },
]

/**
 * 화면 테마 고르기(design-system "테마"). 일반 설정 화면에 둔다 — 모듈에 넣으면 층 규칙에 걸린다(step-D D-6).
 * 누른 쪽에 불이 바로 옮겨 가도록 고른 값을 들고 있는다.
 */
export function ThemeToggle({ current }: { current: Theme }) {
  const [on, setOn] = useState(current)
  async function set(theme: Theme) {
    const res = await fetch('/api/me/theme', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ theme }),
    }).catch(() => null)
    // 응답을 확인하지 않으면 실패해도 바뀐 것처럼 보인다 (07-pitfalls 47 과 같은 실수).
    if (!res?.ok) return
    document.documentElement.setAttribute('data-theme', theme)
    setOn(theme)
  }
  return (
    <div className="seg" role="group" aria-label={frameText.themeGroup}>
      {CHOICES.map((c) => (
        <button
          key={c.value}
          type="button"
          className={on === c.value ? 'on' : ''}
          aria-pressed={on === c.value}
          onClick={() => set(c.value)}
        >
          {c.label}
        </button>
      ))}
    </div>
  )
}
