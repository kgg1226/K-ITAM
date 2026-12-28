import { expect, test, type Page } from '@playwright/test'
import { kstDay, overflowsX, setPlanSeats, uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-184 — 소프트웨어 현황 · 소프트웨어 상세 글 줄이기(03-decisions 13-247, design-system v3.9 "화면 글",
 * `docs/design/mockup/text-min-1217/README.md` "소프트웨어 현황" · "소프트웨어 상세").
 * - 현황: 머리 설명이 없고, 시트 사용 카드에 "상한 있는 플랜 n개 기준" 이 없다. 값 줄("미사용 n" · 초과)은 그대로.
 * - 상세: 플랜 요약 표 이름은 "플랜 요약" 만. 플랜 카드 계약 칸은 갱신일이 위 "가장 이른 갱신" 과 같으면 "계약 있음" 꼬리표만,
 *   다를 때만 날짜 한 줄 — 출처("소프트웨어 계약을 따름" · "이 플랜의 계약")는 적지 않는다. "직무로 선택할 수 없는 계정 n건" 은
 *   직무별 막대 머리 한 곳만. 표 아래 시트 집계 주석이 없다.
 * 이 테스트가 만든 소프트웨어만 본다(이름은 지어낸 값, 메일은 example.com). 값이 적을 때는 **빈 테스트 DB 에서만** — `E2E_EMPTY_DB=1`.
 * 캡처는 `SHOT_DIR` 이 있을 때만(docs/review/captures/r184/).
 */

const GONE = [
  '사용 중인 소프트웨어의 시트 현황과',
  '플랜별 시트 현황입니다',
  '상한 있는 플랜',
  '플랜 이름을 누르면',
  '소프트웨어 계약을 따름',
  '직무가 없거나 재직 중이 아닌 사람의 계정입니다',
  '시트 집계는',
  '관리자 여부와는 별개입니다',
]

async function post<T>(page: Page, url: string, data: unknown): Promise<T> {
  const res = await page.request.post(url, { data })
  expect([200, 201, 204], `${url} ${res.status()}`).toContain(res.status())
  const text = await res.text()
  return (text ? JSON.parse(text) : null) as T
}

async function shot(page: Page, name: string) {
  if (!process.env.SHOT_DIR) return
  await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true })
}

async function role(page: Page, name: string): Promise<string> {
  expect((await page.request.post('/api/directory/job-roles', { data: { name, cia: { c: 1, i: 1, a: 1 } } })).status()).toBe(201)
  const roles = (await (await page.request.get('/api/directory/job-roles')).json()) as { id: string; name: string }[]
  return roles.find((r) => r.name === name)!.id
}

/**
 * 소프트웨어 하나 — 플랜 둘("팀" 상한 3시트에 4명 · "기본" 상한 3시트에 1명), 직무 하나(4명)와 직무 없는 1명,
 * 소프트웨어 전체 계약(40일 뒤 갱신)과 "기본" 만 덮는 계약(120일 뒤 갱신)
 */
async function seed(page: Page, tag: string) {
  const name = `예시 문서 도구 ${tag}`
  const sw = await post<{ id: string }>(page, '/api/account/software', { name, vendor: '예시 벤더', type: 'SAAS', note: null })
  const team = await post<{ id: string }>(page, '/api/account/plans', { softwareId: sw.id, name: '팀', seatTotal: null, unitPrice: '20000', unitPriceMonths: 1, currency: 'KRW', order: 1 })
  const basic = await post<{ id: string }>(page, '/api/account/plans', { softwareId: sw.id, name: '기본', seatTotal: 3, unitPrice: '10000', unitPriceMonths: 1, currency: 'KRW', order: 2 })
  const job = await role(page, `예시 기획자 ${tag}`)
  const people: { job: string | null; plan: string }[] = [
    ...Array.from({ length: 4 }, () => ({ job, plan: team.id })),
    { job: null, plan: basic.id },
  ]
  for (const [n, p] of people.entries()) {
    const person = await post<{ id: string }>(page, '/api/directory/people', { email: `e2e-r184-${tag}-${n}@example.com`, name: `예시 문서 ${tag}-${n}`, orgId: null, jobRoleId: p.job })
    await post(page, '/api/account/accounts', { softwareId: sw.id, planId: p.plan, personId: person.id, isAdmin: false, consumesSeat: true, isShared: false, sharedAccountResponsibleId: null, loginId: `r184-${tag}-${n}` })
  }
  await setPlanSeats(page, sw.id, team.id, 3)
  const y = Number(kstDay().slice(0, 4))
  await post(page, '/api/cost/contracts', {
    name: `예시 문서 도구 전체 ${tag}`, vendor: '예시 벤더', cycle: 'ANNUAL', amount: '1200000', currency: 'KRW',
    startDate: `${y - 1}-01-01`, endDate: kstDay({ days: 40 }), renewDate: kstDay({ days: 40 }), autoRenew: false, softwareIds: [sw.id],
  })
  await post(page, '/api/cost/contracts', {
    name: `예시 문서 도구 기본 ${tag}`, vendor: '예시 벤더', cycle: 'ANNUAL', amount: '360000', currency: 'KRW',
    startDate: `${y - 1}-01-01`, endDate: kstDay({ days: 120 }), renewDate: kstDay({ days: 120 }), autoRenew: false,
    softwareIds: [sw.id], planBySoftware: { [sw.id]: basic.id },
  })
  return { id: sw.id, name }
}

const showDay = (d: string) => d.replaceAll('-', '/')

for (const width of [1280, 390]) {
  test(`소프트웨어 현황 · 상세 — 뺀 글이 없고 값은 그대로 — ${width}px (R-184)`, async ({ page }) => {
    test.setTimeout(150_000)
    const errors = watchErrors(page)
    const tag = uniqueTag(5)
    const sw = await seed(page, tag)
    await page.setViewportSize({ width, height: 900 })

    // 현황 — 이 소프트웨어만 검색으로 거른다
    await page.goto(`/ko/software?q=${encodeURIComponent(sw.name)}`)
    await page.evaluate(() => { document.documentElement.dataset.theme = 'light' })
    const list = page.locator('.software')
    for (const text of GONE) await expect(list.getByText(text, { exact: false }), text).toHaveCount(0)
    await expect(page.locator('.software > .page-head p')).toHaveCount(0)
    const seats = page.getByRole('region', { name: '시트 사용', exact: true })
    await expect(seats).toContainText('미사용')
    expect(await overflowsX(page)).toBe(false)
    await shot(page, `r184-software-light-${width}`)

    // 상세 — 계정 탭
    await page.goto(`/ko/software/${sw.id}`)
    await page.evaluate(() => { document.documentElement.dataset.theme = 'light' })
    const main = page.locator('main')
    for (const text of GONE) await expect(main.getByText(text, { exact: false }), text).toHaveCount(0)
    await expect(page.locator('.plan-summary caption')).toHaveText('플랜 요약')
    // 팀은 소프트웨어 전체 계약(40일 뒤 = 가장 이른 갱신)이라 꼬리표만, 기본은 자기 계약(120일 뒤)이라 날짜 한 줄
    const rows = page.locator('.plan-summary tbody tr')
    const team = rows.filter({ hasText: '팀' })
    const basic = rows.filter({ hasText: '기본' })
    await expect(team.locator('.tag', { hasText: '계약 있음' })).toHaveCount(1)
    await expect(team.locator('.plan-summary__renew')).toHaveCount(0)
    await expect(basic.locator('.tag', { hasText: '계약 있음' })).toHaveCount(1)
    await expect(basic.locator('.plan-summary__renew')).toContainText(showDay(kstDay({ days: 120 })))
    await expect(basic.locator('.plan-summary__renew .dday')).toHaveText('갱신 120일 전')
    // 시트 초과 꼬리표 · 값 줄은 그대로
    await expect(team).toContainText('1시트 초과')
    // 직무로 선택할 수 없는 계정 수는 직무별 막대 머리 한 곳만
    await expect(page.locator('.sd-jobs__note')).toHaveText('직무로 선택할 수 없는 계정 1건')
    await expect(page.locator('.role-pick__outside')).toHaveCount(0)
    await expect(page.locator('.accounts__note')).toHaveCount(0)
    expect(await overflowsX(page)).toBe(false)
    await shot(page, `r184-software-detail-light-${width}`)
    expect(errors).toEqual([])
  })
}

test('값이 적을 때 — 소프트웨어가 없어도 뺀 글이 없고, 플랜 · 계약 없는 상세도 같다 (R-184, 빈 DB)', async ({ page }) => {
  test.skip(!process.env.E2E_EMPTY_DB, '빈 테스트 DB(E2E_EMPTY_DB=1)에서만')
  const errors = watchErrors(page)
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/ko/software')
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light' })
  for (const text of GONE) await expect(page.locator('.software').getByText(text, { exact: false }), text).toHaveCount(0)
  await shot(page, 'r184-software-empty-light-1280')

  const sw = await post<{ id: string }>(page, '/api/account/software', { name: `예시 빈 도구 ${uniqueTag(5)}`, vendor: null, type: 'SAAS', note: null })
  await page.goto(`/ko/software/${sw.id}`)
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light' })
  for (const text of GONE) await expect(page.locator('main').getByText(text, { exact: false }), text).toHaveCount(0)
  await shot(page, 'r184-software-detail-empty-light-1280')
  expect(errors).toEqual([])
})
