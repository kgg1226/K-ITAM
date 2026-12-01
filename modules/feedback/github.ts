// 제보 저장소를 GitHub 공개 API 로 읽는다(03-decisions 13-131 · 리뷰 R-55) — **토큰 없이**, 읽기만.
// 바깥으로 나가는 곳은 06-tech-choices "바깥 주소 허용 목록" 의 `api.github.com` 하나다(13-130 ④).
//
// GitHub 의 답을 믿지 않는다 — 꼴을 보고, 길이를 자르고, 주소는 그 저장소의 이슈 주소일 때만 싣는다.
// 실패 · 시간 넘김 · 비율 제한(토큰 없는 검색은 분당 10번, REST 는 IP 마다 시간당 60번)은 모두 "없음" 으로 돌아간다 —
// 의견함을 막지 않는다. 오류 글에 주소 · 낱말을 싣지 않고, 로그를 쓰지 않는다(절대 규칙 9).
import { isBundleNumber, stageOf } from './rules'

const API = 'https://api.github.com'
/** 기다리는 시간 — 미리보기 · 상세를 열 때 부르므로 짧게(13-131 ③ "실패하면 목록 없이 그대로") */
export const GITHUB_TIMEOUT_MS = 3000
/** 비슷한 묶음은 다섯까지(13-131 ③) */
export const BUNDLE_HITS_MAX = 5
const TITLE_MAX = 200

export type BundleHit = { number: number; title: string; url: string }
export type BundleStatus = { number: number; url: string; stage: string | null; closed: boolean }

async function getJson(path: string): Promise<unknown> {
  try {
    const res = await fetch(`${API}${path}`, {
      headers: {
        accept: 'application/vnd.github+json',
        'x-github-api-version': '2022-11-28',
        // GitHub API 는 User-Agent 를 요구한다 — 회사 · 사람을 가리키지 않는 이름
        'user-agent': 'k-itam-feedback',
      },
      signal: AbortSignal.timeout(GITHUB_TIMEOUT_MS),
      cache: 'no-store',
    })
    if (!res.ok) return null
    return await res.json()
  } catch {
    return null
  }
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** 그 저장소의 이슈 주소인가 — 다른 저장소 · 다른 꼴의 주소는 싣지 않는다 */
function issueUrlOf(repo: string, v: unknown, n: number): string | null {
  const want = `https://github.com/${repo}/issues/${n}`
  return typeof v === 'string' && v.toLowerCase() === want.toLowerCase() ? want : null
}

function labelNames(v: unknown): string[] {
  if (!Array.isArray(v)) return []
  return v.flatMap((l) => (isObj(l) && typeof l.name === 'string' && l.name.length <= 50 ? [l.name] : []))
}

/**
 * 비슷한 열린 묶음(13-131 ③) — 거른 제목의 낱말로 제보 저장소의 열린 `묶음` 이슈를 찾는다. 낱말이 없거나 실패하면 빈 목록.
 * 검색 질의에는 **거른 제목에서 뽑은 낱말만** 싣는다(`bundleSearchWords`).
 */
export async function searchOpenBundles(repo: string, words: readonly string[]): Promise<BundleHit[]> {
  if (words.length === 0) return []
  const q = `repo:${repo} is:issue is:open label:"묶음" ${words.join(' ')}`
  const data = await getJson(`/search/issues?q=${encodeURIComponent(q)}&per_page=${BUNDLE_HITS_MAX}`)
  if (!isObj(data) || !Array.isArray(data.items)) return []
  const hits: BundleHit[] = []
  for (const it of data.items) {
    if (!isObj(it) || !isBundleNumber(it.number) || typeof it.title !== 'string') continue
    if ('pull_request' in it) continue
    if (!labelNames(it.labels).includes('묶음')) continue
    const url = issueUrlOf(repo, it.html_url, it.number)
    if (!url) continue
    hits.push({ number: it.number, title: it.title.slice(0, TITLE_MAX), url })
    if (hits.length === BUNDLE_HITS_MAX) break
  }
  return hits
}

/**
 * 이어진 이슈의 묶음 현황(13-131 ②) — 그 이슈의 부모(하위 이슈 API)가 `묶음` 이슈면 번호 · 주소 · 단계 · 닫힘. 아니면 null.
 */
export async function bundleOfIssue(repo: string, issueNumber: number): Promise<BundleStatus | null> {
  const p = await getJson(`/repos/${repo}/issues/${issueNumber}/parent`)
  if (!isObj(p) || !isBundleNumber(p.number)) return null
  const labels = labelNames(p.labels)
  if (!labels.includes('묶음')) return null
  const url = issueUrlOf(repo, p.html_url, p.number)
  if (!url) return null
  return { number: p.number, url, stage: stageOf(labels), closed: p.state === 'closed' }
}
