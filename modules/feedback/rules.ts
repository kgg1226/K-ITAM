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

/**
 * 의견 상세의 단계 줄(13-374 ④ · 리뷰 R-306) — 접수 → 검토 중 → Git 작업 등록 → 완료. 보안은 공개 이슈가 없어 Git 작업 등록을 건너뛴다.
 * 반려는 단계가 아니라 줄 밖 버튼이다. 다섯 상태 값 · 저장은 그대로다(서버 동작 변경 없음).
 */
export function feedbackSteps(pub: boolean): FeedbackStatus[] {
  return pub ? ['RECEIVED', 'REVIEWING', 'GIT_REGISTERED', 'DONE'] : ['RECEIVED', 'REVIEWING', 'DONE']
}

/** [다음 단계로] 가 저장할 상태 — 완료 · 반려면 없다(앞 단계 · 건너뛰기는 "상태 직접 지정") */
export function nextFeedbackStatus(status: FeedbackStatus, pub: boolean): FeedbackStatus | null {
  const steps = feedbackSteps(pub)
  const i = steps.indexOf(status)
  return i < 0 || i === steps.length - 1 ? null : steps[i + 1]
}

/** 설치본의 의견함에서 온 제보에 붙는 라벨(13-71 · 13-154) */
export const INBOX_LABEL = '의견함'

/** GitHub 라벨 — `의견함` + 종류(13-71). 보안은 라벨이 없다(올리지 않는다) */
const KIND_LABEL: Record<Exclude<FeedbackKind, 'SECURITY'>, string> = { BUG: 'bug', DEFECT: 'defect', FEATURE: 'feature' }

/**
 * 붙을 라벨(미리보기에 보인다). **새 이슈 주소에는 싣지 않는다** — 라벨 권한 없는 바깥 사람은 GitHub 가 404 를 낸다.
 * 제보 저장소의 검사 작업이 제목 · 본문 표지와 종류 줄로 붙인다(13-140).
 */
export function issueLabels(kind: FeedbackKind): string[] {
  if (kind === 'SECURITY') return []
  return [INBOX_LABEL, KIND_LABEL[kind]]
}

/**
 * 상세 화면의 ID 자리를 가진 첫 칸(13-145) — 앱 경로 `app/[locale]/<첫 칸>/[id]` 의 첫 칸. 테스트가 앱 폴더와 견준다
 * (상세 화면이 새로 생기면 테스트가 잡는다).
 */
export const ID_ROUTE_PARENTS = ['assets', 'contracts', 'import', 'people', 'software'] as const
/** 같은 자리의 고정 화면 — ID 가 아니다(`/assets/new`). 테스트가 위 첫 칸 아래 `[id]` 밖의 폴더와 견준다 */
export const ID_ROUTE_STATIC = ['new', 'import', 'cloud', 'training-import'] as const
/** ID 자리에 대신 적는 글자(13-145) */
export const ID_SEGMENT = ':id'
/** 글자 검사에서 넘기는 ID 자리 — 위 첫 칸 바로 아래의 `:id` 하나뿐 */
const ID_AT = new RegExp(`^/(${ID_ROUTE_PARENTS.join('|')})/${ID_SEGMENT}(?=/|$)`)

/**
 * 창을 연 화면의 경로를 앱 안 경로로 다듬는다 — 언어 앞머리(`/ko`) · 질의 문자열 · `#` 뒤를 뗀다(13-71 "질의 문자열은 싣지 않는다").
 * 상세 화면의 ID 자리는 `:id` 로 바꾼다(13-145 — `/assets/<ID>/edit` → `/assets/:id/edit`). 이미 `:id` 면 그대로라 두 번 거쳐도 같다.
 * 앱 안 경로가 아니거나 비면 null. 길면 자른다.
 */
export function cleanScreenPath(raw: string | null | undefined): string | null {
  if (!raw) return null
  let p = raw.trim().split(/[?#]/)[0] ?? ''
  if (!p.startsWith('/') || p.startsWith('//')) return null
  p = p.replace(/^\/[a-z]{2}(?=\/|$)/, '') || '/'
  const seg = p.split('/')
  if ((ID_ROUTE_PARENTS as readonly string[]).includes(seg[1] ?? '') && seg[2] && !(ID_ROUTE_STATIC as readonly string[]).includes(seg[2])) {
    seg[2] = ID_SEGMENT
    p = seg.join('/')
  }
  // 앱 안 경로에 쓰는 글자만 — 공백 · 따옴표 · 꺾쇠가 섞이면 버린다. `:` 는 위에서 넣은 ID 자리에만 쓴다
  if (!/^\/[A-Za-z0-9\-._~/%]*$/.test(p.replace(ID_AT, '/$1'))) return null
  return p.slice(0, LIMITS.screenPath)
}

/**
 * GitHub 로 넘어가기 전 안내 줄에 보일 제보 저장소(13-146) — 단추가 열릴 때만. 꺼 두었거나(`off`) 꼴이 틀려 단추가 잠기면 null —
 * 그때는 잠긴 까닭 줄만 보인다.
 */
export function guideRepo(state: RepoState, repo: string | null): string | null {
  return state === 'READY' && repo ? repo : null
}


/** 공개 제보 이슈의 제목 머리(13-138) — 설치본 번호를 싣지 않는다(공개 저장소에서 뜻이 없고 GitHub 번호와 헷갈린다) */
export const ISSUE_TITLE_HEAD = '[의견]'

/** 이슈 제목 — `[의견] ` + 제목(13-138). 제목은 거른 글이다 */
export function issueTitle(title: string): string {
  return `${ISSUE_TITLE_HEAD} ${title}`
}

/** 본문의 종류 줄에 쓰는 말(13-138) — 정해진 셋. 보안은 공개 이슈로 올리지 않아 없다 */
export const ISSUE_KIND_WORD: Record<Exclude<FeedbackKind, 'SECURITY'>, string> = { BUG: '버그', DEFECT: '결함', FEATURE: '기능 요청' }

/** 이슈 본문의 재료 — 모두 거른 글이다. 적은 사람의 이름 · 직무와 의견 번호는 받는 자리가 없다(13-114 · 13-138) */
export type IssueBodyInput = {
  kind: Exclude<FeedbackKind, 'SECURITY'>
  screenPath: string | null
  happened: string
  expected: string | null
  /** 설치본의 판(`package.json` 의 version) */
  version: string
}

/** 본문 끝 표지(13-138) — `— K-ITAM 버전 vX.Y.Z`(이미 설치된 곳이 보내는 옛 표지 "판" 도 받는다) */
export const versionLine = (version: string) => `— K-ITAM 버전 v${version}`

/**
 * 이슈 본문 — 정해진 칸 순서(13-130 ① · 13-138). `## 구분` · `## 발생 화면`(비면 뺌) · `## 현상` ·
 * `## 기대 결과`(비면 뺌) · 마지막 줄 "— K-ITAM 버전 vX.Y.Z". 칸 이름은 격식 문서체(13-154).
 */
export function issueBody(i: IssueBodyInput): string {
  const parts: string[] = [`## 구분\n${ISSUE_KIND_WORD[i.kind]}`]
  if (i.screenPath) parts.push(`## 발생 화면\n${i.screenPath}`)
  parts.push(`## 현상\n${i.happened.trim()}`)
  const expected = i.expected?.trim()
  if (expected) parts.push(`## 기대 결과\n${expected}`)
  parts.push(versionLine(i.version))
  return parts.join('\n\n')
}

/**
 * 설치본에서 온 제보인가(13-140) — 제목이 `[의견]` 으로 시작하고 본문 끝이 판 표지다(그 뒤 `묶음: #n` 한 줄은 있어도 된다).
 * 제보 저장소의 검사 작업이 `의견함` 라벨을 붙일 때 본다(13-154).
 */
export function isInboxIssue(title: string, body: string): boolean {
  return title.trimStart().startsWith(ISSUE_TITLE_HEAD)
    && /(?:^|\n)— K-ITAM (?:버전|판) v\d{1,4}\.\d{1,4}\.\d{1,4}\s*(?:\n+묶음:\s*#\d{1,9}\s*)?$/.test(body)
}

/**
 * 본문의 종류 줄(13-140) — `## 구분`(설치본) · `### 구분`(이슈 양식) 다음 첫 글줄이 정해진 셋과 **정확히** 맞을 때만 그 종류.
 * 앞선 판의 칸 이름 `## 종류` · `### 종류` 도 같게 본다 — 이미 깔린 설치본은 옛 칸으로 보낸다(13-154).
 * 그 밖의 글은 라벨 이름이 되지 않는다(제보자가 아무 라벨이나 만들지 못하게).
 */
export function issueKindOf(body: string): Exclude<FeedbackKind, 'SECURITY'> | null {
  const m = /^#{2,3} (?:구분|종류)[ \t]*\r?\n(?:[ \t]*\r?\n)*([^\r\n]*)/m.exec(body)
  if (!m) return null
  const word = m[1]!.trim()
  for (const [k, w] of Object.entries(ISSUE_KIND_WORD)) if (w === word) return k as Exclude<FeedbackKind, 'SECURITY'>
  return null
}

/** 종류의 GitHub 라벨 이름(13-140) — 정해진 셋 */
export const kindLabelOf = (kind: Exclude<FeedbackKind, 'SECURITY'>) => KIND_LABEL[kind]

/** `FEEDBACK_REPO` 를 끄는 값(03-decisions 13-129) — 대소문자를 가리지 않는다 */
export const FEEDBACK_REPO_OFF = 'off'

/** 제보 저장소의 기본값(03-decisions 13-137) — 운영자가 만든 공개 제보 저장소. 설치본이 자기 저장소로 바꾸거나 `off` 로 끈다 */
export const DEFAULT_FEEDBACK_REPO = 'kgg1226/K-ITAM-feedback'

/** 제보 저장소 설정의 상태 — 준비됨 · 꺼 둠(`off`) · 꼴이 틀림(03-flows 24 "저장소 설정"). 비면 기본값이라 준비됨이다 */
export const REPO_STATES = ['READY', 'OFF', 'INVALID'] as const
export type RepoState = (typeof REPO_STATES)[number]

/**
 * `FEEDBACK_REPO` 의 값을 읽는다. 비면 기본값(13-137), `off` 면 꺼 둠, `owner/name` 꼴이면 그 저장소, 그 밖은 꼴이 틀림.
 */
export function repoStateOf(raw: string | null | undefined): { state: RepoState; repo: string | null } {
  const v = raw?.trim() ?? ''
  if (!v) return { state: 'READY', repo: DEFAULT_FEEDBACK_REPO }
  if (v.toLowerCase() === FEEDBACK_REPO_OFF) return { state: 'OFF', repo: null }
  return isRepo(v) ? { state: 'READY', repo: v } : { state: 'INVALID', repo: null }
}

/**
 * 보안 의견의 비공개 취약점 신고 화면(13-129). **제목 · 본문을 싣지 않는다** — 주소 질의는 브라우저 기록 · 서버 로그에 남는다.
 */
export function securityReportUrl(repo: string): string {
  return `https://github.com/${repo}/security/advisories/new`
}

/** 본문 끝의 묶음 줄(13-131 ③) — `묶음: #n`. 제보 저장소의 작업이 이 줄로 하위 이슈를 잇는다 */
export const BUNDLE_LINE = /(?:^|\n)묶음:\s*#(\d{1,9})\s*$/

/** 묶음 번호의 범위 — GitHub 이슈 번호 */
export const isBundleNumber = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 1 && n <= 999_999_999

/**
 * 본문 끝에 `묶음: #n` 을 붙인다. 이미 끝에 묶음 줄이 있으면 바꾼다(미리보기에서 고른 것을 바꾼 경우). n 이 null 이면 그 줄을 뺀다.
 */
export function withBundleLine(body: string, bundle: number | null): string {
  const base = body.replace(BUNDLE_LINE, '').trimEnd()
  return bundle === null ? base : `${base}\n\n묶음: #${bundle}`
}

/**
 * 비슷한 묶음을 찾을 낱말(13-131 ③) — **거른 제목**에서 `[의견 …]` 머리와 가린 자리(`[이름]` 따위)를 빼고, 글자 · 숫자만 남긴
 * 두 글자 이상의 낱말 여섯까지. 검색 문법 글자(`:` · `"` · `-` 따위)는 남지 않는다.
 */
export function bundleSearchWords(redactedTitle: string): string[] {
  const t = redactedTitle.replace(/^\s*\[의견[^\]]*\]\s*/, '').replace(/\[[^\]]{1,10}\]/g, ' ')
  const words = t.split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 2)
  return [...new Set(words)].slice(0, 6)
}

/** 묶음 이슈의 단계 라벨(13-131 ②) — 넷과 판마다 만드는 `고침 vX.Y.Z` */
export const BUNDLE_STAGES = ['접수', '검토 중', '개발 중', '하지 않음'] as const
export const FIXED_STAGE = /^고침 v\d{1,4}\.\d{1,4}\.\d{1,4}$/

/** `고침 vX.Y.Z` 단계의 판(`X.Y.Z`) — 고침 단계가 아니면 null(13-131 ⑤) */
export function fixedVersionOf(stage: string | null): string | null {
  const m = /^고침 v(\d{1,4}\.\d{1,4}\.\d{1,4})$/.exec(stage ?? '')
  return m ? m[1]! : null
}

/**
 * 버전 비교 — 점으로 나눈 숫자 셋을 자리마다(`0.10.0` 이 `0.9.0` 보다 높다). a 가 낮으면 음수, 같으면 0, 높으면 양수.
 * 꼴이 `X.Y.Z` 가 아니면 null(비교할 수 없음). 업데이트 확인(core/domain/release)에도 같은 함수가 있다 — 이 파일은 제보 저장소
 * 작업(tools/feedback-intake)으로 옮겨지므로 core 를 import 하지 못한다. 고치면 둘을 같이 고친다.
 */
export function compareVersions(a: string, b: string): number | null {
  const parse = (v: string) => (/^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(v) ? v.split('.').map(Number) : null)
  const x = parse(a)
  const y = parse(b)
  if (!x || !y) return null
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i]! - y[i]!
  return 0
}

/** 라벨 이름들에서 단계 하나를 고른다 — `고침 vX.Y.Z` 가 먼저, 그다음 넷의 뒤쪽(더 나아간 단계). 없으면 null */
export function stageOf(labels: readonly string[]): string | null {
  const fixed = labels.find((l) => FIXED_STAGE.test(l))
  if (fixed) return fixed
  for (const s of [...BUNDLE_STAGES].reverse()) if (labels.includes(s)) return s
  return null
}

/** `owner/name` 꼴인가(`FEEDBACK_REPO`). GitHub 의 소유자는 영문 · 숫자 · `-`, 저장소는 거기에 `.` · `_` 를 더한다 */
export function isRepo(v: string | null | undefined): v is string {
  return typeof v === 'string' && /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9._-]{1,100}$/.test(v) && !v.endsWith('/.') && !v.includes('/..')
}

/**
 * 새 이슈 화면 주소(13-71). 값은 모두 `encodeURIComponent` 로 싼다 — 줄바꿈 · `&` · `#` 이 주소를 깨지 않게.
 * **`labels=` 는 싣지 않는다** — 라벨 권한 없는 사람이 열면 GitHub 가 404 를 낸다(13-140). 라벨은 제보 저장소의 검사 작업이 붙인다.
 */
export function issueNewUrl(repo: string, input: { title: string; body: string }): string {
  return `https://github.com/${repo}/issues/new?title=${encodeURIComponent(input.title)}&body=${encodeURIComponent(input.body)}`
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
