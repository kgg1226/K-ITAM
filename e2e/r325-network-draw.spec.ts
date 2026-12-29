import { expect, test, type Locator, type Page } from '@playwright/test'
import { overflowsX, watchErrors } from './helpers'

/**
 * 리뷰 R-325 — 네트워크 구성도 그리기(screens "구성도 그리기", 03-flows 48, 03-decisions 13-388).
 * ① 기본 배치 선택 → 장비 끌어 놓기 · 눌러 넣기 → 오른쪽 점을 끌어 연결 · [연결] 로 연결 → 이름 변경 → 실행 취소 → 저장 → 새 버전(PNG) → [수정].
 * ② 포인터 없이 — 키보드로 넣기 · 옮기기 · 삭제. ③ 어두운 테마 · 390px 가로 넘침 없음.
 * 캡처는 `SHOT_DIR` 이 있을 때만.
 */
const shot = async (page: Page, name: string) => {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png` })
}
const nodes = (page: Page) => page.locator('.ndraw__node')
const links = (page: Page) => page.locator('.ndraw__link')

async function dragTo(page: Page, from: Locator, x: number, y: number) {
  const b = (await from.boundingBox())!
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
  await page.mouse.down()
  await page.mouse.move(b.x + b.width / 2 + 20, b.y + b.height / 2 + 10, { steps: 3 })
  await page.mouse.move(x, y, { steps: 6 })
  await page.mouse.up()
}

test('기본 배치에서 시작해 장비를 놓고 연결한 뒤 저장하면 새 버전이 되고, [수정] 으로 이어 그린다 (R-325)', async ({ page }) => {
  test.setTimeout(120_000)
  const errors = watchErrors(page)
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/ko/network-map')
  await shot(page, 'after-map-before-draw')
  await page.getByRole('link', { name: '구성도 그리기' }).click()
  await expect(page).toHaveURL(/\/network-map\/draw$/)
  await expect(page.getByRole('heading', { level: 1, name: '구성도 그리기' })).toBeVisible()
  await expect(page.getByRole('button', { name: '저장', exact: true })).toBeDisabled()
  await shot(page, 'after-start')

  await page.getByRole('button', { name: '사무실 + 서버실', exact: true }).click()
  const n0 = await nodes(page).count()
  const l0 = await links(page).count()
  expect(n0).toBeGreaterThanOrEqual(7) // 공통 여섯 + 서버망 하나 이상(등록된 서버가 없으면 기본 둘)
  await shot(page, 'after-template')

  // 장비를 끌어 빈 자리에 놓는다
  const box = page.locator('.ndraw__canvas')
  expect(await box.evaluate((el) => el.scrollWidth <= el.clientWidth), '기본 배치가 1280px 화면에서 가로로 넘친다').toBe(true)
  const canvas = (await box.boundingBox())!
  await dragTo(page, page.locator('.ndraw__tool', { hasText: '프린터' }), canvas.x + 330, canvas.y + 420)
  await expect(nodes(page)).toHaveCount(n0 + 1)
  const added = page.locator('.ndraw__node.is-on')
  await expect(added).toHaveAccessibleName('프린터 프린터')

  // 이름과 IP 를 적는다
  await page.getByLabel('이름', { exact: true }).fill('2층 프린터')
  await page.getByLabel('IP · 메모').fill('192.0.2.40')
  await expect(added.locator('b')).toHaveText('2층 프린터')

  // 오른쪽 점을 끌어 스위치에 연결
  const sw = nodes(page).filter({ hasText: '스위치' }).first()
  const sb = (await sw.boundingBox())!
  await added.hover()
  await dragTo(page, added.locator('.ndraw__port'), sb.x + 40, sb.y + sb.height / 2)
  await expect(links(page)).toHaveCount(l0 + 1)

  // 끌지 않고 [연결] 로 연결 — 눌러 넣은 PC 와 방화벽
  await page.locator('.ndraw__tool', { hasText: '업무 PC' }).click()
  await expect(nodes(page)).toHaveCount(n0 + 2)
  await page.getByRole('button', { name: '연결', exact: true }).click()
  await expect(page.locator('.ndraw__hint')).toHaveText('연결할 장비를 선택하십시오.')
  await nodes(page).filter({ hasText: '방화벽' }).first().click()
  await expect(links(page)).toHaveCount(l0 + 2)
  await shot(page, 'after-edit')

  // 실행 취소 · 다시 실행
  await page.getByRole('button', { name: '실행 취소' }).click()
  await expect(links(page)).toHaveCount(l0 + 1)
  await page.getByRole('button', { name: '다시 실행' }).click()
  await expect(links(page)).toHaveCount(l0 + 2)

  // 저장하지 않고 다른 메뉴를 누르면 묻는다
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('link', { name: '자산', exact: true }).click()
  const leave = page.getByRole('dialog', { name: '저장하지 않은 변경이 있습니다' })
  await expect(leave).toBeVisible()
  await leave.getByRole('button', { name: '계속 수정' }).click()
  await expect(page).toHaveURL(/\/network-map\/draw$/)

  // 저장 — 변경된 점은 미리 채워져 있다
  await page.getByRole('button', { name: '저장', exact: true }).click()
  const dlg = page.getByRole('dialog')
  await expect(dlg.getByLabel('변경된 점')).toHaveValue(/^직접 그림 · \d{4}\/\d{2}\/\d{2}$/)
  await shot(page, 'after-save')
  await dlg.getByRole('button', { name: '저장', exact: true }).click()
  await expect(page).toHaveURL(/\/network-map$/)
  const img = page.locator('.netmap__view img')
  await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth)).toBeGreaterThan(0)
  await expect(page.locator('.netmap__table tbody tr').first()).toContainText('직접 그림')
  await shot(page, 'after-map')

  // 이어 그리기 — 저장한 그림 그대로
  await page.getByRole('link', { name: '수정', exact: true }).click()
  await expect(page).toHaveURL(/\/network-map\/draw\?from=/)
  await expect(nodes(page)).toHaveCount(n0 + 2)
  await expect(links(page)).toHaveCount(l0 + 2)
  await expect(nodes(page).filter({ hasText: '2층 프린터' })).toContainText('192.0.2.40')
  expect(errors).toEqual([])
})

test('키보드만으로 장비를 넣고 옮기고 삭제한다 · 어두운 테마와 390px 에서 가로로 넘치지 않는다 (R-325)', async ({ page }) => {
  const errors = watchErrors(page)
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/ko/network-map/draw')
  await page.locator('.ndraw__tool', { hasText: '라우터' }).focus()
  await page.keyboard.press('Enter')
  await expect(nodes(page)).toHaveCount(1)
  const n = nodes(page).first()
  await n.focus()
  const x0 = (await n.boundingBox())!.x
  await page.keyboard.press('ArrowRight')
  await expect.poll(async () => (await n.boundingBox())!.x - x0).toBe(16)
  await expect(page.locator('.ndraw__bar .sr-only')).toHaveText('라우터 오른쪽으로 이동')
  await page.keyboard.press('Delete')
  await expect(nodes(page)).toHaveCount(0)
  await page.keyboard.press('Control+z')

  for (const [theme, width] of [['dark', 1280], ['light', 390]] as const) {
    await page.setViewportSize({ width, height: 800 })
    await page.goto('/ko/network-map/draw')
    if (theme === 'dark') await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
    await page.getByRole('button', { name: '사무실 + 서버실', exact: true }).click()
    expect(await overflowsX(page), `${theme} ${width}px 가로 넘침`).toBe(false)
    await shot(page, `draw-${theme}-${width}`)
  }

  // 어두운 테마에서 저장해도 그림은 밝은 바탕이고, 화면 테마는 그대로다
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
  const sent = page.waitForRequest((r) => r.url().endsWith('/api/network-map') && r.method() === 'POST')
  await page.getByRole('button', { name: '저장', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: '저장', exact: true }).click()
  await sent
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('dark')
  await page.waitForURL(/\/network-map$/)
  const corner = await page.locator('.netmap__view img').evaluate(async (el: HTMLImageElement) => {
    await el.decode()
    const g = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d')!
    g.drawImage(el, 0, 0, 1, 1, 0, 0, 1, 1)
    return [...g.getImageData(0, 0, 1, 1).data]
  })
  expect(corner).toEqual([255, 255, 255, 255])
  expect(errors).toEqual([])
})
