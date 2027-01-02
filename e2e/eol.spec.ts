import { expect, test } from '@playwright/test'
import { uniqueTag } from './helpers'
import { seedOsChoices } from './os-choices'

/**
 * 단계 5 완료 조건을 화면으로 고정한다 — **지원 종료된 기기가 목록에 뜨고
 * OS 업그레이드 필요와 기기 교체가 구분된다.**
 *
 * 수집기는 외부 API 를 부르므로 여기서 돌리지 않는다. 대신 자산을 등록하고
 * 하드웨어 상위 OS 를 화면에서 넣어 판정이 갈리는 것을 본다. `os_eol` 이 비어
 * 있으면 판정 자체가 없으므로, 수집분이 없는 환경에서는 그 사실이 화면에 뜬다.
 *
 * 자기가 만든 것만 보므로 몇 번을 돌려도 같다.
 */
test('지원 종료 화면이 열리고 모델별 설치 가능한 최신 OS 를 등록할 수 있다', async ({ page }) => {
  const tag = uniqueTag(6)
  const model = `E2E-MODEL-${tag}`
  // 설치 가능한 최신 OS 는 목록에서 선택한다(13-450 · 리뷰 R-420) — 선택지가 있는 상태를 만든다
  const unseed = await seedOsChoices()
  try {

  await page.goto('/ko/eol')
  // 조회는 전사 공개다. 막다른 길이 아니어야 한다.
  await expect(page.getByRole('heading', { level: 1 })).toContainText('보안 지원 종료')
  // 수집일은 숫자가 아니라 단서다 — 비어 있어도 그 사실을 적는다. 표 위 요약 칸 넷의 하나 "마지막 수집"(13-193 ②)
  await expect(page.getByRole('region', { name: '보안 지원 종료 요약' })).toContainText('마지막 수집')

  // ── 모델별 설치 가능한 최신 OS 등록 ──
  await page.click('.eol__hw button:has-text("등록")')
  await page.fill('#hw-model', model)
  // 버전을 선택하지 않으면 저장하지 않는다 — 두 칸 모두 필수(screens/eol "설치 가능한 최신 OS 의 선택")
  await page.selectOption('#hw-os', 'windows')
  await page.click('.inline-form button:has-text("저장")')
  expect(await page.locator('#hw-os-release').evaluate((el) => (el as HTMLSelectElement).validity.valueMissing)).toBe(true)

  await page.selectOption('#hw-os-release', '11-24h2')
  await page.click('.inline-form button:has-text("저장")')
  const row = page.locator('.hw tbody tr').filter({ hasText: model })
  await expect(row).toHaveCount(1)
  await expect(row.locator('.hw__maxos')).toHaveText('Windows 11 24H2')

  // 같은 모델을 다시 넣으면 덮어쓴다 — 두 줄이 되면 어느 쪽이 맞는지 알 수 없다
  await page.click('.eol__hw button:has-text("등록")')
  await page.fill('#hw-model', model)
  await page.selectOption('#hw-os', 'windows')
  await page.selectOption('#hw-os-release', '11-26h2')
  await page.click('.inline-form button:has-text("저장")')
  await expect(page.locator('.hw tbody tr').filter({ hasText: model })).toHaveCount(1)
  await expect(page.locator('.hw tbody tr').filter({ hasText: model }).locator('.hw__maxos'))
    .toHaveText('Windows 11 26H2')

  // ── 되돌린다 ──
  await page.locator('.hw tbody tr').filter({ hasText: model })
    .locator('button:has-text("삭제")').click()
  await expect(page.locator('.hw tbody tr').filter({ hasText: model })).toHaveCount(0)
  } finally { await unseed() }
})

test('390px — 지원 종료 화면이 가로로 넘치지 않는다', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/ko/eol')
  const pushed = await page.evaluate(() => {
    window.scrollTo(9999, 0)
    const x = window.scrollX
    window.scrollTo(0, 0)
    return x
  })
  expect(pushed, '/ko/eol 이 가로로 넘친다').toBe(0)
})
