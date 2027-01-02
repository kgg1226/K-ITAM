import { expect, test, type Page } from '@playwright/test'
import { overflowsX, uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-213 — 일반 설정 · 분실 신고 · 조직도의 화면 글 줄이기(03-decisions 13-247, design-system v3.9 "화면 글").
 * - 일반 설정: 머리 설명이 없고, "받을 알림" 아래 설명 두 단락이 없다. 정의는 "받을 알림" 이름표의 `title` 로만 남는다.
 * - 분실 신고: 머리 설명이 없다.
 * - 조직도: 조직을 고르기 전 오른쪽에 조작 안내가 없다(비움).
 * 이름은 지어낸 값이다. 캡처는 `SHOT_DIR` 이 있을 때만.
 */

async function shot(page: Page, name: string) {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true })
}

const blank = { serial: null, attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null }

const GONE = {
  settings: ['본인 화면에만 적용되는', '시스템 전체에 적용되는 설정은', '수신 계정으로 지정되었거나', '메신저 발송만 알림 종류별로'],
  report: ['잃어버렸는지 한 번 더 확인합니다', '신고하면 관리자에게 알림이 가고'],
  org: ['조직도에서 조직을 선택하면', '조직을 선택하면 상세가', '최상위 조직을 먼저 만듭니다'],
}

async function noneOf(page: Page, texts: string[]) {
  for (const t of texts) await expect(page.locator('main').getByText(t, { exact: false }), t).toHaveCount(0)
}

test('일반 설정 — 머리 설명 · 받을 알림 설명이 없고 정의는 이름표 title 로만 (R-213)', async ({ page }) => {
  const errors = watchErrors(page)
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/ko/settings')
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('일반 설정')
    await expect(page.locator('.page-head__text > p')).toHaveCount(0)
    await expect(page.locator('#notify .form-help')).toHaveCount(0)
    // 메신저 발송은 관리자 설정 한 곳에서만 변경한다(13-391) — 이름표 title 에 메신저 스위치 설명이 붙지 않는다
    await expect(page.locator('#notify .settings__label')).toHaveAttribute('title', /받는 사람이 모두 끄면 최고 관리자가 대신 받습니다\.$/)
    await noneOf(page, GONE.settings)
    expect(await overflowsX(page)).toBe(false)
    await shot(page, `r213-settings-light-${width}`)
  }
  expect(errors).toEqual([])
})

test('분실 신고 — 머리 설명이 없다 (R-213)', async ({ page }) => {
  const errors = watchErrors(page)
  const tag = uniqueTag(6)
  await page.setViewportSize({ width: 1280, height: 900 })
  const res = await page.request.post('/api/lifecycle/assets', { data: { ...blank, name: `예시 노트북 ${tag}`, classId: null, eolUntil: null } })
  expect(res.status()).toBeLessThan(300)
  const { id } = (await res.json()) as { id: string }
  await page.goto(`/ko/incidents/report?asset=${id}`)
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(page.locator('.page-head__text > p')).toHaveCount(0)
  await noneOf(page, GONE.report)
  await expect(page.locator('main')).toContainText(`예시 노트북 ${tag}`)
  await shot(page, 'r213-loss-report-light-1280')
  expect(errors).toEqual([])
})

test('조직도 — 조직을 고르기 전 오른쪽에 조작 안내가 없다 (R-213)', async ({ page }) => {
  const errors = watchErrors(page)
  await page.setViewportSize({ width: 1280, height: 900 })
  // 조직이 하나뿐이면 그 조직을 바로 펼친다(org-tree "solo") — 실행 순서와 관계없이 둘 이상이 되게 한다
  const orgs = (await (await page.request.get('/api/directory/orgs')).json()) as unknown[]
  for (let i = orgs.length; i < 2; i++) {
    expect((await page.request.post('/api/directory/orgs', { data: { parentId: null, name: `예시 설정팀 ${uniqueTag(6)}` } })).ok()).toBe(true)
  }
  await page.goto('/ko/settings/org')
  await expect(page.getByRole('link', { name: '조직 추가' })).toBeVisible()
  await expect(page.getByRole('region', { name: '조직 상세' })).toHaveText('')
  await noneOf(page, GONE.org)
  await shot(page, 'r213-org-light-1280')
  expect(errors).toEqual([])
})
