import { expect, test, type Page } from '@playwright/test'
import { overflowsX, uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-304 — 직무 및 보안 등급 화면 인포그래픽(03-decisions 13-374 ②, 기준 그림 mockup/infographic-1226/roles.png).
 * 설명 문단 대신 `C + I + A = 3~9` 식 · 3~9점 띠(등급 색) · 할당 한 줄, 기준 아홉 칸은 접음("기준 9칸 ▸"),
 * 점수 단추 title 에 기준 문장, 표 아래 주석 없음("적용 자산" 뜻은 열 머리 title). 기준 문구는 바꾸지 않는다(보기만).
 * 캡처는 `SHOT_DIR` 이 있을 때만.
 */

const shot = async (page: Page, name: string) => {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true })
}
const dark = async (page: Page) => {
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(23, 24, 28)')
}

test('직무 및 보안 등급 — 더하기 식 · 점수 띠 · 할당 한 줄, 기준은 접혀 있고 점수 단추 title 에 기준 문장 (R-304)', async ({ page }) => {
  const errors = watchErrors(page)
  // 직무가 하나도 없으면 표 대신 안내가 나온다 — 앞선 테스트에 기대지 않고 여기서 하나 만든다
  const role = await page.request.post('/api/directory/job-roles', { data: { name: `E2E 직무 ${uniqueTag(6)}`, cia: { c: 2, i: 2, a: 2 } } })
  expect(role.status()).toBe(201)
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/ko/settings/job-roles')
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light' })
  const about = page.getByRole('region', { name: '보안 등급이란' })

  // 설명 문단 · 표 아래 주석이 없다
  await expect(page.locator('main')).not.toContainText('직무마다 보안 등급과 기본 라이선스를 지정합니다')
  await expect(page.locator('main')).not.toContainText('세 점수의 합으로 등급을 정합니다')
  await expect(page.locator('main')).not.toContainText('물려받은 자산 수입니다')

  // ① 더하기 식 — C · I · A 칸의 title 은 기준 문구의 "뜻" 줄
  const boxes = about.locator('.role__fbox')
  await expect(boxes).toHaveText(['C기밀성 1~3', 'I무결성 1~3', 'A가용성 1~3', '3~9합'])
  await expect(boxes.first()).toHaveAttribute('title', '다루는 정보가 밖으로 새면 생기는 피해')
  // 점수 띠 3~9 — 칸 색은 그 합의 등급(3~4 = 3등급 · 5~6 = 2등급 · 7~9 = 1등급)
  const scale = about.getByRole('img', { name: '세 점수의 합 3~4점 3등급, 5~6점 2등급, 7~9점 1등급' })
  await expect(scale.locator('.role__scale-cell')).toHaveText(['3', '4', '5', '6', '7', '8', '9'])
  const grades = await scale.locator('.role__scale-cell').evaluateAll((els) => els.map((e) => e.className.match(/grade--(\d)/)![1]))
  expect(grades).toEqual(['3', '3', '2', '2', '1', '1', '1'])
  // ② 할당 한 줄
  await expect(about.getByRole('img', { name: '직무의 보안 등급은 사람에게 할당한 자산에 그대로 적용됩니다' })).toContainText('사람에게 할당')

  // ③ 기준은 접혀 있다 — 누르면 아홉 칸(1 · 2 · 3점 줄), 다시 누르면 접힘
  const toggle = about.getByRole('button', { name: '기준 9칸' })
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  // 접혀 있어도 "페이지에서 찾기"로는 찾힌다
  await expect(about.locator('#role-criteria')).toHaveAttribute('hidden', 'until-found')
  await expect(about.getByText('고객이 쓰는 서비스가 멈추거나 결제 · 정산이 안 됨 (서비스 불가)')).toBeHidden()
  await shot(page, 'roles-1280-light')
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
  await expect(about.locator('.role__about-table tbody td')).toHaveCount(9)
  await expect(about.getByText('고객이 쓰는 서비스가 멈추거나 결제 · 정산이 안 됨 (서비스 불가)')).toBeVisible()
  await shot(page, 'roles-open-1280-light')
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')

  // ④ 적용 자산 열 머리 title
  await expect(page.locator('.role__table thead th').last()).toHaveAttribute('title', '이 직무에서 보안 등급을 물려받은 자산 수입니다.')

  // 직무 추가 칸 — 점수 단추마다 title 로 기준 문장
  await page.goto('/ko/settings/job-roles?new=1')
  const c = page.getByRole('group', { name: 'C 기밀성' })
  await expect(c.getByRole('button', { name: '3' })).toHaveAttribute('title', '개인정보, 소스 코드, 계약 · 결제 원본, 관리자 계정 · 키를 열람하거나 다운로드함')
  await expect(c.getByRole('button', { name: '1' })).toHaveAttribute('title', '이미 공개했거나 공개할 예정인 자료만 다룸')

  await page.goto('/ko/settings/job-roles')
  await dark(page)
  await shot(page, 'roles-1280-dark')

  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/ko/settings/job-roles')
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light' })
  await expect(page.getByRole('button', { name: '기준 9칸' })).toBeVisible()
  expect(await overflowsX(page)).toBe(false)
  await shot(page, 'roles-390-light')
  expect(errors).toEqual([])
})
