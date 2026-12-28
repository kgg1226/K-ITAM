import { expect, test, type Page } from '@playwright/test'
import { ADMIN, ensureAdminPerson, planNamed, releaseAccountsOf, softwareNamed, uniqueTag } from './helpers'

/**
 * 연결 이동(step-U U-12k 완료 조건 3) — 사람 이름 · 자산번호 · 보유 자산 수 · 좌석을 하나씩 눌러 도착 화면을 본다.
 * 가려진 이름에 링크와 id 가 없는 것은 DB 테스트(tests/app/links.db.test.ts)이 본다 — 테스트 계정은 최고 관리자라 다 보인다.
 * 빈 DB 를 전제하지 않는다 — 이 테스트가 만든 이름 · 자산으로만 찾는다.
 */

const blank = {
  serial: null, attrs: {}, model: null, osProduct: null, osRelease: null,
  osEdition: null, warrantyUntil: null, eolUntil: null,
}

async function post(page: Page, url: string, data: unknown): Promise<{ id: string }> {
  const res = await page.request.post(url, { data })
  expect(res.status(), url).toBe(201)
  return res.json()
}

/** 사람 하나 · 그 사람이 쓰는 자산 하나 · 그 사람이 쓰는 소프트웨어 계정 하나 */
async function world(page: Page) {
  const t = uniqueTag(6)
  const name = `E2E 연결 ${t}`
  // 테스트마다 조직 하나 — 임직원 목록을 그 조직으로 좁혀 쌓인 줄 수와 상관없이 찾는다
  const org = await post(page, '/api/directory/orgs', { parentId: null, name: `E2E 연결 소속 ${t}` })
  const person = await post(page, '/api/directory/people', {
    email: `e2e-u12k-${t}@example.com`, name, orgId: org.id, jobRoleId: null,
  })
  const asset = await post(page, '/api/lifecycle/assets', { name: `E2E 연결 자산 ${t}`, classId: null, ...blank })
  const assigned = await page.request.post(`/api/lifecycle/assets/${asset.id}/action`, { data: { action: 'ASSIGN', holderId: person.id } })
  expect(assigned.status()).toBe(204)
  const { assetNo } = (await (await page.request.get(`/api/lifecycle/assets/${asset.id}`)).json()) as { assetNo: string }
  // 소프트웨어는 이름으로 다시 쓴다(리뷰 R-104) — 좌석 테스트가 누른 뒤 가는 계정 관리의 소프트웨어 거르기는 이름 차례 500개 안의
  // id 만 받는다(`listSoftware`). 돌릴 때마다 새로 만들면 앞선 실행이 남긴 소프트웨어에 밀려 거르기가 조용히 빠진다. 숫자로 시작해 맨 앞에
  // 두고, 앞선 실행의 계정은 해제해 좌석이 이 테스트의 하나("1 / 5")에서 시작하게 한다
  const swName = '0E2E 연결 SW'
  const sw = await softwareNamed(page, swName)
  await releaseAccountsOf(page, sw.id)
  const plan = await planNamed(page, sw.id, '기본', 5)
  await post(page, '/api/account/accounts', {
    softwareId: sw.id, planId: plan.id, personId: person.id, isAdmin: false, consumesSeat: true,
    isShared: false, sharedAccountResponsibleId: null, loginId: `u12k-${t}`,
  })
  return { t, name, org, person, asset, assetNo, sw, swName }
}

test('사람 이름 — 자산 목록 줄의 사용자를 누르면 그 사람의 임직원 상세', async ({ page }) => {
  const w = await world(page)
  await page.goto(`/ko/assets?q=${encodeURIComponent(`E2E 연결 자산 ${w.t}`)}`)
  const row = page.getByRole('row', { name: new RegExp(w.assetNo) })
  await row.getByRole('link', { name: w.name }).click()
  await expect(page).toHaveURL(new RegExp(`/ko/people/${w.person.id}$`))
  await expect(page.getByRole('heading', { level: 1 })).toContainText(w.name)
})

test('보유 자산 수 → 자산번호 — 임직원 목록의 보유 자산 수는 그 사람으로 거른 자산 목록, 자산번호는 자산 상세', async ({ page }) => {
  const w = await world(page)
  await page.goto(`/ko/people?orgId=${w.org.id}`)
  const row = page.getByRole('row', { name: new RegExp(w.name) })
  await row.getByRole('link', { name: '1', exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`/ko/assets\\?holderId=${w.person.id}$`))
  // 걸러진 목록 — 그 사람의 자산 하나뿐이고, 결과 문장이 사용자를 적는다
  await expect(page.getByRole('row', { name: new RegExp(w.assetNo) })).toBeVisible()
  await expect(page.locator('.filter-sentence')).toContainText(w.name)
  await page.getByRole('link', { name: w.assetNo, exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`/ko/assets/${w.asset.id}$`))
  // 자산 상세의 사용자 이름도 임직원 상세로 간다 — 요약 카드 "사용자"(인포그래픽형, 리뷰 R-153)
  await page.getByRole('region', { name: '사용자', exact: true }).getByRole('link', { name: w.name }).click()
  await expect(page).toHaveURL(new RegExp(`/ko/people/${w.person.id}$`))
})

test('시트 — 소프트웨어 현황의 이용 시트를 누르면 그 소프트웨어로 거른 계정 관리, 계정 줄의 이름은 임직원 상세', async ({ page }) => {
  const w = await world(page)
  await page.goto(`/ko/software?view=table&q=${encodeURIComponent(w.swName)}`)
  const row = page.getByRole('row', { name: new RegExp(w.swName) })
  await row.getByRole('link', { name: '1 / 5' }).click()
  await expect(page).toHaveURL(new RegExp(`/ko/accounts\\?softwareId=${w.sw.id}&view=all$`))
  const account = page.getByRole('row', { name: new RegExp(`u12k-${w.t}`) })
  await expect(account).toBeVisible()
  await account.getByRole('link', { name: w.name }).click()
  await expect(page).toHaveURL(new RegExp(`/ko/people/${w.person.id}$`))
})

test('수행자 — 변경 이력의 수행자 이름을 누르면 그 계정에 이어진 임직원 상세(13-51)', async ({ page }) => {
  const me = await ensureAdminPerson(page)
  const people = (await (await page.request.get('/api/directory/people')).json()) as { id: string; email?: string }[]
  const mine = people.find((p) => p.email?.toLowerCase() === ADMIN.email.toLowerCase())!
  // 이 테스트 계정이 한 일 하나 — 임직원 만들기가 변경 이력에 "생성" 으로 남는다
  const t = uniqueTag(6)
  const made = await post(page, '/api/directory/people', { email: `e2e-u12k-actor-${t}@example.com`, name: `E2E 수행 ${t}`, orgId: null, jobRoleId: null })
  await page.goto('/ko/settings/changes?entity=person')
  const row = page.getByRole('row', { name: new RegExp(`E2E 수행 ${t}`) })
  // 수행자 칸(둘째 칸)의 글자는 계정 표시(이름 · 메일)라 사람 이름과 다를 수 있다 — 칸으로 찾는다
  await row.getByRole('cell').nth(1).getByRole('link').click()
  await expect(page).toHaveURL(new RegExp(`/ko/people/${mine.id}$`))
  await expect(page.getByRole('heading', { level: 1 })).toContainText(me)
  expect(made.id).not.toBe(mine.id)
})

test('소속 인원 — 조직 상세의 구성원 n명은 그 조직(하위 포함) · 퇴사 제외로 거른 임직원 목록(13-53)', async ({ page }) => {
  const t = uniqueTag(6)
  const org = await post(page, '/api/directory/orgs', { parentId: null, name: `E2E 연결 조직 ${t}` })
  const child = await post(page, '/api/directory/orgs', { parentId: org.id, name: `E2E 연결 하위 ${t}` })
  const person = await post(page, '/api/directory/people', { email: `e2e-u12k-org-${t}@example.com`, name: `E2E 소속 ${t}`, orgId: child.id, jobRoleId: null })
  await page.goto(`/ko/settings/org?org=${org.id}`)
  await page.locator('.org-head__stats').getByRole('link', { name: '1명' }).click()
  await expect(page).toHaveURL(new RegExp(`/ko/people\\?orgId=${org.id}&status=CURRENT$`))
  // 하위 조직의 사람까지 — 그 사람 한 줄, 상태 고르기는 "퇴사 제외"
  await expect(page.getByRole('row', { name: new RegExp(`E2E 소속 ${t}`) })).toBeVisible()
  await expect(page.locator('#status')).toHaveValue('CURRENT')
  expect(person.id).toBeTruthy()
})
