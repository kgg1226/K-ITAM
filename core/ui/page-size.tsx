'use client'

import { useRouter } from 'next/navigation'
import { common } from '@/core/locales/ko'

/**
 * **한 쪽 건수 고르기**(03-decisions 13-13) — 쪽 이동 줄(`core/ui/pager.tsx`) 안, 쪽 번호 옆의 고르기 칸.
 * 고르면 주소의 `size` 를 바꾸고 1쪽부터 다시 본다(같은 순번이 다른 쪽 번호가 되므로). 기본값이면 `size` 를 뺀다.
 * 다른 거르기 조건(`keep`)은 그대로 들고 간다 — 화면이 고른 행을 들고 있으면 쪽 크기를 바꿔도 남는다(soft navigation).
 */
export function PageSize({ path, keep, size, sizes, fallback }: {
  path: string
  keep: Record<string, string | undefined>
  size: number
  sizes: readonly number[]
  /** 기본 건수 — 이 값이면 주소에서 `size` 를 뺀다 */
  fallback: number
}) {
  const router = useRouter()
  const go = (n: number) => {
    const q = new URLSearchParams()
    for (const [k, v] of Object.entries(keep)) if (k !== 'page' && k !== 'size' && v) q.set(k, v)
    if (n !== fallback) q.set('size', String(n))
    const s = q.toString()
    router.push(s ? `${path}?${s}` : path)
  }
  return (
    <select className="pager__size" value={size} onChange={(e) => go(Number(e.target.value))} aria-label={common.pageSizeLabel}>
      {sizes.map((n) => <option key={n} value={n}>{common.pageSizeOption(n)}</option>)}
    </select>
  )
}
