import { expect, test } from '@playwright/test'
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * 웹 접근성 자동 점검과 기준선(03-decisions 13-298 · 리뷰 R-251, `docs/survey/accessibility-survey.md`).
 *
 * - **범위(13-298 ①)** — `app/[locale]` 아래 모든 화면(로그인 화면 제외 — 로그인한 창에서는 열리지 않는다. 동적 화면은 목록의
 *   첫 링크) × 세 모양(1440 밝은 · 390 밝은 · 1440 어두운). axe 태그 WCAG 2.0 · 2.1 A · AA + 2.2 AA, best-practice 는 뺀다.
 *   화면 목록을 손으로 들고 있지 않는다 — `page.tsx` 를 찾아 읽으므로 새 화면은 저절로 들어오고, 기준선에 없으니 0 이 기준이다.
 * - **기준선(②)** — `e2e/a11y-baseline.json` 의 `counts` 에 화면 × 모양 × 규칙의 위반 노드 수만 적는다(선택자 없음).
 *   늘면 실패하고 어느 화면 · 모양 · 규칙이 늘었는지만 보인다. 줄면 통과하고 갱신 안내 한 줄을 남긴다.
 * - **허용 예외(③)** — `allowed` 의 규칙 · 선택자 · 결정 번호. 그 선택자 안의 노드는 세지 않는다. 결정 번호 없는 예외는 두지 않는다
 *   (rulebook 04-ui). 색 대비는 예외로 두지 않는다(④).
 *
 * 노드 수는 화면에 그려지는 줄 수를 따라가므로 **자료가 같아야 비교가 된다.** 그래서 이 점검은 `E2E_A11Y=1` 일 때만 돌고,
 * verify.md "웹 접근성" 대로 빈 DB 에 시드 + `scripts/seed-demo-cost.ts` 만 넣은 운영 빌드에서 돌린다. 다른 테스트가 자료를 더한 DB 에서는
 * 늘어난 줄이 위반 증가로 보인다. 기준선 다시 뽑기: `E2E_A11Y=1 A11Y_WRITE=1` — 줄어든 것만 반영하고, 늘어난 것은 쓰지 않고 실패한다.
 */

const ON = process.env.E2E_A11Y === '1'
const BASELINE = 'e2e/a11y-baseline.json'
const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const MODES = [
  { name: '1440', width: 1440, height: 900, dark: false },
  { name: '390', width: 390, height: 844, dark: false },
  { name: '1440d', width: 1440, height: 900, dark: true },
] as const

type Allowed = { rule: string; selector: string; decision: string; why: string }
type Counts = Record<string, Record<string, Record<string, number>>>
type Baseline = { note: string; measured: string; counts: Counts; allowed: Allowed[] }

/** `app/[locale]` 아래 page.tsx 의 주소 — 묶음 폴더 `(…)` 는 주소에 없다 */
export function screenRoutes(root = 'app/[locale]'): string[] {
  const out: string[] = []
  const walk = (dir: string, url: string) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name)
      if (statSync(p).isDirectory()) walk(p, /^\(.*\)$/.test(name) ? url : `${url}/${name}`)
      else if (name === 'page.tsx') out.push(url || '/')
    }
  }
  walk(root, '')
  return out.sort()
}

/** 로그인한 창에서 열 수 없는 화면 */
const SKIP = new Set(['/login'])

test.describe('웹 접근성 기준선 (13-298)', () => {
  test.skip(!ON, 'E2E_A11Y=1 일 때만 — 시드 + 예시 데이터만 넣은 DB 에서 돈다(verify.md "웹 접근성")')
  test.setTimeout(1_800_000)

  test('모든 화면 × 세 모양의 위반이 기준선을 넘지 않는다', async ({ browser, baseURL }) => {
    const base = JSON.parse(readFileSync(BASELINE, 'utf8')) as Baseline
    expect(base.allowed.every((a) => a.decision && a.rule && a.selector), '허용 예외는 규칙 · 선택자 · 결정 번호를 함께 적는다').toBe(true)
    expect(base.allowed.filter((a) => a.rule === 'color-contrast'), '색 대비는 예외로 두지 않는다(13-298 ④)').toEqual([])
    const axe = readFileSync(join('node_modules', 'axe-core', 'axe.min.js'), 'utf8')

    const ctx = await browser.newContext({ storageState: 'e2e/.auth/state.json' })
    const page = await ctx.newPage()

    // 동적 화면은 목록 화면의 첫 링크로 연다. 목록에 링크가 없으면 건너뛰고 이름을 남긴다
    const routes = screenRoutes().filter((r) => !SKIP.has(r))
    const statics = new Set(routes.filter((r) => !r.includes('[')))
    const paths = new Map<string, string>() // 화면(경로 모양) → 실제로 열 주소
    for (const r of statics) paths.set(r, r)
    const missing: string[] = []
    for (const r of routes.filter((x) => x.includes('['))) {
      const at = r.indexOf('/[')
      const list = r.slice(0, at)
      const rest = r.slice(r.indexOf(']', at) + 1)
      await page.goto(`/ko${list}`)
      const hrefs = await page.$$eval('a[href]', (as) => as.map((a) => a.getAttribute('href') ?? ''))
      const hit = hrefs.map((h) => h.split(/[?#]/)[0]!).find((h) => {
        const m = h.match(/^\/ko(\/.+)\/([^/]+)$/)
        return !!m && m[1] === list && !statics.has(`${list}/${m[2]}`)
      })
      if (hit) paths.set(r, hit.replace(/^\/ko/, '') + rest)
      else missing.push(r)
    }

    const now: Counts = {}
    const guards: string[] = []
    for (const m of MODES) {
      await ctx.addCookies([{ name: 'theme', value: m.dark ? 'dark' : 'light', url: baseURL! }])
      await page.setViewportSize({ width: m.width, height: m.height })
      for (const [route, path] of paths) {
        await page.goto(`/ko${path}`, { waitUntil: 'networkidle', timeout: 30_000 })
        await page.addScriptTag({ content: axe })
        const found = await page.evaluate(async ({ tags, allowed }) => {
          // @ts-expect-error — 위에서 넣은 axe-core 의 전역
          const res = await window.axe.run(document, { runOnly: { type: 'tag', values: tags } })
          const counts: Record<string, number> = {}
          for (const v of res.violations as { id: string; nodes: { target: string[] }[] }[]) {
            const left = v.nodes.filter((n) => {
              const el = document.querySelector(n.target.join(' '))
              return !allowed.some((a) => a.rule === v.id && el?.closest(a.selector))
            })
            if (left.length) counts[v.id] = left.length
          }
          // 직무 그림 예외의 전제 — 라벨에 값이 있다(13-298 ③)
          const jobs = [...document.querySelectorAll('ul.people-fig__jobs[role="img"]')].map((ul) => ({
            label: ul.getAttribute('aria-label') ?? '',
            items: ul.querySelectorAll('li').length,
          }))
          return { counts, jobs }
        }, { tags: AXE_TAGS, allowed: base.allowed })
        if (Object.keys(found.counts).length) ((now[route] ??= {})[m.name] = found.counts)
        for (const j of found.jobs) if (j.items > 0 && !/\d/.test(j.label)) guards.push(`${route} ${m.name}: 직무 그림 라벨에 인원이 없다 "${j.label}"`)
      }
    }
    await ctx.close()

    // 비교 — 기준선에 없는 화면 · 모양 · 규칙은 0
    const up: string[] = []
    const down: string[] = []
    const keys = new Set([...Object.keys(now), ...Object.keys(base.counts)])
    for (const route of [...keys].sort()) for (const m of MODES) {
      const a = base.counts[route]?.[m.name] ?? {}
      const b = now[route]?.[m.name] ?? {}
      for (const rule of new Set([...Object.keys(a), ...Object.keys(b)])) {
        const was = a[rule] ?? 0
        const is = b[rule] ?? 0
        if (is > was) up.push(`${route} · ${m.name} · ${rule}: ${was} → ${is}`)
        else if (is < was) down.push(`${route} · ${m.name} · ${rule}: ${was} → ${is}`)
      }
    }
    const total = (c: Counts) => Object.values(c).flatMap((x) => Object.values(x)).flatMap((x) => Object.values(x)).reduce((s, n) => s + n, 0)
    console.log(`웹 접근성 — 화면 ${paths.size}개 × ${MODES.length} 모양, 위반 노드 ${total(now)}(기준선 ${total(base.counts)})`)
    if (missing.length) console.log(`목록에 링크가 없어 열지 못한 화면: ${missing.join(', ')}`)
    // 이번 측정 전체 — 기준선을 처음 만들거나 늘어난 곳을 볼 때 쓴다(저장소에 넣지 않는 폴더)
    mkdirSync('test-results', { recursive: true })
    writeFileSync('test-results/a11y-now.json', JSON.stringify(now, null, 2) + '\n')
    if (down.length) {
      console.log(`기준선보다 줄었습니다 — ${down.length}곳. E2E_A11Y=1 A11Y_WRITE=1 로 기준선을 낮춥니다.`)
      if (process.env.A11Y_WRITE === '1' && up.length === 0) {
        writeFileSync(BASELINE, JSON.stringify({ ...base, measured: new Date().toISOString().slice(0, 10), counts: now }, null, 2) + '\n')
        console.log(`${BASELINE} 를 다시 썼습니다.`)
      }
    }
    expect(guards, '직무 그림 예외는 라벨에 직무명 · 인원이 있을 때만 성립한다(13-298 ③)').toEqual([])
    expect(up, '기준선보다 위반이 늘었습니다 — 화면 · 모양 · 규칙: 기준 → 지금').toEqual([])
  })
})

test('화면 목록을 page.tsx 에서 읽는다 — 묶음 폴더는 주소에 없고 동적 조각은 남는다', () => {
  const routes = screenRoutes()
  expect(routes).toContain('/assets')
  expect(routes).toContain('/assets/[id]/edit')
  expect(routes.some((r) => r.includes('('))).toBe(false)
  expect(existsSync(BASELINE)).toBe(true)
})
