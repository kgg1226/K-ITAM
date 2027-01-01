import { readFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { expect, test, type APIResponse } from '@playwright/test'
import { RECEIVE_AREA } from '@/core/domain/auth/policy'
import { NOTIFY_KINDS } from '@/core/domain/notify/kinds'
import { softwareNamed, uniqueTag } from './helpers'

/**
 * 리뷰 R-383(03-decisions 13-426) — 알림을 받을 수 있는 권한만 가진 계정이 그 알림을 눌러 이동한 화면을 열 수 있다.
 * 수신 권한이 권한 항목으로 정해진 종류를 `RECEIVE_AREA` 에서 모두 읽고, 이동 위치는 docs/flows/core-notify.md
 * "처리 완료와 누르면 가는 곳" 표의 정본에서 읽는다 — 종류를 추가하면 자동으로 포함되고, 표에 이동 위치가 없으면 실패한다.
 * 계정 하나를 그룹 하나에 두고 그 그룹의 권한을 바꿔 가며 연다(로그인은 한 번 — 같은 출처 주소로 10초 안에 다시 로그인하면 속도 제한에 걸린다).
 * 출처 주소는 203.0.113.89(다른 테스트와 겹치지 않음). 이름 · 주소는 지어낸 값이다.
 */
const BASE = 'http://localhost:3000'
const IP = '203.0.113.89'

/** 종류 → 이동 위치(표의 마지막 칸 첫 주소) */
function landings(): Map<string, string> {
  const doc = readFileSync('docs/flows/core-notify.md', 'utf8')
  const out = new Map<string, string>()
  for (const line of doc.split('\n')) {
    const m = /^\| `([A-Z_]+)` [^|]+\|[^|]+\|[^|]+\| (?:[^`|]*)`(\/[^`]*)`/.exec(line)
    if (m && !out.has(m[1]!)) out.set(m[1]!, m[2]!)
  }
  return out
}

test('알림을 받을 수 있는 권한 하나만 있으면 이동한 화면이 열린다 — 404 가 아니다(R-383)', async ({ browser, page }) => {
  test.setTimeout(120_000)
  const tag = uniqueTag(6)
  const where = landings()
  const kinds = NOTIFY_KINDS.flatMap((kind) => {
    const rule = RECEIVE_AREA[kind]
    return typeof rule === 'object' ? [{ kind, area: rule.area, level: rule.level }] : []
  })
  expect(kinds.map((k) => k.kind)).toContain('AUDIT_ESCALATED')
  const sw = await softwareNamed(page, `E2E 알림 이동 ${tag}`)

  // 권한이 없는 계정 하나 — 임시 비밀번호로 로그인해 바꾼다
  const email = `e2e-r383-${tag}@example.com`
  const person = await page.request.post('/api/directory/people', { data: { email, name: `E2E 알림 이동 ${tag}`, orgId: null, jobRoleId: null } })
  expect(person.status()).toBeLessThan(300)
  const grant = await page.request.post('/api/admin/accounts', { data: { personId: ((await person.json()) as { id: string }).id } })
  const { userId, tempPassword } = (await grant.json()) as { userId: string; tempPassword: string | null }
  expect(tempPassword).toBeTruthy()

  const ctx = await browser.newContext({ baseURL: BASE, storageState: { cookies: [], origins: [] }, extraHTTPHeaders: { 'x-real-ip': IP, origin: BASE } })
  let groupId: string | null = null
  let held = ''
  try {
    const signIn = await ctx.request.post('/api/auth/sign-in/email', {
      headers: { 'x-real-ip': IP, origin: BASE, 'content-type': 'application/json' },
      data: { email, password: tempPassword },
    })
    expect(signIn.status()).toBe(200)
    const user = await ctx.newPage()
    const next = `${randomBytes(12).toString('base64url')}Aa1!`
    await user.goto('/ko')
    await user.waitForURL(/\/password$/)
    await user.fill('#cur', tempPassword!)
    await user.fill('#new', next)
    await user.fill('#again', next)
    await user.click('button[type=submit]')
    await user.waitForURL((u) => !u.pathname.includes('/password'), { timeout: 20_000 })

    for (const { kind, area, level } of kinds) {
      const href = where.get(kind)
      expect(href, `${kind} 의 이동 위치(core-notify 표)`).toBeTruthy()
      // 같은 그룹의 권한을 이 항목 하나로 바꾼다(계정은 이 그룹에만 속한다)
      if (held !== `${area}:${level}`) {
        const g: APIResponse = await page.request.post('/api/admin/groups', {
          data: { id: groupId, name: `E2E 알림 이동 ${tag}`, description: null, levels: { [area]: level }, memberIds: [userId], reason: 'e2e R-383' },
        })
        expect(g.status(), `${kind} ${await g.text()}`).toBeLessThan(300)
        groupId = ((await g.json()) as { id: string }).id
        held = `${area}:${level}`
      }
      const path = `/ko${href!.replace('{id}', sw.id)}`.replace(/\/$/, '')
      const res = await user.goto(path)
      expect(res?.status(), `${kind} → ${path} (${area} ${level})`).toBe(200)
    }
  } finally {
    if (groupId) {
      await page.request.post('/api/admin/groups', {
        data: { id: groupId, name: `E2E 알림 이동 ${tag}`, description: null, levels: {}, memberIds: [], reason: 'e2e R-383' },
      })
      await page.request.delete('/api/admin/groups', { data: { id: groupId, reason: 'e2e R-383' } })
    }
    await ctx.close()
  }
})
