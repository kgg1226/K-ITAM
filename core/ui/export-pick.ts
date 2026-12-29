// 자산 목록의 "선택 항목 내보내기 →" 가 고른 자산을 내보내기 화면으로 넘기는 자리(03-decisions 13-12, 단계 U-12i).
// 쪽을 넘는 선택(쪽마다 최대 500)은 주소 길이를 넘을 수 있어 주소에 싣지 않고 **이 창(탭)의 sessionStorage** 에 둔다 —
// 새로 고쳐도 남고, 다른 창에는 가지 않는다. 자산 id 만 둔다(이름 · 번호 없음). 브라우저에서만 부른다.

const KEY = 'k-itam:export-pick'

/** 내보내기 화면 주소에 붙는 표시 — 이것이 있을 때만 고른 자산을 읽는다(그냥 연 화면에 지난 선택이 끼지 않게) */
export const EXPORT_PICK_QUERY = { from: 'assets' } as const

/**
 * 변경 이력 화면의 "이 조건으로 내보내기" 가 내보내기 화면으로 가는 주소(03-decisions 13-32). 거르기(대상 종류 · 대상 하나)와 기간을
 * 주소에 싣는다 — 값이 짧다. 기간은 `start` · `end` 로 싣는다(`from` 은 위 고른 자산 표시가 쓴다). 내보내기 화면이 다시 거른다.
 */
export const EXPORT_CHANGES_QUERY = { target: 'changes' } as const

export function exportChangesHref(
  locale: string, keep: { entity: readonly string[]; id?: string | null; from?: string | null; to?: string | null },
): string {
  const q = new URLSearchParams(EXPORT_CHANGES_QUERY)
  for (const e of keep.entity) q.append('entity', e)
  if (keep.id) q.set('id', keep.id)
  if (keep.from) q.set('start', keep.from)
  if (keep.to) q.set('end', keep.to)
  return `/${locale}/exports?${q.toString()}`
}

/**
 * 로그인 이력 화면의 "내보내기" 가 내보내기 화면으로 가는 주소(03-decisions 13-39). 대상 로그인 이력과 기간(`start` · `end` —
 * 화면이 요약 카드와 같은 최근 7일을 넘긴다)만 싣는다. 결과 버튼 거르기는 들고 가지 않는다 — 로그인 이력 대상에 그런 거르기가 없다.
 */
export const EXPORT_LOGINS_QUERY = { target: 'logins' } as const

/**
 * 권한 변경 기록의 "실제 권한 내보내기" · 정기 점검 "권한 검토" · "운영 권한 목록 확인" 이 내보내기 화면으로 가는 주소(03-decisions 13-390 ③).
 * 대상 "K-ITAM 사용자 · 권한" 만 골라 둔다 — 별도 CSV api 는 두지 않는다(가림 · 사유 · 변경 이력 · 개인정보 접속기록이 모두 걸린다)
 */
export const EXPORT_USERS_QUERY = { target: 'users' } as const

export function exportUsersHref(locale: string): string {
  return `/${locale}/exports?${new URLSearchParams(EXPORT_USERS_QUERY).toString()}`
}

export function exportLoginsHref(locale: string, period: { from: string; to: string }): string {
  const q = new URLSearchParams(EXPORT_LOGINS_QUERY)
  q.set('start', period.from)
  q.set('end', period.to)
  return `/${locale}/exports?${q.toString()}`
}

/**
 * 자산 목록 화면의 "이 조건으로 내보내기 →" 가 내보내기 화면으로 가는 주소(03-decisions 13-183). 그 화면의 거르기 전부(필터 버튼 · 고르기 칸 ·
 * 검색어 — 쪽 번호 · 쪽 크기 · 정렬은 빼고)를 주소에 싣는다 — 새로 고쳐도 남는다. 내보내기 화면과 내보낼 때 서버가 같은 함수로 다시 거른다.
 */
export const EXPORT_ASSETS_QUERY = { target: 'assets' } as const

export function exportAssetsHref(locale: string, query: Readonly<Record<string, readonly string[]>>): string {
  const q = new URLSearchParams(EXPORT_ASSETS_QUERY)
  for (const [k, vs] of Object.entries(query)) for (const v of vs) q.append(k, v)
  return `/${locale}/exports?${q.toString()}`
}

export function saveExportPick(ids: readonly string[]): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(ids))
  } catch {
    // 저장소를 쓸 수 없는 창 — 내보내기 화면이 전체로 연다
  }
}

/** 저장된 글자 그대로 — 화면이 `useSyncExternalStore` 의 값으로 쓴다(같은 값이면 같은 글자라 다시 그리지 않는다) */
export function readExportPickRaw(): string | null {
  try {
    return sessionStorage.getItem(KEY)
  } catch {
    return null
  }
}

/** 저장된 글자를 자산 id 목록으로. 모양이 다르면 null */
export function parseExportPick(raw: string | null): string[] | null {
  try {
    const v: unknown = JSON.parse(raw ?? 'null')
    return Array.isArray(v) && v.length > 0 && v.every((x) => typeof x === 'string') ? v : null
  } catch {
    return null
  }
}

export function clearExportPick(): void {
  try {
    sessionStorage.removeItem(KEY)
  } catch {
    // 지울 것이 없다
  }
}
