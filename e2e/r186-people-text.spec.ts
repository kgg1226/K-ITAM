import { expect, test, type Page } from '@playwright/test'
import { overflowsX, uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-186 — 임직원 · 조직도 글 줄이기(03-decisions 13-247, design-system v3.9 "화면 글",
 * `docs/design/mockup/text-min-1217/README.md` "임직원" · "조직도").
 * - 임직원: 머리 설명이 없고, 조직별 재직자 카드 머리는 "하위 조직 포함" 만(13-235 숫자 범위는 그대로).
 * - 조직도: 머리 설명이 없고, 나무 위 한 줄 "하위 포함 · 퇴사자 제외" 하나(나무 아래 같은 뜻 줄 없음),
 *   소프트웨어 월간 비용 카드 정의는 카드 제목 `title` 로만, 구성원 표 제목은 "구성원 · 바로 속한 n명"(표 아래 설명 없음).
 * - 바로 속한 사람이 없을 때 빈 상태 첫 줄은 그대로.
 * 이름은 지어낸 값, 메일은 example.com. 값이 적을 때는 **빈 테스트 DB 에서만** — `E2E_EMPTY_DB=1`.
 * 캡처는 `SHOT_DIR` 이 있을 때만(docs/review/captures/r186/).
 */

const PEOPLE_GONE = ['임직원 상세의 "정보 수정" 에서 수정합니다', '누르면 목록이 좁혀집니다']
const ORG_GONE = [
  '조직 구조와 구성원을 관리합니다', '막대 길이 =', '숫자는 하위 조직을 포함한 인원입니다',
  '공통 계약은 넣지 않습니다', '이 조직에 바로 속한 임직원입니다',
]
const COST_HELP = '퇴사자 · 미사용 시트 · 공통 계약은 넣지 않습니다.'

async function post<T = { id: string }>(page: Page, url: string, data: unknown): Promise<T> {
  const res = await page.request.post(url, { data })
  expect([200, 201, 204], `${url} ${res.status()}`).toContain(res.status())
  const text = await res.text()
  return (text ? JSON.parse(text) : null) as T
}

/** 임직원 목록은 공용 DB 에서 수백 줄이라 화면 한 장(fullPage 아님)으로 찍는다 */
async function shot(page: Page, name: string, fullPage = true) {
  if (!process.env.SHOT_DIR) return
  await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage })
}

/** 본부(직속 1명) 아래 팀 하나(2명) — 본부 구성원 카드는 3명, 표는 바로 속한 1명 */
async function fixture(page: Page, tag: string) {
  const top = await post(page, '/api/directory/orgs', { parentId: null, name: `예시 본부 ${tag}` })
  const team = await post(page, '/api/directory/orgs', { parentId: top.id, name: `예시 팀 ${tag}` })
  const add = (n: string, orgId: string) => post(page, '/api/directory/people', { email: `e2e-r186-${tag}-${n}@example.com`, name: `예시 ${n} ${tag}`, orgId, jobRoleId: null })
  await add('lead', top.id)
  await add('a1', team.id)
  await add('a2', team.id)
  return { top: top.id, team: team.id }
}

async function checkPeople(page: Page) {
  await expect(page.getByRole('heading', { level: 1, name: '임직원', exact: true })).toBeVisible()
  for (const text of PEOPLE_GONE) await expect(page.locator('main').getByText(text, { exact: false }), text).toHaveCount(0)
  await expect(page.locator('main .page-head p')).toHaveCount(0)
}

async function checkOrg(page: Page) {
  await expect(page.getByRole('heading', { level: 1, name: '조직도', exact: true })).toBeVisible()
  for (const text of ORG_GONE) await expect(page.locator('main').getByText(text, { exact: false }), text).toHaveCount(0)
  await expect(page.locator('main .page-head p')).toHaveCount(0)
  await expect(page.locator('.class-tree .class-tree__note')).toHaveCount(0)
  await expect(page.locator('.org-members__note, .org-fig__note')).toHaveCount(0)
}

for (const width of [1280, 390]) {
  test(`임직원 · 조직도 — 뺀 글이 없고 값 · 빈 상태 줄은 그대로 — ${width}px (R-186)`, async ({ page }) => {
    test.setTimeout(120_000)
    const errors = watchErrors(page)
    const tag = uniqueTag(5)
    const f = await fixture(page, tag)
    await page.setViewportSize({ width, height: 1000 })

    await page.goto('/ko/people')
    await page.evaluate(() => { document.documentElement.dataset.theme = 'light' })
    await checkPeople(page)
    await expect(page.getByRole('region', { name: '조직별 재직자' }).locator('.info-card__note')).toHaveText('하위 조직 포함')
    expect(await overflowsX(page)).toBe(false)
    await shot(page, `r186-people-light-${width}`, false)

    await page.goto(`/ko/settings/org?org=${f.top}`)
    await page.evaluate(() => { document.documentElement.dataset.theme = 'light' })
    await checkOrg(page)
    await expect(page.locator('.tree__note')).toHaveText('하위 포함 · 퇴사자 제외')
    // 구성원 표 — 제목이 범위를 말한다(바로 속한 1명), 숫자 카드는 하위 포함 3명 그대로
    await expect(page.locator('#org-members-title')).toHaveText('구성원 · 바로 속한 1명')
    await expect(page.locator('.org-members__table tbody tr')).toHaveCount(1)
    await expect(page.locator('.org-fig').filter({ has: page.locator('dt, .org-fig__label', { hasText: /^구성원$/ }) }).getByRole('link', { name: '3명' })).toBeVisible()
    // 소프트웨어 월간 비용 카드 — 정의는 제목 title 로만
    await expect(page.locator('#org-cost-title')).toHaveAttribute('title', COST_HELP)
    expect(await overflowsX(page)).toBe(false)
    await shot(page, `r186-org-light-${width}`)

    // 바로 속한 사람이 없는 팀 — 빈 상태 첫 줄은 그대로
    await page.goto(`/ko/settings/org?org=${f.team}`)
    await expect(page.locator('#org-members-title')).toHaveText('구성원 · 바로 속한 2명')
    expect(errors).toEqual([])
  })
}

test('값이 적을 때 — 빈 DB 에서도 뺀 글이 없고 빈 상태 첫 줄은 남는다 (R-186, 빈 DB)', async ({ page }) => {
  test.skip(!process.env.E2E_EMPTY_DB, '빈 테스트 DB(E2E_EMPTY_DB=1)에서만')
  const errors = watchErrors(page)
  const tag = uniqueTag(5)
  const top = await post(page, '/api/directory/orgs', { parentId: null, name: `예시 본부 ${tag}` })
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/ko/people')
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light' })
  await checkPeople(page)
  await shot(page, 'r186-people-empty-light-1280')
  await page.goto(`/ko/settings/org?org=${top.id}`)
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light' })
  await checkOrg(page)
  await expect(page.locator('.org-members__none')).toHaveText('이 조직에 바로 속한 임직원이 없습니다.')
  await expect(page.locator('#org-members-title')).toHaveCount(0)
  await shot(page, 'r186-org-empty-light-1280')
  expect(errors).toEqual([])
})
