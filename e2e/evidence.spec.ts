import { expect, test, type Page } from '@playwright/test'
import { overflowsX, watchErrors } from './helpers'

/**
 * 단계 8 완료 조건을 화면으로 고정한다 — **내보내기 한 번으로 ISMS-P 증적 세 건을 받는다.**
 * 절대 규칙 7 의 남은 두 지점(첨부 다운로드·내보내기)도 화면으로 한 번 지난다.
 *
 * 자산은 CSV 로 만든다. 꼬리를 붙여 몇 번을 돌려도 같다. 내보내기는 지난 12개월이 다 차면
 * 수동 생성 칸이 비는데, 그때는 "모두 있다" 문구와 이미 있는 묶음의 내려받기를 본다 — 건너뛰지 않는다.
 */

const tagOf = () => String(Date.now()).slice(-7)

async function importAsset(page: Page, assetNo: string, name: string) {
  await page.goto('/ko/import')
  await page.setInputFiles('.import__form input[type=file]', {
    name: `${assetNo}.csv`, mimeType: 'text/csv', buffer: Buffer.from(`자산번호,이름\n${assetNo},${name}\n`, 'utf8'),
  })
  await page.click('.import__form button[type=submit]')
  await page.waitForURL(/\/ko\/import\/[0-9a-f-]{36}$/)
  page.once('dialog', (d) => d.accept())
  await page.click('.import__apply button:has-text("적용")')
  await expect(page.locator('.page-head h1 .tag')).toHaveText('적용함', { timeout: 30_000 })
  await page.goto(`/ko/assets?q=${encodeURIComponent(assetNo)}`)
  await page.click(`a:text-is("${assetNo}")`)
  await expect(page.locator('.page-head h1')).toHaveText(assetNo)
  return /\/assets\/([0-9a-f-]{36})$/.exec(page.url())![1]!
}

/** zip 의 중앙 목록에서 파일 이름을 읽는다. */
function zipNames(z: Buffer): string[] {
  const end = z.length - 22
  expect(z.readUInt32LE(end)).toBe(0x06054b50)
  let p = z.readUInt32LE(end + 16)
  const out: string[] = []
  for (let i = 0; i < z.readUInt16LE(end + 10); i++) {
    const nameLen = z.readUInt16LE(p + 28)
    out.push(z.subarray(p + 46, p + 46 + nameLen).toString('utf8'))
    p += 46 + nameLen
  }
  return out
}

test('첨부 — 자산에 올리고, 늘 파일로 받고, 지운다', async ({ page }) => {
  const errors = watchErrors(page)
  const t = tagOf()
  await importAsset(page, `E2E-${t}-AT`, 'E2E 첨부 대상')

  const panel = page.locator('.attachments')
  await panel.locator('input[type=file]').setInputFiles({
    name: `구매 영수증 ${t}.html`, mimeType: 'text/html', buffer: Buffer.from('<script>alert(1)</script>', 'utf8'),
  })
  await panel.locator('button:has-text("올리기")').click()
  const link = panel.locator('.attachments__list a').filter({ hasText: `구매 영수증 ${t}.html` })
  await expect(link).toHaveCount(1, { timeout: 15_000 })

  // HTML 을 올려도 브라우저에서 열리지 않고 파일로 온다(03-flows 16)
  const res = await page.request.get((await link.getAttribute('href'))!)
  expect(res.status()).toBe(200)
  expect(res.headers()['content-disposition']).toMatch(/^attachment;/)
  expect(res.headers()['content-type']).toBe('application/octet-stream')
  expect(res.headers()['x-content-type-options']).toBe('nosniff')
  expect(await res.text()).toBe('<script>alert(1)</script>')
  const [download] = await Promise.all([page.waitForEvent('download'), link.click()])
  expect(download.suggestedFilename()).toBe(`구매 영수증 ${t}.html`)

  // 없는 첨부는 404, uuid 아닌 id 는 400 — 어느 쪽도 500 이 아니다
  expect((await page.request.get(`/api/attachments/${crypto.randomUUID()}`)).status()).toBe(404)
  expect((await page.request.get('/api/attachments/nope')).status()).toBe(400)

  page.once('dialog', (d) => d.accept())
  await panel.locator('li').filter({ hasText: `구매 영수증 ${t}.html` }).locator('button:has-text("지우기")').click()
  await expect(link).toHaveCount(0, { timeout: 15_000 })
  expect(errors).toEqual([])
})

test('계약서 첨부 — 계약 상세에 붙는다', async ({ page }) => {
  const t = tagOf()
  const assetId = await importAsset(page, `E2E-${t}-CT`, 'E2E 계약 대상')
  const year = new Date().getFullYear()
  const created = await page.request.post('/api/cost/contracts', {
    data: {
      name: `E2E 계약 ${t}`, vendor: null, cycle: 'ANNUAL', amount: '1200000', currency: 'KRW',
      startDate: `${year}-01-01`, endDate: `${year}-12-31`, renewDate: null, autoRenew: false, assetIds: [assetId],
    },
  })
  expect(created.status()).toBe(201)
  const { id } = await created.json()

  await page.goto(`/ko/contracts/${id}`)
  const panel = page.locator('.attachments')
  await expect(panel.locator('h2')).toContainText('계약서 첨부')
  await panel.locator('input[type=file]').setInputFiles({ name: `계약서 ${t}.pdf`, mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') })
  await panel.locator('button:has-text("올리기")').click()
  await expect(panel.locator('.attachments__list a').filter({ hasText: `계약서 ${t}.pdf` })).toHaveCount(1, { timeout: 15_000 })
})

test('내보내기 — 한 번 받으면 증적 세 건과 계약·비용, 목록이 zip 하나로 온다 (완료 조건)', async ({ page }) => {
  const errors = watchErrors(page)
  await importAsset(page, `E2E-${tagOf()}-EX`, 'E2E 내보내기 대상')
  // 주소로 바로 열지 않고 **사이드바에서 들어간다.** evidence 모듈이 `modules/index.ts` 에 없어 메뉴가
  // 없던 것을, 주소로 여는 검사는 단계 8 부터 보지 못했다(07-pitfalls 67).
  await page.goto('/ko')
  await page.locator('aside nav a', { hasText: '내보내기' }).click()
  await expect(page).toHaveURL(/\/ko\/exports$/)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('내보내기')

  const select = page.locator('.exports__form select')
  if (await select.count()) {
    const period = await select.inputValue()
    await page.click('.exports__form button[type=submit]')
    // 고르는 값은 ISO(`2026-10`), 표는 화면 표기(`2026/10`)다(03-decisions 9-5)
    const row = page.locator('.exports__table tbody tr').filter({ hasText: period.replace('-', '/') })
    await expect(row).toHaveCount(1, { timeout: 30_000 })
    await expect(row).toContainText('수동')
    // 만든 달은 다시 고를 수 없다 — 증적은 만든 모습 그대로다
    if (await select.count()) await expect(select.locator(`option[value="${period}"]`)).toHaveCount(0)
  } else {
    await expect(page.locator('.exports__manual')).toContainText('모두 묶음이 있습니다')
  }

  const first = page.locator('.exports__table tbody tr').first()
  const href = (await first.locator('a:has-text("받기")').getAttribute('href'))!
  const res = await page.request.get(href)
  expect(res.status()).toBe(200)
  expect(res.headers()['content-type']).toBe('application/zip')
  expect(res.headers()['content-disposition']).toMatch(/^attachment;/)
  const names = zipNames(await res.body())
  for (const n of ['자산 현황.csv', '자산 변동 이력.csv', '계약·비용.csv', '목록.txt']) expect(names).toContain(n)
  expect(errors).toEqual([])
})

test('390px — 내보내기 화면이 가로로 넘치지 않는다', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/ko/exports')
  expect(await overflowsX(page), '/ko/exports 가 가로로 넘친다').toBe(false)
})
