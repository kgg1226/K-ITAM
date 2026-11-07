'use client'

import { useEffect, useState } from 'react'

/**
 * 429 뒤 다시 시도할 수 있을 때까지 남은 초. 로그인·비밀번호 변경 화면이 함께 쓴다
 * (03-flows 1 "로그인 속도" — 오타 한 번에 10초를 기다리므로 화면이 남은 시간을 알려 준다).
 */
export function useRetryWait() {
  const [until, setUntil] = useState<number | null>(null)
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    if (until === null) return
    const t = setInterval(() => {
      const n = Date.now()
      setNow(n)
      if (n >= until) setUntil(null)
    }, 250)
    return () => clearInterval(t)
  }, [until])

  const left = until === null ? 0 : Math.max(0, Math.ceil((until - now) / 1000))
  return {
    /** 남은 초. 0 이면 다시 시도할 수 있다. */
    left,
    waitFor(sec: number) {
      const n = Date.now()
      setNow(n)
      setUntil(n + sec * 1000)
    },
  }
}

/**
 * 429 응답의 `X-Retry-After`(초). Better Auth 가 남은 창을 올림해 적는다. 없거나 이상하면
 * 창 전체(10초)로 본다 — 모르는 채로 바로 다시 누르게 두면 또 429 다.
 */
export function retryAfterOf(res: Response | null | undefined, fallback = 10): number {
  const v = Number(res?.headers.get('X-Retry-After'))
  return Number.isFinite(v) && v > 0 ? Math.ceil(v) : fallback
}
