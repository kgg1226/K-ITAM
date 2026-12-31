import { expect, test } from '@playwright/test'
import { ADMIN, pickChip, pickPerson, uniqueTag, watchErrors } from './helpers'

/**
 * 임직원과 이어지지 않은 최고 관리자(설치 때의 기본 계정)의 공용 계정 등록(03-flows 21 "공용 계정을 만들 때").
 * 예전에는 등록 버튼 대신 한 줄이 보이고 서버가 400 으로 막았다(R-76 마, 13-171 ③). 지금은 등록할 수 있고, 만든 사람이 임시 책임자가 될 수
 * 없으므로 **선택한 사람이 바로 책임자가 된다** — 이관 대기가 없다. 최고 관리자가 아닌 연결되지 않은 계정의 막음(400)은 DB 테스트가 본다.
 *
 * **이 파일은 시드 최고 관리자를 임직원과 잇는 테스트(`ensureAdminPerson` — 첫째가 `asset-manager-form.spec.ts`)보다 앞서 돈다.**
 * 테스트 파일은 이름 순으로 돈다(workers 1). 한 번 이으면 되돌리는 길이 없으므로(계정의 임직원 연결은 풀지 않는다) 빈 DB 에 시드만
 * 넣고 돌린 회차(verify "화면 왕복")에서만 이어지지 않은 쪽을 본다 — 그 밖에는 이어진 쪽(확인 알림을 보낸다는 안내)을 본다.
 * 어느 쪽을 봤는지 테스트 결과의 주석(`linked`)에 남긴다. 이름을 바꿀 때는 이 순서를 지킨다.
 */
test('임직원과 이어지지 않은 시드 최고 관리자 — 공용 계정을 등록하면 선택한 사람이 바로 책임자다', async ({ page }) => {
  const errors = watchErrors(page)
  // 시드 관리자를 잇는 길은 그 메일의 임직원(`ensureAdminPerson`)뿐이다 — 없으면 이어지지 않았다
  const people = (await (await page.request.get('/api/directory/people')).json()) as { email?: string }[]
  const linked = people.some((p) => p.email?.toLowerCase() === ADMIN.email.toLowerCase())
  test.info().annotations.push({ type: 'linked', description: String(linked) })

  const tag = uniqueTag(6)
  const post = async <T>(url: string, data: unknown): Promise<T> => {
    const r = await page.request.post(url, { data })
    expect(r.ok(), `${url} ${await r.text()}`).toBe(true)
    return (await r.json()) as T
  }
  const sw = `E2E 바로 지정 ${tag}`
  await post('/api/account/software', { name: sw, vendor: null, type: 'SAAS', note: null })
  const name = `공용책임${tag}`
  const person = await post<{ id: string }>('/api/directory/people', { email: `e2e-direct-${tag}@example.com`, name, orgId: null, jobRoleId: null })
  await post('/api/admin/accounts', { personId: person.id })

  await page.goto('/ko/accounts/shared')
  await expect(page.getByText('임직원과 연결된 계정만 공용 계정을 등록할 수 있습니다.')).toHaveCount(0)
  await page.getByRole('link', { name: '공용 계정 등록' }).click()
  await page.locator('#shared-sw').selectOption({ label: sw })
  await page.fill('#shared-login', `direct-${tag}`)
  await pickPerson(page.locator('.shared-new .pick--one'), page.locator('#shared-responsible'), name, person.id)
  await expect(page.locator('#shared-responsible-help')).toHaveText(linked
    ? `${name} 님에게 확인 알림을 보냅니다. 확인할 때까지는 내가 관리 책임자입니다.`
    : `등록하면 ${name} 님이 바로 관리 책임자가 되고 알림을 받습니다.`)
  await pickChip(page.locator('.shared-new .pick--many'), name)
  await page.locator('.shared-new').getByRole('button', { name: '등록', exact: true }).click()

  const head = page.locator('.shared-card').filter({ hasText: `direct-${tag}` }).locator('.mgr-head')
  if (linked) await expect(head.locator('.tag--pending')).toHaveText(`이관 대기 — ${name}`)
  else {
    await expect(head).toContainText(name)
    await expect(head.locator('.tag--pending')).toHaveCount(0)
  }
  expect(errors).toEqual([])
})
