import { expect, test } from '@playwright/test'
import { overflowsX, watchErrors } from './helpers'

/**
 * 리뷰 R-202 — 사용자 계정(왼쪽 메뉴 계정)과 권한 관리 네 화면의 머리 아래에 설명 문장이 없다(design-system v3.9 "화면 글" · 03-decisions 13-247).
 * 사용자 계정 · 권한 그룹 · 정보 공개 범위 · 권한 변경 기록 · 접속 위치. 캡처는 `SHOT_DIR` 이 있을 때만(1280 · 390, 밝은).
 */
const TABS: [name: string, url: string, title: string][] = [
  ['users', '/ko/admin/users', '계정'], ['groups', '/ko/admin/groups', '관리자 설정'], ['visibility', '/ko/admin/visibility', '관리자 설정'],
  ['log', '/ko/admin/log', '권한 변경 기록'], ['access-location', '/ko/admin/access-location', '접속 위치 설정'],
]

test('사용자 계정 · 권한 관리 — 다섯 화면 모두 제목 아래 설명 문장이 없다(R-202)', async ({ page }) => {
  const errors = watchErrors(page)
  for (const w of [1280, 390]) {
    await page.setViewportSize({ width: w, height: 900 })
    for (const [name, url, title] of TABS) {
      await page.goto(url)
      const head = page.locator('.page-head').first()
      await expect(head.getByRole('heading', { name: title })).toBeVisible()
      await expect(head.locator('.page-head__text > p')).toHaveCount(0)
      await expect(page.getByText('이 화면은 최고 관리자만 볼 수 있습니다', { exact: false })).toHaveCount(0)
      expect(await overflowsX(page), `${name} ${w}`).toBe(false)
      if (process.env.SHOT_DIR && (name === 'users' || name === 'access-location')) {
        await page.screenshot({ path: `${process.env.SHOT_DIR}/r202-${name}-light-${w}.png`, fullPage: true })
      }
    }
  }
  expect(errors).toEqual([])
})
