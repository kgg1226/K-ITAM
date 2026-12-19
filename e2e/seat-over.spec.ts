import { expect, test, type Page } from '@playwright/test'
import { ensureAdminPerson, planNamed, releaseAccountsOf, softwareNamed, uniqueTag } from './helpers'

/**
 * 시트 상한 — 넘는 할당은 막는다(03-decisions 13-222 ⑩ · 13-223, 리뷰 R-123. 예전 경고 상자 R-48 을 바꿈). "좌석 한도 도달" 꼬리표는 없고,
 * 할당하면 상한을 **넘게 될 때만** 할당 칸에 "{플랜} {사용}/{상한}" 한 줄 — 숫자만 붉게, `aria-label` 로 같은 뜻 — 이 서고 할당 단추가 꺼진다.
 * [시트 추가] 는 `software` 수정 권한자에게만(플랜 수정 칸으로). 화면을 거치지 않은 요청은 서버가 409 로 거절한다.
 * 뜨는 곳: 할당 묶음(소프트웨어 상세 · 소프트웨어 목록의 우측 영역 · 계정 관리) · 임직원 상세의 라이선스 부여 · 요청 상자.
 * 관리 책임자(플랜을 고칠 수 없는 사람)에게 [시트 추가] 가 없는 것은 다른 계정이 있어야 해서 DB 시험이 본다.
 * 빈 DB 를 전제하지 않는다 — 자기가 만든 것만 본다. 실제 개인정보를 쓰지 않는다.
 */

async function post<T>(page: Page, url: string, data: unknown): Promise<T | null> {
  const res = await page.request.post(url, { data })
  expect([200, 201, 204], `${url} ${res.status()}`).toContain(res.status())
  const text = await res.text()
  return text ? (JSON.parse(text) as T) : null
}

const tagOf = () => uniqueTag(7)

async function software(page: Page, name: string) {
  return (await post<{ id: string }>(page, '/api/account/software', { name, vendor: null, type: 'SAAS', note: null }))!
}
async function plan(page: Page, softwareId: string, name: string, seatTotal: number | null, order = 1) {
  return (await post<{ id: string }>(page, '/api/account/plans', { softwareId, name, seatTotal, unitPrice: null, currency: null, order }))!
}
async function person(page: Page, tag: string, n: number, jobRoleId: string | null = null) {
  const name = `초과 ${tag}-${n}`
  const p = (await post<{ id: string }>(page, '/api/directory/people', {
    email: `e2e-over-${tag}-${n}@example.com`, name, orgId: null, jobRoleId,
  }))!
  return { id: p.id, name }
}
async function account(page: Page, softwareId: string, planId: string, personId: string, loginId: string) {
  await post(page, '/api/account/accounts', {
    softwareId, planId, personId, isAdmin: false, consumesSeat: true, isShared: false, sharedAccountResponsibleId: null, loginId,
  })
}

test('소프트웨어 상세 — 딱 채우는 할당은 되고, 넘게 되면 붉은 3/3 · 할당 단추 꺼짐 · 시트 추가. 서버도 거절한다', async ({ page }) => {
  const tag = tagOf()
  const role = `E2E 초과 직무 ${tag}`
  await post(page, '/api/directory/job-roles', { name: role, cia: { c: 1, i: 1, a: 1 } })
  const roles = (await (await page.request.get('/api/directory/job-roles')).json()) as { id: string; name: string }[]
  const jobRoleId = roles.find((r) => r.name === role)!.id

  const sw = await software(page, `E2E 초과 ${tag}`)
  const two = await plan(page, sw.id, '상한 둘', 2, 1)
  await plan(page, sw.id, '상한 하나', 1, 2)
  const [p1, p2, p3] = await Promise.all([1, 2, 3].map((n) => person(page, tag, n)))
  const r1 = await person(page, tag, 6, jobRoleId)
  await person(page, tag, 7, jobRoleId)
  await account(page, sw.id, two.id, p1!.id, `over-${tag}-1`)

  await page.goto(`/ko/software/${sw.id}?do=assign`)
  const form = page.locator('#sw-side form.assign')
  const summary = page.locator('.plan-summary tbody tr')
  const cap = form.getByRole('alert')
  const submit = form.getByRole('button', { name: '계정 할당' })
  const pick = async (name: string) => {
    await form.getByRole('searchbox').fill(name)
    await form.getByLabel(name, { exact: true }).check()
  }

  // ── 딱 채우는 것(1 / 2 에 한 명)은 넘는 것이 아니다 — 줄 없이 붙는다. 꽉 차도 "좌석 한도 도달" 꼬리표는 없다 ──
  await pick(p2!.name)
  await form.getByLabel('플랜', { exact: true }).selectOption({ label: '상한 둘' })
  await expect(cap).toHaveCount(0)
  await submit.click()
  await expect(form.locator('.field-done')).toHaveText('1명에게 붙였습니다.')
  await expect(summary.filter({ hasText: '상한 둘' }).locator('.seat-use__used')).toHaveText('사용 2시트')
  await expect(page.getByText('시트 한도 도달')).toHaveCount(0)

  // ── 꽉 찬 플랜에 한 명 — 고르는 즉시 "상한 둘 2/2" 한 줄(숫자만 붉게), 할당 단추 꺼짐. 제목 · 설명 · 비용 문장 없음 ──
  await pick(p3!.name)
  await form.getByLabel('플랜', { exact: true }).selectOption({ label: '상한 둘' })
  await expect(cap).toHaveText(/^상한 둘\s*2\/2\s*시트 추가$/)
  const num = cap.locator('.seat-cap__num')
  await expect(num).toHaveText('2/2')
  await expect(num).toHaveAttribute('aria-label', '상한 둘 시트 2/2, 상한 초과로 할당 불가')
  await expect(num).toHaveCSS('color', /rgb\(/)
  await expect(cap.getByRole('link', { name: '시트 추가' })).toHaveAttribute('href', new RegExp(`/ko/software/${sw.id}\\?do=plan-edit&pid=${two.id}$`))
  await expect(submit).toBeDisabled()
  await expect(cap).not.toContainText('그래도 할당')

  // ── 시트를 쓰지 않는 할당은 넘지 않는다 — 줄이 사라지고 붙는다 ──
  await form.getByRole('checkbox', { name: '시트' }).uncheck()
  await expect(cap).toHaveCount(0)
  await submit.click()
  await expect(form.locator('.field-done')).toHaveText('1명에게 붙였습니다.')
  await expect(summary.filter({ hasText: '상한 둘' }).locator('.seat-use__used')).toHaveText('사용 2시트')
  await form.getByRole('checkbox', { name: '시트' }).check()

  // ── 화면을 거치지 않은 요청도 서버가 거절한다(409) — 계정이 생기지 않는다 ──
  const res = await page.request.post('/api/account/accounts', {
    data: { softwareId: sw.id, planId: two.id, personId: p3!.id, isAdmin: false, consumesSeat: true, isShared: false, sharedAccountResponsibleId: null, loginId: null },
  })
  expect(res.status()).toBe(409)
  expect(((await res.json()) as { message: string }).message).toBe('상한 둘 시트 2/2, 상한 초과로 할당 불가')

  // ── 직무로 여럿 — 빈 시트가 남았어도 고른 수가 넘으면 줄이 선다(0/1). 붙인 뒤라 고른 사람은 비어 있다 ──
  await form.getByRole('searchbox').fill('')
  await form.getByLabel('직무로 선택').selectOption({ label: `${role} (재직 2명)` })
  await form.getByRole('button', { name: '선택', exact: true }).click()
  await expect(form.getByLabel(r1.name, { exact: true })).toBeChecked()
  await form.getByLabel('플랜', { exact: true }).selectOption({ label: '상한 하나' })
  await expect(cap.locator('.seat-cap__num')).toHaveText('0/1')
  await expect(submit).toBeDisabled()

  // ── [시트 추가] 는 같은 화면의 플랜 수정 칸을 연다 ──
  await form.getByLabel('플랜', { exact: true }).selectOption({ label: '상한 둘' })
  await cap.getByRole('link', { name: '시트 추가' }).click()
  await expect(page).toHaveURL(new RegExp(`do=plan-edit&pid=${two.id}`))
  await expect(page.locator('#sw-side').getByRole('heading', { name: '플랜 수정' })).toBeVisible()
  await expect(page.locator('#plan-seats')).toHaveValue('2')
})

test('소프트웨어 목록의 우측 할당 영역 · 계정 관리의 "계정 할당" — 같은 할당 묶음이라 같은 줄이 선다', async ({ page }) => {
  const tag = tagOf()
  // 계정 관리 "계정 할당" 칸의 소프트웨어 고르기는 이름 차례 500개까지다(`listSoftware`) — 돌릴 때마다 새로 만들면 앞선 실행이 남긴
  // 소프트웨어에 밀려 고를 줄이 없다(리뷰 R-104). 이름으로 다시 쓰고, 숫자로 시작해 맨 앞에 두고, 앞선 실행의 계정은 해제한다
  const swName = '0E2E 초과 묶음'
  const sw = await softwareNamed(page, swName)
  await releaseAccountsOf(page, sw.id)
  const one = await planNamed(page, sw.id, '한 석', 1)
  const a = await person(page, tag, 1)
  const b = await person(page, tag, 2)
  await account(page, sw.id, one.id, a.id, `over-b-${tag}-1`)

  // ── 소프트웨어 목록 — 행의 "할당" 으로 여는 우측 영역(S-7). 꽉 찬 소프트웨어 줄에 "좌석 한도 도달" 꼬리표가 없다 ──
  await page.goto(`/ko/software?view=table&q=${encodeURIComponent(swName)}`)
  const row = page.locator('.software__table tbody tr').filter({ hasText: swName })
  await expect(row.locator('.seat .tag')).toHaveCount(0)
  await row.locator('.software__open').click()
  await page.waitForURL(/assign=/)
  const panel = page.locator('#assign-panel form.assign')
  await panel.getByRole('searchbox').fill(b.name)
  await panel.getByLabel(b.name, { exact: true }).check()
  await panel.getByLabel('플랜', { exact: true }).selectOption({ label: '한 석' })
  await expect(panel.getByRole('alert').locator('.seat-cap__num')).toHaveText('1/1')
  await expect(panel.getByRole('alert').getByRole('link', { name: '시트 추가' })).toHaveAttribute('href', new RegExp(`do=plan-edit&pid=${one.id}$`))
  await expect(panel.getByRole('button', { name: '계정 할당' })).toBeDisabled()

  // ── 계정 관리 — 머리 "계정 할당" 칸(소프트웨어 → 플랜 → 사용자) ──
  await page.goto('/ko/accounts?view=all&new=1')
  const area = page.getByRole('region', { name: '계정 할당' })
  await area.getByLabel('소프트웨어').selectOption({ label: swName })
  await area.getByLabel('플랜', { exact: true }).selectOption({ label: '한 석' })
  await area.getByRole('searchbox').fill(b.name)
  await area.getByLabel(b.name, { exact: true }).check()
  await expect(area.getByRole('alert').locator('.seat-cap__num')).toHaveText('1/1')
  await expect(area.getByRole('button', { name: '계정 할당' })).toBeDisabled()
})

test('임직원 상세의 라이선스 부여 — 넘는 소프트웨어마다 한 줄 · 줄마다 시트 추가 · 부여 단추 꺼짐', async ({ page }) => {
  const tag = tagOf()
  // 소프트웨어 셋은 이름으로 찾아 다시 쓴다 — 부여 고르기는 이름 차례 500개 목록(`listSoftware`)이라, 돌릴 때마다 새로 만들면
  // 앞선 실행이 남긴 것에 밀려 빠진다(리뷰 R-104). 이름은 숫자로 시작해 맨 앞에 두고, 남은 계정은 해제해 빈 좌석에서 시작한다
  const names = ['가', '나', '다'].map((n) => `0E2E 초과 부여 ${n}`)
  const [ga, na, da] = [await softwareNamed(page, names[0]!), await softwareNamed(page, names[1]!), await softwareNamed(page, names[2]!)]
  for (const sw of [ga, na, da]) await releaseAccountsOf(page, sw.id)
  const gaPlan = await planNamed(page, ga.id, '꽉 참', 1)
  const naPlan = await planNamed(page, na.id, '없음', 0)
  await planNamed(page, da.id, '넉넉', 10)
  const other = await person(page, tag, 1)
  await account(page, ga.id, gaPlan.id, other.id, `over-g-${tag}-1`)
  const p = await person(page, tag, 2)

  await page.goto(`/ko/people/${p.id}?tab=licenses`)
  // 라이선스 부여는 평소 접혀 있다 — "라이선스 부여" 단추를 눌러 펼친다(13-119, 리뷰 R-47)
  await page.locator('.person-grant > summary').click()
  const grant = page.getByRole('region', { name: /라이선스 부여/ })
  await grant.getByRole('searchbox').fill('0E2E 초과 부여')
  for (const n of names) await grant.getByRole('checkbox', { name: n }).check()

  // 넘는 둘만 줄이 된다 — 넉넉한 "다" 는 없다. 상한 0 에 한 명도 넘는다
  const cap = grant.getByRole('alert')
  const lines = cap.getByRole('listitem')
  await expect(lines).toHaveCount(2)
  await expect(lines.nth(0).locator('.seat-cap__num')).toHaveText('1/1')
  await expect(lines.nth(0)).toContainText(`${names[0]} · 꽉 참`)
  await expect(lines.nth(1).locator('.seat-cap__num')).toHaveText('0/0')
  await expect(lines.nth(0).getByRole('link', { name: '시트 추가' })).toHaveAttribute('href', new RegExp(`/ko/software/${ga.id}\\?do=plan-edit&pid=${gaPlan.id}$`))
  await expect(lines.nth(1).getByRole('link', { name: '시트 추가' })).toHaveAttribute('href', new RegExp(`/ko/software/${na.id}\\?do=plan-edit&pid=${naPlan.id}$`))
  await expect(grant.getByRole('button', { name: '3개 부여' })).toBeDisabled()

  // 넘는 것을 빼면 줄이 사라지고 부여된다
  await grant.getByRole('checkbox', { name: names[0]! }).uncheck()
  await grant.getByRole('checkbox', { name: names[1]! }).uncheck()
  await expect(cap).toHaveCount(0)
  await grant.getByRole('button', { name: '1개 부여' }).click()
  const owned = page.getByRole('region', { name: /보유 계정/ })
  await expect(owned.getByRole('row', { name: new RegExp(names[2]!) })).toHaveCount(1)
})

test('요청 상자의 "할당" — 받아들여 시트를 넘기게 되면 "처리" 가 꺼진다(13-223)', async ({ page }) => {
  const tag = tagOf()
  // 요청은 자기 것만 만든다 — 시험 계정을 임직원과 이어 자기 요청을 만든다(다른 계정 없이)
  await ensureAdminPerson(page)
  const sw = await software(page, `E2E 초과 요청 ${tag}`)
  const one = await plan(page, sw.id, '한 석', 1)
  const other = await person(page, tag, 1)
  await account(page, sw.id, one.id, other.id, `over-r-${tag}-1`)
  await post(page, '/api/account/requests', { softwareId: sw.id, kind: 'ASSIGN', planId: one.id, reason: null })

  await page.goto(`/ko/software/${sw.id}`)
  const row = page.locator('.req-box .req-row').first()
  await row.getByRole('button', { name: '할당' }).click()
  const formRow = row.locator('.req-row__form')
  await formRow.getByLabel('처리 사유 (자기 요청 — 필수)').fill('시험')

  const cap = row.getByRole('alert')
  await expect(cap.locator('.seat-cap__num')).toHaveText('1/1')
  await expect(cap.getByRole('link', { name: '시트 추가' })).toHaveAttribute('href', new RegExp(`do=plan-edit&pid=${one.id}$`))
  await expect(formRow.getByRole('button', { name: '처리' })).toBeDisabled()

  // 시트를 쓰지 않게 바꾸면 줄이 사라지고 처리된다
  await formRow.getByRole('checkbox', { name: '시트 소비' }).uncheck()
  await expect(cap).toHaveCount(0)
  await formRow.getByRole('button', { name: '처리' }).click()
  await expect(page.getByRole('navigation', { name: '소프트웨어 상세' }).getByRole('link', { name: /^계정\s*2$/ })).toBeVisible()
  await expect(page.locator('.plan-summary tbody tr').filter({ hasText: '한 석' }).locator('.tag--warn')).toHaveCount(0)
})
