import { expect, test, type Page } from '@playwright/test'
import { overflowsX, softwareNamed } from './helpers'

/**
 * 직무 기본 라이선스 · CIA 기준 편집 · 임직원 상세 · 관리자 설정 › 라이선스(단계 U-8, screens.md "직무 및 보안 등급" · "임직원 상세" ·
 * "관리자 설정"). 시험 계정은 최고 관리자라 조각이 다 보인다 — 공개 범위로 조각이 빠지는 것 · 자동 요청 작업의 규칙은 DB 시험
 * (modules/account/tests/job-defaults.db.test.ts · modules/directory/tests/detail.db.test.ts · modules/lifecycle/tests/person-assets.db.test.ts)이 본다.
 */

const tag = () => String(Date.now()).slice(-6)

async function post(page: Page, url: string, data: unknown): Promise<{ id: string }> {
  const res = await page.request.post(url, { data })
  expect(res.status(), url).toBe(201)
  return res.json()
}

/** 직무 만들기는 본문 없이 201 이다 — 목록에서 이름으로 찾는다 */
async function newRole(page: Page, name: string): Promise<{ id: string }> {
  expect((await page.request.post('/api/directory/job-roles', { data: { name, cia: { c: 2, i: 2, a: 2 } } })).status()).toBe(201)
  const list = (await (await page.request.get('/api/directory/job-roles')).json()) as { id: string; name: string }[]
  return { id: list.find((r) => r.name === name)!.id }
}

/**
 * 직무 · 소프트웨어는 **이름으로 찾아 다시 쓴다**(리뷰 R-104). 돌릴 때마다 새로 만들면 앞선 실행이 남긴 소프트웨어에 밀려
 * 500개 목록(직무 기본 고르기 `JOB_DEFAULT_MAX_ITEMS` · 라이선스 부여 `listSoftware`)에서 제 줄이 빠진다. 소프트웨어 이름은
 * 숫자로 시작해 이름 차례 맨 앞에 든다(R-103 의 `0E2E…` 와 같은 길). 시험마다 따로 둔다 — 한 시험이 바꾼 상태가 다른 시험에 새지 않게.
 * 임직원은 그대로 돌릴 때마다 새로 만든다 — 임직원 목록에는 상한이 없다.
 */
async function world(page: Page, key: '직무 화면' | '부여') {
  const t = tag()
  const roleName = `E2E 디자이너 ${key}`
  const swName = `0E2E 피그마 ${key}`
  const roles = (await (await page.request.get('/api/directory/job-roles')).json()) as { id: string; name: string }[]
  const role = roles.find((r) => r.name === roleName) ?? await newRole(page, roleName)
  const sw = await softwareNamed(page, swName)
  const detail = (await (await page.request.get(`/api/account/software/${sw.id}`)).json()) as { plans: { name: string }[] }
  if (!detail.plans.some((p) => p.name === '프로')) {
    await post(page, '/api/account/plans', { softwareId: sw.id, name: '프로', seatTotal: 5, unitPrice: null, currency: null })
  }
  // 앞선 실행이 남긴 것을 되돌린다 — 직무 화면 시험은 빈 기본 라이선스에서 시작한다. 부여 시험의 직무는 늘 같은 기본이라
  // 비우지 않는다(다시 넣을 때 자동 요청이 켜져 있으면 앞선 실행의 임직원에게 요청이 생긴다). 계정은 해제한다(5석이 차지 않게)
  if (key === '직무 화면') {
    expect((await page.request.put(`/api/account/job-defaults/${role.id}`, { data: { items: [] } })).status()).toBe(200)
  }
  const left = (await (await page.request.get(`/api/account/accounts?softwareId=${sw.id}`)).json()) as { id: string; version: number }[]
  for (const a of left) {
    expect((await page.request.delete(`/api/account/accounts/${a.id}`, { data: { version: a.version } })).status()).toBe(204)
  }
  return { t, role, sw, roleName, swName }
}

test('직무 화면 — 기본 라이선스가 없으면 "기본 라이선스 만들기", 골라 저장하면 목록이 된다', async ({ page }) => {
  const w = await world(page, '직무 화면')
  await page.goto('/ko/settings/job-roles')
  // 표에서 직무를 고르면 오른쪽에 수정 칸과 기본 라이선스 조각이 온다(U-12e, S-4)
  await page.getByRole('row', { name: new RegExp(w.roleName) }).getByRole('link', { name: w.roleName }).click()
  await expect(page.getByRole('form', { name: `${w.roleName} 직무 수정` })).toBeVisible()
  const card = page.getByRole('region', { name: `${w.roleName} 기본 라이선스` })
  await expect(card).toContainText('기본 라이선스가 없습니다.')
  await card.getByRole('button', { name: '기본 라이선스 만들기' }).click()
  // 500개 목록에 정말 들어 있는지부터(R-104)
  await expect(card.getByRole('checkbox', { name: w.swName })).toBeVisible()
  await card.getByRole('checkbox', { name: w.swName }).check()
  await card.getByRole('button', { name: '저장' }).click()
  await expect(card.getByRole('status')).toHaveText('기본 라이선스를 저장했습니다.')
  await expect(card.getByRole('listitem').filter({ hasText: w.swName })).toBeVisible()
  await expect(card.getByRole('button', { name: '기본 구성 수정' })).toBeVisible()
})

test('직무 화면 — 기준 편집으로 칸을 고치면 저장 뒤 점수를 다시 확인하라고 알리고, 기본 문구로 되돌릴 수 있다', async ({ page }) => {
  await page.goto('/ko/settings/job-roles')
  const about = page.getByRole('region', { name: '보안 등급이란' })
  await about.getByRole('button', { name: '기준 편집' }).click()
  const cell = about.getByLabel('A 가용성 3점 (높음)')
  await cell.fill('결제 · 정산이 멈춤 (E2E)')
  await about.getByRole('button', { name: '저장' }).click()
  await expect(about.getByRole('status')).toContainText('직무마다 점수를 다시 확인하십시오')
  await expect(about).toContainText('결제 · 정산이 멈춤 (E2E)')
  // 다른 시험이 기본 문구를 보도록 되돌린다
  await about.getByRole('button', { name: '기준 편집' }).click()
  await about.getByRole('button', { name: '기본 문구로 되돌리기' }).click()
  await about.getByRole('button', { name: '저장' }).click()
  await expect(about).toContainText('고객이 쓰는 서비스가 멈추거나 결제 · 정산이 안 됨 (서비스 불가)')
})

test('임직원 상세 — 머리 · 보유 자산 · 보유 계정, 직무 기본이 미리 골라진 부여 묶음으로 주면 부여 근거가 직무 이름이다', async ({ page }) => {
  const w = await world(page, '부여')
  expect((await page.request.put(`/api/account/job-defaults/${w.role.id}`, {
    data: { items: [{ softwareId: w.sw.id, planId: null }] },
  })).status()).toBe(200)
  const person = await post(page, '/api/directory/people', {
    email: `e2e-u8-${w.t}@k-itam.local`, name: `E2E 지원 ${w.t}`, orgId: null, jobRoleId: w.role.id,
  })

  // 임직원 목록에서 이름을 누르면 상세로 간다
  await page.goto('/ko/people')
  await page.getByRole('link', { name: `E2E 지원 ${w.t}` }).click()
  await expect(page).toHaveURL(new RegExp(`/ko/people/${person.id}$`))
  await expect(page.getByRole('heading', { level: 1 })).toContainText(`E2E 지원 ${w.t}`)
  await expect(page.locator('.person__meta')).toContainText(w.roleName)
  await expect(page.getByRole('region', { name: /보유 자산/ })).toContainText('쓰고 있는 자산이 없습니다.')
  // 두 조각은 건수 붙은 탭이다(03-decisions 13-22) — 계정 · 라이선스 탭으로 간다
  await page.getByRole('navigation', { name: '임직원 상세 내용' }).getByRole('link', { name: /계정 · 라이선스/ }).click()
  await expect(page).toHaveURL(/tab=licenses/)
  const owned = page.getByRole('region', { name: /보유 계정/ })
  await expect(owned).toContainText('가진 계정이 없습니다.')

  // 라이선스 부여는 평소 접혀 있다 — "라이선스 부여" 단추를 눌러 펼친다(13-119, 리뷰 R-47)
  await page.locator('.person-grant > summary').click()
  const grant = page.getByRole('region', { name: /라이선스 부여/ })
  await expect(grant).toContainText(`직무 ${w.roleName}의 기본 라이선스를 미리 골라 두었습니다.`)
  await expect(grant.getByRole('checkbox', { name: w.swName })).toBeChecked()
  await grant.getByRole('button', { name: '1개 부여' }).click()
  await expect(owned.getByRole('row', { name: new RegExp(w.swName) })).toContainText(w.roleName)

  await page.setViewportSize({ width: 390, height: 844 })
  await page.reload()
  await expect(page.getByRole('region', { name: /보유 계정/ })).toBeVisible()
  expect(await overflowsX(page)).toBe(false)
})

test('관리자 설정 › 라이선스 — 직무 기본 라이선스 자동 요청을 켜면 켠 시각이 보이고, 끄면 꺼짐', async ({ page }) => {
  await page.goto('/ko/settings/admin/license')
  await expect(page.getByRole('heading', { name: '직무 기본 라이선스 자동 요청' })).toBeVisible()
  const state = page.getByRole('status')
  if ((await state.textContent())?.startsWith('켜짐')) await page.getByRole('button', { name: '끄기' }).click()
  await expect(state).toHaveText('꺼짐')
  await page.getByRole('button', { name: '켜기' }).click()
  await expect(state).toContainText(/^켜짐 — \d{4}\/\d\d\/\d\d \d\d:\d\d 부터$/)
  await page.getByRole('button', { name: '끄기' }).click()
  await expect(state).toHaveText('꺼짐')
})
