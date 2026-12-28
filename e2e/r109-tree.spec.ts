import { expect, test, type Page } from '@playwright/test'
import { overflowsX, uniqueTag, unusedClassCode, watchErrors } from './helpers'

/**
 * 나무 목록(리뷰 R-109, 03-decisions 13-192, rulebook 04-ui "나무 목록") — 분류 목록 · 조직도가 같은 조각을 쓴다.
 * 이음선 · 하위가 있는 줄에만 펼치기 · "모두 펼치기 · 모두 접기" · 칸 머리와 세로로 맞춘 값 칸 · 0 은 흐리게 · 고른 줄 강조.
 * 처음에는 모두 펼친다. 키보드는 WAI-ARIA tree(위 · 아래 이동, 오른쪽 펼침, 왼쪽 접힘). 긴 이름은 한 줄 말줄임.
 * 빈 DB 를 전제하지 않는다 — 자기가 만든 줄만 본다.
 */

async function org(page: Page, name: string, parentId: string | null) {
  const res = await page.request.post('/api/directory/orgs', { data: { parentId, name } })
  expect(res.status()).toBe(201)
  return (await res.json()) as { id: string }
}

async function addClass(page: Page, name: string, code: string, parentId: string | null) {
  const res = await page.request.post('/api/classification/classes', { data: { parentId, name, code } })
  expect(res.status()).toBe(201)
  return (await res.json()) as { id: string }
}

const orgTree = (page: Page) => page.getByRole('tree', { name: '조직도' })
const classTree = (page: Page) => page.getByRole('tree', { name: '분류 목록' })

test('조직도 — 펼치기 · 접기 · 모두 펼치기, 키보드로 옮기고 펼치고 접는다', async ({ page }) => {
  const errors = watchErrors(page)
  const tag = uniqueTag(6)
  const top = await org(page, `E2E 나무 ${tag}`, null)
  const mid = await org(page, `E2E 나무 중 ${tag}`, top.id)
  await org(page, `E2E 나무 말 ${tag}`, mid.id)

  await page.goto(`/ko/settings/org?org=${top.id}`)
  const tree = orgTree(page)
  const topItem = tree.getByRole('treeitem', { name: new RegExp(`^E2E 나무 ${tag} 0명$`) })
  const midItem = tree.getByRole('treeitem', { name: new RegExp(`^E2E 나무 중 ${tag} 0명$`) })
  const leaf = tree.getByRole('treeitem', { name: new RegExp(`^E2E 나무 말 ${tag} 0명$`) })

  // 처음에는 모두 펼친다. 하위가 있는 줄만 aria-expanded, 단계 · 말단 꼬리표는 없다
  await expect(topItem).toHaveAttribute('aria-expanded', 'true')
  await expect(midItem).toHaveAttribute('aria-expanded', 'true')
  await expect(leaf).not.toHaveAttribute('aria-expanded')
  await expect(leaf).toBeVisible()
  await expect(topItem).toHaveAttribute('aria-level', '1')
  await expect(leaf).toHaveAttribute('aria-level', '3')
  await expect(tree).not.toContainText('말단')
  // 고른 줄은 강조, 0 은 흐리게, 칸 머리는 "조직 · 인원"
  await expect(topItem).toHaveAttribute('aria-current', 'true')
  await expect(leaf.locator('.tree__val')).toHaveClass(/tree__val--zero/)
  await expect(page.locator('.tree__cols')).toHaveText(/조직\s*인원/)

  // 인원 칸은 단계와 관계없이 세로로 맞는다
  const right = async (item: typeof leaf) => { const b = (await item.locator('.tree__val').boundingBox())!; return Math.round(b.x + b.width) }
  expect(await right(leaf)).toBe(await right(topItem))

  // ▾ 를 누르면 접히고 링크로 가지 않는다
  await midItem.locator('.tree__twisty').click()
  await expect(midItem).toHaveAttribute('aria-expanded', 'false')
  await expect(leaf).toHaveCount(0)
  await expect(page).toHaveURL(new RegExp(`org=${top.id}`))
  await midItem.locator('.tree__twisty').click()
  await expect(leaf).toBeVisible()

  // 모두 접기 · 모두 펼치기
  await page.getByRole('button', { name: '모두 접기' }).click()
  await expect(topItem).toHaveAttribute('aria-expanded', 'false')
  await expect(midItem).toHaveCount(0)
  await page.getByRole('button', { name: '모두 펼치기' }).click()
  await expect(leaf).toBeVisible()
  await expect(topItem).toHaveAttribute('aria-expanded', 'true')
  await expect(midItem).toHaveAttribute('aria-expanded', 'true')

  // 키보드 — 탭 정류장은 고른 줄 하나. 아래로 중, 왼쪽은 접기, 또 왼쪽은 상위로, 오른쪽은 펼치기, 또 오른쪽은 첫 하위로
  await expect(topItem).toHaveAttribute('tabindex', '0')
  await expect(midItem).toHaveAttribute('tabindex', '-1')
  await topItem.focus()
  await page.keyboard.press('ArrowDown')
  await expect(midItem).toBeFocused()
  await page.keyboard.press('ArrowLeft')
  await expect(midItem).toHaveAttribute('aria-expanded', 'false')
  await expect(leaf).toHaveCount(0)
  await page.keyboard.press('ArrowLeft')
  await expect(topItem).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(midItem).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await expect(midItem).toHaveAttribute('aria-expanded', 'true')
  await page.keyboard.press('ArrowRight')
  await expect(leaf).toBeFocused()
  await page.keyboard.press('ArrowUp')
  await expect(midItem).toBeFocused()
  // Enter 는 링크 그대로 — 그 조직을 고른다
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(new RegExp(`org=${mid.id}`))
  await expect(midItem).toHaveAttribute('aria-current', 'true')
  expect(errors).toEqual([])
})

test('분류 목록 — 같은 나무 모양, 3단계 긴 이름은 한 줄 말줄임이고 390px 에서 옆으로 밀리지 않는다', async ({ page }) => {
  const errors = watchErrors(page)
  const tag = uniqueTag(6)
  const a = await addClass(page, `E2E 나무 대 ${tag}`, await unusedClassCode(page, 'T'), null)
  const b = await addClass(page, `E2E 나무 중 ${tag}`, await unusedClassCode(page, 'T'), a.id)
  const longName = `E2E 나무 소 ${tag} 아주 긴 이름의 최하위 분류 — 사무용 고성능 노트북과 주변 기기 묶음`
  await addClass(page, longName, await unusedClassCode(page, 'T'), b.id)

  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 844 })
    await page.goto('/ko/settings/classification')
    const tree = classTree(page)
    await expect(page.locator('.tree__cols')).toHaveText(/분류\s*코드\s*자산/)
    const leaf = tree.getByRole('treeitem', { name: new RegExp(`^E2E 나무 소 ${tag} .* T[A-Z]{3} 0대$`) })
    await expect(leaf).toHaveAttribute('aria-level', '3')
    const label = leaf.locator('.tree__label')
    await expect(label).toHaveAttribute('title', longName)
    expect(await label.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true)
    expect(await label.evaluate((el) => el.getClientRects().length)).toBe(1)
    // 이음선 — 3단계 줄은 세로선 둘 · 꺾는 선 하나
    await expect(leaf.locator('.tree__guide')).toHaveCount(2)
    await expect(leaf.locator('.tree__elbow')).toHaveCount(1)
    // ▾ · ▸ 누르는 자리 — 24 × 24px 이상(WCAG 2.2 2.5.8, 리뷰 161)
    const twisty = tree.getByRole('treeitem', { name: new RegExp(`^E2E 나무 중 ${tag} `) }).locator('.tree__twisty')
    const box = await twisty.boundingBox()
    expect(box?.width ?? 0).toBeGreaterThanOrEqual(24)
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(24)
    expect(await overflowsX(page)).toBe(false)
  }
  expect(errors).toEqual([])
})
