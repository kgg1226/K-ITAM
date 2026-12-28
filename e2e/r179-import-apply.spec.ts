import { expect, test, type Page } from '@playwright/test'
import { overflowsX, uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-179 — 임직원 CSV 가져오기의 버튼 · 재판정 안내(03-decisions 13-246).
 * ① 모든 줄이 "그대로" 면 버튼 이름은 "적용" 그대로 꺼지고, 왼쪽 보조 글 "적용할 줄이 없습니다." 를 aria-describedby 로 잇는다.
 * ② 미리보기 뒤 대상이 바뀌면 적용 때 다시 판정해 주의 안내 띠(주황, band--wait)가 건수 줄 위에 나온다.
 * 이 테스트가 만든 조직 · 직무 · 사람만 쓴다. 이름은 지어낸 값, 메일은 example.com. 캡처는 `SHOT_DIR` 이 있을 때만.
 */
async function post<T = { id: string }>(page: Page, url: string, data: unknown): Promise<T> {
  const res = await page.request.post(url, { data })
  expect([200, 201, 204], `${url} ${res.status()}`).toContain(res.status())
  const text = await res.text()
  return (text ? JSON.parse(text) : null) as T
}
const shot = async (page: Page, name: string) => {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true })
}
const csv = (rows: string[][]) => '﻿' + [['이름', '이메일', '조직', '직책', '직무'], ...rows].map((r) => r.map((c) => `"${c}"`).join(',')).join('\r\n') + '\r\n'

test('적용할 줄 없음은 "적용" 이 꺼지고 설명이 이어지며, 재판정 안내는 주황 띠로 건수 줄 위에 (R-179)', async ({ page }) => {
  test.setTimeout(180_000)
  const errors = watchErrors(page)
  const tag = uniqueTag(5)
  const orgName = `재판정 ${tag}`
  const roleName = `재판정 직무 ${tag}`
  const org = await post(page, '/api/directory/orgs', { parentId: null, name: orgName })
  await post(page, '/api/directory/job-roles', { name: roleName, cia: { c: 1, i: 1, a: 1 } })
  const roles = await (await page.request.get('/api/directory/job-roles')).json() as { id: string; name: string }[]
  const role = roles.find((r) => r.name === roleName)!
  const people = [['남궁하윤', `r179-${tag}-a@example.com`], ['석도현', `r179-${tag}-b@example.com`]] as const
  const ids: string[] = []
  for (const [name, email] of people) ids.push((await post(page, '/api/directory/people', { name, email, orgId: org.id, jobRoleId: role.id })).id)
  const same = people.map(([n, e]) => [n, e, orgName, '', roleName])

  await page.setViewportSize({ width: 1280, height: 1000 })
  await page.goto('/ko/people/import')
  const preview = page.getByRole('region', { name: '미리보기' })

  // ① 모두 그대로
  await page.setInputFiles('#people-import-file', { name: `same-${tag}.csv`, mimeType: 'text/csv', buffer: Buffer.from(csv(same)) })
  await page.getByRole('button', { name: '미리보기', exact: true }).click()
  await expect(preview.locator('.people-import__counts')).toHaveText(/신규\s*0\s*변경\s*0\s*그대로\s*2\s*오류\s*0/)
  const off = preview.getByRole('button', { name: '적용', exact: true })
  await expect(off).toBeDisabled()
  await expect(off).toHaveAccessibleDescription('적용할 줄이 없습니다.')
  await expect(preview.getByText('적용할 줄이 없습니다.')).toHaveCSS('font-size', '13px')
  await expect(preview.getByRole('button', { name: /적용할 줄/ })).toHaveCount(0)
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 1000 })
    expect(await overflowsX(page), `${width}px 가로 넘침`).toBe(false)
    await shot(page, `r179-nothing-light-${width}`)
  }
  await page.setViewportSize({ width: 1280, height: 1000 })

  // ② 한 사람의 직책을 바꾸는 파일 → 미리보기 뒤 그 사람이 다른 곳에서 바뀜 → 적용 때 재판정
  const change = same.map((r, i) => (i === 0 ? [r[0], r[1], r[2], '팀장', r[4]] : r))
  await page.setInputFiles('#people-import-file', { name: `change-${tag}.csv`, mimeType: 'text/csv', buffer: Buffer.from(csv(change)) })
  await page.getByRole('button', { name: '미리보기', exact: true }).click()
  await expect(preview.locator('.people-import__counts')).toHaveText(/신규\s*0\s*변경\s*1\s*그대로\s*1\s*오류\s*0/)
  const res = await page.request.patch(`/api/directory/people/${ids[0]}`, { data: { version: 0, title: '파트장' } })
  expect(res.status()).toBe(200)
  await preview.getByRole('button', { name: '1명 적용' }).click()
  const band = preview.locator('.band--wait')
  await expect(band).toHaveText('미리보기 뒤 임직원 · 조직 · 직무가 변경되어 다시 판정했습니다. 새 미리보기를 확인한 뒤 다시 적용하십시오.')
  await expect(preview.locator('.band--info')).toHaveCount(0)
  // 띠가 건수 줄 바로 위
  expect(await band.evaluate((el) => el.nextElementSibling?.classList.contains('people-import__counts'))).toBe(true)
  await expect(preview.getByRole('button', { name: '1명 적용' })).toBeEnabled()
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 1000 })
    expect(await overflowsX(page), `${width}px 가로 넘침`).toBe(false)
    await shot(page, `r179-stale-light-${width}`)
  }
  expect(errors).toEqual([])
})
