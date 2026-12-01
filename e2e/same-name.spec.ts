import { expect, test, type Page } from '@playwright/test'
import { watchErrors } from './helpers'

/**
 * 같은 이름의 사람 가르기 — 직책 · "조직 · 직책"(03-decisions 13-99, 리뷰 R-54).
 *
 * - 임직원 추가 칸에 "직책"(자유 입력, 비워도 됨) — 목록 열 "직책", 상세 머리에 직책.
 * - **사람을 고르는 칸은 늘** "이름 (조직 · 직책)" — 자산 할당의 사용자 고르기에서 두 "김지원" 이 갈린다.
 * - 전체 검색의 사람 줄 보조 글은 "조직 · 직책"(예전 "조직 · 직무").
 * - 같은 이름일 때만 붙이는 자리(13-135) — 자산 목록의 사용자. 계정 관리 · 변경 이력 수행자는 DB 시험(`tests/app/same-name.db.test.ts`)이 본다.
 */
async function post(page: Page, url: string, data: unknown): Promise<{ id: string }> {
  const res = await page.request.post(url, { data })
  expect(res.status(), `${url} ${await res.text()}`).toBe(201)
  return (await res.json()) as { id: string }
}

test('두 "김지원" — 고르기 칸 · 목록 열 · 상세 머리 · 전체 검색이 "조직 · 직책" 으로 가른다 (R-54)', async ({ page }) => {
  const errors = watchErrors(page)
  const tag = String(Date.now()).slice(-6)
  const name = `E2E 김지원 ${tag}`
  const dev = await post(page, '/api/directory/orgs', { parentId: null, name: `E2E 개발팀 ${tag}` })
  const ops = await post(page, '/api/directory/orgs', { parentId: null, name: `E2E 운영팀 ${tag}` })

  // 한 명은 화면의 추가 칸으로 — 직책 칸이 있고 도움말이 칸의 설명이다
  await page.goto('/ko/people?new=1')
  await page.getByLabel('이름', { exact: true }).fill(name)
  await page.getByLabel('메일', { exact: false }).first().fill(`same-a-${tag}@example.com`)
  await page.locator('#org').selectOption(dev.id)
  const title = page.getByLabel('직책', { exact: true })
  await expect(title).toHaveAccessibleDescription(/같은 이름의 사람을 가를 때/)
  await title.fill('선임')
  await page.getByRole('button', { name: '추가', exact: true }).click()
  // 다른 한 명은 api 로 — 직책 없음
  const b = await post(page, '/api/directory/people', { name, email: `same-b-${tag}@example.com`, orgId: ops.id, jobRoleId: null, title: null })

  // 목록 열 "직책"
  await page.goto(`/ko/people?orgId=${dev.id}`)
  await expect(page.getByRole('columnheader', { name: '직책' })).toBeVisible()
  await expect(page.locator('.people__table tbody tr').filter({ hasText: name })).toContainText('선임')

  // 상세 머리 — 직책
  await page.goto(`/ko/people/${b.id}`)
  await expect(page.locator('.person__meta')).toContainText(`E2E 운영팀 ${tag}`)
  await expect(page.locator('.person__title')).toHaveCount(0)

  // 자산 할당의 사용자 고르기 — 두 줄이 "이름 (조직 · 직책)" 로 갈린다
  const asset = await post(page, '/api/lifecycle/assets', {
    name: `E2E 같은 이름 ${tag}`, classId: null, attrs: {}, serial: null, model: null,
    osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null,
  })
  await page.goto(`/ko/assets/${asset.id}`)
  await page.getByRole('button', { name: '할당', exact: true }).click()
  const options = page.locator('select option').filter({ hasText: name })
  // 같은 이름 둘의 순서는 정해지지 않는다(이름 순) — 글자만 견준다
  await expect(options).toHaveCount(2)
  expect((await options.allTextContents()).map((t) => t.trim()).sort())
    .toEqual([`${name} (E2E 개발팀 ${tag} · 선임)`, `${name} (E2E 운영팀 ${tag})`].sort())

  // 자산 목록 — 같은 이름인 사용자에게만 이름 옆 "조직 · 직책"(13-135). 조직 이름은 조직 화면 링크
  const assigned = await page.request.post(`/api/lifecycle/assets/${asset.id}/action`, { data: { action: 'ASSIGN', holderId: b.id } })
  expect(assigned.ok(), await assigned.text()).toBe(true)
  await page.goto(`/ko/assets?q=${encodeURIComponent(`E2E 같은 이름 ${tag}`)}`)
  const sub = page.locator('.assets__table tbody tr').filter({ hasText: `E2E 같은 이름 ${tag}` }).locator('.person-sub')
  await expect(sub).toHaveText(`E2E 운영팀 ${tag}`)
  await expect(sub.getByRole('link', { name: `E2E 운영팀 ${tag}` })).toHaveAttribute('href', new RegExp(`org=${ops.id}`))
  // 표 칸은 한 줄 말줄임 — 보조 글은 이름 아래 둘째 줄이라 칸 안에 들어온다(옆에 붙이면 잘려 안 보였다, 04-ui)
  const fits = await sub.evaluate((el) => {
    const cell = el.closest('td')!.getBoundingClientRect()
    const box = el.getBoundingClientRect()
    const name = el.previousElementSibling!.getBoundingClientRect()
    return box.top >= name.bottom - 1 && box.left >= cell.left && box.left < cell.right - 10
  })
  expect(fits).toBe(true)

  // 전체 검색 — 사람 줄의 보조 글 "조직 · 직책"
  await page.goto('/ko/assets')
  const search = page.getByRole('combobox').first()
  await search.fill(name)
  // 검색 팝업의 "사람" 묶음만 본다 — 이 화면의 사용자 고르기 칸(<select>)과 자산 묶음(보조 줄에 사용자 이름)도 같은 이름을 가진다
  const hits = page.getByRole('listbox').getByRole('region', { name: '사람' }).getByRole('option').filter({ hasText: name })
  await expect(hits).toHaveCount(2)
  await expect(hits.filter({ hasText: '선임' })).toContainText(`E2E 개발팀 ${tag} · 선임`)
  expect(errors).toEqual([])
})

/**
 * 같은 이름일 때만 붙이는 남은 자리(리뷰 R-57) — 자산 상세 머리 줄의 사용자 옆 "조직 · 직책"(조직 화면 링크)과 기본 정보의 사용자 줄.
 * 다른 자리(조직 상세 · 소프트웨어 · 분실 · 실사 · 변경 이력 대상 · 대시보드 · 의견함 · 권한 화면)와 알림 본문 · 가린 이름은 DB 시험
 * (`tests/app/same-name-*.db.test.ts`)이 본다.
 */
test('자산 상세 — 같은 이름인 사용자에게만 머리 줄 · 기본 정보에 "조직 · 직책" (R-57)', async ({ page }) => {
  const errors = watchErrors(page)
  const tag = String(Date.now()).slice(-6)
  const name = `E2E 김하늘 ${tag}`
  const dev = await post(page, '/api/directory/orgs', { parentId: null, name: `E2E 개발팀 ${tag}` })
  const ops = await post(page, '/api/directory/orgs', { parentId: null, name: `E2E 운영팀 ${tag}` })
  const a = await post(page, '/api/directory/people', { name, email: `same57-a-${tag}@example.com`, orgId: dev.id, jobRoleId: null, title: '선임' })
  await post(page, '/api/directory/people', { name, email: `same57-b-${tag}@example.com`, orgId: ops.id, jobRoleId: null, title: null })
  const solo = await post(page, '/api/directory/people', { name: `E2E 한 명 ${tag}`, email: `same57-c-${tag}@example.com`, orgId: dev.id, jobRoleId: null, title: '팀장' })
  const blank = { classId: null, attrs: {}, serial: null, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null }
  const twin = await post(page, '/api/lifecycle/assets', { name: `E2E 같은 이름 상세 ${tag}`, ...blank })
  const single = await post(page, '/api/lifecycle/assets', { name: `E2E 한 명 상세 ${tag}`, ...blank })
  for (const [asset, holderId] of [[twin.id, a.id], [single.id, solo.id]] as const) {
    const res = await page.request.post(`/api/lifecycle/assets/${asset}/action`, { data: { action: 'ASSIGN', holderId } })
    expect(res.ok(), await res.text()).toBe(true)
  }

  // 같은 이름 — 머리 줄 "사용자 {이름} {조직 · 직책}", 조직 이름은 조직 화면 링크. 읽는 순서는 이름 다음
  await page.goto(`/ko/assets/${twin.id}`)
  const head = page.locator('.mgr-head__holder')
  await expect(head).toContainText(name)
  const sub = head.locator('.person-sub')
  await expect(sub).toHaveText(`E2E 개발팀 ${tag} · 선임`)
  await expect(sub.getByRole('link', { name: `E2E 개발팀 ${tag}` })).toHaveAttribute('href', new RegExp(`org=${dev.id}`))
  expect(await head.evaluate((el) => el.textContent!.indexOf(el.querySelector('.person-sub')!.textContent!) > el.textContent!.indexOf('김하늘'))).toBe(true)
  // 기본 정보의 사용자 줄도 같다
  await expect(page.locator('.info-box dd .person-sub')).toHaveText(`E2E 개발팀 ${tag} · 선임`)

  // 한 명뿐인 이름 — 붙지 않는다
  await page.goto(`/ko/assets/${single.id}`)
  await expect(page.locator('.mgr-head__holder')).toContainText(`E2E 한 명 ${tag}`)
  await expect(page.locator('.mgr-head__holder .person-sub')).toHaveCount(0)
  await expect(page.locator('.info-box dd .person-sub')).toHaveCount(0)
  expect(errors).toEqual([])
})
