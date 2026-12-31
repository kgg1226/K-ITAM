import { expect, test, type Page } from '@playwright/test'
import { overflowsX, uniqueTag } from './helpers'

/**
 * 조직 관리(03-decisions ⑩ S-2 · S-4, 정본 Ex07, step-U U-12e) — 좌측 조직도 + 우측 상세.
 * 머리의 "조직 추가" 가 새 조직 칸을 열고, 조직도에서 조직을 고르면 오른쪽에 이름 · 경로 · 구성원 수 · 소프트웨어 월 환산(cost 조각) ·
 * 구성원 표(바로 속한 사람, 직무 · 보안 등급 · 이메일 · 자산 · 계정)가 온다. "수정" 은 이름 · 상위 조직 · 조직장, 순서 · 삭제는 ⋯ 안에.
 * 숫자는 하위 조직 포함 · 퇴사자 제외(03-decisions 13-44), 조직장은 바로 속한 재직자(13-43), 계정 열은 활성 계정 수(13-18).
 * 빈 DB 를 전제하지 않는다 — 이름에 시각 꼬리를 달아 자기가 만든 조직만 본다. 실제 개인정보를 쓰지 않는다.
 */

const tree = (page: Page) => page.getByRole('navigation', { name: '조직도' })
const pick = (page: Page, name: string) => tree(page).getByRole('treeitem', { name: new RegExp(`^${name} \\d+명$`) }).click()

async function org(page: Page, name: string, parentId: string | null) {
  const res = await page.request.post('/api/directory/orgs', { data: { parentId, name } })
  expect(res.status()).toBe(201)
  return (await res.json()) as { id: string }
}

test('조직 화면 — "조직 추가" 로 만들면 그 조직을 고른 채 돌아오고, 상세에 구성원 표 · 월 환산, "수정" 으로 이름 · 상위를 바꾼다', async ({ page }) => {
  const tag = uniqueTag(6)
  await page.goto('/ko/settings/org')
  const side = page.getByRole('region', { name: '조직 상세' })
  // 고르기 전 오른쪽은 비어 있다(R-213, 13-247 — 조작 안내 없음)
  await expect(side).toHaveText('')

  // 머리의 주 버튼 — 오른쪽에 새 조직 칸(S-2)
  await page.getByRole('link', { name: '조직 추가' }).click()
  await expect(page).toHaveURL(/new=1/)
  const add = side.getByRole('form', { name: '새 조직' })
  await add.getByLabel('조직 이름').fill(`E2E 본부 ${tag}`)
  await add.getByRole('button', { name: '추가' }).click()
  await expect(page).toHaveURL(/org=/)
  const head = side.getByRole('region', { name: `E2E 본부 ${tag}` })
  await expect(head).toContainText('0명')
  // 바로 속한 사람이 없으면 구성원 카드 대신 한 줄(13-63 원칙 ③, 리뷰 R-47 — 같은 글을 카드 없이)
  await expect(side.getByRole('region', { name: '구성원' })).toHaveCount(0)
  await expect(side.locator('.org-members__none')).toHaveText('이 조직에 바로 속한 임직원이 없습니다.')

  // 하위 조직과 구성원 둘(한 명은 직무 있음) — api 로 만든다
  const top = (await (await page.request.get('/api/directory/orgs')).json() as { id: string; name: string }[])
    .find((o) => o.name === `E2E 본부 ${tag}`)!
  const team = await org(page, `E2E 팀 ${tag}`, top.id)
  expect((await page.request.post('/api/directory/job-roles', { data: { name: `E2E 조직 직무 ${tag}`, cia: { c: 3, i: 3, a: 3 } } })).status()).toBe(201)
  const roles = (await (await page.request.get('/api/directory/job-roles')).json()) as { id: string; name: string }[]
  const roleId = roles.find((r) => r.name === `E2E 조직 직무 ${tag}`)!.id
  for (const [n, jobRoleId] of [[1, roleId], [2, null]] as const) {
    expect((await page.request.post('/api/directory/people', {
      data: { email: `e2e-u12e-org-${tag}-${n}@example.com`, name: `E2E 구성원 ${tag} ${n}`, orgId: team.id, jobRoleId },
    })).status()).toBe(201)
  }

  // 하위 조직을 고르면 — 경로, 구성원 2명, 표는 직무 · 보안 등급(등급만) · 이메일 · 자산
  await page.reload()
  await pick(page, `E2E 팀 ${tag}`)
  const teamHead = side.getByRole('region', { name: `E2E 팀 ${tag}` })
  await expect(teamHead.locator('.class-edit__path')).toHaveText(`E2E 본부 ${tag} › E2E 팀 ${tag}`)
  await expect(teamHead).toContainText('2명')
  const members = side.getByRole('region', { name: '구성원' }).getByRole('table')
  await expect(members.getByRole('columnheader')).toHaveText(['이름', '직무', '보안 등급', '이메일', '보유 자산', '계정'])
  const first = members.getByRole('row', { name: new RegExp(`E2E 구성원 ${tag} 1`) })
  await expect(first).toContainText(`E2E 조직 직무 ${tag}`)
  await expect(first).toContainText('1등급')
  await expect(first).not.toContainText('3/3/3')
  // 이름을 누르면 임직원 상세로 간다
  await expect(first.getByRole('link', { name: `E2E 구성원 ${tag} 1` })).toHaveAttribute('href', /\/ko\/people\//)
  // 소프트웨어 월 환산 — cost 조각이 고른 조직 하나만 그린다(하위 포함 · 퇴사 제외 — "재직" 이라 적지 않는다, R-77 바)
  await expect(side.getByRole('region', { name: '소프트웨어 월간 비용' })).toContainText('하위 조직 포함 2명의 시트 비중')
  // 상위 조직의 숫자는 하위 조직을 더한다(구성원 표는 바로 속한 사람만 — 비어 있다)
  await pick(page, `E2E 본부 ${tag}`)
  await expect(side.getByRole('region', { name: `E2E 본부 ${tag}` })).toContainText('2명')
  // 바로 속한 사람이 없으면 구성원 카드 대신 한 줄(13-63 원칙 ③, 리뷰 R-47 — 같은 글을 카드 없이)
  await expect(side.getByRole('region', { name: '구성원' })).toHaveCount(0)
  await expect(side.locator('.org-members__none')).toHaveText('이 조직에 바로 속한 임직원이 없습니다.')
  await expect(tree(page).getByRole('treeitem', { name: new RegExp(`^E2E 본부 ${tag} 2명$`) })).toBeVisible()
  // 보유 자산 n대 — 하위 조직까지 거른 자산 목록으로 간다
  await expect(side.getByRole('region', { name: `E2E 본부 ${tag}` }).getByRole('link', { name: '0대' }))
    .toHaveAttribute('href', `/ko/assets?orgId=${top.id}`)
  await pick(page, `E2E 팀 ${tag}`)

  // "수정" — 이름과 상위 조직(최상위로)
  await teamHead.getByRole('button', { name: '수정' }).click()
  const edit = side.getByRole('form', { name: `E2E 팀 ${tag} 조직 수정` })
  await edit.getByLabel('조직 이름').fill(`E2E 팀 ${tag} 고침`)
  // 자기 자신은 상위로 고를 수 없다
  await expect(edit.getByLabel('상위 조직').locator(`option[value="${team.id}"]`)).toHaveCount(0)
  await edit.getByLabel('상위 조직').selectOption('')
  await edit.getByRole('button', { name: '저장' }).click()
  const moved = side.getByRole('region', { name: `E2E 팀 ${tag} 고침` })
  await expect(moved.getByRole('status')).toHaveText('저장했습니다.')
  await expect(moved.locator('.class-edit__path')).toHaveText(`E2E 팀 ${tag} 고침`)
})

test('조직장 — "수정" 에서 바로 속한 재직자 가운데 고르면 카드 · 구성원 표에 보이고, 다른 조직으로 옮기면 비워진다', async ({ page }) => {
  const tag = uniqueTag(6)
  const team = await org(page, `E2E 장 팀 ${tag}`, null)
  const away = await org(page, `E2E 장 옆 ${tag}`, null)
  const sub = await org(page, `E2E 장 하위 ${tag}`, team.id)
  const add = async (n: string, orgId: string) => {
    const res = await page.request.post('/api/directory/people', {
      data: { email: `e2e-u12e-head-${tag}-${n}@example.com`, name: `E2E 장 ${tag} ${n}`, orgId, jobRoleId: null },
    })
    expect(res.status()).toBe(201)
    return ((await res.json()) as { id: string }).id
  }
  const lead = await add('lead', team.id)
  await add('mate', team.id)
  await add('sub', sub.id)

  await page.goto(`/ko/settings/org?org=${team.id}`)
  const side = page.getByRole('region', { name: '조직 상세' })
  const head = side.getByRole('region', { name: `E2E 장 팀 ${tag}` })
  await expect(head.locator('.org-head__lead')).toHaveText('조직장—')
  await head.getByRole('button', { name: '수정' }).click()
  const edit = side.getByRole('form', { name: `E2E 장 팀 ${tag} 조직 수정` })
  // 칸은 검색형 한 사람 칸(13-367 ③), 비어 있으면 흐린 글 "없음". 후보는 바로 속한 재직자 — 하위 조직 사람은 없다(20명 이하라 입력 전에도 전원)
  const choose = edit.locator('#org-edit-head')
  await expect(choose).toHaveText('없음')
  await choose.click()
  await expect(edit.locator('[role="option"] .pick__name')).toHaveText([`E2E 장 ${tag} lead`, `E2E 장 ${tag} mate`])
  // 이메일로는 찾지 않는다(이메일 검색은 계정 생성 칸만)
  await edit.locator('input.pick__search').fill(`e2e-u12e-head-${tag}-lead@`)
  await expect(edit.locator('.pick__empty')).toHaveText('결과 없음')
  await edit.locator('input.pick__search').fill('lead')
  await edit.locator(`[role="option"][data-id="${lead}"]`).click()
  await expect(choose).toHaveText(`E2E 장 ${tag} lead`)
  await edit.getByRole('button', { name: '저장' }).click()
  await expect(head.getByRole('status')).toHaveText('저장했습니다.')
  await expect(head.getByRole('link', { name: `E2E 장 ${tag} lead` })).toHaveAttribute('href', `/ko/people/${lead}`)
  const row = side.getByRole('region', { name: '구성원' }).getByRole('row', { name: new RegExp(`E2E 장 ${tag} lead`) })
  await expect(row).toContainText('조직장')

  // 조직장을 다른 조직으로 옮기면 같은 저장에서 조직장이 비워진다(03-flows 6)
  const person = (await (await page.request.get('/api/directory/people')).json() as { id: string; version: number }[])
    .find((p) => p.id === lead)!
  expect((await page.request.patch(`/api/directory/people/${lead}`, { data: { version: person.version, orgId: away.id } })).status()).toBe(200)
  await page.reload()
  await expect(head.locator('.org-head__lead')).toHaveText('조직장—')
  await expect(side.getByRole('region', { name: '구성원' }).getByRole('table')).not.toContainText('조직장')
})

test('조직 화면 — ⋯ 로 순서를 바꾸고, 구성원이 없는 조직을 지운다', async ({ page }) => {
  const tag = uniqueTag(6)
  const top = await org(page, `E2E 상위 조직 ${tag}`, null)
  await org(page, `E2E 가 ${tag}`, top.id)
  await org(page, `E2E 나 ${tag}`, top.id)

  await page.goto(`/ko/settings/org?org=${top.id}`)
  const side = page.getByRole('region', { name: '조직 상세' })
  const children = tree(page).locator('li')
    .filter({ has: page.getByRole('treeitem', { name: new RegExp(`^E2E 상위 조직 ${tag} `) }) })
    .getByRole('group').getByRole('treeitem')
  await expect(children).toHaveText([new RegExp(`^E2E 가 ${tag} `), new RegExp(`^E2E 나 ${tag} `)])

  await pick(page, `E2E 가 ${tag}`)
  const a = side.getByRole('region', { name: `E2E 가 ${tag}` })
  await a.getByRole('button', { name: `E2E 가 ${tag} 조직 더 보기` }).click()
  await a.getByRole('button', { name: '아래로' }).click()
  await expect(children).toHaveText([new RegExp(`^E2E 나 ${tag} `), new RegExp(`^E2E 가 ${tag} `)])

  await pick(page, `E2E 나 ${tag}`)
  const b = side.getByRole('region', { name: `E2E 나 ${tag}` })
  await b.getByRole('button', { name: `E2E 나 ${tag} 조직 더 보기` }).click()
  await b.getByRole('button', { name: '삭제' }).click()
  await expect(page).not.toHaveURL(/org=/)
  await expect(tree(page).getByRole('treeitem', { name: new RegExp(`^E2E 나 ${tag} `) })).toHaveCount(0)
})

test('390px — 조직 화면이 옆으로 밀리지 않고, 상세가 조직도 아래로 내려온다', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const tag = uniqueTag(6)
  const top = await org(page, `E2E 좁은 ${tag}`, null)
  // 구성원 표가 그려져야 한다 — 표의 최소 폭이 오른쪽 칸을 밀던 것을 잡는다(빈 표로는 못 잡았다)
  expect((await page.request.post('/api/directory/people', {
    data: { email: `e2e-u12e-narrow-${tag}@example.com`, name: `E2E 좁은 구성원 ${tag}`, orgId: top.id, jobRoleId: null },
  })).status()).toBe(201)
  await page.goto(`/ko/settings/org?org=${top.id}`)
  const side = page.getByRole('region', { name: '조직 상세' })
  await expect(side.getByRole('region', { name: '구성원' }).getByRole('table')).toBeVisible()
  expect((await side.boundingBox())!.y).toBeGreaterThan((await tree(page).boundingBox())!.y)
  expect(await overflowsX(page)).toBe(false)
})
