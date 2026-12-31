import { expect, test, type Page } from '@playwright/test'
import { overflowsX } from './helpers'

/**
 * 끊을 곳 없는 긴 이름(리뷰 R-103) — 띄어쓰기 없는 120자(이름 상한) 소프트웨어 이름이 화면을 옆으로 밀지 않는다.
 * - 가 — 계약 상세 정보 상자의 대상 꼬리표가 상자 폭 안에서 줄을 바꾼다. 이름은 다 보인다.
 * - 나 — 직무 추가 칸 · 직무 수정 칸(읽기 · 고치기)의 기본 라이선스 목록이 그 이름에도 문서 폭 = 화면 폭.
 * 이름은 숫자로 시작한다 — 기본 라이선스 목록은 이름 차례로 500개까지라(`JOB_DEFAULT_MAX_ITEMS`), 앞선 실행이 남긴 "E2E …"
 * 소프트웨어에 밀려 목록에서 빠지면 테스트가 아무것도 재지 않는다(R-102 와 같은 꼴). 소프트웨어 · 계약 · 직무는 이름으로 찾아 다시 쓴다.
 */

const SW = `0E2ER103${'L'.repeat(112)}`
const CONTRACT = 'E2E R-103 긴 이름 계약'
const ROLE = 'E2E R-103 긴 이름 직무'
const WIDTHS = [390, 1280] as const

async function ok<T>(page: Page, method: 'get' | 'post' | 'put', url: string, data?: unknown): Promise<T> {
  const res = method === 'get' ? await page.request.get(url) : await page.request[method](url, { data })
  expect(res.status(), url).toBeLessThan(300)
  const text = await res.text()
  return (text ? JSON.parse(text) : {}) as T
}

/** 긴 이름 소프트웨어 하나와 그것을 대상으로 둔 계약 하나 · 그것을 기본 라이선스로 둔 직무 하나 */
async function r103(page: Page): Promise<{ contractId: string; roleId: string }> {
  expect(SW).toHaveLength(120)
  const found = await ok<{ id: string; name: string }[]>(page, 'get', `/api/account/software?q=${encodeURIComponent(SW)}`)
  const softwareId = found.find((s) => s.name === SW)?.id
    ?? (await ok<{ id: string }>(page, 'post', '/api/account/software', { name: SW, vendor: null, type: 'SAAS', note: null })).id
  const contracts = await ok<{ id: string; name: string }[]>(page, 'get', `/api/cost/contracts?q=${encodeURIComponent(CONTRACT)}`)
  const contractId = contracts.find((c) => c.name === CONTRACT)?.id
    ?? (await ok<{ id: string }>(page, 'post', '/api/cost/contracts', {
      name: CONTRACT, vendor: '예시 벤더', cycle: 'ANNUAL', amount: '1200000', currency: 'KRW',
      startDate: '2026-01-01', endDate: '2026-12-31', renewDate: null, autoRenew: false, softwareIds: [softwareId],
    })).id
  // 직무 추가는 본문 없이 201 이라 만든 뒤 다시 읽는다
  const roleOf = async () => (await ok<{ id: string; name: string }[]>(page, 'get', '/api/directory/job-roles')).find((r) => r.name === ROLE)?.id
  let roleId = await roleOf()
  if (!roleId) {
    await ok(page, 'post', '/api/directory/job-roles', { name: ROLE, cia: { c: 1, i: 1, a: 1 } })
    roleId = await roleOf()
  }
  expect(roleId).toBeTruthy()
  // 사람이 없는 직무라 기본 라이선스를 바꿔도 요청이 생기지 않는다
  await ok(page, 'put', `/api/account/job-defaults/${roleId}`, { items: [{ softwareId, planId: null }] })
  return { contractId, roleId: roleId! }
}

test('가 — 계약 상세 대상 꼬리표가 정보 상자 안에서 줄을 바꾼다 — 390 · 1280px 문서 폭 = 화면 폭, 이름은 다 보인다 (R-103 가)', async ({ page }) => {
  const { contractId } = await r103(page)
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto(`/ko/contracts/${contractId}`)
    const facts = page.locator('dl.contract__facts')
    const target = facts.locator('.tag').filter({ hasText: SW.slice(0, 20) })
    await expect(target).toHaveText(SW)
    await expect(target.getByRole('link')).toHaveAttribute('href', /\/ko\/software\//)
    expect(await overflowsX(page), `${width}px`).toBe(false)
    const box = (await facts.boundingBox())!
    const tag = (await target.boundingBox())!
    expect(tag.x + tag.width, `${width}px 꼬리표 오른쪽 끝`).toBeLessThanOrEqual(box.x + box.width)
  }
})

test('나 — 직무 추가 칸의 기본 라이선스 목록이 긴 이름에도 390 · 1280px 문서 폭 = 화면 폭 (R-103 나)', async ({ page }) => {
  await r103(page)
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/ko/settings/job-roles?new=1')
    const pick = page.getByRole('group', { name: /기본 라이선스/ })
    // 목록에 정말 들어 있어야 잰 것이 뜻이 있다
    await expect(pick.getByRole('checkbox', { name: SW })).toBeVisible()
    expect(await overflowsX(page), `${width}px`).toBe(false)
    const box = (await pick.boundingBox())!
    expect(box.x + box.width, `${width}px 목록 오른쪽 끝`).toBeLessThanOrEqual(width)
  }
})

test('나 — 직무 수정 칸의 기본 라이선스(읽기 · 고치기)도 긴 이름에 390 · 1280px 문서 폭 = 화면 폭 (R-103 나)', async ({ page }) => {
  const { roleId } = await r103(page)
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto(`/ko/settings/job-roles?role=${roleId}`)
    const panel = page.getByRole('region', { name: `${ROLE} 기본 라이선스` })
    await expect(panel.locator('.job-defaults__list li').filter({ hasText: SW })).toBeVisible()
    expect(await overflowsX(page), `${width}px 읽기`).toBe(false)
    await panel.getByRole('button', { name: '기본 라이선스 수정' }).click()
    await expect(panel.getByRole('checkbox', { name: SW })).toBeChecked()
    expect(await overflowsX(page), `${width}px 수정`).toBe(false)
  }
})
