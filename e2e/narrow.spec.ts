import { expect, test } from '@playwright/test'
import { ensureSeatFixture, overflowsX, watchErrors } from './helpers'

/**
 * **390px 에서 가로 스크롤이 없어야 한다**(단계 4 완료 조건). 표가 여섯 열을
 * 넘는 화면은 `overflow-x` 를 감싼 블록 안에서만 흘러야 하고, 문서 자체는
 * 넘치지 않는다.
 *
 * 손으로 390px 로 줄여 본 것은 저장소에 남지 않는다(07-pitfalls 39).
 * `overflowsX` 헬퍼만 만들어 두고 아무 데서도 부르지 않던 것을 여기서 쓴다.
 */
test.use({ viewport: { width: 390, height: 844 } })

test('390px — 단계 4 의 여섯 화면이 가로로 넘치지 않는다', async ({ page }) => {
  // 목록이 비어 있으면 표가 그려지지 않아 넘침이 드러나지 않는다.
  await ensureSeatFixture(page)
  const errs = watchErrors(page)

  const paths = ['/ko/software', '/ko/accounts', '/ko/accounts/shared', '/ko/costs', '/ko/contracts', '/ko/eol']
  for (const path of paths) {
    const res = await page.goto(path)
    expect(res?.status(), path).toBe(200)
    expect(await overflowsX(page), `${path} 가 가로로 넘친다`).toBe(false)
  }

  // 상세 둘은 목록에서 따라 들어간다 — id 를 적어 두면 데이터가 바뀌면 깨진다.
  for (const list of ['/ko/software', '/ko/contracts']) {
    await page.goto(list)
    const link = page.locator('main a[href*="/"]').filter({ hasNotText: '등록' }).first()
    const href = await link.getAttribute('href')
    if (!href || !/[0-9a-f-]{36}/.test(href)) continue
    await page.goto(href)
    expect(await overflowsX(page), `${href} 가 가로로 넘친다`).toBe(false)
  }

  expect(errs).toEqual([])
})
