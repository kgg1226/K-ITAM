import { expect, test, type Page } from '@playwright/test'
import { uniqueTag } from './helpers'

/**
 * R-365 · 13-411 — 목록의 계정을 모두 처리해 빈 목록 안내로 바뀌어도 완료 안내(`role="status"`)가 같은 자리에 남는다.
 * 세 화면: 소프트웨어 상세 계정 탭(일괄 해제) · 계정 관리(일괄 "회수 완료") · 임직원 상세 계정 · 라이선스 탭(일괄 해제).
 * 일부만 처리했을 때는 지금처럼 남은 줄과 함께 안내가 보인다.
 * 빈 DB 를 전제하지 않는다 — 자기가 만든 것만 본다. 실제 개인정보를 쓰지 않는다.
 */

async function post<T>(page: Page, url: string, data: unknown): Promise<T> {
  const res = await page.request.post(url, { data })
  expect([200, 201], `${url} ${res.status()}`).toContain(res.status())
  return (await res.json()) as T
}

/** 소프트웨어 하나 · 사람 n명 · 사람마다 계정 하나 */
async function setup(page: Page, n: number) {
  const tag = uniqueTag(7)
  const swName = `E2E 완료 안내 ${tag}`
  const sw = await post<{ id: string }>(page, '/api/account/software', { name: swName, vendor: null, type: 'SAAS', note: null })
  const people: { id: string; name: string; version: number }[] = []
  for (let i = 1; i <= n; i++) {
    const p = await post<{ id: string; name: string; version: number }>(page, '/api/directory/people', {
      email: `e2e-r365-${tag}-${i}@example.com`, name: `완료 안내 ${tag} ${i}`, orgId: null, jobRoleId: null,
    })
    await post(page, '/api/account/accounts', {
      softwareId: sw.id, planId: null, personId: p.id, isAdmin: false, consumesSeat: false,
      isShared: false, sharedAccountResponsibleId: null, loginId: `e2e-r365-${tag}-${i}`,
    })
    people.push(p)
  }
  return { tag, sw, swName, people }
}

const bar = (page: Page) => page.getByRole('region', { name: '선택한 항목 일괄 처리' })

test('소프트웨어 상세 — 일부 해제는 안내가 남고, 모두 해제해 빈 목록 안내가 보여도 완료 안내가 그 위에 남는다', async ({ page }) => {
  const { sw, swName, people } = await setup(page, 3)
  await page.goto(`/ko/software/${sw.id}`)
  const rows = page.locator('table.accounts tbody tr')
  const status = page.getByRole('status').filter({ hasText: '해제했습니다' })
  const pick = (i: number) => page.getByRole('checkbox', { name: `${swName} ${people[i].name} 선택` })
  await expect(rows).toHaveCount(3)

  // 일부만 — 남은 줄과 함께 안내
  await pick(0).check()
  await bar(page).getByRole('button', { name: '선택한 1개 해제' }).click()
  await expect(rows).toHaveCount(2)
  await expect(status).toHaveText('1건을 해제했습니다.')

  // 남은 둘을 고른다 — 안내는 다음 처리를 누를 때 비워진다(지금 동작 그대로)
  await pick(1).check()
  await pick(2).check()
  await bar(page).getByRole('button', { name: '선택한 2개 해제' }).click()

  // 모두 해제 — 빈 목록 안내와 완료 안내가 함께, 순서는 완료 안내 → 빈 목록 안내
  const empty = page.locator('p.empty').filter({ hasText: '등록된 계정이 없습니다.' })
  await expect(empty).toBeVisible()
  await expect(status).toHaveText('2건을 해제했습니다.')
  await expect(rows).toHaveCount(0)
  // 새로 그린 뒤 잠시 지나도 남는다(전에는 0.07 ~ 0.18초 만에 사라졌다)
  await page.waitForTimeout(800)
  await expect(status).toHaveText('2건을 해제했습니다.')
  const s = await status.boundingBox()
  const e = await empty.boundingBox()
  expect(s!.y).toBeLessThan(e!.y)
})

test('계정 관리 — "회수 완료" 로 모두 처리해 빈 목록 안내가 보여도 완료 안내가 남는다', async ({ page }) => {
  const { sw, people } = await setup(page, 2)
  for (const p of people) {
    expect((await page.request.patch(`/api/directory/people/${p.id}`, {
      data: { version: p.version, status: 'LEFT', retainUntil: '2999-01-01' },
    })).status()).toBe(204)
  }
  await page.goto(`/ko/accounts?softwareId=${sw.id}&view=all`)
  const rows = page.locator('table.accounts tbody tr')
  await expect(rows).toHaveCount(2)
  for (const p of people) await rows.filter({ hasText: p.name }).locator('input[type=checkbox]').check()
  await bar(page).getByRole('button', { name: '선택한 2건 회수 완료' }).click()

  const status = page.getByRole('status').filter({ hasText: '회수 완료했습니다' })
  await expect(page.getByText('조건에 맞는 계정이 없습니다.')).toBeVisible()
  await expect(status).toHaveText('2건을 회수 완료했습니다.')
  await page.waitForTimeout(800)
  await expect(status).toHaveText('2건을 회수 완료했습니다.')
})

test('임직원 상세 계정 · 라이선스 — 모두 해제해 "보유한 계정이 없습니다." 가 보여도 완료 안내가 남는다', async ({ page }) => {
  const { sw, people } = await setup(page, 1)
  // 같은 사람에게 계정 하나 더 — 두 건을 한 번에 해제한다
  const sw2 = await post<{ id: string }>(page, '/api/account/software', { name: `E2E 완료 안내 둘 ${sw.id.slice(0, 6)}`, vendor: null, type: 'SAAS', note: null })
  await post(page, '/api/account/accounts', {
    softwareId: sw2.id, planId: null, personId: people[0].id, isAdmin: false, consumesSeat: false,
    isShared: false, sharedAccountResponsibleId: null, loginId: `e2e-r365-two-${sw.id.slice(0, 6)}`,
  })
  await page.goto(`/ko/people/${people[0].id}?tab=licenses`)
  const card = page.locator('section.person-card').filter({ has: page.getByRole('heading', { name: /보유 계정/ }) })
  const rows = card.locator('table.person-card__table tbody tr')
  await expect(rows).toHaveCount(2)
  for (const box of await rows.locator('input[type=checkbox]').all()) await box.check()
  await bar(page).getByRole('button', { name: '해제', exact: true }).click()

  const status = card.getByRole('status').filter({ hasText: '해제했습니다' })
  await expect(card.getByText('보유한 계정이 없습니다.')).toBeVisible()
  await expect(status).toHaveText('2건을 해제했습니다.')
  await page.waitForTimeout(800)
  await expect(status).toHaveText('2건을 해제했습니다.')
})
