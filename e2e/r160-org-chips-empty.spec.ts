import { expect, test, type Page } from '@playwright/test'
import { kstDay, overflowsX, watchErrors } from './helpers'

/**
 * 리뷰 R-160 — 임직원 화면 "조직별 재직자" 칩 숫자는 하위 조직 포함 · 퇴사자만 뺀 인원(03-decisions 13-235, 시안 README v1.2).
 * **빈 시험 DB(마이그레이션 · 시드만)에서만 돈다** — `E2E_EMPTY_DB=1` 일 때. 칩은 인원 순 앞 아홉 곳만 보이므로 공용 DB 에서는
 * 이 시험의 조직이 칩으로 나온다는 보장이 없다(리뷰 207 캡처 원칙과 같은 까닭).
 * 상위 조직 칩 숫자 = 누른 뒤 목록 인원 = 조직도 막대 숫자를 확인하고, 칩 카드를 밝은 · 어두운 × 1280px 로 찍는다(`SHOT_DIR` 이 있을 때).
 * 이름은 지어낸 값, 메일은 example.com.
 */
test.skip(process.env.E2E_EMPTY_DB !== '1', '빈 시험 DB 에서만 — E2E_EMPTY_DB=1')

async function post<T = { id: string }>(page: Page, url: string, data: unknown): Promise<T> {
  const res = await page.request.post(url, { data })
  expect([200, 201, 204], `${url} ${res.status()}`).toContain(res.status())
  const text = await res.text()
  return (text ? JSON.parse(text) : null) as T
}

const card = (page: Page, name: string) => page.getByRole('region', { name, exact: true })

async function setStatus(page: Page, id: string, to: 'ON_LEAVE' | 'LEFT') {
  const cur = ((await (await page.request.get('/api/directory/people')).json()) as { id: string; version: number }[]).find((p) => p.id === id)!
  const res = await page.request.patch(`/api/directory/people/${id}`, { data: { version: cur.version, status: to, ...(to === 'LEFT' ? { retainUntil: kstDay({ months: 12 }) } : {}) } })
  expect(res.status(), `${to} ${res.status()}`).toBe(204)
}

test('조직 칩 숫자 = 누른 뒤 목록 인원 = 조직도 막대 숫자 — 하위 조직 포함 · 퇴사자만 뺌 (R-160)', async ({ page }) => {
  test.setTimeout(180_000)
  const errors = watchErrors(page)

  // 본부(직속 1) 아래 개발팀(재직 1 · 휴직 1) · 플랫폼팀(재직 1 · 퇴사 1), 따로 운영팀(재직 2)
  const hq = await post(page, '/api/directory/orgs', { parentId: null, name: '개발본부' })
  const dev = await post(page, '/api/directory/orgs', { parentId: hq.id, name: '개발팀' })
  const plat = await post(page, '/api/directory/orgs', { parentId: hq.id, name: '플랫폼팀' })
  const ops = await post(page, '/api/directory/orgs', { parentId: null, name: '운영팀' })
  const add = (mail: string, name: string, orgId: string) =>
    post(page, '/api/directory/people', { email: `${mail}@example.com`, name, orgId, jobRoleId: null, title: null })
  await add('doyun.seo', '서도윤', hq.id)
  await add('jiwoo.han', '한지우', dev.id)
  await setStatus(page, (await add('chaea.yun', '윤채아', dev.id)).id, 'ON_LEAVE')
  await add('taeyun.oh', '오태윤', plat.id)
  await setStatus(page, (await add('sihu.kwon', '권시후', plat.id)).id, 'LEFT')
  await add('harin.moon', '문하린', ops.id)
  await add('seojin.bae', '배서진', ops.id)

  for (const theme of ['light', 'dark'] as const) {
    await page.setViewportSize({ width: 1280, height: 1000 })
    await page.goto('/ko/people')
    if (theme === 'dark') {
      await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
      await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(23, 24, 28)')
    }
    const org = card(page, '조직별 재직자')
    await expect(org.locator('.info-card__note')).toHaveText('하위 조직 포함 · 누르면 목록이 좁혀집니다')
    // 개발본부 = 본부 1 + 개발팀 2(휴직 포함) + 플랫폼팀 1(퇴사 뺌) — 칩의 합(9)은 재직 · 휴직 인원(6)보다 크다
    await expect(org.locator('.people-fig__chip')).toHaveText(['개발본부 4', '개발팀 2', '운영팀 2', '플랫폼팀 1'])
    expect(await overflowsX(page)).toBe(false)
    if (process.env.SHOT_DIR) await org.screenshot({ path: `${process.env.SHOT_DIR}/r160-org-chips-${theme}-1280.png` })
  }

  // 상위 조직 칩을 누르면 하위 포함 퇴사 제외 목록 — 4건
  await page.goto('/ko/people')
  const chip = card(page, '조직별 재직자').getByRole('link', { name: '개발본부 4' })
  await expect(chip).toHaveAttribute('href', `/ko/people?orgId=${hq.id}&status=CURRENT`)
  await chip.click()
  await page.waitForURL(/orgId=/)
  await expect(page.locator('#status')).toHaveValue('CURRENT')
  await expect(page.locator('.people__table tbody tr')).toHaveCount(4)
  await expect(card(page, '임직원 목록').locator('.info-card__note')).toHaveText('4건')
  await expect(card(page, '조직별 재직자').locator('a.people-fig__chip[aria-current="true"]')).toHaveText('개발본부 4')

  // 조직도 막대 숫자도 같은 4명, 하위 조직도 칩과 같은 수
  await page.goto(`/ko/settings/org?org=${hq.id}`)
  await expect(page.getByRole('treeitem', { name: /^개발본부 4명$/ })).toBeVisible()
  await expect(page.getByRole('treeitem', { name: /^개발팀 2명$/ })).toBeVisible()
  await expect(page.getByRole('treeitem', { name: /^플랫폼팀 1명$/ })).toBeVisible()

  expect(errors).toEqual([])
})
