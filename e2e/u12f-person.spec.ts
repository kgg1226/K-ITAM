import { expect, test, type Page } from '@playwright/test'
import { kstDay, overflowsX, shownDay } from './helpers'

/**
 * 임직원 상세(03-decisions ⑩ S-2 · S-8, 정본 Ex06, step-U U-12f) — 머리의 주 버튼 "정보 수정" + 더 보기(⋯),
 * 조직 · 직무 이름 링크(U-12k), 선택만으로 부여(플랜은 직무 기본 → 유일 → 첫 플랜, 이미 가진 것은 고를 수 없음, 좌석 초과는 막지 않고 부여 전에 묻는다).
 * 시험 계정은 최고 관리자라 ⋯ 의 퇴사 처리 · 되돌리기가 보인다. 빈 DB 를 전제하지 않는다. 실제 개인정보를 쓰지 않는다.
 */

const tag = () => String(Date.now()).slice(-6)

async function post(page: Page, url: string, data: unknown) {
  const res = await page.request.post(url, { data })
  expect(res.ok(), url).toBe(true)
  return res.json().catch(() => null) as Promise<{ id: string; version: number } | null>
}

async function person(page: Page, t: string, n: number, extra: { orgId?: string | null; jobRoleId?: string | null } = {}) {
  return (await post(page, '/api/directory/people', {
    email: `e2e-u12f-${t}-${n}@k-itam.local`, name: `E2E 상세 ${t} ${n}`, orgId: null, jobRoleId: null, ...extra,
  }))!
}

const more = (page: Page) => page.locator('.page-head').getByRole('button', { name: '더 보기' })

test('머리 — "정보 수정" 으로 이름 · 조직을 고치고, 조직 · 직무 이름은 그 화면으로 가는 링크다', async ({ page }) => {
  const t = tag()
  const org = (await post(page, '/api/directory/orgs', { parentId: null, name: `E2E 상세 조직 ${t}` }))!
  await post(page, '/api/directory/job-roles', { name: `E2E 상세 직무 ${t}`, cia: { c: 1, i: 1, a: 1 } })
  const roles = (await (await page.request.get('/api/directory/job-roles')).json()) as { id: string; name: string }[]
  const roleId = roles.find((r) => r.name === `E2E 상세 직무 ${t}`)!.id
  const p = await person(page, t, 1, { jobRoleId: roleId })

  await page.goto(`/ko/people/${p.id}`)
  await page.getByRole('link', { name: '정보 수정' }).click()
  await expect(page).toHaveURL(/edit=1/)
  const panel = page.getByRole('region', { name: '정보 수정' })
  await panel.getByLabel('이름').fill(`E2E 상세 ${t} 1 고침`)
  await panel.getByLabel('조직').selectOption({ label: `E2E 상세 조직 ${t}` })
  await panel.getByRole('button', { name: '저장' }).click()
  await expect(page).not.toHaveURL(/edit=1/)
  await expect(page.getByRole('heading', { level: 1 })).toContainText(`E2E 상세 ${t} 1 고침`)

  // 조직 · 직무 이름 — 그 화면에서 골라진 채로 연다(U-12k)
  const meta = page.locator('.person__meta')
  await expect(meta.getByRole('link', { name: `E2E 상세 조직 ${t}` })).toHaveAttribute('href', `/ko/settings/org?org=${org.id}`)
  await expect(meta.getByRole('link', { name: `E2E 상세 직무 ${t}` })).toHaveAttribute('href', `/ko/settings/job-roles?role=${roleId}`)
})

test('더 보기 — 휴직 처리 · 재직 복귀, 퇴사 처리(파기 예정일) 뒤에는 퇴사 되돌리기(사유)', async ({ page }) => {
  const t = tag()
  const p = await person(page, t, 2)
  await page.goto(`/ko/people/${p.id}`)
  const h1 = page.getByRole('heading', { level: 1 })

  await more(page).click()
  await page.getByRole('link', { name: '휴직 처리' }).click()
  await page.getByRole('region', { name: '휴직 처리' }).getByRole('button', { name: '바꾸기' }).click()
  await expect(h1).toContainText('휴직')
  await more(page).click()
  await page.getByRole('link', { name: '재직 복귀' }).click()
  await page.getByRole('region', { name: '재직 복귀' }).getByRole('button', { name: '바꾸기' }).click()
  await expect(h1).toContainText('재직')

  // 퇴사 처리 — 칸 위에 퇴사 정리 상자(13-161, 리뷰 R-68). 정리할 것이 없는 사람이면 한 줄. 위험 색 줄. 파기 예정일은 12개월 뒤로
  // 채워 열리므로 "퇴사 확정" 을 바로 누를 수 있다(13-172 ②, 리뷰 R-79) — 날을 고쳐 넣어도 된다
  await more(page).click()
  await page.getByRole('link', { name: '퇴사 처리' }).click()
  await expect(page).toHaveURL(/\?do=leave$/)
  await expect(page.getByRole('region', { name: '퇴사 정리' }).getByRole('status')).toHaveText('정리할 것이 없습니다.')
  const left = page.getByRole('region', { name: '퇴사 처리' })
  await expect(left).toContainText('로그인 계정은 막혀')
  await expect(left.getByLabel('파기 예정일')).toHaveValue(shownDay(kstDay({ months: 12 })))
  await expect(left.getByRole('button', { name: '퇴사 확정' })).toBeEnabled()
  await left.getByLabel('파기 예정일').fill('2999/01/01')
  await left.getByRole('button', { name: '퇴사 확정' }).click()
  await expect(h1).toContainText('퇴사')
  // 퇴사하면 "정보 수정" 은 없고, ⋯ 에 되돌리기
  await expect(page.getByRole('link', { name: '정보 수정' })).toHaveCount(0)
  await more(page).click()
  await page.getByRole('link', { name: '퇴사 되돌리기' }).click()
  const revert = page.getByRole('region', { name: '퇴사 되돌리기' })
  await expect(revert.getByRole('button', { name: '되돌리기 확정' })).toBeDisabled()
  await revert.getByLabel('되돌리는 사유').fill('e2e 되돌리기')
  await revert.getByRole('button', { name: '되돌리기 확정' }).click()
  await expect(h1).toContainText('재직')
})

test('라이선스 부여 — 선택만: 붙을 플랜과 빈 좌석을 보이고, 플랜 · 관리자 칸이 없으며, 이미 가진 것은 고를 수 없다', async ({ page }) => {
  const t = tag()
  // 가: 플랜 둘(첫 플랜 "기본" 은 1석이고 이미 다른 사람이 씀 → 빈 좌석 0), 나: 플랜 하나
  const ga = (await post(page, '/api/account/software', { name: `E2E 선택 ${t} 가`, vendor: null, type: 'SAAS', note: null }))!
  const gaFirst = (await post(page, '/api/account/plans', { softwareId: ga.id, name: '기본', seatTotal: 1, unitPrice: null, currency: null }))!
  await post(page, '/api/account/plans', { softwareId: ga.id, name: '확장', seatTotal: 10, unitPrice: null, currency: null })
  const na = (await post(page, '/api/account/software', { name: `E2E 선택 ${t} 나`, vendor: null, type: 'SAAS', note: null }))!
  await post(page, '/api/account/plans', { softwareId: na.id, name: '팀', seatTotal: null, unitPrice: null, currency: null })
  const other = await person(page, t, 3)
  await post(page, '/api/account/accounts', {
    softwareId: ga.id, planId: gaFirst.id, personId: other.id, isAdmin: false, consumesSeat: true,
    isShared: false, sharedAccountResponsibleId: null, loginId: `u12f-${t}-other`,
  })
  const p = await person(page, t, 4)

  // 부여 칸은 "계정 · 라이선스" 탭에 있다(03-decisions 13-22)
  await page.goto(`/ko/people/${p.id}?tab=licenses`)
  // 라이선스 부여는 평소 접혀 있다 — "라이선스 부여" 단추를 눌러 펼친다(13-119, 리뷰 R-47)
  await page.locator('.person-grant > summary').click()
  const grant = page.getByRole('region', { name: /라이선스 부여/ })
  await grant.getByRole('searchbox').fill(`E2E 선택 ${t}`)
  // 플랜 · 관리자 · 좌석 고르기가 없다
  await expect(grant.getByRole('combobox')).toHaveCount(0)
  await expect(grant.getByRole('checkbox', { name: '관리자' })).toHaveCount(0)
  const rowGa = grant.getByRole('listitem').filter({ hasText: `E2E 선택 ${t} 가` })
  await expect(rowGa).toContainText('기본 외 1 · 빈 좌석 0')
  await expect(grant.getByRole('listitem').filter({ hasText: `E2E 선택 ${t} 나` })).toContainText('팀')

  await grant.getByRole('checkbox', { name: `E2E 선택 ${t} 가` }).check()
  await grant.getByRole('checkbox', { name: `E2E 선택 ${t} 나` }).check()
  // 고르는 동안에는 알리지 않는다 — 넘기게 될 때만, 부여를 누른 뒤 보내기 전에 묻는다(03-decisions 13-65, 리뷰 R-48)
  await expect(grant.getByRole('alert')).toHaveCount(0)
  await grant.getByRole('button', { name: '2개 부여' }).click()
  // 빈 좌석이 없어도 막지 않는다(03-flows 10) — 경고 상자가 뜨고 "그래도 할당" 을 눌러야 붙는다
  const box = grant.getByRole('alert')
  await expect(box).toContainText(`E2E 선택 ${t} 가 · 기본 좌석 1석을 모두 쓰고 있습니다. 할당하면 쓰는 좌석이 2석이 되어 1석 초과됩니다.`)
  await expect(page.getByRole('region', { name: /보유 계정/ }).getByRole('row', { name: new RegExp(`E2E 선택 ${t} 가`) })).toHaveCount(0)
  await box.getByRole('button', { name: '그래도 할당' }).click()

  const owned = page.getByRole('region', { name: /보유 계정/ })
  await expect(owned.getByRole('row', { name: new RegExp(`E2E 선택 ${t} 가`) })).toContainText('기본')
  await expect(owned.getByRole('row', { name: new RegExp(`E2E 선택 ${t} 나`) })).toContainText('팀')
  // 이제 가진 것 — 고를 수 없다
  await expect(grant.getByRole('checkbox', { name: new RegExp(`E2E 선택 ${t} 가`) })).toBeDisabled()
  await expect(rowGa).toContainText('이미 보유')
})

test('390px — "정보 수정" 칸을 열어도 옆으로 밀리지 않는다', async ({ page }) => {
  const p = await person(page, tag(), 5)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(`/ko/people/${p.id}?edit=1`)
  await expect(page.getByRole('region', { name: '정보 수정' })).toBeVisible()
  expect(await overflowsX(page)).toBe(false)
})
