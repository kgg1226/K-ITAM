import { expect, test, type Page } from '@playwright/test'

/**
 * 자산이 있는 분류에는 하위 분류를 추가하지 않는다(03-flows 20 "하위 분류를 추가할 때", 03-decisions 13-457 · 리뷰 R-425).
 * 분류 추가 칸에서 상위 분류를 선택한 즉시 이유와 세분화하는 순서를 보이고 [추가]를 잠근다. 다른 상위를 선택하면 사라진다.
 * 빈 DB 를 전제하지 않는다 — 자기가 만든 분류만 본다.
 */
const blank = { serial: null, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null }
const letters = () => Array.from({ length: 3 }, () => String.fromCharCode(65 + Math.floor(Math.random() * 26))).join('')

async function addClass(page: Page, name: string, code: string, parentId: string | null) {
  const res = await page.request.post('/api/classification/classes', { data: { parentId, name, code } })
  expect(res.status()).toBe(201)
  return (await res.json()) as { id: string }
}

for (const width of [1280, 390]) {
  test(`${width}px — 자산이 있는 분류를 상위로 선택하면 안내가 보이고 [추가]를 누를 수 없다`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    const t = letters()
    const held = await addClass(page, `E2E 노트북 ${t}`, `${t}A`, null)
    const empty = await addClass(page, `E2E 빈 분류 ${t}`, `${t}B`, null)
    for (const n of ['하나', '둘']) {
      expect((await page.request.post('/api/lifecycle/assets', {
        data: { name: `E2E 세분화 자산 ${t} ${n}`, classId: held.id, attrs: {}, ...blank },
      })).status()).toBe(201)
    }

    await page.goto('/ko/settings/classification?new=1')
    const form = page.getByRole('form', { name: '새 분류' })
    const parent = form.getByLabel('상위 분류')
    const add = form.getByRole('button', { name: '추가', exact: true })
    const text = `'E2E 노트북 ${t}' 분류에 자산 2대가 있어 하위 분류를 추가할 수 없습니다. 같은 위치에 새 분류를 추가한 뒤 'E2E 노트북 ${t}' 분류를 그 아래로 이동하십시오.`

    await parent.selectOption(held.id)
    await expect(form.getByRole('alert')).toHaveText(text)
    await expect(add).toBeDisabled()
    await expect(parent).toHaveAttribute('aria-invalid', 'true')
    await expect(parent).toHaveAccessibleDescription(text)

    await parent.selectOption(empty.id)
    await expect(form.getByRole('alert')).toHaveCount(0)
    await expect(add).toBeEnabled()
    await expect(parent).not.toHaveAttribute('aria-invalid', /.*/)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
  })
}
