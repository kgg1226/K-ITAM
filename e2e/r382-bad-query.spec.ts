import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { expect, test, type APIRequestContext } from '@playwright/test'

/**
 * 리뷰 R-382 재발 방지(03-decisions 13-425 ④, rulebook 04-ui "필터링된 목록") — 모든 화면과 조회(GET) api 의 주소에 형식이 잘못된 조건을
 * 보내도 500 이 되지 않는다. 화면은 그 조건을 무시하고(또는 이유를 표시하고), api 는 400 으로 응답하거나 무시한다.
 * 주소 목록은 `app/` 의 `page.tsx` · `route.ts` 를 읽어 만든다 — 화면 · api 가 추가되면 자동으로 포함된다. 로그인 api(`/api/auth`)는 뺀다.
 */

const APP = join(process.cwd(), 'app')

function files(dir: string, name: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f)
    return statSync(p).isDirectory() ? files(p, name) : f === name ? [p] : []
  })
}

/** 파일 경로 → 주소. `[locale]` 은 ko, 동적 구간은 그 앞 구간의 실제 id(없으면 아무 uuid — 404 도 500 이 아니면 된다) */
function urlOf(file: string, ids: Record<string, string>): string {
  const parts = relative(APP, file).split(sep).slice(0, -1)
  const out = parts.map((seg, i) => {
    if (seg === '[locale]') return 'ko'
    if (!seg.startsWith('[')) return seg
    return ids[parts[i - 1] ?? ''] ?? ids.any!
  })
  return `/${out.join('/')}`
}

/** 이름 · 형식이 잘못된 조건 — 화면 · api 가 읽는 이름들에 같은 값을 넣는다 */
const NAMES = [
  'q', 'from', 'to', 'personId', 'user', 'actor', 'id', 'page', 'size', 'status', 'cycle', 'softwareId', 'planId',
  'entity', 'target', 'key', 'months', 'renewals', 'tab', 'kind', 'round', 'start', 'end', 'classId', 'managerId', 'orgId',
]
const VARIANTS: Record<string, (n: string) => string> = {
  nul: (n) => `${n}=%00`,
  repeat: (n) => `${n}=a&${n}=b`,
  garbage: (n) => `${n}=x%FF%FE`,
  reversed: (n) => (n === 'from' ? 'from=2027-06' : n === 'to' ? 'to=2026-01' : `${n}=-1`),
}

async function firstId(req: APIRequestContext, path: string): Promise<string | undefined> {
  const res = await req.get(path)
  if (!res.ok()) return undefined
  const body = await res.json() as unknown
  const rows = Array.isArray(body) ? body : (body as { rows?: unknown[] }).rows ?? []
  return (rows[0] as { id?: string } | undefined)?.id
}

test('형식이 잘못된 주소 조건으로 500 이 되는 화면 · 조회 api 가 없다(R-382)', async ({ request }) => {
  test.setTimeout(600_000)
  const any = '00000000-0000-4000-8000-000000000000'
  const ids: Record<string, string> = {
    any,
    assets: (await firstId(request, '/api/lifecycle/assets')) ?? any,
    people: (await firstId(request, '/api/directory/people')) ?? any,
    contracts: (await firstId(request, '/api/cost/contracts')) ?? any,
    software: (await firstId(request, '/api/account/software')) ?? any,
  }
  const pages = files(APP, 'page.tsx').map((f) => urlOf(f, ids))
  const apis = files(join(APP, 'api'), 'route.ts')
    .filter((f) => !f.includes(`${sep}auth${sep}`))
    .filter((f) => /\bGET\b/.test(readFileSync(f, 'utf8')))
    .map((f) => urlOf(f, ids))
  expect(pages.length).toBeGreaterThan(50)
  expect(apis.length).toBeGreaterThan(50)

  const jobs = [...new Set([...pages, ...apis])].flatMap((u) =>
    Object.entries(VARIANTS).map(([k, v]) => ({ k, url: `${u}?${NAMES.map(v).join('&')}` })))
  const bad: string[] = []
  let i = 0
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (i < jobs.length) {
      const job = jobs[i++]!
      const res = await request.get(job.url, { maxRedirects: 0 })
      if (res.status() >= 500) bad.push(`${res.status()} ${job.k} ${job.url.split('?')[0]}`)
      await res.dispose()
    }
  }))
  expect(bad).toEqual([])
})
