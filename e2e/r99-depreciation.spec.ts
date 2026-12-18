import { expect, test, type Page } from '@playwright/test'
import { kstDay, overflowsX, uniqueTag, unusedClassCode, watchErrors } from './helpers'

/**
 * 하드웨어 감가액 · 잔존가 · 교체 예상가(01-structure R-99 · 03-decisions 13-187 · 13-188, screens "재무 상세" · "다른 화면에 더하는 칸").
 * 분류 편집의 내용연수 칸 · 자산 상세의 교체 안 함 · `/finance/hardware` · 재무 개요의 하드웨어 줄과 이번 달 구성. 빈 DB 를 전제하지 않는다 —
 * 자기가 만든 대분류로 걸러 본다. 이름은 지어낸 값이다. 캡처는 `SHOT_DIR` 이 있을 때만(docs/review/captures/r99/).
 */

async function send<T>(page: Page, method: 'post' | 'put' | 'patch', url: string, data: unknown): Promise<T | null> {
  const res = await page.request[method](url, { data })
  expect([200, 201, 204], `${url} ${res.status()}`).toContain(res.status())
  const text = await res.text()
  return text ? (JSON.parse(text) as T) : null
}

const blank = { serial: null, attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null }

test('내용연수 칸 · 교체 안 함 · 하드웨어 상세 — 취득가 = 감가액 + 잔존가, 390px 문서 폭 = 화면 폭 (R-99)', async ({ page }) => {
  const errors = watchErrors(page)
  const tag = uniqueTag(5)
  const top = (await send<{ id: string; version: number }>(page, 'post', '/api/classification/classes', {
    parentId: null, name: `E2E 장비 ${tag}`, code: await unusedClassCode(page, 'Q'),
  }))!
  const leaf = (await send<{ id: string }>(page, 'post', '/api/classification/classes', {
    parentId: top.id, name: `노트북 ${tag}`, code: await unusedClassCode(page, 'Q'),
  }))!

  // 분류 편집 — 대분류에 내용연수 4년, 하위는 비워 두면 "상위 분류를 따름 · 4년"
  await page.setViewportSize({ width: 1280, height: 1000 })
  await page.goto(`/ko/settings/classification?class=${top.id}`)
  const life = page.getByLabel('내용연수(년)')
  await expect(page.locator('#class-edit-life-help')).toHaveText('비우면 없음')
  await life.fill('4')
  await page.getByRole('button', { name: '저장' }).click()
  await expect(page.getByRole('status')).toHaveText('저장했습니다.')
  await page.goto(`/ko/settings/classification?class=${leaf.id}`)
  await expect(page.getByLabel('내용연수(년)')).toHaveValue('')
  await expect(page.locator('#class-edit-life-help')).toHaveText('비우면 상위 분류를 따름 · 4년')
  if (process.env.SHOT_DIR) await page.locator('.class-edit').screenshot({ path: `${process.env.SHOT_DIR}/r99-class-life.png` })

  // 자산 셋 — 구매가 · 취득일이 있는 둘(하나는 내용연수 만료가 올해) · 구매가 없는 하나(계산 제외)
  const thisYearEnd = `${kstDay().slice(0, 4)}-12-31`
  const made: string[] = []
  for (const [name, eolUntil] of [[`E2E 노트북 가 ${tag}`, null], [`E2E 노트북 나 ${tag}`, thisYearEnd], [`E2E 노트북 다 ${tag}`, null]] as const) {
    made.push((await send<{ id: string }>(page, 'post', '/api/lifecycle/assets', { ...blank, name, classId: leaf.id, eolUntil }))!.id)
  }
  const acquired = kstDay({ months: -6 })
  for (const [i, price] of [[0, '4800000'], [1, '1200000']] as const) {
    const a = await (await page.request.get(`/api/lifecycle/assets/${made[i]}`)).json() as { version: number }
    await send(page, 'put', `/api/cost/assets/${made[i]}/purchase`, { version: a.version, purchasePrice: price, purchasedAt: acquired })
  }
  // 교체 예상가는 사용 중 · 수리 중 자산만 센다(13-210) — 올해 만료 자산을 수리 중으로 두어 "교체 안 함" 만으로 빠지는지 본다
  expect((await page.request.post(`/api/lifecycle/assets/${made[1]}/action`, { data: { action: 'REPAIR_IN' } })).status()).toBe(204)

  // 자산 상세 — 교체 안 함 체크는 바로 저장되고 수정 이력이 남는다
  await page.goto(`/ko/assets/${made[1]}`)
  const keep = page.getByRole('checkbox', { name: '교체 안 함' })
  await expect(keep).not.toBeChecked()
  // 뜻은 화면 글이 아니라 이름표의 title(13-247, R-183)
  await expect(page.locator('label.inline-check', { has: keep })).toHaveAttribute('title', '내용연수가 끝나도 다시 사지 않습니다 — 교체 예상가에서 뺍니다')
  await expect(page.getByText('내용연수가 끝나도 다시 사지 않습니다', { exact: false })).toHaveCount(0)
  await keep.check()
  await expect(keep).toBeEnabled()
  await page.reload()
  await expect(page.getByRole('checkbox', { name: '교체 안 함' })).toBeChecked()

  // 하드웨어 상세 — 자기 대분류로 거른다(쌓인 DB 의 다른 자산은 보지 않는다)
  await page.goto('/ko/finance/hardware')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('하드웨어 자산 감가액 · 잔존가와 교체 예상가')
  await page.getByRole('combobox', { name: '분류' }).selectOption(top.id)
  await expect(page).toHaveURL(new RegExp(`category=${top.id}`))
  const row = page.locator('.fin-page__table tbody tr').filter({ hasText: `노트북 ${tag}` })
  await expect(row).toHaveCount(1)
  const cells = await row.locator('td').allInnerTexts()
  const won = (t: string) => BigInt(t.replace(/[^\d]/g, '') || '0')
  // 분류 · 내용연수 · 대수 · 취득가 · 감가액(누계) · 잔존가 · 올해 · 내년 — 취득가 = 감가액 + 잔존가
  expect(cells[0]).toBe('4년')
  expect(cells[1]).toBe('2대')
  expect(won(cells[2]!)).toBe(6_000_000n)
  expect(won(cells[3]!) + won(cells[4]!)).toBe(6_000_000n)
  expect(won(cells[3]!)).toBeGreaterThan(0n)
  // 교체 안 함으로 표시한 자산은 올해 교체 예상가에서 빠진다
  expect(cells[5]).toBe('₩0')
  await expect(page.locator('.fin-page__note').first()).toHaveText(/^계산 제외 1대/)
  // 관리용 추정치 안내는 잔존가 제목의 title 로만(13-247, 리뷰 R-212)
  await expect(page.locator('#fin-residual')).toHaveAttribute('title', /관리용 추정치이며/)
  // 분류를 누르면 그 분류의 자산 목록
  await expect(row.getByRole('link', { name: `노트북 ${tag}` })).toHaveAttribute('href', new RegExp(`/ko/assets\\?classId=${leaf.id}`))
  expect(await overflowsX(page)).toBe(false)
  if (process.env.SHOT_DIR) await page.locator('.fin-page').screenshot({ path: `${process.env.SHOT_DIR}/r99-hardware-light.png` })

  await page.setViewportSize({ width: 390, height: 900 })
  await page.reload()
  await expect(page.locator('.fin-page__table thead')).toBeHidden()
  expect(await overflowsX(page), '390px 문서 폭 = 화면 폭').toBe(false)
  if (process.env.SHOT_DIR) await page.locator('.fin-page').screenshot({ path: `${process.env.SHOT_DIR}/r99-hardware-390.png` })

  // 대시보드 재무 개요 — 하드웨어 줄(감가액(누계) · 잔존가 두 줄)과 이번 달 구성, 이름이 상세로 간다
  await page.setViewportSize({ width: 1280, height: 1000 })
  await page.goto('/ko')
  const fin = page.getByRole('region', { name: '재무 개요' })
  const hw = fin.locator('tbody tr').filter({ hasText: '하드웨어 자산 감가액 · 잔존가' })
  await expect(hw.locator('td.num')).toHaveText(/^감가액\(누계\) ₩[\d,]+잔존가 ₩[\d,]+$/)
  await expect(hw.locator('.fin__itemsub')).toHaveText(/^\d+대 · 취득가 ₩[\d,]+ · 정액법$/)
  // 정의 한 줄은 R-182 로 뺐다(13-247)
  await expect(fin.locator('.fin__note')).toHaveCount(0)
  const parts = fin.getByRole('list', { name: /구성$/ }).getByRole('listitem')
  await expect(parts).toHaveCount(2)
  await expect(parts.nth(1)).toHaveText(/^하드웨어 감가상각 ₩[\d,]+ · [\d.]+%$/)
  if (process.env.SHOT_DIR) await fin.screenshot({ path: `${process.env.SHOT_DIR}/r99-overview-light.png` })
  await hw.getByRole('link', { name: /하드웨어 자산 감가액 · 잔존가/ }).click()
  await expect(page).toHaveURL(/\/ko\/finance\/hardware$/)
  expect(errors).toEqual([])
})
