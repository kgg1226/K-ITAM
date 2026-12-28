import { expect, test, type Page } from '@playwright/test'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@prisma/client'
import { clearDueSoon, overflowsX, watchErrors } from './helpers'
import { kstToday, shiftDays } from '@/core/domain/day'
import { showDate } from '@/core/ui/date'

/**
 * 리뷰 R-254 — 외부 인력 고용 형태 · 소속 업체 · 종료 예정일(03-flows 39, 03-decisions 13-300, 기준 그림 external-staff-1222 1안).
 * ① 임직원 목록 이름 칸 끝 "외부"(지나면 주황) · 상태 필터 "외부 인력 · 종료 지남" ② 상세 머리 고용 형태 · 종료 예정 + 남은 날
 * ③ 정보 수정에서 임직원으로 바꾸면 업체 · 종료일이 비고 이력이 남음 ④ 대시보드 곧 만료 "외부 인력" 줄 · 오늘 할 일 "외부 인력 종료 n".
 * 사람은 이 테스트가 만들고, 끝에 임직원으로 돌려 다른 테스트의 대시보드에 남지 않게 한다(행은 지우지 않는다 — 이력이 가리킨다).
 * 이름 · 업체는 지어낸 것, 메일은 example.com 만(13-150). 캡처는 `SHOT_DIR` 이 있을 때만.
 */

const db = () => new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) })
const shot = async (page: Page, name: string) => {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true })
}
const dark = async (page: Page) => {
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(23, 24, 28)')
}

test('외부 인력 — 목록 태그 · 필터 · 상세 · 정보 수정 · 대시보드 (R-254)', async ({ page }) => {
  test.setTimeout(120_000)
  const errors = watchErrors(page)
  const c = db()
  const tag = Date.now().toString(36)
  const today = kstToday()
  const made: string[] = []
  const add = async (key: string, name: string, body: Record<string, unknown>) => {
    const res = await page.request.post('/api/directory/people', {
      data: { email: `r254-${key}-${tag}@example.com`, name: `${name}${tag.slice(-3)}`, orgId: null, jobRoleId: null, ...body },
    })
    expect(res.status(), await res.text()).toBe(201)
    const p = (await res.json()) as { id: string; name: string }
    made.push(p.id)
    return p
  }
  await clearDueSoon(page)
  try {
    const soon = await add('soon', '서하은', { employment: 'EXTERNAL', vendor: '예시파트너스', endsOn: shiftDays(today, 10) })
    const ended = await add('ended', '윤도겸', { employment: 'EXTERNAL', vendor: '샘플테크', endsOn: shiftDays(today, -3) })
    const staff = await add('staff', '문가온', {})

    // ① 목록 — 이름 칸 끝 "외부", 지난 사람은 주황(tag--late), 임직원은 태그 없음
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.goto('/ko/people?status=EXTERNAL')
    const row = (name: string) => page.locator('.people__table tbody tr').filter({ has: page.getByRole('link', { name, exact: true }) })
    await expect(row(soon.name).locator('.people__ext')).toHaveText('외부')
    await expect(row(soon.name).locator('.people__ext')).toHaveClass(/tag--quiet/)
    await expect(row(soon.name).locator('.people__ext')).toHaveAttribute('title', `종료 예정 ${showDate(shiftDays(today, 10))}`)
    await expect(row(ended.name).locator('.people__ext')).toHaveClass(/tag--late/)
    await expect(row(staff.name)).toHaveCount(0)
    await expect(page.locator('#status')).toHaveValue('EXTERNAL')
    await shot(page, 'people-external-1280-light')
    await dark(page)
    await shot(page, 'people-external-1280-dark')

    // 종료 지남 — 지난 사람만
    await page.goto('/ko/people?status=EXTERNAL_ENDED')
    await expect(row(ended.name)).toHaveCount(1)
    await expect(row(soon.name)).toHaveCount(0)
    // 상태 선택 칸에서 고르면 곧바로 거른다
    await page.locator('#status').selectOption('EXTERNAL')
    await expect(page).toHaveURL(/status=EXTERNAL(&|$)/)
    await expect(row(soon.name)).toHaveCount(1)

    // ② 상세 — 머리 "외부" 태그 · 고용 형태 · 종료 예정 + 남은 날
    await page.goto(`/ko/people/${soon.id}`)
    await expect(page.locator('.person__emp')).toHaveText('고용 형태 외부 인력 · 예시파트너스')
    await expect(page.locator('.person__ends')).toHaveText(`종료 예정 ${showDate(shiftDays(today, 10))} 10일 남음`)
    await expect(page.locator('h1 .tag--quiet', { hasText: '외부' })).toHaveCount(1)
    await shot(page, 'person-external-1280-light')
    await page.goto(`/ko/people/${ended.id}`)
    await expect(page.locator('.person__ends .person__warn')).toHaveText('3일 지남')
    await page.goto(`/ko/people/${staff.id}`)
    await expect(page.locator('.person__emp')).toHaveText('고용 형태 임직원')
    await expect(page.locator('.person__ends')).toHaveCount(0)

    // ④ 대시보드 — 곧 만료 "외부 인력" 줄(누르면 상세), 오늘 할 일 "외부 인력 종료 n"
    await page.goto('/ko')
    const soonRow = page.locator('.soon-card__table tbody tr').filter({ hasText: `${ended.name} · 샘플테크` })
    await expect(soonRow.locator('.soon-card__kind')).toHaveText('외부 인력')
    await expect(soonRow.locator('.soon-card__days')).toHaveText('3일 지남')
    await expect(soonRow.getByRole('link')).toHaveAttribute('href', `/ko/people/${ended.id}`)
    const card = page.getByRole('link', { name: /^\d+ 외부 인력 종료 / })
    await expect(card).toHaveAttribute('href', '/ko/people?status=EXTERNAL_ENDED')
    await expect(card.locator('.today-card__num')).toHaveClass(/is-warn/)
    await shot(page, 'dashboard-external-1280-light')

    // 390px — 가로 넘침 없음
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/ko/people?status=EXTERNAL')
    await expect(row(soon.name).locator('.people__ext')).toBeVisible()
    expect(await overflowsX(page)).toBe(false)
    await shot(page, 'people-external-390-light')
    await page.goto(`/ko/people/${soon.id}`)
    expect(await overflowsX(page)).toBe(false)

    // ③ 정보 수정 — 임직원으로 바꾸면 업체 · 종료일 칸이 닫히고, 저장하면 비고, 이력이 남는다
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.goto(`/ko/people/${soon.id}?edit=1`)
    await expect(page.locator('#person-edit-vendor')).toHaveValue('예시파트너스')
    await page.locator('#person-edit-employment').selectOption('EMPLOYEE')
    await expect(page.locator('#person-edit-vendor')).toHaveCount(0)
    await page.getByRole('button', { name: '저장' }).click()
    await expect(page.locator('.person__emp')).toHaveText('고용 형태 임직원')
    const row1 = await c.person.findUniqueOrThrow({ where: { id: soon.id } })
    expect({ e: row1.employment, v: row1.vendor, d: row1.endsOn }).toEqual({ e: 'EMPLOYEE', v: null, d: null })
    expect(await c.changeLog.count({ where: { entityId: soon.id, type: 'PERSON_UPDATE' } })).toBe(1)

    expect(errors).toEqual([])
  } finally {
    // 다른 테스트의 대시보드에 남지 않게 임직원으로 돌린다
    await c.person.updateMany({ where: { id: { in: made } }, data: { employment: 'EMPLOYEE', vendor: null, endsOn: null } })
    await c.$disconnect()
  }
})
