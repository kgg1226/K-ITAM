import { expect, test, type Page } from '@playwright/test'
import { uniqueTag } from './helpers'

/**
 * 같은 상위 아래 같은 이름의 조직(02-data-model org · screens 조직 "같은 이름" · 03-decisions 13-178, 리뷰 R-93).
 * 최상위에 같은 이름을 하나 더 만들면 저장하지 않고 이름 칸 아래 오류 문구, 상위가 다른 같은 이름은 허용하고 조직도 · 상위 조직 고르기 ·
 * 임직원의 조직 고르기 · 임직원 목록 필터에서 그 둘만 "상위 › 이름" 으로 적는다.
 * 빈 DB 를 전제하지 않는다 — 이름에 꼬리표를 달아 자기가 만든 조직만 본다. 실제 개인정보를 쓰지 않는다.
 */

async function org(page: Page, name: string, parentId: string | null) {
  const res = await page.request.post('/api/directory/orgs', { data: { parentId, name } })
  expect(res.status()).toBe(201)
  return (await res.json()) as { id: string }
}

test('최상위 "개발팀" 을 하나 더 만들면 칸 아래 오류이고, 상위가 다른 같은 이름은 경로를 붙여 가른다', async ({ page }) => {
  const tag = uniqueTag(6)
  const dev = `E2E 개발팀 ${tag}`
  const hq = await org(page, `E2E 본사 ${tag}`, null)
  const lab = await org(page, `E2E 연구소 ${tag}`, null)
  await org(page, dev, null)

  // 화면 — 같은 최상위 이름으로 추가
  await page.goto('/ko/settings/org?new=1')
  const add = page.getByRole('form', { name: '새 조직' })
  const name = add.getByLabel('조직 이름')
  await expect(name).toHaveAttribute('aria-invalid', 'false')
  await name.fill(dev)
  await add.getByRole('button', { name: '추가' }).click()
  const msg = `같은 상위 조직 아래 "${dev}" 조직이 이미 있습니다.`
  await expect(add.locator('#org-new-name-error')).toHaveText(msg)
  // 칸과 오류가 이어지고, 초점이 칸으로 온다(Modern Web Guidance forms)
  await expect(name).toHaveAttribute('aria-invalid', 'true')
  await expect(name).toHaveAttribute('aria-describedby', 'org-new-name-error')
  await expect(name).toBeFocused()
  await expect(page).toHaveURL(/new=1/)
  // 고치기 시작하면 오류가 걷힌다
  await name.fill(`${dev} 2`)
  await expect(add.locator('#org-new-name-error')).toHaveCount(0)
  await expect(name).not.toHaveAttribute('aria-describedby', /.+/)
  await name.fill(dev)
  await add.getByRole('button', { name: '추가' }).click()
  await expect(add.locator('#org-new-name-error')).toHaveText(msg)
  await page.screenshot({ path: 'test-results/r93-error.png' })

  // 상위가 다르면 허용 — 본사 아래와 연구소 아래에 같은 이름
  const ops = `E2E 운영팀 ${tag}`
  await org(page, ops, hq.id)
  await org(page, ops, lab.id)
  const opsHq = `E2E 본사 ${tag} › ${ops}`
  const opsLab = `E2E 연구소 ${tag} › ${ops}`

  // 조직도 — 이름이 둘 이상인 것만 경로(개발팀은 하나라 이름 그대로)
  await page.goto('/ko/settings/org')
  const tree = page.getByRole('navigation', { name: '조직도' })
  await expect(tree.getByRole('treeitem', { name: new RegExp(`^${opsHq} \\d+명$`) })).toBeVisible()
  await expect(tree.getByRole('treeitem', { name: new RegExp(`^${opsLab} \\d+명$`) })).toBeVisible()
  await expect(tree.getByRole('treeitem', { name: new RegExp(`^${dev} \\d+명$`) })).toBeVisible()

  // 상위 조직 고르기 — 경로가 붙은 글
  await page.goto('/ko/settings/org?new=1')
  const parent = page.getByRole('form', { name: '새 조직' }).getByLabel('상위 조직')
  await expect(parent.locator('option', { hasText: opsHq })).toHaveCount(1)
  await expect(parent.locator('option', { hasText: opsLab })).toHaveCount(1)

  // 임직원 목록 필터 · 임직원 추가의 조직 고르기 — 같은 글
  await page.goto('/ko/people?new=1')
  for (const sel of [page.locator('select#orgId'), page.locator('select#org')]) {
    await expect(sel.locator('option', { hasText: opsHq })).toHaveCount(1)
    await expect(sel.locator('option', { hasText: opsLab })).toHaveCount(1)
  }

  // 이미 같은 상위 아래로 옮기는 것도 막힌다(api)
  const list = (await (await page.request.get('/api/directory/orgs')).json()) as { id: string; name: string; version: number; children: { id: string; name: string; version: number }[] }[]
  const labOps = list.find((o) => o.id === lab.id)!.children.find((c) => c.name === ops)!
  const moved = await page.request.patch(`/api/directory/orgs/${labOps.id}`, { data: { version: labOps.version, parentId: hq.id } })
  expect(moved.status()).toBe(409)
  expect((await moved.json()).message).toBe(`같은 상위 조직 아래 "${ops}" 조직이 이미 있습니다.`)
})
