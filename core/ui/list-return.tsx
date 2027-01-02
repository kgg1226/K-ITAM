'use client'

import Link from 'next/link'
import { useEffect, useSyncExternalStore } from 'react'
import { usePathname, useSearchParams } from 'next/navigation'

/**
 * 상세 → 목록 링크가 같은 탭에서 마지막으로 본 목록(필터 · 페이지 · 건수)으로 돌아가게 하는 조각(13-439 · 리뷰 R-400, filter-keep-0101 4절).
 * 주소는 탭을 닫으면 사라지는 `sessionStorage` 에 두고, 검색어에 사람 이름이 들어갈 수 있으므로 로그아웃할 때 삭제한다(`forgetLists`).
 * 읽은 값은 그 목록의 경로와 일치할 때만 쓴다 — 다른 경로 · 다른 출처의 주소는 버리고 기본 목록으로 간다.
 */
const PREFIX = 'k-itam.list.'

export type ListKey = 'assets' | 'login-accounts'

/** 목록 화면에 둔다 — 지금 주소(경로 + 질의)를 그 목록의 마지막 주소로 저장한다 */
export function RememberList({ list }: { list: ListKey }) {
  const path = usePathname()
  const query = useSearchParams().toString()
  useEffect(() => {
    try { sessionStorage.setItem(PREFIX + list, query ? `${path}?${query}` : path) } catch { /* 저장소를 쓸 수 없으면 기본 목록으로 간다 */ }
  }, [list, path, query])
  return null
}

/**
 * 저장된 주소가 그 목록의 것인지 — 주소 해석기로 읽어 출처가 이 화면과 같고 경로가 목록의 경로와 정확히 같을 때만 쓴다.
 * 글자 앞부분 비교(`startsWith`)는 `//다른 호스트` 같은 값에 속으므로 쓰지 않는다(Modern Web Guidance validate-origins)
 */
export function listReturnOf(stored: string | null, path: string, origin: string): string {
  if (!stored) return path
  try {
    const u = new URL(stored, origin)
    if (u.origin === 'null' || u.origin !== origin || u.pathname !== path) return path
    return u.pathname + u.search
  } catch {
    return path
  }
}

const noop = () => () => {}

/** 상세 화면의 목록 링크 — 글자 · 위치는 부르는 쪽 그대로, 주소만 마지막으로 본 목록으로 */
export function ListReturnLink({ list, path, children }: { list: ListKey; path: string; children: React.ReactNode }) {
  const href = useSyncExternalStore(
    noop,
    () => {
      let stored: string | null = null
      try { stored = sessionStorage.getItem(PREFIX + list) } catch { /* 위와 같다 */ }
      return listReturnOf(stored, path, window.location.origin)
    },
    () => path,
  )
  return <Link href={href}>{children}</Link>
}

/** 로그아웃 때 — 이 탭에 저장한 목록 주소를 모두 삭제한다 */
export function forgetLists() {
  try {
    for (const k of Object.keys(sessionStorage)) if (k.startsWith(PREFIX)) sessionStorage.removeItem(k)
  } catch { /* 위와 같다 */ }
}
