import { expect, test, type Page } from '@playwright/test'
import { overflowsX, watchErrors } from './helpers'

/**
 * 리뷰 R-159 — 조직도의 값이 적을 때 · 예시 데이터. **빈 테스트 DB(마이그레이션 · 시드만)에서만 돈다** — `E2E_EMPTY_DB=1` 일 때.
 * 이 화면은 회사 전체(최상위 조직들)를 세므로 공용 테스트 DB 에서는 다른 테스트의 조직이 늘 보인다(리뷰 207 캡처 원칙).
 * ① 조직이 없으면 — 왼쪽 "등록된 조직이 없습니다." 한 줄, 오른쪽은 비어 있다(R-213).
 * ② 조직이 하나뿐이고 사람이 없으면 — 왼쪽 조직도 없이 그 조직을 전체 너비로, 숫자 카드는 막대 · 비율 없이, 소속은 "하위 조직이 없습니다".
 * ③ 시안과 같은 짜임(회사 > 본부 둘 > 팀 넷, 재직 38명 · 자산 · 소프트웨어 비용) — 개발본부를 고른 화면.
 * 밝은 · 어두운 × 1280 · 390px 캡처는 `SHOT_DIR` 이 있을 때만. 이름은 지어낸 값, 메일은 example.com.
 */
test.skip(process.env.E2E_EMPTY_DB !== '1', '빈 테스트 DB 에서만 — E2E_EMPTY_DB=1')

async function post<T = { id: string }>(page: Page, url: string, data: unknown): Promise<T> {
  const res = await page.request.post(url, { data })
  expect([200, 201, 204], `${url} ${res.status()}`).toContain(res.status())
  const text = await res.text()
  return (text ? JSON.parse(text) : null) as T
}

type View = readonly ['light' | 'dark', number]
const ALL: readonly View[] = [['light', 1280], ['light', 390], ['dark', 1280], ['dark', 390]]

async function eachView(page: Page, url: string, name: string, check: () => Promise<void>) {
  for (const [theme, width] of ALL) {
    await page.setViewportSize({ width, height: 1000 })
    await page.goto(url)
    if (theme === 'dark') {
      await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
      await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(23, 24, 28)')
    }
    await check()
    expect(await overflowsX(page), `${theme} ${width}px 가로 넘침`).toBe(false)
    if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/r159-org-${name}-${theme}-${width}.png`, fullPage: true })
  }
}

const side = (page: Page) => page.getByRole('region', { name: '조직 상세' })
const FAMILY = ['김', '이', '박', '최', '정', '강', '조', '윤', '장', '임', '한', '오']
const GIVEN = ['서준', '하은', '도윤', '지우', '민서', '예준', '수아', '시우', '지호', '하린', '유나', '태윤']
let seq = 0
const nextName = () => { const i = seq++; return `${FAMILY[i % FAMILY.length]}${GIVEN[(i * 5 + Math.floor(i / FAMILY.length)) % GIVEN.length]}` }

test('값이 적을 때 · 예시 데이터 — 안내 줄, 조직 하나는 전체 너비, 인원 막대 · 숫자 카드 · 소속 막대 (R-159)', async ({ page }) => {
  test.setTimeout(400_000)
  const errors = watchErrors(page)

  // ① 조직 없음
  await eachView(page, '/ko/settings/org', 'empty', async () => {
    await expect(page.locator('.org__empty')).toBeVisible()
    await expect(page.locator('.org__empty')).toHaveText('등록된 조직이 없습니다.')
    await expect(side(page)).toHaveText('')
  })

  // ② 조직 하나 · 사람 없음
  const root = await post(page, '/api/directory/orgs', { parentId: null, name: '예시 주식회사' })
  await eachView(page, '/ko/settings/org', 'solo', async () => {
    await expect(page.getByRole('navigation', { name: '조직도' })).toHaveCount(0)
    const head = side(page).getByRole('region', { name: '예시 주식회사' })
    await expect(head.locator('.org-fig').first().locator('.org-fig__sub')).toHaveText('바로 속한 사람 0명')
    await expect(head.locator('.org-fig__bar')).toHaveCount(0)
    await expect(head.locator('.org-split__empty')).toHaveText('하위 조직이 없습니다')
  })

  // ③ 시안과 같은 짜임 — 개발본부 22(플랫폼 12 · 앱 9 · 직속 1) · 경영지원본부 16(재무 6 · 운영 10)
  const dev = await post(page, '/api/directory/orgs', { parentId: root.id, name: '개발본부' })
  const plat = await post(page, '/api/directory/orgs', { parentId: dev.id, name: '플랫폼팀' })
  const app = await post(page, '/api/directory/orgs', { parentId: dev.id, name: '앱팀' })
  const mgmt = await post(page, '/api/directory/orgs', { parentId: root.id, name: '경영지원본부' })
  const fin = await post(page, '/api/directory/orgs', { parentId: mgmt.id, name: '재무팀' })
  const ops = await post(page, '/api/directory/orgs', { parentId: mgmt.id, name: '운영팀' })
  const sw = await post(page, '/api/account/software', { name: '예시 협업 도구', vendor: null, type: 'SAAS', note: null })
  const plan = await post(page, '/api/account/plans', { softwareId: sw.id, name: '기본', seatTotal: 100, unitPrice: '18000', unitPriceMonths: 1, currency: 'KRW', order: 1 })
  let n = 0
  const people = async (orgId: string, count: number, assets: number, seats: number) => {
    const ids: string[] = []
    for (let i = 0; i < count; i++) {
      n += 1
      const p = await post(page, '/api/directory/people', { email: `emp${n}@example.com`, name: nextName(), orgId, jobRoleId: null })
      ids.push(p.id)
      if (i < assets) {
        const a = await post(page, '/api/lifecycle/assets', {
          name: `예시 노트북 ${n}`, classId: null, serial: null, attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null,
        })
        await post(page, `/api/lifecycle/assets/${a.id}/action`, { action: 'ASSIGN', holderId: p.id })
      }
      if (i < seats) {
        await post(page, '/api/account/accounts', {
          softwareId: sw.id, planId: plan.id, personId: p.id, isAdmin: false, consumesSeat: true, isShared: false, sharedAccountResponsibleId: null, loginId: `emp${n}`,
        })
      }
    }
    return ids
  }
  const [lead] = await people(dev.id, 1, 2, 1)
  await people(plat.id, 12, 12, 12)
  await people(app.id, 9, 9, 9)
  await people(fin.id, 6, 3, 2)
  await people(ops.id, 10, 5, 4)
  type Node = { id: string; version: number; children?: Node[] }
  const flat = (ns: Node[]): Node[] => ns.flatMap((x) => [x, ...flat(x.children ?? [])])
  const orgNow = flat((await (await page.request.get('/api/directory/orgs')).json()) as Node[]).find((o) => o.id === dev.id)!
  expect((await page.request.patch(`/api/directory/orgs/${dev.id}`, { data: { version: orgNow.version, name: '개발본부', headId: lead } })).status()).toBe(204)

  await eachView(page, `/ko/settings/org?org=${dev.id}`, 'example', async () => {
    await expect(page.getByRole('treeitem', { name: /^예시 주식회사 38명$/ })).toBeVisible()
    await expect(page.locator('.tree__row[aria-current="true"] .tree__bar i')).toHaveCount(1)
    const head = side(page).getByRole('region', { name: '개발본부' })
    await expect(head.locator('.org-fig')).toHaveCount(3)
    await expect(head.getByRole('link', { name: '22명' })).toBeVisible()
    await expect(head.locator('.org-fig__sub').first()).toHaveText('회사의 58% · 바로 속한 사람 1명')
    await expect(head.locator('.org-fig').nth(1).getByRole('link', { name: /^\d+대$/ })).toBeVisible()
    await expect(head.locator('.org-split__legend li')).toHaveText(['플랫폼팀 12명 55%', '앱팀 9명 41%', '직속 1명 5%'])
  })

  expect(errors).toEqual([])
})
