import { expect, test, type Page } from '@playwright/test'
import { kstDay, overflowsX, shownDay, uniqueTag, unusedClassCode, watchErrors } from './helpers'

/**
 * 자산 등록 칸의 취득일 · 하드웨어 상세에서 자산 목록으로 가는 길(01-structure R-112 · 03-decisions 13-198 · 13-199, screens "재무 상세" ·
 * "다른 화면에 더하는 칸"). 빈 DB 를 전제하지 않는다 — 자기가 만든 대분류로 걸러 본다. 이름은 지어낸 값이다.
 * 캡처는 `SHOT_DIR` 이 있을 때만(docs/review/captures/r112/).
 */

async function send<T>(page: Page, method: 'post' | 'put' | 'patch', url: string, data: unknown): Promise<T | null> {
  const res = await page.request[method](url, { data })
  expect([200, 201, 204], `${url} ${res.status()}`).toContain(res.status())
  const text = await res.text()
  return text ? (JSON.parse(text) as T) : null
}

const blank = { serial: null, attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null }

test('등록 칸 취득일 → 내용연수 만료 미리 채움 · 개별 취득일 저장, 하드웨어 상세 분류 · 내년 링크와 계산 제외 펼침 (R-112)', async ({ page }) => {
  const errors = watchErrors(page)
  const tag = uniqueTag(5)
  const top = (await send<{ id: string }>(page, 'post', '/api/classification/classes', {
    parentId: null, name: `E2E 장비 ${tag}`, code: await unusedClassCode(page, 'Q'),
  }))!
  const leafName = `노트북 ${tag}`
  const leaf = (await send<{ id: string; version: number }>(page, 'post', '/api/classification/classes', {
    parentId: top.id, name: leafName, code: await unusedClassCode(page, 'Q'),
  }))!
  await send(page, 'patch', `/api/classification/classes/${leaf.id}`, { version: leaf.version, usefulLifeYears: 4 })

  // ── 등록 칸 — 분류 · 취득일을 고르면 내용연수 만료가 취득일 + 4년, 고친 뒤에는 다시 채우지 않는다 ──
  const year = Number(kstDay().slice(0, 4))
  const acquired = `${year - 4}-06-15`
  await page.setViewportSize({ width: 1280, height: 1000 })
  await page.goto('/ko/assets/new')
  const name = `E2E 취득일 노트북 ${tag}`
  await page.getByLabel('이름', { exact: true }).fill(name)
  await page.getByLabel('분류', { exact: true }).selectOption(leaf.id)
  const acquiredBox = page.getByRole('textbox', { name: '취득일' })
  await acquiredBox.fill(shownDay(acquired))
  await acquiredBox.press('Tab')
  const eol = page.getByRole('textbox', { name: '내용연수 만료' })
  await expect(eol).toHaveValue(shownDay(`${year}-06-15`))
  if (process.env.SHOT_DIR) await page.locator('.asset-form').screenshot({ path: `${process.env.SHOT_DIR}/r112-new-acquired.png` })
  // 고친 뒤에는 취득일을 바꿔도 다시 채우지 않는다
  await eol.fill(shownDay(`${year}-12-31`))
  await eol.press('Tab')
  await acquiredBox.fill(shownDay(`${year - 3}-01-01`))
  await acquiredBox.press('Tab')
  await expect(eol).toHaveValue(shownDay(`${year}-12-31`))
  await acquiredBox.fill(shownDay(acquired))
  await acquiredBox.press('Tab')
  await page.getByRole('button', { name: '저장' }).click()
  await expect(page).toHaveURL(/\/ko\/assets\/[0-9a-f-]{36}$/)
  const madeId = page.url().split('/').pop()!
  // 자산 상세 "구매 정보" — 개별 취득일로 저장됐다(구매가가 없어 값 줄은 "—" 와 "입력", 연 입력 칸에 그 날이 들어 있다 — 13-407 ② · 리뷰 R-360)
  const purchase = page.getByRole('region', { name: '구매 정보' })
  await purchase.getByRole('button', { name: '구매 정보 입력' }).click()
  await expect(purchase.getByRole('textbox', { name: '취득일' })).toHaveValue(shownDay(acquired))

  // 구매가를 넣어 셈에 들게 하고, 구매가 없는 자산 하나(내년 만료)를 더한다 — 계산 제외 1대 · 내년 교체 1대
  const a = await (await page.request.get(`/api/lifecycle/assets/${madeId}`)).json() as { version: number }
  await send(page, 'put', `/api/cost/assets/${madeId}/purchase`, { version: a.version, purchasePrice: '2400000', purchasedAt: acquired })
  const noPrice = `E2E 구매가 없음 ${tag}`
  const missingId = (await send<{ id: string }>(page, 'post', '/api/lifecycle/assets', {
    ...blank, name: noPrice, classId: leaf.id, eolUntil: `${year + 1}-03-01`,
  }))!.id
  // 교체 예상가는 사용 중 · 수리 중 자산만 센다(13-210) — 새 자산(재고)을 수리 중으로
  expect((await page.request.post(`/api/lifecycle/assets/${missingId}/action`, { data: { action: 'REPAIR_IN' } })).status()).toBe(204)

  // ── 하드웨어 상세 — 자기 대분류로 거른다 ──
  await page.goto(`/ko/finance/hardware?category=${top.id}`)
  const row = page.locator('.fin-page__table tbody tr').filter({ hasText: leafName })
  await expect(row).toHaveCount(1)
  // 분류 → 그 분류 + 내용연수 만료 "올해", 내년 칸 금액 → "내년"
  await expect(row.getByRole('link', { name: leafName })).toHaveAttribute('href', `/ko/assets?classId=${leaf.id}&eol=thisYear`)
  await expect(row.getByRole('link', { name: /^₩[\d,]+ · 1대 \(평균가 1대\)$/ })).toHaveAttribute('href', `/ko/assets?classId=${leaf.id}&eol=nextYear`)
  // 조작 안내 "분류를 누르면 …" 은 두지 않는다 — 분류 · 금액이 링크 모양(13-247, 리뷰 R-212)
  await expect(page.getByText('분류를 누르면', { exact: false })).toHaveCount(0)

  // 계산 제외 — 누르면 표 아래 그 자리에서 펼친다(13-363 — 주소에 펼침을 남기고 링크의 aria-expanded 로 알린다). 줄 수 = 숫자
  await expect(page.locator('.fin-page__excluded > .fin-page__note')).toHaveText(/^계산 제외 1대 — /)
  const toggle = page.locator('.fin-page__excluded-btn')
  const list = page.locator('.fin-page__excluded-list')
  await expect(list).toHaveCount(0)
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
  await expect(list.getByRole('listitem')).toHaveCount(1)
  await expect(list.getByRole('listitem')).toHaveText(`${noPrice}구매가 없음 · 취득일 없음`)
  expect(await overflowsX(page)).toBe(false)
  if (process.env.SHOT_DIR) await page.locator('.fin-page').screenshot({ path: `${process.env.SHOT_DIR}/r112-excluded-light.png` })

  await page.setViewportSize({ width: 390, height: 900 })
  await page.reload()
  await expect(list.getByRole('listitem')).toHaveCount(1)
  expect(await overflowsX(page), '390px 문서 폭 = 화면 폭').toBe(false)
  if (process.env.SHOT_DIR) await page.locator('.fin-page__excluded').screenshot({ path: `${process.env.SHOT_DIR}/r112-excluded-390.png` })
  // 줄을 누르면 자산 상세
  await list.getByRole('link', { name: noPrice }).click()
  await expect(page).toHaveURL(new RegExp(`/ko/assets/${missingId}$`))

  // ── 분류 링크로 간 자산 목록 — 그 분류 + 올해. 결과 문장과 고르기 칸에 "올해" ──
  await page.setViewportSize({ width: 1280, height: 1000 })
  await page.goto(`/ko/finance/hardware?category=${top.id}`)
  await page.locator('.fin-page__table tbody tr').filter({ hasText: leafName }).getByRole('link', { name: leafName }).click()
  await expect(page).toHaveURL(new RegExp(`/ko/assets\\?classId=${leaf.id}&eol=thisYear$`))
  await expect(page.getByRole('combobox', { name: '내용연수 만료' })).toHaveValue('thisYear')
  await expect(page.locator('.assets__result')).toContainText('내용연수 만료가 올해')
  const rows = page.locator('.assets table tbody tr')
  await expect(rows).toHaveCount(1)
  await expect(rows.first()).toContainText(name)
  // 내년 — 구매가 없는 자산만
  await page.goto(`/ko/assets?classId=${leaf.id}&eol=nextYear`)
  await expect(page.locator('.assets__result')).toContainText('내용연수 만료가 내년')
  await expect(rows).toHaveCount(1)
  await expect(rows.first()).toContainText(noPrice)
  expect(errors).toEqual([])
})
