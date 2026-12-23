// 개인정보 접속기록(03-flows 36, 03-decisions 13-289 · 리뷰 R-243) — 바깥 라이브러리 없이 판정만(절대 규칙 5).

/** 기록 종류 — 스키마의 `PiAccessKind` 와 같다(06-glossary "상태값") */
export const PI_ACCESS_KINDS = ['PEOPLE_LIST', 'PERSON_DETAIL', 'EXPORT'] as const
export type PiAccessKind = (typeof PI_ACCESS_KINDS)[number]

/** 가림 끈 내보내기의 사유 — 스키마의 `PiExportReason` 과 같다. 화면 순서도 이 순서 */
export const PI_EXPORT_REASONS = ['AUDIT', 'HR', 'ASSET_AUDIT', 'OTHER'] as const
export type PiExportReason = (typeof PI_EXPORT_REASONS)[number]

/** 같은 접속자가 같은 대상을 다시 열어도 새 줄을 만들지 않는 시간(03-flows 36 "다시 열기") */
export const PI_REOPEN_MS = 10 * 60_000

/** 메모 · 범위 글의 최대 길이 — 표의 칸과 같다(02-data-model `pi_access_log`) */
export const PI_MEMO_MAX = 500
export const PI_SCOPE_MAX = 200

/** 목록 화면 · 탭이 그리는 줄 수 */
export const PI_LIST_LIMIT = 200

/**
 * 가림 끈 내보내기의 사유 판정. 사유가 없으면 `'missing'`, 기타인데 메모가 비면 `'memo'`, 메모가 길면 `'long'`, 맞으면 `null`.
 * 서버(즉시 내보내기)와 화면(버튼 잠금)이 같은 함수를 쓴다.
 */
export function piReasonProblem(input: { reason?: string | null; memo?: string | null } | null | undefined): 'missing' | 'memo' | 'long' | null {
  const reason = input?.reason
  if (!reason || !(PI_EXPORT_REASONS as readonly string[]).includes(reason)) return 'missing'
  const memo = (input?.memo ?? '').trim()
  if (memo.length > PI_MEMO_MAX) return 'long'
  if (reason === 'OTHER' && memo === '') return 'memo'
  return null
}

/** 범위 글을 칸 길이에 맞춘다 — 넘치면 자르고 끝에 "…" */
export function piScope(text: string): string {
  const t = text.trim()
  return t.length > PI_SCOPE_MAX ? `${t.slice(0, PI_SCOPE_MAX - 1)}…` : t
}

/** 열람인지 내보내기인지 — 화면의 "행위" 칸 */
export function piActionOf(kind: PiAccessKind): 'VIEW' | 'EXPORT' {
  return kind === 'EXPORT' ? 'EXPORT' : 'VIEW'
}
