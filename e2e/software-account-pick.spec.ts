import { expect, test, type Page } from '@playwright/test'
import { uniqueTag } from './helpers'

/**
 * 소프트웨어 상세 계정 목록 — 20명씩 나뉜 목록에서 고르기(03-decisions 13-82, 리뷰 R-37).
 * 고른 줄은 쪽을 넘겨도 남고(막대 "다른 쪽에서 고른 m개 포함"), 칩 · 검색을 바꾸면 풀리며,
 * 직무로 고르기 · 여러 명 해제는 쪽과 관계없이 지금 목록 전체에 닿는다.
 * 빈 DB 를 전제하지 않는다 — 자기가 만든 것만 본다. 실제 개인정보를 쓰지 않는다.
 */

async function post<T>(page: Page, url: string, data: unknown): Promise<T | null> {
  const res = await page.request.post(url, { data })
  expect([200, 201, 204], `${url} ${res.status()}`).toContain(res.status())
  const text = await res.text()
  return text ? (JSON.parse(text) as T) : null
}

/** 소프트웨어 하나 · 플랜 둘 · 23명(이름 순으로 1쪽 20명 · 2쪽 3명). 직무는 01 · 02(1쪽)와 21 · 22(2쪽), 21 만 "플랜 나" */
async function crowd(page: Page) {
  const tag = uniqueTag(7)
  const role = `E2E 쪽 직무 ${tag}`
  await post(page, '/api/directory/job-roles', { name: role, cia: { c: 1, i: 1, a: 1 } })
  const roles = (await (await page.request.get('/api/directory/job-roles')).json()) as { id: string; name: string }[]
  const jobRoleId = roles.find((r) => r.name === role)!.id

  const swName = `E2E 쪽 넘김 ${tag}`
  const sw = (await post<{ id: string }>(page, '/api/account/software', { name: swName, vendor: null, type: 'SAAS', note: null }))!
  const plan = async (name: string, order: number) =>
    (await post<{ id: string }>(page, '/api/account/plans', { softwareId: sw.id, name, seatTotal: null, unitPrice: null, currency: null, order }))!
  const planA = await plan('플랜 가', 1)
  const planB = await plan('플랜 나', 2)

  const nameOf = (n: number) => `쪽 사람 ${tag} ${String(n).padStart(2, '0')}`
  for (let n = 1; n <= 23; n++) {
    const inRole = [1, 2, 21, 22].includes(n)
    const p = (await post<{ id: string }>(page, '/api/directory/people', {
      email: `e2e-page-${tag}-${n}@example.com`, name: nameOf(n), orgId: null, jobRoleId: inRole ? jobRoleId : null,
    }))!
    await post(page, '/api/account/accounts', {
      softwareId: sw.id, planId: n === 21 ? planB.id : planA.id, personId: p.id, isAdmin: false, consumesSeat: true,
      isShared: false, sharedAccountResponsibleId: null, loginId: `e2e-page-${tag}-${n}`,
    })
  }
  return { tag, role, swName, detail: `/ko/software/${sw.id}`, nameOf }
}

test('계정 목록 — 고른 줄이 쪽을 넘겨도 남고, 칩을 바꾸면 풀리며, 직무로 고르기 · 여러 명 해제는 쪽과 관계없다(13-82)', async ({ page }) => {
  const { tag, role, swName, detail, nameOf } = await crowd(page)
  await page.goto(detail)

  const rows = page.locator('table.accounts tbody tr')
  const pager = page.getByRole('navigation', { name: '페이지 이동' })
  const bar = page.getByRole('region', { name: '선택한 항목 일괄 처리' })
  const chips = page.getByRole('list', { name: '플랜 필터' }).getByRole('link')
  const pick = (n: number) => page.getByRole('checkbox', { name: `${swName} ${nameOf(n)} 선택` })

  // ── 20명씩 — 1쪽 20명 · 2쪽 3명 ──
  await expect(rows).toHaveCount(20)
  await expect(page.locator('.pager__sum')).toHaveText('23건 중 1–20')
  await expect(chips).toHaveText([/^전체\s*23$/, /^플랜 가\s*22$/, /^플랜 나\s*1$/])

  // ── 1쪽에서 둘을 고르고 2쪽으로 — 고른 줄이 남고 막대가 다른 쪽의 것을 적는다 ──
  await pick(1).check()
  await pick(2).check()
  await expect(bar).toContainText('2개 선택 · 플랜 가 2')
  await expect(bar).not.toContainText('다른 페이지')
  await pager.getByRole('link', { name: '2페이지' }).click()
  await expect(page).toHaveURL(/page=2/)
  await expect(rows).toHaveCount(3)
  await expect(bar).toContainText('2개 선택 · 플랜 가 2 · 다른 페이지에서 선택한 2개 포함')
  // 2쪽에서 하나 더 — 플랜별 수는 다른 쪽의 것까지 센다
  await pick(21).check()
  await expect(bar).toContainText('3개 선택 · 플랜 가 2 · 플랜 나 1 · 다른 페이지에서 선택한 2개 포함')
  await expect(bar.getByRole('button', { name: '선택한 3개 해제' })).toBeVisible()

  // ── 1쪽으로 돌아가면 둘이 여전히 골라져 있다 ──
  await pager.getByRole('link', { name: '1페이지' }).click()
  await expect(page).not.toHaveURL(/page=2/)
  await expect(pick(1)).toBeChecked()
  await expect(pick(2)).toBeChecked()
  await expect(bar).toContainText('3개 선택 · 플랜 가 2 · 플랜 나 1 · 다른 페이지에서 선택한 1개 포함')

  // ── 칩을 바꾸면 다른 목록이다 — 선택이 풀린다 ──
  await chips.nth(2).click()
  await expect(page).toHaveURL(/plan=[0-9a-f-]{36}/)
  await expect(rows).toHaveCount(1)
  await expect(bar).toHaveCount(0)
  await expect(pick(21)).not.toBeChecked()

  // ── 직무로 고르기는 지금 목록(칩으로 좁힌 것) 안에서 — "플랜 나" 에는 그 직무의 계정이 하나다 ──
  const rolePick = page.locator('.role-pick')
  await rolePick.getByLabel('직무로 선택').selectOption({ label: `${role} (재직 4명)` })
  await rolePick.getByRole('button', { name: '선택', exact: true }).click()
  await expect(page.locator('.field-done')).toHaveText(`${role} 재직자의 계정 1건을 선택했습니다.`)
  await expect(bar).toContainText('1개 선택 · 플랜 나 1')
  await expect(bar).not.toContainText('다른 페이지')

  // ── 전체로 돌아가면 풀리고, 직무로 고르면 쪽과 관계없이 넷 — 1쪽의 둘과 2쪽의 둘 ──
  await chips.first().click()
  await expect(page).not.toHaveURL(/plan=/)
  await expect(rows).toHaveCount(20)
  await expect(bar).toHaveCount(0)
  // 직무로 선택할 수 없는 계정 수는 직무별 막대 머리 한 곳에만 — 고르기 칸 아래에는 없다(13-247, R-184). 지금 목록 전체에서 센다(23 − 4)
  await expect(rolePick.locator('.role-pick__outside')).toHaveCount(0)
  await expect(page.locator('.sd-jobs__note')).toHaveText('직무로 선택할 수 없는 계정 19건')
  await rolePick.getByLabel('직무로 선택').selectOption({ label: `${role} (재직 4명)` })
  await rolePick.getByRole('button', { name: '선택', exact: true }).click()
  await expect(page.locator('.field-done')).toHaveText(`${role} 재직자의 계정 4건을 선택했습니다.`)
  await expect(pick(1)).toBeChecked()
  await expect(pick(2)).toBeChecked()
  await expect(pick(3)).not.toBeChecked()
  await expect(bar).toContainText('4개 선택 · 플랜 가 3 · 플랜 나 1 · 다른 페이지에서 선택한 2개 포함')

  // ── 여러 명 해제 — 다른 쪽의 둘까지 풀린다 ──
  await bar.getByRole('button', { name: '선택한 4개 해제' }).click()
  await expect(page.locator('.field-done')).toHaveText('4건을 해제했습니다.')
  await expect(page.getByRole('navigation', { name: '소프트웨어 상세' }).getByRole('link', { name: /^계정\s*19$/ })).toBeVisible()
  await expect(bar).toHaveCount(0)
  await expect(rows).toHaveCount(19)
  await expect(chips).toHaveText([/^전체\s*19$/, /^플랜 가\s*19$/, /^플랜 나\s*0$/])
  // 2쪽에 있던 직무원 둘이 목록에 없다 — 이름으로 찾아도 나오지 않는다
  for (const n of [21, 22]) {
    await page.goto(`${detail}?q=${encodeURIComponent(`${tag} ${n}`)}`)
    await expect(page.locator('.software-detail__accounts')).toContainText('조건에 맞는 계정이 없습니다.')
  }
  // 직무가 없는 2쪽의 한 명(23)은 그대로다
  await page.goto(`${detail}?q=${encodeURIComponent(`${tag} 23`)}`)
  await expect(rows).toHaveCount(1)
})

test('오른쪽 영역 — 열리면 초점이 제목으로, 닫히면 연 단추로 돌아온다. 칩은 키보드로 고른다(R-37)', async ({ page }) => {
  const tag = uniqueTag(7)
  const sw = (await post<{ id: string }>(page, '/api/account/software', { name: `E2E 초점 ${tag}`, vendor: null, type: 'SAAS', note: null }))!
  await post(page, '/api/account/plans', { softwareId: sw.id, name: '플랜 가', seatTotal: null, unitPrice: null, currency: null, order: 1 })
  await page.goto(`/ko/software/${sw.id}`)

  const side = page.locator('#sw-side')
  const add = page.getByRole('link', { name: '플랜 추가' })
  const summary = page.locator('.plan-summary tbody tr')

  // ── 키보드로 "플랜 추가" — 영역이 열리고 초점이 그 제목으로 간다. Tab 은 닫기 → 첫 칸 순서다 ──
  await add.focus()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/do=plan/)
  await expect(side.getByRole('heading', { name: '플랜 추가' })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(side.getByRole('link', { name: '닫기' })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(page.locator('#plan-name')).toBeFocused()

  // ── 닫으면 연 단추로 돌아온다 — 닫기 링크는 영역과 함께 사라진다 ──
  await side.getByRole('link', { name: '닫기' }).focus()
  await page.keyboard.press('Enter')
  await expect(side).toHaveCount(0)
  await expect(add).toBeFocused()

  // ── 만들어서 닫혀도 같다 ──
  await page.keyboard.press('Enter')
  await expect(side.getByRole('heading', { name: '플랜 추가' })).toBeFocused()
  await page.fill('#plan-name', '플랜 나')
  await page.keyboard.press('Enter')
  await expect(side).toHaveCount(0)
  await expect(summary).toHaveCount(2)
  await expect(add).toBeFocused()

  // ── 플랜 수정은 그 줄의 ⋯ 에서 — 닫으면 그 ⋯ 로 돌아온다 ──
  const more = page.getByRole('button', { name: '플랜 나 플랜 더 보기' })
  await more.click()
  await summary.filter({ hasText: '플랜 나' }).getByRole('link', { name: '플랜 수정' }).click()
  await expect(side.getByRole('heading', { name: '플랜 수정' })).toBeFocused()
  await side.getByRole('link', { name: '닫기' }).click()
  await expect(side).toHaveCount(0)
  await expect(more).toBeFocused()

  // ── 플랜을 지우면 그 줄이 없다 — 초점은 "플랜 추가" 로 간다 ──
  await more.click()
  await summary.filter({ hasText: '플랜 나' }).getByRole('link', { name: '플랜 삭제' }).click()
  await expect(side.getByRole('heading', { name: '플랜 삭제' })).toBeFocused()
  await side.getByRole('button', { name: '삭제' }).click()
  await expect(side).toHaveCount(0)
  await expect(summary).toHaveCount(1)
  await expect(add).toBeFocused()

  // ── 칩은 링크다 — 초점을 두고 Enter 면 걸러지고, 켜진 칩을 aria-current 로 알린다 ──
  const chips = page.getByRole('list', { name: '플랜 필터' }).getByRole('link')
  await chips.nth(1).focus()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/plan=[0-9a-f-]{36}/)
  await expect(chips.nth(1)).toHaveAttribute('aria-current', 'true')
  await expect(chips.first()).not.toHaveAttribute('aria-current', 'true')

  // ── 좁은 폭(390px) — 요약 표가 카드로 쌓이고 머리 줄이 숨는다. 설명 글은 폭을 다 쓴다(글자 하나 폭으로 꺾이지 않는다) ──
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(page.locator('.plan-summary thead')).toBeHidden()
  const caption = (await page.locator('.plan-summary caption').boundingBox())!
  expect(caption.width).toBeGreaterThan(250)
  expect(caption.height).toBeLessThan(60)
  // 가로로 넘치지 않는다
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
})
