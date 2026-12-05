import { expect, test, type Page } from '@playwright/test'
import { ensureAdminPerson, planNamed, releaseAccountsOf, softwareNamed } from './helpers'

/**
 * 좌석 초과 경고 상자(03-decisions 13-65 · 13-87 ~ 13-91, 리뷰 R-48, 기준 그림 U1). "좌석 한도 도달" 꼬리표는 없고,
 * 할당하면 상한을 **넘게 될 때만** 보내기 전에 묻는다 — 취소 · 좌석 상한 고치기 · 그래도 할당. 막지 않는다.
 * 뜨는 곳: 할당 묶음(소프트웨어 상세 · 소프트웨어 목록의 우측 영역 · 계정 관리) · 임직원 상세의 라이선스 부여 · 요청 상자.
 * 관리 책임자(플랜을 고칠 수 없는 사람)에게 "좌석 상한 고치기" 가 없는 것은 다른 계정이 있어야 해서 DB 시험이 본다.
 * 빈 DB 를 전제하지 않는다 — 자기가 만든 것만 본다. 실제 개인정보를 쓰지 않는다.
 */

async function post<T>(page: Page, url: string, data: unknown): Promise<T | null> {
  const res = await page.request.post(url, { data })
  expect([200, 201, 204], `${url} ${res.status()}`).toContain(res.status())
  const text = await res.text()
  return text ? (JSON.parse(text) as T) : null
}

const tagOf = () => `${Date.now()}`.slice(-7)

async function software(page: Page, name: string) {
  return (await post<{ id: string }>(page, '/api/account/software', { name, vendor: null, type: 'SAAS', note: null }))!
}
async function plan(page: Page, softwareId: string, name: string, seatTotal: number | null, order = 1) {
  return (await post<{ id: string }>(page, '/api/account/plans', { softwareId, name, seatTotal, unitPrice: null, currency: null, order }))!
}
async function person(page: Page, tag: string, n: number, jobRoleId: string | null = null) {
  const name = `초과 ${tag}-${n}`
  const p = (await post<{ id: string }>(page, '/api/directory/people', {
    email: `e2e-over-${tag}-${n}@k-itam.local`, name, orgId: null, jobRoleId,
  }))!
  return { id: p.id, name }
}
async function account(page: Page, softwareId: string, planId: string, personId: string, loginId: string) {
  await post(page, '/api/account/accounts', {
    softwareId, planId, personId, isAdmin: false, consumesSeat: true, isShared: false, sharedAccountResponsibleId: null, loginId,
  })
}

test('소프트웨어 상세 — 딱 채우는 할당은 묻지 않고, 넘게 되면 상자가 뜬다. 취소 · 좌석 상한 고치기 · 그래도 할당', async ({ page }) => {
  const tag = tagOf()
  const role = `E2E 초과 직무 ${tag}`
  await post(page, '/api/directory/job-roles', { name: role, cia: { c: 1, i: 1, a: 1 } })
  const roles = (await (await page.request.get('/api/directory/job-roles')).json()) as { id: string; name: string }[]
  const jobRoleId = roles.find((r) => r.name === role)!.id

  const sw = await software(page, `E2E 초과 ${tag}`)
  const two = await plan(page, sw.id, '상한 둘', 2, 1)
  await plan(page, sw.id, '상한 하나', 1, 2)
  const [p1, p2, p3, p4, p5] = await Promise.all([1, 2, 3, 4, 5].map((n) => person(page, tag, n)))
  const r1 = await person(page, tag, 6, jobRoleId)
  const r2 = await person(page, tag, 7, jobRoleId)
  await account(page, sw.id, two.id, p1!.id, `over-${tag}-1`)

  await page.goto(`/ko/software/${sw.id}?do=assign`)
  const form = page.locator('#sw-side form.assign')
  const summary = page.locator('.plan-summary tbody tr')
  const box = form.getByRole('alert')
  const submit = form.getByRole('button', { name: '계정 할당' })
  const tab = (n: number) => page.getByRole('navigation', { name: '소프트웨어 상세' }).getByRole('link', { name: new RegExp(`^계정\\s*${n}$`) })
  const pick = async (name: string) => {
    await form.getByRole('searchbox').fill(name)
    await form.getByLabel(name, { exact: true }).check()
  }

  // ── 딱 채우는 것(1 / 2 에 한 명)은 넘는 것이 아니다 — 묻지 않고 붙는다. 꽉 차도 "좌석 한도 도달" 꼬리표는 없다 ──
  await pick(p2!.name)
  await form.getByLabel('플랜', { exact: true }).selectOption({ label: '상한 둘' })
  await submit.click()
  await expect(form.locator('.field-done')).toHaveText('1명에게 붙였습니다.')
  await expect(box).toHaveCount(0)
  await expect(summary.filter({ hasText: '상한 둘' }).locator('.plan-summary__seat .num')).toHaveText('2 / 2')
  await expect(page.getByText('좌석 한도 도달')).toHaveCount(0)
  await expect(summary.filter({ hasText: '상한 둘' }).locator('.tag--warn, .tag--quiet:has-text("한도")')).toHaveCount(0)

  // ── 꽉 찬 플랜에 한 명 — 보내지 않고 묻는다. 문장은 기준 그림 U1 그대로, 비용 문장은 없다(13-88) ──
  await pick(p3!.name)
  await form.getByLabel('플랜', { exact: true }).selectOption({ label: '상한 둘' })
  await submit.click()
  await expect(box).toBeVisible()
  await expect(box).toContainText('좌석 초과')
  await expect(box).toContainText('상한 둘 좌석 2석을 모두 쓰고 있습니다. 할당하면 쓰는 좌석이 3석이 되어 1석 초과됩니다.')
  await expect(box).toContainText('공급사에서 좌석을 늘렸다면 좌석 상한을 먼저 고치십시오.')
  await expect(box).not.toContainText('비용')
  // 단추 셋 — 취소 · 좌석 상한 고치기(플랜 수정 칸으로 가는 링크) · 그래도 할당. 초점은 덜 위험한 취소에 있다
  await expect(box.getByRole('button', { name: '취소' })).toBeFocused()
  await expect(box.getByRole('link', { name: '좌석 상한 고치기' })).toHaveAttribute('href', new RegExp(`/ko/software/${sw.id}\\?do=plan-edit&pid=${two.id}$`))
  await expect(box.getByRole('button', { name: '그래도 할당' })).toBeVisible()
  // 묻는 동안 "계정 할당" 단추는 없다 — 아직 붙지 않았다
  await expect(submit).toHaveCount(0)
  await expect(tab(2)).toBeVisible()

  // ── 취소 — 상자가 닫히고 초점이 "계정 할당" 으로 돌아온다. 고른 것은 그대로다 ──
  await box.getByRole('button', { name: '취소' }).click()
  await expect(box).toHaveCount(0)
  await expect(submit).toBeFocused()
  await expect(form.getByLabel(p3!.name, { exact: true })).toBeChecked()

  // ── 칸을 바꾸면 상자가 닫힌다 — 좌석을 쓰지 않는 할당은 넘지 않으므로 묻지 않고 붙는다 ──
  await submit.click()
  await expect(box).toBeVisible()
  await form.getByRole('checkbox', { name: '좌석' }).uncheck()
  await expect(box).toHaveCount(0)
  // 같은 고름으로 되돌려도 저절로 다시 뜨지 않는다 — "계정 할당" 을 다시 눌러야 묻는다
  await form.getByRole('checkbox', { name: '좌석' }).check()
  await expect(box).toHaveCount(0)
  await expect(submit).toBeVisible()
  await form.getByRole('checkbox', { name: '좌석' }).uncheck()
  await submit.click()
  await expect(form.locator('.field-done')).toHaveText('1명에게 붙였습니다.')
  await expect(summary.filter({ hasText: '상한 둘' }).locator('.plan-summary__seat .num')).toHaveText('2 / 2')
  await form.getByRole('checkbox', { name: '좌석' }).check()

  // ── 그래도 할당 — 막지 않는다. 넘긴 수를 알리고 요약 표에 "1석 초과" 가 붙는다 ──
  await pick(p4!.name)
  await form.getByLabel('플랜', { exact: true }).selectOption({ label: '상한 둘' })
  await submit.click()
  await box.getByRole('button', { name: '그래도 할당' }).click()
  await expect(form.locator('.field-done')).toHaveText('1명에게 붙였습니다. 좌석을 1 넘겼습니다.')
  await expect(box).toHaveCount(0)
  await expect(summary.filter({ hasText: '상한 둘' }).locator('.plan-summary__seat .num')).toHaveText('3 / 2')
  await expect(summary.filter({ hasText: '상한 둘' }).locator('.tag--warn')).toHaveText('1석 초과')

  // ── 이미 넘긴 플랜에 한 명 더 — 넘는 수가 는다 ──
  await pick(p5!.name)
  await form.getByLabel('플랜', { exact: true }).selectOption({ label: '상한 둘' })
  await submit.click()
  await expect(box).toContainText('상한 둘 좌석 2석을 모두 쓰고 있습니다. 할당하면 쓰는 좌석이 4석이 되어 2석 초과됩니다.')
  await box.getByRole('button', { name: '취소' }).click()
  await form.getByRole('button', { name: '전체 해제' }).click()

  // ── 직무로 여럿 — 빈 좌석이 남았어도 고른 수가 넘으면 묻는다. 쓰는 수를 사실대로 적는다 ──
  await form.getByRole('searchbox').fill('')
  await form.getByLabel('직무로 고르기').selectOption({ label: `${role} (재직 2명)` })
  await form.getByRole('button', { name: '고르기' }).click()
  await expect(form.getByLabel(r1.name, { exact: true })).toBeChecked()
  await expect(form.getByLabel(r2.name, { exact: true })).toBeChecked()
  await form.getByLabel('플랜', { exact: true }).selectOption({ label: '상한 하나' })
  await submit.click()
  await expect(box).toContainText('상한 하나 좌석 1석 가운데 0석을 쓰고 있습니다. 할당하면 쓰는 좌석이 2석이 되어 1석 초과됩니다.')
  await box.getByRole('button', { name: '그래도 할당' }).click()
  await expect(form.locator('.field-done')).toHaveText('2명에게 붙였습니다. 좌석을 1 넘겼습니다.')
  await expect(summary.filter({ hasText: '상한 하나' }).locator('.tag--warn')).toHaveText('1석 초과')

  // ── "좌석 상한 고치기" 는 같은 화면의 플랜 수정 칸을 연다 ──
  await pick(p5!.name)
  await form.getByLabel('플랜', { exact: true }).selectOption({ label: '상한 둘' })
  await submit.click()
  await box.getByRole('link', { name: '좌석 상한 고치기' }).click()
  await expect(page).toHaveURL(new RegExp(`do=plan-edit&pid=${two.id}`))
  await expect(page.locator('#sw-side').getByRole('heading', { name: '플랜 수정' })).toBeVisible()
  await expect(page.locator('#plan-seats')).toHaveValue('2')
})

test('소프트웨어 목록의 우측 할당 영역 · 계정 관리의 "계정 할당" — 같은 할당 묶음이라 같은 상자가 뜬다', async ({ page }) => {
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
  const line = '한 석 좌석 1석을 모두 쓰고 있습니다. 할당하면 쓰는 좌석이 2석이 되어 1석 초과됩니다.'

  // ── 소프트웨어 목록 — 행의 "할당" 으로 여는 우측 영역(S-7). 꽉 찬 소프트웨어 줄에 "좌석 한도 도달" 꼬리표가 없다 ──
  await page.goto(`/ko/software?q=${encodeURIComponent(swName)}`)
  const row = page.locator('.software__table tbody tr').filter({ hasText: swName })
  await expect(row.locator('.seat .tag')).toHaveCount(0)
  await row.getByRole('link', { name: '할당' }).click()
  await page.waitForURL(/assign=/)
  const panel = page.locator('#assign-panel form.assign')
  await panel.getByRole('searchbox').fill(b.name)
  await panel.getByLabel(b.name, { exact: true }).check()
  await panel.getByLabel('플랜', { exact: true }).selectOption({ label: '한 석' })
  await panel.getByRole('button', { name: '계정 할당' }).click()
  await expect(panel.getByRole('alert')).toContainText(line)
  await expect(panel.getByRole('alert').getByRole('link', { name: '좌석 상한 고치기' })).toHaveAttribute('href', new RegExp(`do=plan-edit&pid=${one.id}$`))
  await panel.getByRole('alert').getByRole('button', { name: '취소' }).click()
  await expect(panel.getByRole('alert')).toHaveCount(0)

  // ── 계정 관리 — 머리 "계정 할당" 칸(소프트웨어 → 플랜 → 사용자) ──
  await page.goto('/ko/accounts?view=all&new=1')
  const area = page.getByRole('region', { name: '계정 할당' })
  await area.getByLabel('소프트웨어').selectOption({ label: swName })
  await area.getByLabel('플랜', { exact: true }).selectOption({ label: '한 석' })
  await area.getByRole('searchbox').fill(b.name)
  await area.getByLabel(b.name, { exact: true }).check()
  await area.getByRole('button', { name: '계정 할당' }).click()
  await expect(area.getByRole('alert')).toContainText(line)
  await area.getByRole('alert').getByRole('button', { name: '그래도 할당' }).click()
  await expect(area.locator('.field-done')).toHaveText('1명에게 붙였습니다. 좌석을 1 넘겼습니다.')
})

test('임직원 상세의 라이선스 부여 — 넘는 소프트웨어마다 한 줄이고 줄마다 "좌석 상한 고치기"', async ({ page }) => {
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
  await grant.getByRole('button', { name: '3개 부여' }).click()

  // 넘는 둘만 줄이 된다 — 넉넉한 "다" 는 없다. 상한 0 에 한 명도 초과다
  const box = grant.getByRole('alert')
  const lines = box.getByRole('listitem')
  await expect(lines).toHaveCount(2)
  await expect(lines.nth(0)).toContainText(`${names[0]} · 꽉 참 좌석 1석을 모두 쓰고 있습니다. 할당하면 쓰는 좌석이 2석이 되어 1석 초과됩니다.`)
  await expect(lines.nth(1)).toContainText(`${names[1]} · 없음 좌석 0석을 모두 쓰고 있습니다. 할당하면 쓰는 좌석이 1석이 되어 1석 초과됩니다.`)
  await expect(lines.nth(0).getByRole('link', { name: '좌석 상한 고치기' })).toHaveAttribute('href', new RegExp(`/ko/software/${ga.id}\\?do=plan-edit&pid=${gaPlan.id}$`))
  await expect(lines.nth(1).getByRole('link', { name: '좌석 상한 고치기' })).toHaveAttribute('href', new RegExp(`/ko/software/${na.id}\\?do=plan-edit&pid=${naPlan.id}$`))
  await expect(box.getByRole('button', { name: '취소' })).toBeFocused()
  // 아직 붙지 않았다
  const owned = page.getByRole('region', { name: /보유 계정/ })
  await expect(owned.getByRole('row', { name: /0E2E 초과 부여/ })).toHaveCount(0)

  // 취소하면 초점이 부여 단추로 돌아온다. 넘는 것을 빼면 묻지 않는다
  await box.getByRole('button', { name: '취소' }).click()
  await expect(grant.getByRole('button', { name: '3개 부여' })).toBeFocused()
  await grant.getByRole('checkbox', { name: names[0]! }).uncheck()
  await grant.getByRole('checkbox', { name: names[1]! }).uncheck()
  await grant.getByRole('button', { name: '1개 부여' }).click()
  await expect(box).toHaveCount(0)
  await expect(owned.getByRole('row', { name: new RegExp(names[2]!) })).toHaveCount(1)

  // 그래도 할당 — 둘 다 붙고 넘긴 곳을 알린다
  await grant.getByRole('checkbox', { name: names[0]! }).check()
  await grant.getByRole('checkbox', { name: names[1]! }).check()
  await grant.getByRole('button', { name: '2개 부여' }).click()
  await box.getByRole('button', { name: '그래도 할당' }).click()
  await expect(grant.locator('.field-done')).toContainText('좌석을 넘긴 곳')
  await expect(owned.getByRole('row', { name: /0E2E 초과 부여/ })).toHaveCount(3)
})

test('요청 상자의 "할당" — 받아들여 좌석을 넘기게 되면 먼저 묻는다(13-90)', async ({ page }) => {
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
  await formRow.getByRole('button', { name: '처리' }).click()

  // 보내지 않고 묻는다 — 요청은 그대로 대기 중이다
  const box = row.getByRole('alert')
  await expect(box).toContainText('한 석 좌석 1석을 모두 쓰고 있습니다. 할당하면 쓰는 좌석이 2석이 되어 1석 초과됩니다.')
  await expect(box.getByRole('link', { name: '좌석 상한 고치기' })).toHaveAttribute('href', new RegExp(`do=plan-edit&pid=${one.id}$`))
  await expect(box.getByRole('button', { name: '취소' })).toBeFocused()
  await expect(formRow.getByRole('button', { name: '처리' })).toHaveCount(0)
  await expect(page.getByRole('navigation', { name: '소프트웨어 상세' }).getByRole('link', { name: /^계정\s*1$/ })).toBeVisible()

  // 취소 → "처리" 로 초점. 좌석을 쓰지 않게 바꾸면 상자가 닫힌다
  await box.getByRole('button', { name: '취소' }).click()
  await expect(formRow.getByRole('button', { name: '처리' })).toBeFocused()
  await formRow.getByRole('button', { name: '처리' }).click()
  await expect(box).toBeVisible()
  await formRow.getByRole('checkbox', { name: '좌석 소비' }).uncheck()
  await expect(box).toHaveCount(0)
  // 같은 고름으로 되돌려도 저절로 다시 뜨지 않는다 — "처리" 를 다시 눌러야 묻는다
  await formRow.getByRole('checkbox', { name: '좌석 소비' }).check()
  await expect(box).toHaveCount(0)
  await expect(formRow.getByRole('button', { name: '처리' })).toBeVisible()

  // 그래도 할당 — 요청이 처리되고 계정이 생긴다. 요약 표에 "1석 초과"
  await formRow.getByRole('button', { name: '처리' }).click()
  await box.getByRole('button', { name: '그래도 할당' }).click()
  await expect(page.getByRole('navigation', { name: '소프트웨어 상세' }).getByRole('link', { name: /^계정\s*2$/ })).toBeVisible()
  await expect(page.locator('.plan-summary tbody tr').filter({ hasText: '한 석' }).locator('.tag--warn')).toHaveText('1석 초과')
})
