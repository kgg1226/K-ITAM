import { expect, test, type Page } from '@playwright/test'

/**
 * 리뷰 R-389(03-decisions 13-431 · rulebook 04-ui "확인 창" · docs/design/mockup/confirm-0101) — 분류 › 속성 정의 › ⋯ › 삭제.
 * 값을 입력한 자산이 있으면 공용 확인 창(`.confirm-dialog`)이 열린다. 처음 포커스는 [취소], [취소] · Esc 는 줄을 남기고 포커스를 ⋯ 로 돌려주고,
 * [삭제] 는 줄을 지운다. 값이 없으면 창 없이 지운다. 빈 DB 를 전제하지 않는다 — 자기가 만든 분류만 본다. 지어낸 이름만 쓴다.
 */
const blank = { serial: null, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null }
const letters = () => Array.from({ length: 3 }, () => String.fromCharCode(65 + Math.floor(Math.random() * 26))).join('')

async function post(page: Page, url: string, data: unknown) {
  const res = await page.request.post(url, { data })
  expect(res.status(), url).toBe(201)
  return (await res.json()) as { id: string }
}

async function setup(page: Page) {
  const t = letters()
  const cls = await post(page, '/api/classification/classes', { parentId: null, name: `E2E 확인 창 ${t}`, code: `${t}C` })
  await post(page, '/api/classification/attr-defs', { classId: cls.id, key: 'e2e_expires', label: `만료일 ${t}`, type: 'text', required: false, options: null })
  await post(page, '/api/classification/attr-defs', { classId: cls.id, key: 'e2e_empty', label: `비고 ${t}`, type: 'text', required: false, options: null })
  for (const n of [1, 2, 3]) {
    await post(page, '/api/lifecycle/assets', { name: `E2E 확인 창 자산 ${n} ${t}`, classId: cls.id, attrs: { e2e_expires: '2027-03-31' }, ...blank })
  }
  return { t, cls }
}

for (const width of [1280, 390]) {
  test(`${width}px — 값이 있는 속성은 확인 창: [취소] · Esc 는 남기고 ⋯ 로 포커스, [삭제] 는 삭제 · 값이 없으면 창 없이 삭제`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    const { t, cls } = await setup(page)
    await page.goto(`/ko/settings/attributes?classId=${cls.id}`)
    const more = page.getByRole('button', { name: `만료일 ${t} 더 보기` })
    const row = page.locator('.attr-def__table tbody tr').filter({ hasText: `만료일 ${t}` })
    const dialog = page.getByRole('dialog', { name: `'만료일 ${t}' 속성을 삭제합니까?` })

    const open = async () => {
      await more.click()
      await row.locator('.pop--more:not(.pop--closed)').getByRole('button', { name: '삭제' }).click()
      await expect(dialog).toBeVisible()
    }

    // ── [취소] — 처음 포커스가 [취소], 영향 줄은 서버가 센 3대 ──
    await open()
    await expect(dialog.getByRole('button', { name: '취소' })).toBeFocused()
    await expect(dialog).toHaveAccessibleDescription('자산 3대에 입력한 값이 표시되지 않습니다.')
    await expect(dialog.getByRole('button', { name: '삭제' })).toHaveClass(/btn--danger/)
    if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/attr-delete-${width}.png` })
    await dialog.getByRole('button', { name: '취소' }).click()
    await expect(dialog).toBeHidden()
    await expect(row).toHaveCount(1)
    await expect(more).toBeFocused()

    // ── Esc — 취소와 같다 ──
    await open()
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    await expect(row).toHaveCount(1)
    await expect(more).toBeFocused()

    // ── [삭제] ──
    await open()
    await dialog.getByRole('button', { name: '삭제' }).click()
    await expect(row).toHaveCount(0)

    // ── 값을 입력한 자산이 없으면 창 없이 ──
    const emptyRow = page.locator('.attr-def__table tbody tr').filter({ hasText: `비고 ${t}` })
    await page.getByRole('button', { name: `비고 ${t} 더 보기` }).click()
    await emptyRow.locator('.pop--more:not(.pop--closed)').getByRole('button', { name: '삭제' }).click()
    await expect(emptyRow).toHaveCount(0)
    await expect(page.getByRole('dialog')).toHaveCount(0)
  })
}
