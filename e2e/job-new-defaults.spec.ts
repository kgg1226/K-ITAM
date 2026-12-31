import { expect, test, type Page } from '@playwright/test'
import { overflowsX, uniqueTag } from './helpers'

/**
 * 직무 기본 라이선스(03-decisions 13-59 · 13-92 ~ 13-94, 리뷰 R-42, 기준 그림 U4).
 * 고르는 목록은 등록된 소프트웨어 전부(계약 · 비용과 상관없다)이고, 전사 공통은 꺼진 줄로 있다. 직무 추가 칸에서 함께 고르면
 * 직무와 기본 라이선스가 한 트랜잭션으로 만들어진다(core 갈고리 `onCreate.job_role`) — 하나라도 막히면 직무도 남지 않는다.
 * 빈 DB 를 전제하지 않는다 — 이름에 시각 꼬리를 달아 자기가 만든 것만 본다. 실제 개인정보를 쓰지 않는다.
 */

async function post<T>(page: Page, url: string, data: unknown): Promise<T | null> {
  const res = await page.request.post(url, { data })
  expect([200, 201, 204], `${url} ${res.status()}`).toContain(res.status())
  const text = await res.text()
  return text ? (JSON.parse(text) as T) : null
}

async function world(page: Page) {
  const tag = uniqueTag(7)
  const sw = async (name: string, plans: string[], companyWide = false) => {
    const made = (await post<{ id: string }>(page, '/api/account/software', { name, vendor: null, type: 'SAAS', note: null, companyWide }))!
    const ids: string[] = []
    for (const [i, p] of plans.entries()) {
      ids.push((await post<{ id: string }>(page, '/api/account/plans', { softwareId: made.id, name: p, seatTotal: null, unitPrice: null, currency: null, order: i }))!.id)
    }
    return { id: made.id, name, plans: ids }
  }
  // Pixelwave 는 계약이 있고 Sketchline 은 없다 — 둘 다 고를 수 있어야 한다(13-59). Talkbase 는 전사 공통 — 꺼진 줄(13-92)
  const pixelwave = await sw(`E2E 기본 Pixelwave ${tag}`, ['All Apps'])
  const sketchline = await sw(`E2E 기본 Sketchline ${tag}`, ['Professional', '보기 전용'])
  const talkbase = await sw(`E2E 기본 Talkbase ${tag}`, ['Business+'], true)
  await post(page, '/api/cost/contracts', {
    name: `E2E 기본 Pixelwave 연간 ${tag}`, vendor: null, cycle: 'ANNUAL', amount: '1200000', currency: 'KRW',
    startDate: '2026-01-01', endDate: '2026-12-31', renewDate: null, autoRenew: false, softwareIds: [pixelwave.id],
  })
  return { tag, pixelwave, sketchline, talkbase }
}

test('직무 추가 칸 — 기본 라이선스를 함께 고르면 한 번에 만들어진다. 계약 없는 Sketchline 도 고르고, 전사 공통은 꺼져 있다', async ({ page }) => {
  const { tag, pixelwave, sketchline, talkbase } = await world(page)
  const name = `E2E 프로덕트 디자이너 ${tag}`
  await page.goto('/ko/settings/job-roles?new=1')
  const side = page.getByRole('complementary', { name: '직무 수정 영역' })
  const add = side.getByRole('form', { name: '새 직무' })
  const pick = add.getByRole('group', { name: /기본 라이선스/ })
  await expect(pick).toContainText('이 직무로 입사하면 할당을 제안합니다')
  await expect(pick).toContainText('등록된 소프트웨어 전부 — 계약 · 비용과 상관없이')

  const box = (s: { name: string }) => pick.getByRole('checkbox', { name: new RegExp(`^${s.name}`) })
  // 계약이 있든 없든 고를 수 있다. 전사 공통은 꺼져 있고 까닭을 읽는다
  await expect(box(pixelwave)).toBeEnabled()
  await expect(box(sketchline)).toBeEnabled()
  await expect(box(talkbase)).toBeDisabled()
  await expect(box(talkbase)).toHaveAccessibleDescription('모든 재직자의 기본 라이선스입니다')
  await expect(pick.getByRole('listitem').filter({ hasText: talkbase.name })).toContainText('전사 공통')
  // "계약 없음" 꼬리표는 없다(13-94)
  await expect(pick).not.toContainText('계약 없음')

  // 고르기 전에는 직무만 — 고르면 n개
  const sum = pick.locator('.job-defaults__sum')
  await expect(sum).toHaveText('기본 라이선스 없이 직무만 만듭니다.')
  await box(sketchline).check()
  await pick.getByLabel(`${sketchline.name} 플랜`).selectOption({ label: '보기 전용' })
  await box(pixelwave).check()
  await expect(sum).toHaveText('직무와 기본 라이선스 2개를 함께 만들고 변경 이력에 남깁니다.')
  // 플랜은 고르기 전에는 꺼져 있고, 비우면 첫 플랜
  await expect(pick.getByLabel(`${pixelwave.name} 플랜`)).toHaveValue('')

  await add.getByLabel('직무', { exact: true }).fill(name)
  await add.getByRole('button', { name: '추가' }).click()
  await expect(page).not.toHaveURL(/new=1/)

  // 표에서 고르면 그 직무의 기본 라이선스 칸에 둘이 있다 — 같은 트랜잭션에서 만들어졌다
  const row = page.getByRole('row', { name: new RegExp(name) })
  await row.getByRole('link', { name }).click()
  const card = side.getByRole('region', { name: `${name} 기본 라이선스` })
  await expect(card.getByRole('listitem').filter({ hasText: sketchline.name })).toContainText('보기 전용')
  await expect(card.getByRole('listitem').filter({ hasText: pixelwave.name })).toContainText('첫 플랜')
  await expect(card.getByRole('listitem')).toHaveCount(2)

  // "기본 구성 수정" 도 같은 목록 — 전사 공통은 꺼진 줄
  await card.getByRole('button', { name: '기본 라이선스 수정' }).click()
  await expect(card.getByRole('checkbox', { name: new RegExp(`^${talkbase.name}`) })).toBeDisabled()
  await expect(card.getByRole('checkbox', { name: new RegExp(`^${sketchline.name}`) })).toBeChecked()
})

test('직무 추가 — 기본 라이선스 하나라도 막히면 직무도 만들어지지 않는다(api 로 전사 공통을 실어 보냄)', async ({ page }) => {
  const { tag, sketchline, talkbase } = await world(page)
  const name = `E2E 막힌 직무 ${tag}`
  const res = await page.request.post('/api/directory/job-roles', {
    data: { name, cia: { c: 1, i: 1, a: 1 }, extra: { account: [{ softwareId: sketchline.id, planId: null }, { softwareId: talkbase.id, planId: null }] } },
  })
  expect(res.status()).toBe(400)
  expect(((await res.json()) as { message: string }).message).toContain('전사 공통')
  // 받을 곳이 없는 모듈 몫도 막는다
  const unknown = await page.request.post('/api/directory/job-roles', { data: { name, cia: { c: 1, i: 1, a: 1 }, extra: { cost: [] } } })
  expect(unknown.status()).toBe(400)
  const roles = (await (await page.request.get('/api/directory/job-roles')).json()) as { name: string }[]
  expect(roles.map((r) => r.name)).not.toContain(name)
})

test('390px — 직무 추가 칸에 기본 라이선스가 있어도 옆으로 밀리지 않는다', async ({ page }) => {
  await world(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/ko/settings/job-roles?new=1')
  await expect(page.getByRole('group', { name: /기본 라이선스/ })).toBeVisible()
  expect(await overflowsX(page)).toBe(false)
})
