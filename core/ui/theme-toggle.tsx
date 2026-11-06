'use client'
import { useState } from 'react'

/**
 * 화면 테마 토글. 일반 설정 화면에 둔다 — 모듈에 넣으면 층 규칙에 걸린다(step-D D-6).
 * 누른 쪽에 불이 바로 옮겨 가도록 고른 값을 들고 있는다.
 */
export function ThemeToggle({ current }: { current: 'dark' | 'light' }) {
  const [on, setOn] = useState(current)
  async function set(theme: 'dark' | 'light') {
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
    <div className="seg">
      <button type="button" className={on === 'dark' ? 'on' : ''} onClick={() => set('dark')}>어두움</button>
      <button type="button" className={on === 'light' ? 'on' : ''} onClick={() => set('light')}>밝음</button>
    </div>
  )
}
