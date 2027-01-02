import { expect, test, type Page } from '@playwright/test'
import { uniqueTag, watchErrors } from './helpers'
import { osDb, seedOsChoices } from './os-choices'

/**
 * 리뷰 R-420 — 자산의 OS 를 목록에서 선택(03-decisions 13-450, screens/lifecycle "OS 선택" · screens/eol "설치 가능한 최신 OS 의 선택").
 * 선택 · 상세 버전으로 자동 선택 · 두 값이 다름 · 에디션 구분이 없는 OS · 직접 입력 · 종료일 표가 빈 상태, 두 화면의 키보드 조작을 본다.
 * 이름은 지어낸 것이다(03-decisions 13-150). 만든 자산은 지우지 않는다(이름에 태그). 종료일 표는 만든 행만 지운다.
 */
const blank = { serial: null, classId: null, attrs: {}, model: null, osDetail: null, warrantyUntil: null, eolUntil: null }

async function newAsset(page: Page, data: Record<string, unknown>): Promise<string> {
  const res = await page.request.post('/api/lifecycle/assets', { data: { ...blank, ...data } })
  expect(res.status()).toBe(201)
  return ((await res.json()) as { id: string }).id
}

const pushed = (page: Page) => page.evaluate(() => {
  window.scrollTo(9999, window.scrollY)
  const x = window.scrollX
  window.scrollTo(0, window.scrollY)
  return x
})

let unseed: () => Promise<void>
test.beforeAll(async () => { unseed = await seedOsChoices() })
test.afterAll(async () => { await unseed() })

for (const width of [1280, 390]) {
  test(`${width}px — 자산 등록의 OS 선택 · 자동 선택 · 직접 입력`, async ({ page }) => {
    const errors = watchErrors(page)
    await page.setViewportSize({ width, height: 1000 })
    const name = `E2E OS 선택 ${uniqueTag(6)}`
    await page.goto('/ko/assets/new')

    // OS 를 선택하기 전 — 버전과 에디션은 비활성 "—"
    const product = page.locator('select#osProduct')
    await expect(product.locator('option').first()).toHaveText('—')
    await expect(product.locator('option').last()).toHaveText('직접 입력')
    await expect(page.locator('select#osRelease')).toBeDisabled()
    await expect(page.locator('select#osEdition')).toBeDisabled()

    // 키보드로 선택 — 포커스는 이동하지 않는다
    await product.focus()
    await page.keyboard.press('ArrowDown')
    await expect(product).toHaveValue('windows')
    await expect(product).toBeFocused()
    await expect(page.locator('select#osRelease')).toBeEnabled()

    // 상세 버전으로 버전을 자동 선택 — "자동" 태그
    await page.fill('#osDetail', '26100.10253')
    await expect(page.locator('select#osRelease')).toHaveValue('11-24h2')
    await expect(page.locator('label[for=osRelease] .tag')).toHaveText('자동')
    await page.selectOption('#osEdition', 'w')
    await expect(page.locator('select#osEdition option:checked')).toHaveText('Home · Pro')

    // 버전을 직접 변경 — 태그를 삭제하고 두 값이 다르다는 주황색 한 줄
    await page.selectOption('#osRelease', '11-25h2')
    await expect(page.locator('label[for=osRelease] .tag')).toHaveCount(0)
    await expect(page.locator('#osRelease-warn')).toHaveText('상세 버전은 11 24H2의 번호입니다.')
    await expect(page.locator('select#osRelease')).toHaveAttribute('aria-describedby', 'osRelease-warn')
    // 직접 선택한 뒤에는 상세 버전을 변경해도 버전을 변경하지 않는다
    await page.fill('#osDetail', '26100.20000')
    await expect(page.locator('select#osRelease')).toHaveValue('11-25h2')

    // 에디션 구분이 없는 OS — 에디션 칸이 없고 칸 안의 글이 바뀐다
    // 다른 OS 로 변경하면 상세 버전 · 버전 · 에디션을 함께 비운다(Windows 빌드 번호가 macOS 자산에 남지 않게)
    await page.selectOption('#osProduct', 'macos')
    await expect(page.locator('#osDetail')).toHaveValue('')
    await expect(page.locator('select#osRelease')).toHaveValue('')
    await expect(page.locator('label[for=osRelease] .tag')).toHaveCount(0)
    await expect(page.locator('#osEdition')).toHaveCount(0)
    await expect(page.locator('#osDetail')).toHaveAttribute('placeholder', '예: 26.2')
    await page.fill('#osDetail', '26.2')
    await expect(page.locator('select#osRelease')).toHaveValue('26')
    await expect(page.locator('label[for=osRelease] .tag')).toHaveText('자동')
    expect(await pushed(page)).toBe(0)

    // 직접 입력 — OS 이름 칸으로 포커스, 버전 · 에디션은 입력 칸이 되고 선택한 값을 유지
    await page.selectOption('#osProduct', '__free')
    const freeName = page.getByRole('textbox', { name: 'OS 이름' })
    await expect(freeName).toBeFocused()
    await expect(page.locator('input#osRelease')).toHaveValue('26')
    await expect(page.locator('input#osEdition')).toHaveValue('')
    await expect(page.locator('#osDetail')).not.toHaveAttribute('placeholder')
    await freeName.fill('Rocky Linux')
    await page.fill('input#osRelease', '9.4')
    expect(await pushed(page)).toBe(0)

    // 목록의 OS 를 다시 선택하면 직접 입력한 값은 사라지고, 이 화면에서 Windows 에 입력했던 값을 다시 표시한다
    await page.selectOption('#osProduct', 'windows')
    await expect(freeName).toHaveCount(0)
    await expect(page.locator('#osDetail')).toHaveValue('26100.20000')
    await expect(page.locator('select#osRelease')).toHaveValue('11-25h2')
    await expect(page.locator('select#osEdition')).toHaveValue('w')
    await page.selectOption('#osRelease', '11-24h2')
    await page.fill('#osDetail', '26100.10253')
    await expect(page.locator('select#osRelease')).toHaveValue('11-24h2')
    await page.selectOption('#osEdition', 'w')

    await page.fill('#name', name)
    await page.getByRole('button', { name: '저장' }).click()
    // 분류 없이 저장 — 한 번 확인한다(13-396 ③)
    await page.getByRole('button', { name: '분류 없이 등록' }).click()
    await page.waitForURL(/\/ko\/assets\/[0-9a-f-]{36}$/)
    // 자동 수집과 같은 형식으로 저장한다
    const c = osDb()
    const a = await c.asset.findFirstOrThrow({ where: { name }, select: { osProduct: true, osRelease: true, osEdition: true, osDetail: true } })
    await c.$disconnect()
    expect(a).toEqual({ osProduct: 'windows', osRelease: '11-24h2', osEdition: 'w', osDetail: '26100.10253' })
    expect(errors).toEqual([])
  })
}

test('수정 화면 — 저장된 표기를 선택지로 열고, OS 를 변경하지 않으면 저장된 글자를 유지한다', async ({ page }) => {
  const name = `E2E OS 유지 ${uniqueTag(6)}`
  const id = await newAsset(page, { name, osProduct: 'Windows', osRelease: '11 24H2', osEdition: 'Pro' })
  await page.goto(`/ko/assets/${id}/edit`)
  await expect(page.locator('select#osProduct')).toHaveValue('windows')
  await expect(page.locator('select#osRelease')).toHaveValue('11-24h2')
  await expect(page.locator('select#osEdition')).toHaveValue('w')
  await page.fill('#name', `${name} 변경`)
  await page.click('.asset-form button[type=submit]')
  await page.waitForURL(new RegExp(`/ko/assets/${id}$`))
  const c = osDb()
  const a = await c.asset.findUniqueOrThrow({ where: { id }, select: { osProduct: true, osRelease: true, osEdition: true } })
  await c.$disconnect()
  expect(a).toEqual({ osProduct: 'Windows', osRelease: '11 24H2', osEdition: 'Pro' })

  // 선택지에 없는 OS 는 직접 입력 상태로 연다
  const other = await newAsset(page, { name: `${name} 서버`, osProduct: 'Rocky Linux', osRelease: '9.4', osEdition: null })
  await page.goto(`/ko/assets/${other}/edit`)
  await expect(page.locator('select#osProduct')).toHaveValue('__free')
  await expect(page.getByRole('textbox', { name: 'OS 이름' })).toHaveValue('Rocky Linux')
  await expect(page.locator('input#osRelease')).toHaveValue('9.4')
})

test('모델별 설치 가능한 최신 OS — 선택 칸 두 개를 키보드로 선택한다', async ({ page }) => {
  const model = `E2E-R420-${uniqueTag(6)}`
  await page.goto('/ko/eol')
  const hw = page.locator('.eol__hw')
  await hw.locator('button:has-text("등록")').click()
  await page.fill('#hw-model', model)
  await expect(page.locator('label[for=hw-os]')).toHaveText('설치 가능한 최신 OS')
  await expect(page.locator('label[for=hw-os-release]')).toHaveText('버전')
  await expect(page.locator('select#hw-os-release')).toBeDisabled()
  await expect(hw.locator('.field-hint')).toHaveCount(0)
  await page.locator('select#hw-os').focus()
  await page.keyboard.press('ArrowDown')
  await expect(page.locator('select#hw-os')).toHaveValue('windows')
  await page.locator('select#hw-os-release').focus()
  await page.keyboard.press('ArrowDown')
  await expect(page.locator('select#hw-os-release')).not.toHaveValue('')
  const picked = await page.locator('select#hw-os-release option:checked').innerText()
  // 선택 칸 다음은 [저장]
  await page.keyboard.press('Tab')
  await expect(page.locator('.inline-form button[type=submit]')).toBeFocused()
  await page.keyboard.press('Enter')
  const row = hw.locator('.hw tbody tr').filter({ hasText: model })
  await expect(row).toHaveCount(1)
  await expect(row.locator('.hw__maxos')).toHaveText(`Windows ${picked}`)
  await row.locator('button:has-text("삭제")').click()
  await expect(row).toHaveCount(0)
})

test('종료일 표가 비어 있으면 선택 칸 없이 지금의 입력 칸이다', async ({ page }) => {
  const c = osDb()
  const all = await c.osEol.findMany()
  try {
    await c.osEol.deleteMany({})
    await page.goto('/ko/assets/new')
    for (const id of ['osProduct', 'osRelease', 'osEdition']) await expect(page.locator(`input#${id}`)).toBeVisible()
    await expect(page.locator('input#osProduct')).toHaveAttribute('placeholder', 'macos / windows / ubuntu')
    await page.goto('/ko/eol')
    await page.locator('.eol__hw button:has-text("등록")').click()
    await expect(page.locator('input#hw-os')).toBeVisible()
    await expect(page.locator('input#hw-os-release')).toBeVisible()
  } finally {
    await c.osEol.createMany({ data: all, skipDuplicates: true })
    await c.$disconnect()
  }
})
