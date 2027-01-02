import { expect, test, type Page } from '@playwright/test'

/**
 * 작업 H(03-flows 20 · 03-decisions 6-3) — 분류 옮기기를 **화면으로** 본다.
 * 새 상위를 고르면 미리보기가 나오고, 확인하면 하위와 함께 옮겨진다. 막는 경우는 이유가 보이고 확정을 누를 수 없다.
 * U-12e 부터는 좌측 트리에서 분류를 고르고, 오른쪽 수정 칸의 "옮기기" 로 칸을 연다(흐름은 그대로, 05-questions U12-19).
 * 빈 DB 를 전제하지 않는다 — 자기가 만든 분류만 본다.
 */

/** 좌측 트리에서 분류를 고르고 오른쪽 수정 칸의 "이동" 을 누른다. */
async function openMove(page: Page, name: string) {
  await page.getByRole('navigation', { name: '분류 목록' }).getByRole('treeitem', { name: new RegExp(`^${name} `) }).click()
  await page.getByRole('form', { name: `${name} 분류 수정` }).getByRole('button', { name: '이동' }).click()
}

const blank = {
  serial: null, model: null, osProduct: null, osRelease: null,
  osEdition: null, warrantyUntil: null, eolUntil: null,
}
const letters = () => Array.from({ length: 3 }, () => String.fromCharCode(65 + Math.floor(Math.random() * 26))).join('')

async function addClass(page: Page, name: string, code: string, parentId: string | null) {
  const res = await page.request.post('/api/classification/classes', { data: { parentId, name, code } })
  expect(res.status()).toBe(201)
  return (await res.json()) as { id: string }
}

test('분류를 옮기면 미리보기를 보고 확인한 뒤 하위와 함께 옮겨지고, 막는 경우는 확정을 누를 수 없다', async ({ page }) => {
  const t = letters()
  const big = await addClass(page, `E2E 대 ${t}`, `${t}A`, null)
  const mid = await addClass(page, `E2E 중 ${t}`, `${t}B`, big.id)
  const leaf = await addClass(page, `E2E 소 ${t}`, `${t}C`, mid.id)
  await addClass(page, `E2E 다른 대 ${t}`, `${t}D`, null)
  // 자산이 붙은 말단(하위가 없는 대분류)
  const solo = await addClass(page, `E2E 단독 ${t}`, `${t}E`, null)
  // 대분류에 속성 하나 — 중분류를 맨 위로 올리면 빠진다
  expect((await page.request.post('/api/classification/attr-defs', {
    data: { classId: big.id, key: 'e2e_ram', label: `E2E 램 ${t}`, type: 'text', required: false, options: null },
  })).status()).toBe(201)
  const asset = await page.request.post('/api/lifecycle/assets', {
    data: { name: `E2E 옮기기 자산 ${t}`, classId: leaf.id, attrs: { e2e_ram: '16' }, ...blank },
  })
  expect(asset.status()).toBe(201)
  const assetId = (await asset.json()).id as string
  const assetNo = async () => ((await (await page.request.get(`/api/lifecycle/assets/${assetId}`)).json()) as { assetNo: string }).assetNo
  const noBefore = await assetNo()
  expect(noBefore.startsWith(`${t}C-`)).toBe(true)
  expect((await page.request.post('/api/lifecycle/assets', {
    data: { name: `E2E 단독 자산 ${t}`, classId: solo.id, attrs: {}, ...blank },
  })).status()).toBe(201)

  await page.goto('/ko/settings/classification')
  await openMove(page, `E2E 중 ${t}`)

  const panel = page.locator('.classification__move')
  await expect(panel).toContainText(`E2E 중 ${t}`)
  const confirm = panel.getByRole('button', { name: '이동 확정' })
  // 새 상위를 고르기 전에는 누를 수 없다
  await expect(confirm).toBeDisabled()

  // ── 막는 경우 둘 — 다른 대분류를 옮겨 본다 ──
  await panel.getByRole('button', { name: '취소' }).click()
  await openMove(page, `E2E 다른 대 ${t}`)
  // ① 소분류 아래로 — 4단계가 된다
  await panel.getByLabel('새 상위 분류').selectOption(leaf.id)
  await expect(panel.getByRole('alert')).toContainText('3단계를 넘습니다')
  await expect(confirm).toBeDisabled()
  // ② 자산이 붙은 말단 아래로 — 단계는 맞지만 막는다
  await panel.getByLabel('새 상위 분류').selectOption(solo.id)
  // 거절 문장은 분류 추가와 같은 함수(03-flows 20 "하위 분류를 추가할 때", 리뷰 R-425)
  await expect(panel.getByRole('alert')).toHaveText(`'E2E 단독 ${t}' 분류에 자산 1대가 있어 그 아래로 이동할 수 없습니다.`)
  await expect(confirm).toBeDisabled()
  await panel.getByRole('button', { name: '취소' }).click()

  // ── 중분류를 맨 위로 올린다 ──
  await openMove(page, `E2E 중 ${t}`)
  // 자기 자신과 하위는 고를 수 없다
  await expect(panel.getByLabel('새 상위 분류').locator(`option[value="${leaf.id}"]`)).toHaveCount(0)
  await panel.getByLabel('새 상위 분류').selectOption('')
  await expect(panel).toContainText('중 → 대')
  await expect(panel.locator('dd').nth(2)).toHaveText('1') // 함께 옮겨지는 하위 분류
  await expect(panel.locator('dd').nth(3)).toHaveText('1') // 영향을 받는 자산
  await expect(panel).toContainText(`E2E 램 ${t}`)
  await expect(panel).toContainText('1건의 자산에 값이 있습니다')
  await expect(panel).toContainText('분류 코드와 자산번호는 변경되지 않습니다')
  await confirm.click()

  await expect(page.locator('.classification__notice')).toHaveText('이동했습니다.')
  // 수정 칸의 단계 꼬리표와 경로가 새 자리를 따른다
  const midCard = page.getByRole('form', { name: `E2E 중 ${t} 분류 수정` })
  await expect(midCard.locator('.tag').first()).toHaveText('대분류')
  await expect(midCard.locator('.class-edit__path')).toHaveText(`E2E 중 ${t}`)
  await page.getByRole('navigation', { name: '분류 목록' }).getByRole('treeitem', { name: new RegExp(`^E2E 소 ${t} `) }).click()
  const leafCard = page.getByRole('form', { name: `E2E 소 ${t} 분류 수정` })
  await expect(leafCard.locator('.tag').first()).toHaveText('중분류')
  await expect(leafCard.locator('.class-edit__path')).toHaveText(`E2E 중 ${t} › E2E 소 ${t}`)

  // 자산번호는 그대로다
  expect(await assetNo()).toBe(noBefore)

  // 변경 이력에 "이동"(CLASS_MOVE) 한 줄 — 기간을 한국 날짜 오늘로 걸러도 들고, 시각은 한국 날짜로 적힌다(리뷰 R-32).
  // 영문 코드는 화면에 없다 — 작업명 꼬리표로 찾는다(06-glossary "변경 이력의 작업명", step-U U-12g)
  const today = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10)
  await page.goto(`/ko/settings/changes?entity=classification&from=${today}&to=${today}`)
  // 작업명은 열 가지의 "이동"(03-decisions 13-100). 고유한 말이 작업명과 같아져 내용 맨 앞의 태그는 없다
  const log = page.locator('.changes__table tbody tr').filter({ has: page.locator('.changes__work', { hasText: /^이동$/ }) })
    .filter({ hasText: `E2E 중 ${t}` })
  await expect(log).toHaveCount(1)
  await expect(log.locator('td').first()).toHaveText(new RegExp(`^${today.replaceAll('-', '/')} \\d{2}:\\d{2}$`))
})
