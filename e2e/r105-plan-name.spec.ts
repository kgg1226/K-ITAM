import { expect, test, type Page } from '@playwright/test'
import { ensurePeople, overflowsX, planNamed, releaseAccountsOf, softwareNamed } from './helpers'

/**
 * 끊을 곳 없는 60자 플랜 이름(리뷰 R-105) — 띄어쓰기 없는 60자(플랜 이름 상한) 이름이 화면을 옆으로 밀지 않는다.
 * - 가 — 소프트웨어 상세 계정 탭의 플랜 칩은 한 줄 높이를 지키고 이름을 말줄임한다. 건수는 잘리지 않는다.
 * - 나 — 소프트웨어 상세 계약 탭의 플랜 꼬리표는 줄 안에서 줄을 바꾼다. 이름은 다 보인다.
 * - 다 — 플랜 이름을 보이는 다른 곳(할당 칸 · 임직원 상세 라이선스 · 직무 기본 라이선스 · 계정 관리 표)도 문서 폭 = 화면 폭.
 * 소프트웨어 · 플랜 · 계약 · 직무는 이름으로 찾아 다시 쓴다(R-104 — 돌릴 때마다 쌓이지 않게). 소프트웨어 이름은 숫자로 시작해
 * 이름 차례 500개 목록(할당 칸의 소프트웨어 고르기 등) 앞에 든다. 계정은 시작할 때 해제해 같은 출발점에서 센다.
 */

const SW = '0E2E R-105 긴 플랜'
const PLAN = `0E2ER105${'P'.repeat(52)}`
const CONTRACT = 'E2E R-105 긴 플랜 계약'
const ROLE = 'E2E R-105 긴 플랜 직무'
const PERSON_EMAIL = 'e2e-person-1@k-itam.local'
const WIDTHS = [390, 1280] as const

async function ok<T>(page: Page, method: 'get' | 'post' | 'put', url: string, data?: unknown): Promise<T> {
  const res = method === 'get' ? await page.request.get(url) : await page.request[method](url, { data })
  const text = await res.text()
  expect(res.status(), `${url} ${text}`).toBeLessThan(300)
  return (text ? JSON.parse(text) : {}) as T
}

type Fixture = { softwareId: string; planId: string; personId: string; roleId: string }

/** 긴 이름 플랜 하나 · 그 플랜을 덮는 계약 하나 · 그 플랜의 개인 계정 하나 · 그 플랜을 기본 라이선스로 둔 직무 하나 */
async function r105(page: Page): Promise<Fixture> {
  expect(PLAN).toHaveLength(60)
  const { id: softwareId } = await softwareNamed(page, SW)
  const { id: planId } = await planNamed(page, softwareId, PLAN, 10)
  await releaseAccountsOf(page, softwareId)

  const contracts = await ok<{ id: string; name: string }[]>(page, 'get', `/api/cost/contracts?q=${encodeURIComponent(CONTRACT)}`)
  if (!contracts.some((c) => c.name === CONTRACT)) {
    await ok(page, 'post', '/api/cost/contracts', {
      name: CONTRACT, vendor: '예시 벤더', cycle: 'ANNUAL', amount: '1200000', currency: 'KRW',
      startDate: '2026-01-01', endDate: '2026-12-31', renewDate: null, autoRenew: false,
      softwareIds: [softwareId], planBySoftware: { [softwareId]: planId },
    })
  }

  await ensurePeople(page, 1)
  const people = await ok<{ id: string; email?: string }[]>(page, 'get', '/api/directory/people')
  const personId = people.find((p) => p.email === PERSON_EMAIL)!.id
  await ok(page, 'post', '/api/account/accounts', {
    softwareId, planId, personId, isAdmin: false, consumesSeat: true, isShared: false, sharedAccountResponsibleId: null,
    loginId: `r105-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
  })

  // 직무 추가는 본문 없이 201 이라 만든 뒤 다시 읽는다. 사람이 없는 직무라 기본 라이선스를 바꿔도 요청이 생기지 않는다
  const roleOf = async () => (await ok<{ id: string; name: string }[]>(page, 'get', '/api/directory/job-roles')).find((r) => r.name === ROLE)?.id
  let roleId = await roleOf()
  if (!roleId) {
    await ok(page, 'post', '/api/directory/job-roles', { name: ROLE, cia: { c: 1, i: 1, a: 1 } })
    roleId = await roleOf()
  }
  expect(roleId).toBeTruthy()
  await ok(page, 'put', `/api/account/job-defaults/${roleId}`, { items: [{ softwareId, planId }] })
  return { softwareId, planId, personId, roleId: roleId! }
}

/** 요소의 오른쪽 끝이 화면 폭 안에 드는지 */
async function inside(page: Page, sel: ReturnType<Page['locator']>, width: number, what: string) {
  const box = (await sel.boundingBox())!
  expect(box.x + box.width, `${width}px ${what} 오른쪽 끝`).toBeLessThanOrEqual(width)
}

test('가 — 계정 탭 플랜 칩이 한 줄 높이로 말줄임하고 건수는 보인다 — 390 · 1280px 문서 폭 = 화면 폭 (R-105 가)', async ({ page }) => {
  const { softwareId } = await r105(page)
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto(`/ko/software/${softwareId}`)
    const chip = page.locator('ul.status-filter a.status-btn').filter({ hasText: PLAN.slice(0, 20) })
    // 칩의 이름(접근 이름)은 전체 이름 그대로 — 말줄임은 그리기만 바꾼다
    await expect(chip).toContainText(PLAN)
    await expect(chip.locator('.status-btn__count')).toHaveText('1')
    expect(await overflowsX(page), `${width}px`).toBe(false)
    await inside(page, chip, width, '칩')
    const count = (await chip.locator('.status-btn__count').boundingBox())!
    const box = (await chip.boundingBox())!
    expect(count.x + count.width, `${width}px 건수가 칩 안`).toBeLessThanOrEqual(box.x + box.width)
    // 한 줄 높이(30px) 그대로 — 다른 칩과 같다
    expect(box.height, `${width}px 칩 높이`).toBeLessThanOrEqual(31)
    // 전체 이름은 바로 위 플랜 요약 표에 있다 — 칩이 잘려도 이름을 읽을 길이 있다(휴대폰 포함)
    const row = page.locator('.plan-summary tbody tr').filter({ hasText: PLAN })
    await expect(row).toBeVisible()
    await inside(page, row.locator('th, td').first(), width, '플랜 요약 이름 칸')
  }
})

test('나 — 계약 탭 플랜 꼬리표가 줄 안에서 줄을 바꾸고 이름은 다 보인다 — 390 · 1280px (R-105 나)', async ({ page }) => {
  const { softwareId } = await r105(page)
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto(`/ko/software/${softwareId}?tab=contracts`)
    const line = page.locator('.costs__rank li').filter({ hasText: CONTRACT })
    const tag = line.locator('.tag').filter({ hasText: PLAN.slice(0, 20) })
    await expect(tag).toHaveText(PLAN)
    expect(await overflowsX(page), `${width}px`).toBe(false)
    await inside(page, tag, width, '플랜 꼬리표')
  }
})

test('다 — 할당 칸 · 임직원 상세 · 직무 기본 라이선스(수정 · 추가) · 계정 관리 표도 60자 플랜에 390 · 1280px 문서 폭 = 화면 폭 (R-105 다)', async ({ page }) => {
  const { softwareId, personId, roleId } = await r105(page)
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 900 })

    // 할당 칸(소프트웨어 상세 오른쪽 영역) — 플랜 고르기
    await page.goto(`/ko/software/${softwareId}?do=assign`)
    await expect(page.locator('#sw-side').getByRole('option', { name: new RegExp(PLAN.slice(0, 20)) }).first()).toBeAttached()
    expect(await overflowsX(page), `${width}px 할당 칸`).toBe(false)

    // 임직원 상세 라이선스 줄
    await page.goto(`/ko/people/${personId}?tab=licenses`)
    await expect(page.getByText(PLAN).first()).toBeVisible()
    expect(await overflowsX(page), `${width}px 임직원 상세`).toBe(false)

    // 직무 기본 라이선스 — 읽기 · 고치기(플랜 고르기)
    await page.goto(`/ko/settings/job-roles?role=${roleId}`)
    const panel = page.getByRole('region', { name: `${ROLE} 기본 라이선스` })
    await expect(panel.locator('.job-defaults__list li').filter({ hasText: PLAN })).toBeVisible()
    expect(await overflowsX(page), `${width}px 직무 읽기`).toBe(false)
    await panel.getByRole('button', { name: '기본 구성 수정' }).click()
    await expect(panel.getByRole('option', { name: PLAN })).toBeAttached()
    expect(await overflowsX(page), `${width}px 직무 고치기`).toBe(false)

    // 직무 추가 칸 — 기본 라이선스의 플랜 고르기(오른쪽 카드). 고르기 칸은 가장 긴 플랜 이름 폭으로 자란다
    await page.goto('/ko/settings/job-roles?new=1')
    const pick = page.getByRole('group', { name: /기본 라이선스/ })
    await expect(pick.getByRole('checkbox', { name: SW })).toBeVisible()
    await expect(pick.getByRole('option', { name: PLAN })).toBeAttached()
    expect(await overflowsX(page), `${width}px 직무 추가`).toBe(false)
    await inside(page, pick, width, '직무 추가 기본 라이선스')

    // 계정 관리 표(그 소프트웨어로 걸러서, 모든 계정)
    await page.goto(`/ko/accounts?softwareId=${softwareId}&view=all`)
    await expect(page.getByText(PLAN).first()).toBeVisible()
    expect(await overflowsX(page), `${width}px 계정 관리`).toBe(false)
  }
})
