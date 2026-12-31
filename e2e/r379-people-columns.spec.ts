import { randomBytes, randomInt } from 'node:crypto'
import { expect, test, type Browser, type Page } from '@playwright/test'
import { backdateRetain, uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-379(03-decisions 13-423) — 임직원 목록의 열 폭은 열마다 붙인 클래스로 정해서, 권한에 따라 이메일 · 직무 · 보유 자산 열이
 * 빠져도 [작업] 칸이 줄지 않는다(예전에는 순번 폭 규칙이 한 칸씩 밀려 [재직 복귀] 가 칸 밖으로 나가고 파기 예정일 태그가 세 줄이 됐다).
 * 임직원 수정(2)을 가진 제한 계정 셋 — 자산 조회만 더한 계정 · 직무 조회만 더한 계정 · 임직원 수정만 있는 계정 — 이 1280px 에서
 * 휴직자 줄의 버튼이 [작업] 칸 안 한 줄에 들고, 퇴사자 줄의 파기 예정일 태그가 두 줄 안에 드는지 본다.
 * 출처 IP 는 문서용 예약 대역 203.0.113.93 ~ 98(다른 테스트와 겹치지 않음). 이름은 지어낸 값, 메일은 example.com.
 */
const BASE = 'http://localhost:3000'
const ALL = '/ko/people?size=500'

async function post<T = { id: string }>(page: Page, url: string, data: unknown): Promise<T> {
  const res = await page.request.post(url, { data })
  expect([200, 201, 204], `${url} ${res.status()}`).toContain(res.status())
  const text = await res.text()
  return (text ? JSON.parse(text) : null) as T
}

async function login(browser: Browser, page: Page, tag: string, levels: Record<string, number>, slot: 0 | 1 | 2) {
  const email = `e2e-r379-user-${tag}@example.com`
  const person = await post(page, '/api/directory/people', { email, name: `E2E 임직원 열 ${tag}`, orgId: null, jobRoleId: null })
  const granted = await post<{ userId: string; tempPassword: string | null }>(page, '/api/admin/accounts', { personId: person.id })
  expect(granted.tempPassword).toBeTruthy()
  const group = await post(page, '/api/admin/groups', { id: null, name: `E2E 임직원 열 ${tag}`, description: null, levels, memberIds: [granted.userId], reason: 'e2e R-379' })
  const ip = `203.0.113.${93 + slot * 2 + randomInt(2)}`
  const ctx = await browser.newContext({ baseURL: BASE, storageState: { cookies: [], origins: [] }, extraHTTPHeaders: { 'x-real-ip': ip, origin: BASE } })
  const user = await ctx.newPage()
  const signIn = await ctx.request.post('/api/auth/sign-in/email', {
    headers: { 'x-real-ip': ip, origin: BASE, 'content-type': 'application/json' }, data: { email, password: granted.tempPassword },
  })
  expect(signIn.status()).toBe(200)
  const next = `${randomBytes(12).toString('base64url')}Aa1!`
  await user.goto('/ko')
  await user.waitForURL(/\/password$/)
  await user.fill('#cur', granted.tempPassword!)
  await user.fill('#new', next)
  await user.fill('#again', next)
  await user.click('button[type=submit]')
  await user.waitForURL((u) => !u.pathname.includes('/password'), { timeout: 20_000 })
  const cleanup = async () => {
    await ctx.close()
    await page.request.post('/api/admin/groups', { data: { id: group.id, name: `E2E 임직원 열 ${tag}`, description: null, levels, memberIds: [], reason: 'e2e R-379 정리' } })
    await page.request.delete('/api/admin/groups', { data: { id: group.id, reason: 'e2e R-379 정리' } })
  }
  return { user, cleanup }
}

/** 그 사람 줄 — [작업] 칸의 버튼이 칸 안 한 줄인지, 상태 칸 태그가 몇 줄인지 */
async function rowOf(page: Page, email: string) {
  const row = page.locator('.people__table tbody tr').filter({ hasText: email })
  await expect(row).toHaveCount(1)
  return row.evaluate((tr) => {
    const rows = (tops: number[]) => tops.sort((a, b) => a - b).filter((t, i, a) => i === 0 || t - a[i - 1]! > 4).length
    const act = tr.querySelector('td.people__actions') as HTMLElement | null
    const box = act?.getBoundingClientRect()
    const btns = act ? [...act.querySelectorAll('.btn')].map((b) => b.getBoundingClientRect()) : []
    const tag = tr.querySelector('td.people__status .tag')
    const range = document.createRange()
    if (tag) range.selectNodeContents(tag)
    return {
      labels: act ? [...act.querySelectorAll('.btn')].map((b) => b.textContent?.trim()) : [],
      btnRows: rows(btns.map((b) => b.top)),
      btnInside: !!box && btns.every((b) => b.left >= box.left - 0.5 && b.right <= box.right + 0.5),
      tagLines: tag ? rows([...range.getClientRects()].map((r) => r.top)) : 0,
    }
  })
}

test('제한 계정 셋 — 열이 빠져도 [재직 복귀] 가 [작업] 칸 안 한 줄, 파기 예정일 태그는 두 줄 안 (R-379)', async ({ browser, page }) => {
  const tag = uniqueTag(6)
  const leaveMail = `leave.r379.${tag}@example.com`
  const leftMail = `left.r379.${tag}@example.com`
  const leave = await post<{ id: string; version: number }>(page, '/api/directory/people', { email: leaveMail, name: `휴직예시${tag}`, orgId: null, jobRoleId: null })
  expect((await page.request.patch(`/api/directory/people/${leave.id}`, { data: { version: leave.version, status: 'ON_LEAVE' } })).status()).toBe(204)
  const left = await post<{ id: string; version: number }>(page, '/api/directory/people', { email: leftMail, name: `퇴사예시이름이길다${tag.slice(0, 4)}`, orgId: null, jobRoleId: null })
  expect((await page.request.patch(`/api/directory/people/${left.id}`, { data: { version: left.version, status: 'LEFT' } })).status()).toBe(204)
  await backdateRetain(left.id)

  const cases: { levels: Record<string, number>; heads: string[] }[] = [
    { levels: { directory: 2, asset: 1 }, heads: ['이름', '조직', '직책', '상태', '보유 자산', '작업'] },
    { levels: { directory: 2, job_grade: 1 }, heads: ['이름', '조직', '직책', '직무', '상태', '작업'] },
    { levels: { directory: 2 }, heads: ['이름', '조직', '직책', '상태', '작업'] },
  ]
  for (const [i, c] of cases.entries()) {
    const { user, cleanup } = await login(browser, page, `${tag}${i}`, c.levels, i as 0 | 1 | 2)
    try {
      const errors = watchErrors(user)
      await user.setViewportSize({ width: 1280, height: 900 })
      await user.goto(ALL)
      await expect(user.locator('.people__table thead th')).toHaveText(c.heads)
      const on = await rowOf(user, leaveMail)
      expect(on.labels, JSON.stringify(c.levels)).toContain('재직 복귀')
      expect(on, JSON.stringify(c.levels)).toMatchObject({ btnRows: 1, btnInside: true })
      if (process.env.SHOT_DIR) await user.screenshot({ path: `${process.env.SHOT_DIR}/r379-people-${i}-1280.png` })
      await user.goto(`${ALL}&status=LEFT`)
      const gone = await rowOf(user, leftMail)
      expect(gone.tagLines, JSON.stringify(c.levels)).toBeGreaterThan(0)
      expect(gone.tagLines, JSON.stringify(c.levels)).toBeLessThanOrEqual(2)
      // 퇴사자 줄의 버튼(퇴사 취소 · 파기)은 퇴사 처리 권한이 있을 때만 — 있으면 칸 안 한 줄
      if (gone.labels.length) expect(gone, JSON.stringify(c.levels)).toMatchObject({ btnRows: 1, btnInside: true })
      expect(errors).toEqual([])
    } finally {
      await cleanup()
    }
  }
})
