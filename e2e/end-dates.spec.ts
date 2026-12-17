import { expect, test, type Page } from '@playwright/test'
import { overflowsX, watchErrors, uniqueTag } from './helpers'

/**
 * 끝나는 날 세 이름(03-decisions 13-97, 리뷰 R-52) — 무엇이 끝나는지 이름에 붙인다.
 *
 * - 자산 상세 — 끝나는 날은 "라이프사이클" 축 위 ◆ 이고(13-252 · 리뷰 R-190), 이름의 `title` 이 정의다. 값이 없는 날은 그리지 않는다.
 * - 자산 목록 — 열 "무상 수리 만료", 필터 "무상 수리 만료" · "내용연수 만료", 자산 화면 탭 "보안 지원 종료".
 * - 390px 에서 상세가 가로로 밀리지 않는다.
 */
const blank = { serial: null, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null }

async function post(page: Page, data: Record<string, unknown>): Promise<string> {
  const res = await page.request.post('/api/lifecycle/assets', { data: { classId: null, attrs: {}, ...blank, ...data } })
  expect(res.status(), await res.text()).toBe(201)
  return ((await res.json()) as { id: string }).id
}

/** 한국 달력의 오늘에서 n 일 — 화면의 남은 날은 한국 시각으로 센다 */
function kstDay(n: number): string {
  const d = new Date(Date.now() + 9 * 3600_000)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

const HELPS: [string, string][] = [['무상 수리 만료', '제조사 무상 A/S 가 끝나는 날'], ['내용연수 만료', '회계상 쓰는 기간이 끝나는 날']]

test('자산 상세 — 끝나는 날은 라이프사이클 ◆, 이름에 정의가 title 로 있고 화면 글로는 없다 (R-52 · R-183 · R-190)', async ({ page }) => {
  const errors = watchErrors(page)
  const tag = uniqueTag(6)
  // 수집 범위 밖 릴리스 — 보안 지원 종료는 값이 없어 ◆ 를 그리지 않는다(13-252 ①)
  const id = await post(page, {
    name: `E2E 끝나는 날 ${tag}`, warrantyUntil: kstDay(30), eolUntil: kstDay(-400), osProduct: 'windows', osRelease: '99-e2e',
  })
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto(`/ko/assets/${id}`)

  const box = page.getByRole('region', { name: '라이프사이클' })
  await expect(box.getByRole('heading', { name: '라이프사이클' })).toBeVisible()
  // 이른 순 — 지난 내용연수 만료, 30일 뒤 무상 수리 만료
  await expect(box.locator('.asset-life__mark-name')).toHaveText(['내용연수 만료', '무상 수리 만료'])
  for (const [name, help] of HELPS) {
    await expect(box.locator('.asset-life__mark-name', { hasText: name })).toHaveAttribute('title', help)
    await expect(box.getByText(help)).toHaveCount(0)
  }
  await expect(box.getByText('보안 지원 종료')).toHaveCount(0)
  await expect(box.locator('.asset-life__diamond')).toHaveCount(2)
  await expect(box.locator('.asset-life__diamond.is-past')).toHaveCount(1)
  // 기본 정보에는 끝나는 날이 없다 — 한 곳에만
  await expect(page.getByRole('region', { name: '기본 정보' })).not.toContainText('만료')

  // 좁은 화면 — 가로로 밀리지 않는다
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(`/ko/assets/${id}`)
  await expect(box.locator('.asset-life__mark-name').first()).toBeVisible()
  expect(await overflowsX(page)).toBe(false)
  expect(errors).toEqual([])
})

test('자산 목록 · 탭 · 등록 칸 — 무엇이 끝나는지 붙인 이름 (R-52)', async ({ page }) => {
  await page.goto('/ko/assets')
  await expect(page.getByRole('columnheader', { name: '무상 수리 만료' })).toBeVisible()
  // 거르기 칸 — 같은 이름의 무상 수리 만료 카드(R-152)와 가른다
  await expect(page.getByRole('combobox', { name: '무상 수리 만료', exact: true })).toBeVisible()
  // 둘째 필터는 예전부터 내용연수(`eolUntil`)를 거른다 — 이름만 뜻에 맞췄다
  await expect(page.getByLabel('내용연수 만료', { exact: true })).toBeVisible()
  await expect(page.getByRole('navigation', { name: '화면 묶음' }).getByRole('link', { name: '보안 지원 종료', exact: true })).toBeVisible()
  // 결과 문장도 같은 이름
  await page.goto('/ko/assets?eol=past')
  await expect(page.getByText('내용연수 만료가', { exact: false }).first()).toBeVisible()

  await page.goto('/ko/assets/new')
  await expect(page.getByLabel('무상 수리(보증) 만료', { exact: true })).toBeVisible()
  await expect(page.getByLabel('내용연수 만료', { exact: true })).toBeVisible()
})
