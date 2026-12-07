import { expect, test, type Locator, type Page } from '@playwright/test'
import { overflowsX, uniqueTag, watchErrors } from './helpers'

/**
 * 비교 탭 소프트웨어 비용 카드의 팀별 보기는 열 정렬 표다(01-structure R-114 · 03-decisions 13-204, screens "비용·계약"). 열 팀 · 인원 · 1인당 ·
 * 금액, 열 제목 버튼으로 정렬(다시 누르면 반대), 정렬한 열에만 `aria-sort`. 기본 금액 큰 순. 팀별 1인당 화면에서 팀을 누르면 1인당 큰 순으로 열고,
 * 그 팀이 "그 외" 에 들면 그 팀만 꺼낸다. 빈 DB 를 전제하지 않는다 — 자기가 만든 줄만 본다. 이름 · 메일은 지어낸 값이다.
 * 캡처는 `SHOT_DIR` 이 있을 때만(docs/review/captures/r114/).
 */

async function post<T>(page: Page, url: string, data: unknown): Promise<T | null> {
  const res = await page.request.post(url, { data })
  expect([200, 201, 204], `${url} ${res.status()}`).toContain(res.status())
  const text = await res.text()
  return text ? (JSON.parse(text) as T) : null
}

const won = (s: string) => Number(s.replace(/[^0-9-]/g, ''))

/** 범주색 줄(정렬한 앞 여섯)의 금액 — 회색 줄(꺼낸 팀 · 그 외 · 끝 줄)은 빼고 */
async function colored(table: Locator): Promise<number[]> {
  const rows = table.locator('tbody tr:not(.cost-team__gray)')
  return (await rows.locator('td:last-child').allTextContents()).map(won)
}

test('팀별 표 — 열 정렬 · aria-sort · 팀별 1인당에서 1인당 순으로 열고 그 외의 팀을 꺼낸다, 390px 문서 폭 = 화면 폭 (R-114)', async ({ page }) => {
  test.setTimeout(120_000)
  const errors = watchErrors(page)
  const tag = uniqueTag(7)
  const sw = (await post<{ id: string }>(page, '/api/account/software', { name: `E2E 팀표 ${tag}`, vendor: null, type: 'SAAS', note: null }))!
  const plan = async (name: string, seats: number, price: string, order: number) => (await post<{ id: string }>(page, '/api/account/plans', {
    softwareId: sw.id, name, seatTotal: seats, unitPrice: price, unitPriceMonths: 1, currency: 'KRW', order,
  }))!
  const big = await plan('큰 팀', 18, '100000', 1)
  const small = await plan('작은 팀', 1, '150000', 2)
  const member = async (orgId: string, planId: string, i: string) => {
    const who = (await post<{ id: string }>(page, '/api/directory/people', {
      email: `e2e-teamtbl-${tag}-${i}@example.com`, name: `팀표 ${tag} ${i}`, orgId, jobRoleId: null,
    }))!
    await post(page, '/api/account/accounts', {
      softwareId: sw.id, planId, personId: who.id, isAdmin: false, consumesSeat: true, isShared: false, sharedAccountResponsibleId: null, loginId: `teamtbl-${tag}-${i}`,
    })
  }
  // 큰 팀 여섯 — 세 사람 × 100,000(금액 300,000 · 1인당 100,000). 작은 팀 — 한 사람 × 150,000(금액은 여섯보다 작고 1인당은 크다)
  for (let k = 0; k < 6; k++) {
    const org = (await post<{ id: string }>(page, '/api/directory/orgs', { parentId: null, name: `E2E 팀표 큰${k} ${tag}` }))!
    for (let i = 0; i < 3; i++) await member(org.id, big.id, `${k}-${i}`)
  }
  const tiny = (await post<{ id: string }>(page, '/api/directory/orgs', { parentId: null, name: `E2E 팀표 작은 ${tag}` }))!
  await member(tiny.id, small.id, 's')
  const tinyName = `E2E 팀표 작은 ${tag}`

  // ── 기본 — 금액 큰 순, 금액 열에만 aria-sort="descending", 순위 숫자 없음 ──
  await page.setViewportSize({ width: 1280, height: 1000 })
  await page.goto('/ko/costs?tab=compare&card=team')
  const card = page.getByRole('region', { name: '소프트웨어 비용' })
  const table = card.getByRole('table', { name: '팀별' })
  await expect(table.getByRole('columnheader')).toHaveText(['팀', '인원', '1인당', '금액'])
  await expect(table.locator('thead th[aria-sort]')).toHaveCount(1)
  await expect(table.getByRole('columnheader', { name: '금액' })).toHaveAttribute('aria-sort', 'descending')
  const desc = await colored(table)
  expect(desc.length).toBeLessThanOrEqual(6)
  expect(desc).toEqual([...desc].sort((a, b) => b - a))
  // 작은 팀은 금액 순 앞 여섯 밖 — 자기 줄이 없다("그 외 팀" 에 든다)
  await expect(table.getByRole('rowheader', { name: tinyName })).toHaveCount(0)
  await expect(table.getByRole('rowheader', { name: '그 외 팀' })).toHaveCount(1)
  if (process.env.SHOT_DIR) await card.screenshot({ path: `${process.env.SHOT_DIR}/r114-team-default-light.png` })

  // ── 열 제목을 누르면 그 값으로(처음 오름차순), 다시 누르면 반대. aria-sort 는 그 열에만 ──
  const amount = table.getByRole('button', { name: '금액' })
  await amount.click()
  await expect(table.getByRole('columnheader', { name: '금액' })).toHaveAttribute('aria-sort', 'ascending')
  const asc = await colored(table)
  expect(asc).toEqual([...asc].sort((a, b) => a - b))
  await expect(amount).toBeFocused()
  const people = table.getByRole('button', { name: '인원' })
  await people.press('Enter')
  await expect(table.getByRole('columnheader', { name: '인원' })).toHaveAttribute('aria-sort', 'ascending')
  await expect(table.getByRole('columnheader', { name: '금액' })).not.toHaveAttribute('aria-sort', /.*/)
  await people.press('Space')
  await expect(table.getByRole('columnheader', { name: '인원' })).toHaveAttribute('aria-sort', 'descending')
  await table.getByRole('button', { name: '팀' }).click()
  await expect(table.getByRole('columnheader', { name: '팀' })).toHaveAttribute('aria-sort', 'ascending')
  await expect(table.locator('thead th[aria-sort]')).toHaveCount(1)

  // ── 팀별 1인당 화면에서 작은 팀을 누르면 — 1인당 큰 순, 작은 팀은 자기 줄(앞 여섯이든 꺼낸 줄이든) ──
  await page.goto(`/ko/finance/team-cost?team=${tiny.id}`)
  await page.locator('.fin-page__table tbody th').getByRole('link', { name: tinyName }).click()
  await expect(page).toHaveURL(new RegExp(`/ko/costs\\?tab=compare&card=team&sort=perHead&team=${tiny.id}$`))
  await expect(table.getByRole('columnheader', { name: '1인당' })).toHaveAttribute('aria-sort', 'descending')
  const tinyRow = table.getByRole('row').filter({ has: page.getByRole('rowheader', { name: tinyName }) })
  await expect(tinyRow.locator('td')).toHaveText(['1명', '₩150,000', '₩150,000'])
  if (process.env.SHOT_DIR) await card.screenshot({ path: `${process.env.SHOT_DIR}/r114-team-perhead-light.png` })

  // ── 금액 순으로 다시 정렬해도 꺼낸 팀은 "그 외 팀" 위 자기 줄로 남는다(그 외의 금액에서 빠진다) ──
  await table.getByRole('button', { name: '금액' }).click()
  await table.getByRole('button', { name: '금액' }).click()
  await expect(table.getByRole('columnheader', { name: '금액' })).toHaveAttribute('aria-sort', 'descending')
  await expect(tinyRow).toHaveClass(/cost-team__gray/)
  const names = await table.locator('tbody th').allTextContents()
  const rest = names.findIndex((n) => n.startsWith('그 외 팀'))
  if (rest >= 0) expect(names.findIndex((n) => n.startsWith(tinyName))).toBe(rest - 1)
  if (process.env.SHOT_DIR) await card.screenshot({ path: `${process.env.SHOT_DIR}/r114-team-picked-light.png` })

  // ── 좁은 폭 — 표는 칸 안에서만 밀고 문서 폭 = 화면 폭 ──
  await page.setViewportSize({ width: 390, height: 900 })
  await page.goto(`/ko/costs?tab=compare&card=team&sort=perHead&team=${tiny.id}`)
  await expect(table).toBeVisible()
  expect(await overflowsX(page), '390px 문서 폭 = 화면 폭').toBe(false)
  if (process.env.SHOT_DIR) await card.screenshot({ path: `${process.env.SHOT_DIR}/r114-team-perhead-390.png` })
  expect(errors).toEqual([])
})
