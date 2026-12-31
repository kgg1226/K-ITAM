import { expect, test, type Page } from '@playwright/test'
import { overflowsX, softwareNamed, uniqueTag, watchErrors } from './helpers'

/**
 * 계약의 자산 연결 칸은 필요할 때만 표시한다(03-decisions 13-415 · 리뷰 R-370) — 연결한 자산이 없으면 버튼 한 줄, 클릭하면 검색 칸.
 * 등록 · 갱신 · 수정이 같은 폼이다. 결제 주기를 변경하면 버튼 글과 설명이 따라 바뀌고, 찾는 자산이 없으면 "결과 없음" 을 표시한다.
 */
async function newAsset(page: Page, name: string) {
  const res = await page.request.post('/api/lifecycle/assets', {
    data: {
      name, classId: null, serial: null, attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null,
    },
  })
  expect(res.status()).toBe(201)
  const { id } = (await res.json()) as { id: string }
  const { assetNo } = (await (await page.request.get(`/api/lifecycle/assets/${id}`)).json()) as { assetNo: string }
  return { id, assetNo }
}

test('자산이 없는 계약은 버튼 한 줄이고, 주기를 따라 글이 바뀌며, 저장한 자산은 수정 화면에서 펼쳐져 있다', async ({ page }) => {
  const errs = watchErrors(page)
  const tag = uniqueTag(6)
  const a = await newAsset(page, `연결 노트북 ${tag}`)
  const b = await newAsset(page, `연결 노트북 ${tag}`)

  await page.goto('/ko/contracts/new')
  const box = page.locator('.contract-form__assets')
  const find = box.getByRole('combobox')
  await expect(find).toHaveCount(0)
  await page.selectOption('#cycle', 'ONETIME')
  await expect(box.getByRole('button', { name: '구매한 자산 연결' })).toHaveText('+ 구매한 자산 연결')
  await page.selectOption('#cycle', 'MONTHLY')

  // 키보드로 열어도 초점이 검색 칸으로 간다 — 버튼이 사라지면서 초점을 잃지 않는다
  await box.getByRole('button', { name: '임대 · 유지보수 자산 연결' }).press('Enter')
  await expect(find).toBeFocused()
  await expect(find).toHaveAccessibleDescription('금액을 이 자산의 임대 · 유지보수 비용으로 집계합니다.')

  // 없는 자산 — Enter 를 눌러도 계약을 제출하지 않는다
  await find.fill(`없는 자산 ${tag}`)
  await expect(box.locator('.pick__empty')).toHaveText('결과 없음')
  await find.press('Enter')
  await expect(page).toHaveURL(/\/contracts\/new$/)
  await expect(page.locator('.contract-form > .field-error')).toHaveCount(0)

  // 이름이 같은 두 대 — 칩에 자산번호가 보인다. 두 대가 되면 똑같이 나눈다고 알린다
  await find.fill(tag)
  await box.locator(`.pick__opt[data-id="${a.id}"]`).click()
  await expect(box.locator('.form-help')).not.toContainText('똑같이')
  await box.locator(`.pick__opt[data-id="${b.id}"]`).click()
  await expect(box.locator('.pick__chip')).toHaveText([a, b].map((x) => new RegExp(`^${x.assetNo} 연결 노트북 ${tag}`)))
  await expect(box.locator('.form-help')).toHaveText('금액을 이 자산의 임대 · 유지보수 비용으로 집계합니다. 대상 2개에 똑같이 나눕니다.')
  // Tab 으로 [저장] 에 가면 후보가 닫혀 버튼을 덮지 않는다
  await find.press('Tab')
  await expect(page.locator('.contract-form button[type=submit]')).toBeFocused()
  await expect(box.locator('.pick__pop')).toHaveCount(0)
  await page.selectOption('#cycle', 'ONETIME')
  await expect(box.locator('.form-help')).toHaveText('계약 금액 · 시작일이 이 자산의 구매가 · 취득일이 됩니다. 금액은 대상 2개에 똑같이 나눕니다.')
  await page.selectOption('#cycle', 'MONTHLY')

  await page.fill('#name', `연결 임대 ${tag}`)
  await page.fill('#amount', '180000')
  await page.fill('#startDate', '2026/01/01')
  await page.click('.contract-form button[type=submit]')
  await page.waitForURL(/\/ko\/contracts\/[0-9a-f-]{36}$/)
  await expect(page.locator('.contract__facts')).toContainText(a.assetNo)
  await expect(page.locator('.contract__facts')).toContainText(b.assetNo)

  // 수정 — 펼친 채로 열리고(초점은 옮기지 않는다) 한 대를 빼고 저장하면 한 대만 남는다
  const url = page.url()
  await page.goto(`${url}/edit`)
  await expect(find).toBeVisible()
  await expect(find).not.toBeFocused()
  await box.getByRole('button', { name: `${b.assetNo} 연결 노트북 ${tag} 선택 해제` }).click()
  await page.click('.contract-form button[type=submit]')
  await page.waitForURL(url)
  await expect(page.locator('.contract__facts')).toContainText(a.assetNo)
  await expect(page.locator('.contract__facts')).not.toContainText(b.assetNo)

  // 갱신 — 앞 계약의 자산을 이어받아 펼친 채로 연다
  await page.goto(`/ko/contracts/new?renewFrom=${url.split('/').pop()}`)
  await expect(box.locator('.pick__chip')).toHaveCount(1)
  // 만든 계약은 삭제한다 — 이번 달 비용 합계에 남지 않게
  expect((await page.request.delete(`/api/cost/contracts/${url.split('/').pop()}`)).status()).toBe(204)
  expect(errs).toEqual([])
})

test('후보가 목록 높이를 넘으면 화살표로 이동한 후보가 보이게 스크롤한다', async ({ page }) => {
  const tag = uniqueTag(6)
  for (let i = 0; i < 8; i++) await newAsset(page, `화살표 자산 ${tag}`)
  await page.goto('/ko/contracts/new')
  const box = page.locator('.contract-form__assets')
  await box.getByRole('button', { name: '자산 연결' }).click()
  const find = box.getByRole('combobox')
  await find.fill(tag)
  await expect(box.locator('.pick__opt')).toHaveCount(8)
  // 위 화살표는 마지막 후보로, 아래 화살표는 다시 첫 후보로 간다
  for (const [key, at] of [['ArrowUp', 7], ['ArrowDown', 0]] as const) {
    await find.press(key)
    const on = box.locator('.pick__opt').nth(at)
    await expect(on).toHaveClass(/\bon\b/)
    const [o, p] = [(await on.boundingBox())!, (await box.locator('.pick__pop').boundingBox())!]
    expect(o.y).toBeGreaterThanOrEqual(p.y - 1)
    expect(o.y + o.height).toBeLessThanOrEqual(p.y + p.height + 1)
  }
})

test('소프트웨어 두 개를 선택하면 자산 칸을 열지 않아도 똑같이 나눈다고 알리고, 390px 에서 옆으로 밀리지 않는다', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await softwareNamed(page, '예시 나눔 도구 하나')
  await softwareNamed(page, '예시 나눔 도구 둘')
  await page.goto('/ko/contracts/new')
  const box = page.locator('.contract-form__assets')
  await page.locator('.contract-form__software').getByLabel('예시 나눔 도구 하나').check()
  await expect(box.locator('.form-help')).toHaveCount(0)
  await page.locator('.contract-form__software').getByLabel('예시 나눔 도구 둘').check()
  await expect(box.locator('.form-help')).toHaveText('금액은 대상 2개에 똑같이 나눕니다.')
  await box.getByRole('button', { name: '자산 연결' }).click()
  await expect(box.getByRole('combobox')).toBeFocused()
  expect(await overflowsX(page)).toBe(false)
})
