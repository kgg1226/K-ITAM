import { randomInt } from 'node:crypto'
import { expect, test, type Page } from '@playwright/test'
import { overflowsX, uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-168 — 비용 · 계약 월별 탭 "달별" 막대가 가로로 밀리는 폭(390px)에서 처음 보일 때 이번 달 칸이 보이는 위치에서 시작한다
 * (R-141 과 같은 방법). 이번 달이 기간 밖이면 첫 달에서 시작하고, 1280px 은 밀지 않는 지금 모습 그대로다.
 * 기간 밖 확인은 아무 테스트도 쓰지 않는 해(1900 ~ 1939 중 하나 — r165 의 1940 ~ 1969, r156 의 1970 ~ 1999 와 겹치지 않게)에
 * 월 결제 계약 하나를 만들어 본다. 이번 달 확인용 계약은 이번 달 앞뒤 여섯 달에 걸친다. 이름은 지어낸 값이다. 캡처는 `SHOT_DIR` 이 있을 때만.
 */
async function post<T>(page: Page, url: string, data: unknown): Promise<T> {
  const res = await page.request.post(url, { data })
  expect([200, 201, 204], `${url} ${res.status()}`).toContain(res.status())
  const text = await res.text()
  return (text ? JSON.parse(text) : null) as T
}

/** 한국 시간 이번 달에서 n달 옮긴 달의 첫날 · 끝날 */
function month(n: number) {
  const now = new Date(Date.now() + 9 * 3600_000)
  const first = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + n, 1))
  const last = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + n + 1, 0))
  const d = (x: Date) => x.toISOString().slice(0, 10)
  return { first: d(first), last: d(last), label: d(first).slice(0, 7).replace('-', '/') }
}

async function contract(page: Page, tag: string, name: string, start: string, end: string, terminate: boolean) {
  const sw = await post<{ id: string }>(page, '/api/account/software', { name: `예시 ${name} 도구 ${tag}`, vendor: null, type: 'SAAS', note: null })
  const c = await post<{ id: string }>(page, '/api/cost/contracts', {
    vendor: '예시 벤더', currency: 'KRW', autoRenew: false, softwareIds: [sw.id], renewDate: null,
    name: `예시 ${name} 계약 ${tag}`, cycle: 'MONTHLY', amount: '240000', startDate: start, endDate: end,
  })
  if (!terminate) return
  // 지난 해 계약은 공용 테스트 DB 의 "갱신이 다가온 계약" 에 남지 않게 끝나는 날로 해지해 둔다(월간 비용은 그대로)
  const now = (await (await page.request.get(`/api/cost/contracts/${c.id}`)).json()) as { version: number }
  await post(page, `/api/cost/contracts/${c.id}/state`, { version: now.version, action: 'TERMINATE', on: end })
}

test('달별 막대 — 390px 에서 이번 달 칸이 보이는 위치에서 시작, 기간 밖이면 첫 달, 1280px 은 그대로 (R-168)', async ({ page }) => {
  test.setTimeout(120_000)
  const errors = watchErrors(page)
  const tag = uniqueTag(5)
  await contract(page, tag, '협업', month(-5).first, month(6).last, false)
  const y = 1900 + randomInt(40)
  await contract(page, tag, '지난 해', `${y}-01-01`, `${y}-12-31`, true)
  const block = page.locator('.costs__block--card').filter({ has: page.locator('.bars') })
  const box = block.locator('.scroll-x')
  const now = month(0).label

  for (const theme of ['light', 'dark'] as const) {
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 1000 })
      await page.goto('/ko/costs')
      if (theme === 'dark') await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
      const cur = block.locator('.bars > li.is-now')
      await expect(cur.locator('.bars__label')).toHaveText(now)
      // 이번 달 칸 전체가 스크롤 영역 안에 보인다
      await expect.poll(async () => {
        const [b, c] = await Promise.all([box.boundingBox(), cur.boundingBox()])
        return c!.x >= b!.x - 0.5 && c!.x + c!.width <= b!.x + b!.width + 0.5
      }, { message: `${theme} ${width}px 이번 달 칸이 보임` }).toBe(true)
      const scroll = await box.evaluate((el) => ({ left: el.scrollLeft, over: el.scrollWidth > el.clientWidth }))
      // 390px 은 가로로 밀리고 첫 달에서 시작하지 않는다. 1280px 은 넘치지 않아 밀지 않는다(지금 모습 그대로)
      expect(scroll.over, `${theme} ${width}px 가로로 밀림`).toBe(width === 390)
      if (width === 390) expect(scroll.left).toBeGreaterThan(0)
      else expect(scroll.left).toBe(0)
      // 페이지 세로 위치는 그대로(맨 위), 초점도 옮기지 않는다
      expect(await page.evaluate(() => window.scrollY)).toBe(0)
      expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true)
      expect(await overflowsX(page), `${theme} ${width}px 가로 넘침`).toBe(false)
      if (process.env.SHOT_DIR && width === 390) {
        await block.screenshot({ path: `${process.env.SHOT_DIR}/r168-month-scroll-${theme}-${width}.png` })
      }
    }
  }

  // 이번 달이 기간 밖(지난 기간 조회) — 첫 달에서 시작한다
  await page.setViewportSize({ width: 390, height: 1000 })
  await page.goto(`/ko/costs?from=${y}-01&to=${y}-12`)
  await expect(block.locator('.bars__label').first()).toHaveText(`${y}/01`)
  await expect(block.locator('.bars > li.is-now')).toHaveCount(0)
  expect(await box.evaluate((el) => el.scrollLeft)).toBe(0)
  expect(errors).toEqual([])
})
