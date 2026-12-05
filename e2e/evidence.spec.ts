import { readFile } from 'node:fs/promises'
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

/** 상한 시험의 자산 이름 — 실행마다 만들지 않고 이 이름으로 찾아 다시 쓴다 */
const LIMIT_ASSET = 'E2E 첨부 상한 대상'

test('첨부 — 상한과 같은 10MB 파일도 운영 빌드의 proxy 를 지나 올라간다 (리뷰 R-87)', async ({ page }) => {
  type Row = { id: string; name: string; opStatus: string }
  const found = await page.request.get('/api/lifecycle/assets', { params: { q: LIMIT_ASSET } })
  expect(found.status()).toBe(200)
  let assetId = ((await found.json()) as Row[]).find((a) => a.name === LIMIT_ASSET && a.opStatus !== 'DISPOSED')?.id
  if (!assetId) {
    const made = await page.request.post('/api/lifecycle/assets', {
      data: {
        name: LIMIT_ASSET, serial: null, classId: null, attrs: {}, model: null,
        osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null,
      },
    })
    expect(made.status()).toBe(201)
    assetId = ((await made.json()) as { id: string }).id
  }

  // 한 파일 상한과 같은 10,485,760 바이트 — 양식 머리까지 더하면 Next 의 proxy 기본 상한(10MB)을 넘는다(13-176 ①)
  const size = 10 * 1024 * 1024
  const res = await page.request.post('/api/attachments', {
    multipart: { assetId, file: { name: '상한 10MB.bin', mimeType: 'application/octet-stream', buffer: Buffer.alloc(size, 7) } },
  })
  const body = (await res.json()) as { id?: string; message?: string }
  expect(res.status(), body.message).toBe(201)
  try {
    // 잘리지 않고 다 담겼다 — 내려받은 파일이 올린 크기 그대로다
    const file = await page.request.get(`/api/attachments/${body.id}`)
    expect(file.status()).toBe(200)
    expect((await file.body()).length).toBe(size)
  } finally {
    // 10MB 가 실행마다 쌓이지 않게 지운다(07-pitfalls 39)
    expect.soft((await page.request.delete(`/api/attachments/${body.id}`)).status(), '상한 시험 첨부 지우기').toBe(204)
  }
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
  // 2026-12-01 리뷰 R-50 — 내보내기는 사이드바 "기록" 묶음의 탭이 되었다. 사이드바 → 탭 줄로 들어간다
  await page.goto('/ko')
  await page.locator('aside nav a', { hasText: '기록' }).click()
  await page.getByRole('navigation', { name: '화면 묶음' }).getByRole('link', { name: '내보내기' }).click()
  await expect(page).toHaveURL(/\/ko\/exports$/)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('내보내기')

  const select = page.locator('.exports__form select')
  if (await select.count()) {
    const period = await select.inputValue()
    // 단추는 고른 달을 만든다는 말(리뷰 62) — 기본값은 묶음이 없는 가장 최근 달
    await expect(page.locator('.exports__form button[type=submit]')).toHaveText('고른 달 묶음 생성')
    await page.click('.exports__form button[type=submit]')
    // 고르는 값은 ISO(`2026-10`), 표는 화면 표기(`2026/10`)다(03-decisions 9-5)
    const row = page.locator('.exports__monthly .exports__table tbody tr').filter({ hasText: period.replace('-', '/') })
    await expect(row).toHaveCount(1, { timeout: 30_000 })
    await expect(row).toContainText('수동')
    // 만든 달은 다시 고를 수 없다 — 증적은 만든 모습 그대로다
    if (await select.count()) await expect(select.locator(`option[value="${period}"]`)).toHaveCount(0)
  } else {
    await expect(page.locator('.exports__monthly-head')).toContainText('모두 묶음이 있습니다')
  }

  const first = page.locator('.exports__monthly .exports__table tbody tr').first()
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

/** zip 의 파일 하나를 글자로 꺼낸다(무압축 묶음). */
function zipText(z: Buffer, want: string): string {
  const end = z.length - 22
  let p = z.readUInt32LE(end + 16)
  for (let i = 0; i < z.readUInt16LE(end + 10); i++) {
    const size = z.readUInt32LE(p + 24)
    const nameLen = z.readUInt16LE(p + 28)
    const local = z.readUInt32LE(p + 42)
    if (z.subarray(p + 46, p + 46 + nameLen).toString('utf8') === want) {
      const at = local + 30 + z.readUInt16LE(local + 26)
      return z.subarray(at, at + size).toString('utf8')
    }
    p += 46 + nameLen
  }
  throw new Error(`${want} 이 묶음에 없다`)
}

test('즉시 내보내기 — 자산 목록에서 고른 자산을 들고 와 파일을 만들고, 서버에 남기지 않고 내려받는다 (U-12i)', async ({ page }) => {
  const errors = watchErrors(page)
  const t = tagOf()
  const blank = { serial: null, attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null }
  for (const n of ['가', '나']) {
    expect((await page.request.post('/api/lifecycle/assets', { data: { name: `E2E 즉시 ${t} ${n}`, classId: null, ...blank } })).status()).toBe(201)
  }

  // ── 자산 목록에서 둘을 고르고 "선택 항목 내보내기 →"(13-12) ──
  await page.goto(`/ko/assets?q=${encodeURIComponent(`E2E 즉시 ${t}`)}`)
  await expect(page.locator('.assets__table tbody tr')).toHaveCount(2)
  await page.getByRole('checkbox', { name: '이 쪽의 자산 모두 고르기' }).check()
  await page.getByRole('region', { name: '고른 항목 일괄 처리' }).getByRole('button', { name: '선택 항목 내보내기 →' }).click()
  await expect(page).toHaveURL(/\/ko\/exports\?from=assets$/)

  const form = page.locator('.exports__new')
  await expect(form.getByRole('checkbox', { name: '자산 목록 — 고른 2대' })).toBeChecked()
  // 계정 목록은 기본으로 골라져 있다 — 이번에는 자산만
  await form.getByRole('checkbox', { name: '계정 목록' }).uncheck()
  await expect(form.getByRole('switch', { name: '개인정보 가리기' })).toHaveAttribute('aria-checked', 'true')
  await expect(page.locator('.exports__steps [aria-current="step"]')).toContainText('대상 선택')

  await form.getByRole('button', { name: '파일 생성' }).click()
  const result = page.locator('.exports__result')
  await expect(result).toContainText('생성 완료', { timeout: 30_000 })
  await expect(result.getByRole('heading', { name: '생성 결과' })).toBeFocused()
  await expect(result.locator('tbody tr').filter({ hasText: '자산 목록.csv' })).toContainText('2')
  await expect(result).toContainText('김*원')
  await expect(page.locator('.exports__steps [aria-current="step"]')).toContainText('파일 생성')

  // ── 내려받기는 이 창의 메모리에서 — 서버에 다시 묻지 않는다 ──
  const [download] = await Promise.all([page.waitForEvent('download'), result.getByRole('link', { name: '내려받기' }).click()])
  expect(download.suggestedFilename()).toMatch(/^K-ITAM_내보내기_\d{8}\.zip$/)
  const zip = await readFile((await download.path())!)
  expect(zipNames(zip)).toEqual(['자산 목록.csv', '목록.txt'])
  const csv = zipText(zip, '자산 목록.csv')
  expect(csv).toContain(`E2E 즉시 ${t} 가`)
  expect(csv).toContain('취득일')
  expect(zipText(zip, '목록.txt')).toContain('자산 목록 — 고른 2대')
  await expect(page.locator('.exports__steps [aria-current="step"]')).toContainText('생성 기록 보존')

  // ── 생성 기록 — 최근 내보낸 기록에 올라오고 받기 단추는 없다 ──
  const record = page.locator('.exports__recent tbody tr').first()
  await expect(record).toContainText('자산(고른 2대) · 가림')
  await expect(record.getByRole('link')).toHaveCount(0)

  // 대상 없이 부르면 400 — 파일도 기록도 없다
  expect((await page.request.post('/api/exports/instant', { data: { targets: [], mask: true } })).status()).toBe(400)
  expect(errors).toEqual([])
})

/** 오늘(한국 날짜) — 화면의 날짜 꼴 `2026/11/29` */
const kstSlashToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date()).replaceAll('-', '/')

test('변경 이력의 "이 조건으로 내보내기" — 거른 조건을 들고 내보내기 화면으로 오고, 기간이 거꾸로면 막는다 (U-12i 둘째, 13-31 · 13-32)', async ({ page }) => {
  const errors = watchErrors(page)
  const today = kstSlashToday()
  // 오늘 분류 변경이 하나는 있게 — 분류를 하나 만든다
  // 분류 코드는 영문 대문자 — 돌릴 때마다 다른 값(asset-no.spec 과 같은 꼴, 머리 글자만 다르게)
  const n = Date.now() % (26 ** 3)
  const code = 'Y' + [Math.floor(n / 676) % 26, Math.floor(n / 26) % 26, n % 26].map((d) => String.fromCharCode(65 + d)).join('')
  expect((await page.request.post('/api/classification/classes', { data: { parentId: null, name: `E2E 내보내기 ${code}`, code } })).status()).toBeLessThan(300)

  await page.goto('/ko/settings/changes?entity=classification')
  await page.getByRole('link', { name: '이 조건으로 내보내기' }).click()
  await expect(page).toHaveURL(/\/ko\/exports\?target=changes&entity=classification$/)

  const form = page.locator('.exports__new')
  // 변경 이력 줄만 골라진다 — 다른 대상은 골라 두지 않는다(13-32)
  await expect(form.getByRole('checkbox', { name: '변경 이력 — 필터 조건(대상 종류 분류)' })).toBeChecked()
  await expect(form.getByRole('checkbox', { name: '자산 목록' })).not.toBeChecked()
  await expect(form.getByRole('checkbox', { name: '계정 목록' })).not.toBeChecked()
  // 기간 기본값 — 이번 달 1일 ~ 오늘, yyyy/mm/dd
  const from = form.getByRole('textbox', { name: '시작일' })
  const to = form.getByRole('textbox', { name: '끝일' })
  await expect(from).toHaveValue(`${today.slice(0, 8)}01`)
  await expect(to).toHaveValue(today)

  // 끝일이 시작일보다 앞서면 만들지 않는다 — 글을 보이고 끝일로 초점
  await to.fill('2020/01/01')
  await form.getByRole('button', { name: '파일 생성' }).click()
  await expect(form.getByRole('alert')).toHaveText('끝일이 시작일보다 앞섭니다.')
  await expect(to).toBeFocused()
  // 생성 결과 카드는 만든 뒤에만 있다(13-63 원칙 ③, 리뷰 R-47)
  await expect(page.locator('.exports__result')).toHaveCount(0)

  await to.fill(today)
  await expect(form.getByRole('alert')).toHaveCount(0)
  await form.getByRole('button', { name: '파일 생성' }).click()
  const result = page.locator('.exports__result')
  await expect(result).toContainText('생성 완료', { timeout: 30_000 })
  await expect(result).toContainText(`${today.slice(0, 8)}01 ~ ${today}`)
  const [download] = await Promise.all([page.waitForEvent('download'), result.getByRole('link', { name: '내려받기' }).click()])
  const zip = await readFile((await download.path())!)
  expect(zipNames(zip)).toEqual(['변경 이력.csv', '목록.txt'])
  // 가림이 켜져 있다 — 대상 · 변경 전 · 변경 후 칸이 없다(13-31)
  const csv = zipText(zip, '변경 이력.csv')
  // 첫 줄 — BOM 뒤 칸 이름(쓰는 곳이 모든 칸을 따옴표로 감싼다)
  expect(csv.charCodeAt(0)).toBe(0xfeff)
  // 작업명은 화면과 같은 열 가지, 내용은 고유한 말(13-100) — 정해진 말이라 가림을 켜도 남는다
  expect(csv.slice(1).split('\r\n')[0]!.replaceAll('"', '')).toBe('시각,작업명,내용,코드,대상 종류,동작,수행자,출처')
  expect(csv).toContain('CLASS_CREATE')
  expect(csv).not.toContain(`E2E 내보내기 ${code}`)
  expect(zipText(zip, '목록.txt')).toContain('변경 이력 필터: 대상 종류 분류')

  // "조건 풀기" — 변경 이력 전부로, 주소의 조건도 지운다
  await form.getByRole('button', { name: '조건 풀기' }).click()
  await expect(page).toHaveURL(/\/ko\/exports$/)
  await expect(form.getByRole('checkbox', { name: '변경 이력', exact: true })).toBeChecked()

  // 바로 받는 길은 없다(13-32)
  expect((await page.request.get('/api/change-log/export')).status()).toBe(404)
  expect(errors).toEqual([])
})
