// 의견의 순수 규칙 — 화면 경로 다듬기 · GitHub 이슈 제목 · 본문 · 라벨 · 새 이슈 주소 · 이슈 주소 꼴(03-flows 24, 03-decisions 13-71 · 13-111).
// 거름(이름 · 이메일 · 자산번호 · 시리얼)은 core/domain/redact.ts 가 한다. 여기서는 거른 글을 받아 모양만 만든다.

export const FEEDBACK_KINDS = ['BUG', 'DEFECT', 'FEATURE', 'SECURITY'] as const
export type FeedbackKind = (typeof FEEDBACK_KINDS)[number]

export const FEEDBACK_STATUSES = ['RECEIVED', 'REVIEWING', 'GIT_REGISTERED', 'DONE', 'REJECTED'] as const
export type FeedbackStatus = (typeof FEEDBACK_STATUSES)[number]

/** 칸의 길이 — 마이그레이션 CHECK(`feedback_lengths` · `feedback_reject_reason`)와 같다 */
export const LIMITS = { title: 120, body: 2000, screenPath: 200, rejectReason: 200 } as const

/**
 * 새 이슈 주소의 길이 상한. GitHub 가 받는 길이는 문서에서 찾지 못했고 이 세션에서 실제로 재지 못했다 `[불확실]` — 웹 서버가 흔히 받는
 * 요청 줄(8KB)에 맞춰 보수적으로 둔다. 넘으면 주소를 만들지 않고 줄이라고 알린다(03-flows 24 "확인").
 */
export const ISSUE_URL_MAX = 8000

/** 닫힘 칩 — 완료 + 반려(screens "의견함") */
export const CLOSED_STATUSES: readonly FeedbackStatus[] = ['DONE', 'REJECTED']

/** 의견함의 필터 버튼(그림 U8 ②) — 상태 셋과 닫힘. "완료 확인 필요" 는 R-46b */
export const FEEDBACK_CHIPS = ['RECEIVED', 'REVIEWING', 'GIT_REGISTERED', 'CLOSED'] as const
export type FeedbackChip = (typeof FEEDBACK_CHIPS)[number]

/** 보안은 공개 이슈로 올리지 않는다(13-75) */
export const canGoPublic = (kind: FeedbackKind) => kind !== 'SECURITY'

/** GitHub 라벨 — `from-ledger` + 종류(13-71). 보안은 라벨이 없다(올리지 않는다) */
const KIND_LABEL: Record<Exclude<FeedbackKind, 'SECURITY'>, string> = { BUG: 'bug', DEFECT: 'defect', FEATURE: 'feature' }

export function issueLabels(kind: FeedbackKind): string[] {
  if (kind === 'SECURITY') return []
  return ['from-ledger', KIND_LABEL[kind]]
}

/**
 * 창을 연 화면의 경로를 앱 안 경로로 다듬는다 — 언어 앞머리(`/ko`) · 질의 문자열 · `#` 뒤를 뗀다(13-71 "질의 문자열은 싣지 않는다").
 * 앱 안 경로가 아니거나 비면 null. 길면 자른다.
 */
export function cleanScreenPath(raw: string | null | undefined): string | null {
  if (!raw) return null
  let p = raw.trim().split(/[?#]/)[0] ?? ''
  if (!p.startsWith('/') || p.startsWith('//')) return null
  p = p.replace(/^\/[a-z]{2}(?=\/|$)/, '') || '/'
  // 앱 안 경로에 쓰는 글자만 — 공백 · 따옴표 · 꺾쇠가 섞이면 버린다
  if (!/^\/[A-Za-z0-9\-._~/%]*$/.test(p)) return null
  return p.slice(0, LIMITS.screenPath)
}

/** 이슈 제목 — `[의견 #n] ` + 제목(13-71). 제목은 거른 글이다 */
export function issueTitle(no: number, title: string): string {
  return `[의견 #${no}] ${title}`
}

/** 이슈 본문의 재료 — 모두 거른 글이다. 적은 사람의 이름은 받는 자리가 없다(13-114) */
export type IssueBodyInput = {
  no: number
  screenPath: string | null
  happened: string
  expected: string | null
  writerJob: string | null
}

/** 직무가 없을 때의 말 — 06-glossary "의견", 03-decisions 13-114 */
export const NO_JOB = '직무 없음'

/**
 * 이슈 본문 — 정해진 칸 순서(13-71). `## 화면`(비면 뺌) · `## 무엇이 일어났는지` · `## 어떻게 되어야 하는지`(비면 뺌) ·
 * 마지막 줄 "— 원장 의견 #n · 적은 사람 직무: …".
 */
export function issueBody(i: IssueBodyInput): string {
  const parts: string[] = []
  if (i.screenPath) parts.push(`## 화면\n${i.screenPath}`)
  parts.push(`## 무엇이 일어났는지\n${i.happened.trim()}`)
  const expected = i.expected?.trim()
  if (expected) parts.push(`## 어떻게 되어야 하는지\n${expected}`)
  parts.push(`— 원장 의견 #${i.no} · 적은 사람 직무: ${i.writerJob?.trim() || NO_JOB}`)
  return parts.join('\n\n')
}

/** `owner/name` 꼴인가(`FEEDBACK_REPO`). GitHub 의 소유자는 영문 · 숫자 · `-`, 저장소는 거기에 `.` · `_` 를 더한다 */
export function isRepo(v: string | null | undefined): v is string {
  return typeof v === 'string' && /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9._-]{1,100}$/.test(v) && !v.endsWith('/.') && !v.includes('/..')
}

/** 새 이슈 화면 주소(13-71). 값은 모두 `encodeURIComponent` 로 싼다 — 줄바꿈 · `&` · `#` 이 주소를 깨지 않게 */
export function issueNewUrl(repo: string, input: { title: string; body: string; labels: readonly string[] }): string {
  const q = [
    `title=${encodeURIComponent(input.title)}`,
    `body=${encodeURIComponent(input.body)}`,
    ...(input.labels.length > 0 ? [`labels=${encodeURIComponent(input.labels.join(','))}`] : []),
  ].join('&')
  return `https://github.com/${repo}/issues/new?${q}`
}

/**
 * 붙여 넣은 이슈 주소를 읽는다 — `https://github.com/<repo>/issues/<번호>` 꼴만(다른 저장소 · 다른 주소는 null). 끝의 `/` · 질의 · `#` 는
 * 떼고 같은 꼴로 다시 적는다. 저장소 이름은 대소문자를 가리지 않는다(GitHub 가 그렇게 읽는다).
 */
export function parseIssueUrl(raw: string, repo: string): { url: string; number: number } | null {
  const m = /^https:\/\/github\.com\/([^/?#\s]+\/[^/?#\s]+)\/issues\/(\d{1,9})\/?(?:[?#].*)?$/.exec(raw.trim())
  if (!m || m[1]!.toLowerCase() !== repo.toLowerCase()) return null
  const number = Number(m[2])
  if (!Number.isSafeInteger(number) || number < 1) return null
  return { url: `https://github.com/${repo}/issues/${number}`, number }
}

/** 이슈 주소의 번호(목록의 `#번호`). 읽지 못하면 null */
export function issueNumberOf(url: string | null): number | null {
  const m = url ? /\/issues\/(\d+)$/.exec(url) : null
  return m ? Number(m[1]) : null
}
