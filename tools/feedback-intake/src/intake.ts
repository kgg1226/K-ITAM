// 제보 저장소의 작업(03-decisions 13-130 ② · 13-131 · 리뷰 R-55). 제보 저장소의 GitHub Actions 가 이슈 이벤트마다 돈다.
// 이 파일 · core/domain/report-flags.ts · modules/feedback/rules.ts 를 `build.ts` 가 `intake.cjs` 하나로 옮긴다 — 제보 저장소에는
// 그 파일만 둔다. 바깥 라이브러리가 없다(Node 내장 fetch). 권한은 작업 파일의 `issues: write` 하나.
//
// 이슈의 글은 누구나 쓴다 — 지시가 아니라 검사할 글자일 뿐이다. 이 코드는 글을 실행 · 해석하지 않고, 정규식으로만 본다.
import { reportFlags } from '../../../core/domain/report-flags'
import { BUNDLE_LINE, BUNDLE_STAGES, FIXED_STAGE, INBOX_LABEL, bundleSearchWords, isInboxIssue, issueKindOf, kindLabelOf } from '../../../modules/feedback/rules'

/** 라벨 이름(13-130 ② · 13-131 ②) */
export const ISOLATED = '격리'
export const BUNDLE = '묶음'

export type LabelDef = { name: string; color: string; description: string }

/**
 * 라벨 정의 — 손으로 한 번 돌리면(workflow_dispatch) 없는 것을 만든다. `고침 vX.Y.Z` 는 판마다 사람이 만든다.
 * `renamedFrom` 은 앞선 이름 — 새 이름이 없고 앞선 이름이 있으면 만들지 않고 이름을 바꾼다(붙은 이슈가 그대로 따라간다, 13-154).
 */
export const LABEL_DEFS: readonly (LabelDef & { renamedFrom?: string })[] = [
  { name: ISOLATED, color: 'b60205', description: '자동 검사에 걸린 제보 — 사람이 본 뒤 푼다(13-130)' },
  { name: BUNDLE, color: '5319e7', description: '같은 문제의 제보를 모으는 이슈(13-131)' },
  { name: '접수', color: 'fbca04', description: '묶음의 단계 — 받았다' },
  { name: '검토 중', color: '1d76db', description: '묶음의 단계 — 보고 있다' },
  { name: '개발 중', color: '0e8a16', description: '묶음의 단계 — 고치고 있다' },
  { name: '하지 않음', color: 'cfd3d7', description: '묶음의 단계 — 하지 않는다(까닭은 묶음 본문에)' },
  { name: INBOX_LABEL, color: 'ededed', description: '설치본의 의견함에서 온 제보(13-71 · 13-154)', renamedFrom: 'from-ledger' },
  { name: 'bug', color: 'd73a4a', description: '버그' },
  { name: 'defect', color: 'e99695', description: '결함' },
  { name: 'feature', color: 'a2eeef', description: '기능 요청' },
]

export type Issue = {
  /** 하위 이슈 API 가 받는 전역 id(번호가 아니다) */
  id: number
  number: number
  title: string
  body: string
  open: boolean
  locked: boolean
  labels: string[]
  isPull: boolean
}

/** GitHub 에 하는 일 — 테스트는 가짜로 바꾼다 */
export interface Api {
  getIssue(n: number): Promise<Issue | null>
  addLabels(n: number, labels: string[]): Promise<void>
  lock(n: number): Promise<void>
  comment(n: number, body: string): Promise<void>
  addSubIssue(parent: number, childId: number): Promise<void>
  /** 이 이슈를 하위로 둔 묶음 번호 — 없으면 null */
  parentOf(n: number): Promise<number | null>
  removeSubIssue(parent: number, childId: number): Promise<void>
  listSubIssues(parent: number): Promise<Issue[]>
  close(n: number): Promise<void>
  searchOpenBundles(words: string[]): Promise<Issue[]>
  hasLabel(name: string): Promise<boolean>
  createLabel(def: LabelDef): Promise<void>
  /** 라벨 `from` 의 이름 · 색 · 설명을 `def` 로 바꾼다 — 붙은 이슈는 그대로 */
  renameLabel(from: string, def: LabelDef): Promise<void>
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const num = (v: unknown) => (typeof v === 'number' && Number.isSafeInteger(v) && v > 0 ? v : null)

/** GitHub 의 이슈 한 건을 읽는다 — 꼴이 틀리면 null */
export function toIssue(v: unknown): Issue | null {
  if (!isObj(v)) return null
  const id = num(v.id)
  const n = num(v.number)
  if (id === null || n === null) return null
  const labels = Array.isArray(v.labels)
    ? v.labels.flatMap((l) => (typeof l === 'string' ? [l] : isObj(l) && typeof l.name === 'string' ? [l.name] : []))
    : []
  return {
    id, number: n,
    title: typeof v.title === 'string' ? v.title : '',
    body: typeof v.body === 'string' ? v.body : '',
    open: v.state !== 'closed',
    locked: v.locked === true,
    labels,
    isPull: 'pull_request' in v && v.pull_request != null,
  }
}

/** 단계 댓글(13-131 ②) — 하위 이슈마다 같은 말 */
export const stageComment = (bundle: number, stage: string) => `묶음 #${bundle} — 지금 단계: ${stage}`

/** 비슷한 묶음 제안(13-131 ④) — 잇지 않는다 */
export const suggestComment = (numbers: number[]) =>
  `비슷한 묶음: ${numbers.map((n) => `#${n}`).join(' · ')} — 같은 문제면 관리자가 묶음에 이어 드립니다(자동으로 잇지 않습니다).`

const isStage = (label: string) => (BUNDLE_STAGES as readonly string[]).includes(label) || FIXED_STAGE.test(label)

/**
 * 붙일 라벨(13-140) — 제목 `[의견]` 과 본문 끝 판 표지면 `의견함`(13-154), 본문의 종류 줄이 정해진 셋과 정확히 맞으면 그 종류 라벨.
 * 격리된 이슈에는 종류 라벨을 붙이지 않는다. 이미 붙은 것은 빼고 돌려준다. 그 밖의 글은 라벨 이름이 되지 않는다.
 */
export function labelsFor(issue: Issue, isolated: boolean): string[] {
  const want: string[] = []
  if (isolated) want.push(ISOLATED)
  if (isInboxIssue(issue.title, issue.body)) want.push(INBOX_LABEL)
  const kind = isolated ? null : issueKindOf(issue.body)
  if (kind) want.push(kindLabelOf(kind))
  return want.filter((l) => !issue.labels.includes(l))
}

/**
 * ① 검사(13-130 ②) · 라벨(13-140) — 열리거나 고쳐지거나 다시 열린 이슈. 걸리면 `격리`(+ `의견함`) → 묶음에 이어져 있으면 떼기
 *    (묶음에는 격리되지 않은 제보만, 13-131 ③) → 대화 잠금. 잠금이 맨 끝이라 권한으로 실패해도 앞의 둘은 끝나 있고 작업이 빨갛게 남는다.
 *    풀기는 사람. 걸리지 않으면 `의견함` · 종류 라벨. 묶음 이슈(사람이 쓴다)는 보지 않는다.
 * ② 잇기 · 제안(13-131 ③ ④) — **열릴 때 한 번만**. 격리되지 않았고 본문 끝이 `묶음: #n` 이며 그 번호가 열린 `묶음` 이슈면 하위 이슈로.
 *    묶음 줄이 없으면 비슷한 열린 묶음을 찾아 제안 댓글만.
 */
async function onWritten(action: string, issue: Issue, api: Api): Promise<void> {
  if (issue.labels.includes(BUNDLE)) return
  const isolated = reportFlags(issue.title, issue.body).length > 0
  const labels = labelsFor(issue, isolated)
  if (labels.length > 0) await api.addLabels(issue.number, labels)
  if (isolated) {
    const parent = await api.parentOf(issue.number)
    if (parent !== null) await api.removeSubIssue(parent, issue.id)
    if (!issue.locked) await api.lock(issue.number)
    return
  }
  if (action !== 'opened' || issue.labels.includes(ISOLATED)) return
  const m = BUNDLE_LINE.exec(issue.body.trimEnd())
  if (m) {
    const target = Number(m[1])
    if (target === issue.number) return
    const bundle = await api.getIssue(target)
    if (bundle && bundle.open && !bundle.isPull && bundle.labels.includes(BUNDLE)) await api.addSubIssue(target, issue.id)
    return
  }
  const hits = (await api.searchOpenBundles(bundleSearchWords(issue.title))).filter((h) => h.number !== issue.number && h.labels.includes(BUNDLE))
  if (hits.length > 0) await api.comment(issue.number, suggestComment(hits.slice(0, 5).map((h) => h.number)))
}

/** ③ 단계(13-131 ②) — 묶음 이슈에 단계 라벨이 붙으면 하위 이슈마다 댓글. `고침 vX.Y.Z` 는 닫을 때 한 번만(④) */
async function onLabeled(issue: Issue, label: string, api: Api): Promise<void> {
  if (!issue.labels.includes(BUNDLE) || !isStage(label) || FIXED_STAGE.test(label)) return
  for (const sub of await api.listSubIssues(issue.number)) {
    if (!sub.locked) await api.comment(sub.number, stageComment(issue.number, label))
  }
}

/** ④ 끝(13-131 ⑤) — 묶음 이슈가 `고침 vX.Y.Z` 를 달고 닫히면 하위 이슈마다 같은 댓글 · 열린 것은 닫는다 */
async function onClosed(issue: Issue, api: Api): Promise<void> {
  if (!issue.labels.includes(BUNDLE)) return
  const fixed = issue.labels.find((l) => FIXED_STAGE.test(l))
  if (!fixed) return
  for (const sub of await api.listSubIssues(issue.number)) {
    if (!sub.locked) await api.comment(sub.number, stageComment(issue.number, fixed))
    if (sub.open) await api.close(sub.number)
  }
}

/**
 * 라벨 정의를 저장소에 맞춘다 — 있으면 그대로 둔다. 없고 앞선 이름(`renamedFrom`)이 있으면 그 라벨의 이름을 바꾼다 —
 * 이미 붙은 이슈가 새 이름으로 따라간다(13-154). 둘 다 없으면 만든다. 둘 다 있으면 새 이름만 쓰고 앞선 라벨은 사람이 지운다.
 */
export async function ensureLabels(api: Api): Promise<void> {
  for (const { renamedFrom, ...def } of LABEL_DEFS) {
    if (await api.hasLabel(def.name)) continue
    if (renamedFrom && (await api.hasLabel(renamedFrom))) await api.renameLabel(renamedFrom, def)
    else await api.createLabel(def)
  }
}

/** 이벤트 하나를 처리한다 — `issues` 와 손으로 돌리기(`workflow_dispatch` — 라벨 만들기 · 이름 바꾸기)만 */
export async function handle(event: string, payload: unknown, api: Api): Promise<void> {
  if (event === 'workflow_dispatch') return ensureLabels(api)
  if (event !== 'issues' || !isObj(payload)) return
  const issue = toIssue(payload.issue)
  if (!issue || issue.isPull) return
  const action = typeof payload.action === 'string' ? payload.action : ''
  if (action === 'opened' || action === 'edited' || action === 'reopened') return onWritten(action, issue, api)
  if (action === 'labeled') {
    const label = isObj(payload.label) && typeof payload.label.name === 'string' ? payload.label.name : ''
    return onLabeled(issue, label, api)
  }
  if (action === 'closed') return onClosed(issue, api)
}

// ── GitHub REST(토큰은 작업의 GITHUB_TOKEN) ─────────────────────────────

const API = 'https://api.github.com'

/** 저장소 · 토큰으로 실제 GitHub 에 하는 일. 실패하면 던진다 — 작업이 빨갛게 남아 사람이 본다 */
export function githubApi(repo: string, token: string): Api {
  if (!/^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/.test(repo)) throw new Error('GITHUB_REPOSITORY 꼴이 아니다')
  async function call(method: string, path: string, body?: unknown): Promise<unknown> {
    const res = await fetch(`${API}${path}`, {
      method,
      headers: {
        accept: 'application/vnd.github+json',
        'x-github-api-version': '2026-03-10',
        authorization: `Bearer ${token}`,
        'user-agent': 'k-itam-feedback-intake',
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    })
    if (res.status === 404 && method === 'GET') return null
    if (!res.ok) throw new Error(`GitHub ${method} ${path.split('?')[0]} → ${res.status}`)
    return res.status === 204 ? null : res.json()
  }
  const issues = (v: unknown) => (Array.isArray(v) ? v.map(toIssue).filter((i): i is Issue => i !== null) : [])
  return {
    getIssue: async (n) => toIssue(await call('GET', `/repos/${repo}/issues/${n}`)),
    addLabels: async (n, labels) => { await call('POST', `/repos/${repo}/issues/${n}/labels`, { labels }) },
    lock: async (n) => { await call('PUT', `/repos/${repo}/issues/${n}/lock`, {}) },
    comment: async (n, body) => { await call('POST', `/repos/${repo}/issues/${n}/comments`, { body }) },
    addSubIssue: async (parent, childId) => { await call('POST', `/repos/${repo}/issues/${parent}/sub_issues`, { sub_issue_id: childId }) },
    parentOf: async (n) => toIssue(await call('GET', `/repos/${repo}/issues/${n}/parent`))?.number ?? null,
    removeSubIssue: async (parent, childId) => { await call('DELETE', `/repos/${repo}/issues/${parent}/sub_issue`, { sub_issue_id: childId }) },
    listSubIssues: async (parent) => {
      const all: Issue[] = []
      for (let page = 1; page <= 10; page++) {
        const got = issues(await call('GET', `/repos/${repo}/issues/${parent}/sub_issues?per_page=100&page=${page}`))
        all.push(...got)
        if (got.length < 100) break
      }
      return all
    },
    close: async (n) => { await call('PATCH', `/repos/${repo}/issues/${n}`, { state: 'closed', state_reason: 'completed' }) },
    searchOpenBundles: async (words) => {
      if (words.length === 0) return []
      const q = `repo:${repo} is:issue is:open label:"${BUNDLE}" ${words.join(' ')}`
      const r = await call('GET', `/search/issues?q=${encodeURIComponent(q)}&per_page=5`)
      return isObj(r) ? issues(r.items) : []
    },
    hasLabel: async (name) => (await call('GET', `/repos/${repo}/labels/${encodeURIComponent(name)}`)) !== null,
    createLabel: async (def) => { await call('POST', `/repos/${repo}/labels`, def) },
    renameLabel: async (from, def) => {
      await call('PATCH', `/repos/${repo}/labels/${encodeURIComponent(from)}`, { new_name: def.name, color: def.color, description: def.description })
    },
  }
}

/** 작업에서 부르는 곳 — 이벤트 파일을 읽어 한 번 처리한다. 글 · 토큰은 출력하지 않는다 */
export async function main(env: NodeJS.ProcessEnv, readEvent: (path: string) => string): Promise<void> {
  const { GITHUB_EVENT_NAME: event, GITHUB_EVENT_PATH: path, GITHUB_REPOSITORY: repo, GITHUB_TOKEN: token } = env
  if (!event || !path || !repo || !token) throw new Error('GitHub Actions 환경 변수가 없다(GITHUB_EVENT_NAME · GITHUB_EVENT_PATH · GITHUB_REPOSITORY · GITHUB_TOKEN)')
  await handle(event, JSON.parse(readEvent(path)) as unknown, githubApi(repo, token))
}
