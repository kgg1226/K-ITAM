// 제보 저장소 읽기(03-decisions 13-131 · 리뷰 R-55) — 가짜 GitHub 응답으로. GitHub 의 답을 믿지 않는다 · 실패는 "없음".
import { afterEach, describe, expect, it, vi } from 'vitest'
import { bundleOfIssue, searchOpenBundles } from '../github'

const REPO = 'example-owner/example-repo'
const issue = (n: number, over: Record<string, unknown> = {}) => ({
  number: n, title: `묶음 ${n} — 저장이 안 됨`, html_url: `https://github.com/${REPO}/issues/${n}`, state: 'open',
  labels: [{ name: '묶음' }, { name: '검토 중' }], ...over,
})

function fakeFetch(answer: (url: string) => Response | Promise<Response>) {
  const calls: { url: string; init: RequestInit | undefined }[] = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, init })
    return answer(url)
  }))
  return calls
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

afterEach(() => { vi.unstubAllGlobals() })

describe('비슷한 묶음 찾기(13-131 ③)', () => {
  it('제보 저장소의 열린 묶음만 · 토큰 없이 · 낱말과 조건만 싣는다 · 시간 제한', async () => {
    const calls = fakeFetch(() => json({ items: [issue(12), issue(40)] }))
    expect(await searchOpenBundles(REPO, ['저장', '단추'])).toEqual([
      { number: 12, title: '묶음 12 — 저장이 안 됨', url: `https://github.com/${REPO}/issues/12` },
      { number: 40, title: '묶음 40 — 저장이 안 됨', url: `https://github.com/${REPO}/issues/40` },
    ])
    expect(calls).toHaveLength(1)
    const u = new URL(calls[0]!.url)
    expect(`${u.origin}${u.pathname}`).toBe('https://api.github.com/search/issues')
    expect(u.searchParams.get('q')).toBe(`repo:${REPO} is:issue is:open label:"묶음" 저장 단추`)
    expect(u.searchParams.get('per_page')).toBe('5')
    const headers = new Headers(calls[0]!.init?.headers)
    expect(headers.has('authorization')).toBe(false)
    expect(calls[0]!.init?.signal).toBeInstanceOf(AbortSignal)
  })

  it('믿지 않는다 — 다른 저장소 주소 · 묶음 라벨 없음 · PR · 번호가 이상한 줄은 버리고, 제목은 자르고, 다섯까지', async () => {
    fakeFetch(() => json({
      items: [
        issue(1, { html_url: 'https://github.com/evil/repo/issues/1' }),
        issue(2, { html_url: 'https://evil.example/issues/2' }),
        issue(3, { labels: [{ name: '접수' }] }),
        issue(4, { pull_request: {} }),
        issue(5, { number: '5' }),
        issue(6, { title: '가'.repeat(500) }),
        ...[7, 8, 9, 10, 11, 12].map((n) => issue(n)),
      ],
    }))
    const hits = await searchOpenBundles(REPO, ['저장'])
    expect(hits.map((h) => h.number)).toEqual([6, 7, 8, 9, 10])
    expect(hits[0]!.title).toHaveLength(200)
  })

  it('실패 · 비율 제한 · 이상한 답 · 낱말 없음은 빈 목록 — 의견함을 막지 않는다', async () => {
    fakeFetch(() => { throw new Error('network down') })
    expect(await searchOpenBundles(REPO, ['저장'])).toEqual([])
    fakeFetch(() => json({ message: 'API rate limit exceeded' }, 403))
    expect(await searchOpenBundles(REPO, ['저장'])).toEqual([])
    fakeFetch(() => new Response('<html>', { status: 200 }))
    expect(await searchOpenBundles(REPO, ['저장'])).toEqual([])
    fakeFetch(() => json({ items: 'nope' }))
    expect(await searchOpenBundles(REPO, ['저장'])).toEqual([])
    const calls = fakeFetch(() => json({ items: [issue(1)] }))
    expect(await searchOpenBundles(REPO, [])).toEqual([])
    expect(calls).toHaveLength(0)
  })
})

describe('묶음 현황(13-131 ②)', () => {
  it('부모가 묶음이면 번호 · 주소 · 단계 · 닫힘', async () => {
    const calls = fakeFetch(() => json(issue(12, { labels: [{ name: '묶음' }, { name: '개발 중' }] })))
    expect(await bundleOfIssue(REPO, 171)).toEqual({ number: 12, url: `https://github.com/${REPO}/issues/12`, stage: '개발 중', closed: false })
    expect(calls[0]!.url).toBe(`https://api.github.com/repos/${REPO}/issues/171/parent`)
    fakeFetch(() => json(issue(12, { state: 'closed', labels: [{ name: '묶음' }, { name: '고침 v1.4.0' }] })))
    expect(await bundleOfIssue(REPO, 171)).toEqual({ number: 12, url: `https://github.com/${REPO}/issues/12`, stage: '고침 v1.4.0', closed: true })
  })

  it('부모가 없거나(404) 묶음이 아니거나 다른 저장소면 null', async () => {
    fakeFetch(() => json({ message: 'Not Found' }, 404))
    expect(await bundleOfIssue(REPO, 171)).toBeNull()
    fakeFetch(() => json(issue(12, { labels: [{ name: '접수' }] })))
    expect(await bundleOfIssue(REPO, 171)).toBeNull()
    fakeFetch(() => json(issue(12, { html_url: 'https://github.com/evil/repo/issues/12' })))
    expect(await bundleOfIssue(REPO, 171)).toBeNull()
    fakeFetch(() => { throw new Error('timeout') })
    expect(await bundleOfIssue(REPO, 171)).toBeNull()
  })
})
