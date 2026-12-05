import { expect, test } from '@playwright/test'
import { softwareNamed } from './helpers'

/**
 * R-66 ①(docs/review/01-structure.md "QA 순회 2026-12-03 둘째 옮김", 03-decisions 13-159) — 말 · 기록.
 * 가: 변경 이력 대상 글의 상태는 화면 말(ON_LEAVE 가 아니라 "휴직").
 * 다: 거르기가 걸려 0건이면 "조건에 맞는 기록이 없습니다." 와 거르기 풀기 링크 — 기록이 하나도 없을 때의 "아직 …" 이 아니다.
 * 차: 고칠 것을 알리는 말은 "~십시오"(13-159 ①).
 * 빈 DB 를 전제하지 않는다 — 자기가 만든 임직원 · 소프트웨어 한 줄과, 새 e2e DB 에서 0건인 거르기만 본다.
 */

const tag = () => String(Date.now()).slice(-6)

test('다 — 로그인 이력: 결과 "잠김" 으로 걸러 0건이면 거른 결과 문구와 필터 해제 링크(13-164), "아직" 은 없다', async ({ page }) => {
  // 01-structure 의 예시 `?result=BLOCKED` 는 거르기 값이 아니라(LOGIN_FILTERS) 전체로 돌아간다. 새 e2e DB 에서 0건인 "잠김" 으로 본다.
  await page.goto('/ko/settings/login-log?result=ACCOUNT_LOCKED')
  const filter = page.getByRole('navigation', { name: '결과 필터' })
  await expect(filter.locator('.status-btn', { hasText: '잠김' })).toHaveAttribute('aria-current', 'true')
  await expect(page.locator('main table')).toHaveCount(0)
  const empty = page.locator('main p.empty[role=status]')
  await expect(empty).toContainText('조건에 맞는 기록이 없습니다.')
  await expect(empty).not.toContainText('아직')
  await expect(empty.getByRole('link', { name: '필터 해제' })).toHaveAttribute('href', '/ko/settings/login-log')
})

test('다 — 변경 이력: 기간으로 걸러 0건이면 거른 결과 문구와 필터 해제 링크', async ({ page }) => {
  await page.goto('/ko/settings/changes?from=2000-01-01&to=2000-01-02')
  const empty = page.locator('main p.changes__empty[role=status]')
  await expect(empty).toContainText('조건에 맞는 기록이 없습니다.')
  await expect(empty).not.toContainText('기간 안에')
  await expect(empty.getByRole('link', { name: '필터 해제' })).toHaveAttribute('href', '/ko/settings/changes')
})

test('다 — 계정 관리: 계정 없는 소프트웨어로 걸러 0건이면 거른 결과 문구와 필터 해제 링크', async ({ page }) => {
  // 계정이 붙지 않는 소프트웨어 하나 — 이름으로 찾아 다시 쓴다(리뷰 R-104). 거르기 칸은 이름 차례 500개 목록(`listSoftware`)에
  // 든 id 만 받아, 목록에서 밀리면 거르기가 빠지고 계정이 보인다 — 이름을 숫자로 시작해 맨 앞에 둔다
  const { id } = await softwareNamed(page, '0E2E 빈 거르기')

  await page.goto(`/ko/accounts?softwareId=${id}&status=ALL&view=all`)
  const empty = page.locator('main p.empty[role=status]')
  await expect(empty).toContainText('조건에 맞는 계정이 없습니다.')
  await expect(empty).not.toContainText('해당하는 계정이 없습니다.')
  const reset = empty.getByRole('link', { name: '필터 해제' })
  await expect(reset).toHaveAttribute('href', /^\/ko\/accounts\?/)
  await expect(reset).not.toHaveAttribute('href', /softwareId/)
})

test('가 — 휴직 처리 기록의 대상 글은 "이름 → 휴직" 이고 ON_LEAVE 가 없다', async ({ page }) => {
  const t = tag()
  const made = await page.request.post('/api/directory/people', {
    data: { email: `e2e-r66-${t}@k-itam.local`, name: `E2E 휴직 ${t}`, orgId: null, jobRoleId: null },
  })
  expect(made.status()).toBe(201)
  const p = (await made.json()) as { id: string; name: string; version: number }
  expect((await page.request.patch(`/api/directory/people/${p.id}`, { data: { version: p.version, status: 'ON_LEAVE' } })).status()).toBe(204)

  await page.goto(`/ko/settings/changes?entity=person&id=${p.id}`)
  const table = page.locator('.changes__table')
  await expect(table).toContainText(`${p.name} → 휴직`)
  await expect(table).not.toContainText('ON_LEAVE')
})

test('차 — 접속 보안: IP 칸에 주소가 아닌 글을 넣으면 "~십시오" 로 고칠 것을 알린다', async ({ page }) => {
  await page.goto('/ko/settings/ip')
  await page.locator('.ip-guard__add input').first().fill('본사')
  await page.locator('.ip-guard__add input').nth(1).fill('e2e R-66')
  await page.click('.ip-guard__add button[type=submit]')
  await expect(page.locator('.ip-guard__add').locator('..').getByRole('alert')).toContainText('IPv4 주소나 대역으로 적으십시오.')
})
