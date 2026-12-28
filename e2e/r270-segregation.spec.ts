import { expect, test, type Page } from '@playwright/test'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@prisma/client'
import { ADMIN, ensureAdminPerson, uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-270 — 반기 "직무 분리 보완 검토" 줄(03-flows 26 "직무 분리 보완 검토 줄", 03-decisions 13-318, ISMS-P 2.2.2).
 * - 완료 창: 값 줄 "최고 관리자 n명 · YYYY년 상/하반기", 동작 종류 · 건수 표(자기 요청 처리 1건 이상이면 숫자만 주황)
 * - 검토자 선택 칸: 재직 · 휴직 임직원 "이름 · 소속", 기록하는 본인은 선택 불가(title), 비우면 저장 안 됨
 * - 최고 관리자가 둘 이상이면 처리자 열 · 다른 최고 관리자 미리 선택
 * 건수 규칙(종류 · 반기 범위 · 자기 요청 판정 · 검토자 막기)은 DB 테스트 `tests/app/segregation-review.db.test.ts` 가 본다.
 * 기능 "직무 분리 보완 검토" 는 저장 api 로 켜고 끝에서 다시 끈다. 이름은 지어낸 값. 캡처는 `SHOT_DIR` 이 있을 때만(docs/review/captures/r270/).
 */
test.describe.configure({ mode: 'serial' })
test.use({ deviceScaleFactor: 2 })

const db = () => new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) })
const SECOND = 'e2e-r270-second'

async function shot(page: Page, name: string) {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true })
}

async function feature(page: Page, on: boolean) {
  const r = await page.request.put('/api/settings/features', { data: { id: 'segregation-review', on, reason: '테스트 — 직무 분리 보완 검토' } })
  expect(r.status()).toBe(200)
}

async function dark(page: Page) {
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(23, 24, 28)')
}

/** 한국 날짜의 반기 `YYYY-Hn` 과 그 앞 반기 */
const kstNow = () => new Date(Date.now() + 9 * 3600_000)
const halfOf = (d: Date) => `${d.getUTCFullYear()}-H${d.getUTCMonth() < 6 ? 1 : 2}`
const prevHalf = (h: string) => (h.endsWith('H2') ? `${h.slice(0, 4)}-H1` : `${Number(h.slice(0, 4)) - 1}-H2`)

test.afterAll(async ({ browser }) => {
  const page = await browser.newPage({ baseURL: 'http://localhost:3000', storageState: 'e2e/.auth/state.json' })
  await feature(page, false)
  await page.close()
  const c = db()
  await c.user.deleteMany({ where: { id: SECOND } })
  await c.$disconnect()
})

test('관리자 — 직무 분리 보완 검토 완료 창 · 검토자 선택 · 처리자 열 (R-270)', async ({ page }) => {
  test.setTimeout(180_000)
  const errors = watchErrors(page)
  const tag = uniqueTag(5)
  const half = halfOf(kstNow())
  const c = db()
  try {
    await page.goto('/ko/settings/checks')
    await feature(page, true)
    const meName = await ensureAdminPerson(page)
    const admin = await c.user.findFirstOrThrow({ where: { email: { equals: ADMIN.email, mode: 'insensitive' } } })
    // 이번 반기 줄이 열리도록 — 지난 반기는 마친 것으로, 이번 반기 기록은 지운다(이 업무만)
    await c.periodicCheck.deleteMany({ where: { task: 'SEGREGATION_REVIEW' } })
    await c.user.deleteMany({ where: { id: SECOND } })
    await c.periodicCheck.create({ data: { task: 'SEGREGATION_REVIEW', period: prevHalf(half), result: 'OK', checkedBy: admin.id } })
    // 이번 반기의 최고 관리자 동작 — 폐기 2 · 자기 요청 처리 1(관리자 본인 요청을 본인이 승인)
    const at = new Date(Date.now() - 60_000)
    const cls = await c.classification.create({ data: { level: 1, name: `직무 분리 ${tag}`, code: `S${tag.slice(0, 3).toUpperCase()}` } })
    const asset = await c.asset.create({ data: { assetNo: `SG-${tag}-01`, name: '가상 노트북', classId: cls.id } })
    await c.assetEvent.createMany({ data: [
      { assetId: asset.id, type: 'DISPOSE', actorId: admin.id, occurredAt: at },
      { assetId: asset.id, type: 'DISPOSE', actorId: admin.id, occurredAt: at },
    ] })
    const sw = await c.software.create({ data: { name: `가상 메신저 ${tag}`, type: 'SAAS' } })
    const req = await c.accountRequest.create({ data: { softwareId: sw.id, personId: admin.personId!, kind: 'ASSIGN', requestedBy: admin.id, status: 'DONE', handledBy: admin.id, handledAt: at } })
    // 승인 기록 — 변경 이력에 요청 id 가 남는다(modules/account markOf)
    await c.changeLog.create({ data: { entity: 'software_account', entityId: req.id, type: 'ACCOUNT_ASSIGN', label: sw.name, action: 'CREATE', after: { requestId: req.id }, actorId: admin.id, at } })
    // 검토자 후보
    const org = await c.org.create({ data: { name: `정보보호팀 ${tag}` } })
    const reviewer = await c.person.create({ data: { name: `나검토 ${tag}`, email: `r270-${tag}@example.com`, orgId: org.id } })

    await page.setViewportSize({ width: 1280, height: 900 })
    await page.goto('/ko/settings/checks')
    const row = page.locator('tr[data-task="SEGREGATION_REVIEW"]').first()
    await expect(row.locator('th.checks__task')).toHaveText('직무 분리 보완 검토')
    // 목록 링크는 질문 R270-1 답 뒤 — 지금은 없다
    await expect(row.locator('a.checks__link')).toHaveCount(0)
    await row.getByRole('button', { name: '완료 기록' }).click()
    const dlg = page.getByRole('dialog', { name: /직무 분리 보완 검토 · .* 완료 기록/ })
    await expect(dlg).toBeVisible()
    const n = await c.user.count({ where: { role: 'SUPERADMIN' } })
    await expect(dlg.locator('.log-review__auto-line').first()).toHaveText(`최고 관리자 ${n}명 · ${half.slice(0, 4)}년 ${half.endsWith('H1') ? '상반기' : '하반기'}`)
    const table = dlg.locator('.log-review__auto-table')
    await expect(table.locator('caption')).toHaveText('최고 관리자 전용 동작(자동)')
    if (n === 1) {
      await expect(table.locator('thead th')).toHaveText(['동작 종류', '건수', '목록'])
      await expect(table.locator('tbody tr td:first-child')).toHaveText(['폐기', '권한 변경', '퇴사 처리', '파기', '가져오기 취소', '자기 요청 처리'])
    }
    // "보기 →"(13-356) — 종류마다 그 기록이 남는 화면을 새 창으로
    const [y, h] = [half.slice(0, 4), half.slice(-1)]
    const range = h === '1' ? `from=${y}-01-01&to=${y}-06-30` : `from=${y}-07-01&to=${y}-12-31`
    const hrefOf = (kind: string) => table.locator('tbody tr', { hasText: kind }).first().getByRole('link', { name: '보기 →' })
    await expect(hrefOf('폐기')).toHaveAttribute('href', `/ko/disposed?${range}`)
    await expect(hrefOf('권한 변경')).toHaveAttribute('href', `/ko/admin/log?work=PERMISSION&${range}`)
    await expect(hrefOf('퇴사 처리')).toHaveAttribute('href', `/ko/settings/changes?entity=person&${range}&work=LEFT`)
    await expect(hrefOf('파기')).toHaveAttribute('href', `/ko/settings/changes?entity=person&${range}&work=PURGE`)
    await expect(hrefOf('가져오기 취소')).toHaveAttribute('href', `/ko/settings/changes?entity=import_batch&${range}&work=IMPORT_REVERT`)
    await expect(hrefOf('자기 요청 처리')).toHaveAttribute('href', `/ko/settings/changes?${range}&work=SELF_REQUEST`)
    await expect(hrefOf('폐기')).toHaveAttribute('target', '_blank')
    // 자기 요청 처리 1건 이상 — 숫자만 주황
    const self = table.locator('tbody tr', { hasText: '자기 요청 처리' }).locator('.is-warn').first()
    await expect(self).toBeVisible()
    // 검토자 — 검색형 한 사람 칸(13-362). 비어 있으면 "선택", 본인은 후보에 없다
    const pick = dlg.locator(`.pick__value[id$="-reviewer"]`)
    await expect(pick).toHaveText('선택')
    await pick.click()
    await dlg.locator('input.pick__search').fill(meName)
    await expect(dlg.locator(`[role="option"][data-id="${admin.personId}"]`)).toHaveCount(0)
    await dlg.locator('input.pick__search').fill(`나검토 ${tag}`)
    const cand = dlg.locator(`[role="option"][data-id="${reviewer.id}"]`)
    await expect(cand).toContainText(`나검토 ${tag}`)
    await expect(cand).toContainText(`정보보호팀 ${tag}`)
    await shot(page, 'dialog-light-1280')
    await dark(page)
    await shot(page, 'dialog-dark-1280')
    await page.evaluate(() => { delete document.documentElement.dataset.theme })
    // 비우고 저장하면 막힌다 — 검색을 닫고(Esc 는 검색만 닫는다) 저장
    await dlg.locator('input.pick__search').press('Escape')
    await expect(dlg).toBeVisible()
    await dlg.getByRole('button', { name: '저장' }).click()
    await expect(dlg.getByRole('alert')).toHaveText('검토자를 선택해 주십시오.')
    await dlg.getByRole('button', { name: '취소' }).click()

    // 최고 관리자가 둘 — 처리자 열 · 다른 최고 관리자 미리 선택
    await c.user.create({ data: { id: SECOND, name: `나검토 ${tag}`, email: `r270-${tag}@example.com`, role: 'SUPERADMIN', personId: reviewer.id } })
    await page.reload()
    await page.locator('tr[data-task="SEGREGATION_REVIEW"]').first().getByRole('button', { name: '완료 기록' }).click()
    await expect(table.locator('thead th')).toHaveText(['동작 종류', '처리자', '건수', '목록'])
    await expect(pick).toHaveText(new RegExp(`나검토 ${tag}`))
    await expect(table.locator('tbody tr', { hasText: '파기' }).locator('td').nth(1)).toHaveText('—')
    await shot(page, 'dialog-two-light-1280')
    await dark(page)
    await shot(page, 'dialog-two-dark-1280')
    await page.evaluate(() => { delete document.documentElement.dataset.theme })

    await dlg.getByRole('button', { name: '저장' }).click()
    await expect(dlg).toBeHidden()
    const saved = await c.periodicCheck.findUniqueOrThrow({ where: { task_period: { task: 'SEGREGATION_REVIEW', period: half } } })
    expect(saved.reviewerId).toBe(reviewer.id)
    await expect(page.locator('tr[data-task="SEGREGATION_REVIEW"]').first().getByRole('button', { name: '완료 기록' })).toHaveCount(0)

    // 주소 조건이 걸린 변경 이력 — 결과 문장 · "조건 해제"(13-356 ③). 조건 해제는 작업 조건만 풀고 기간은 그대로
    const halfWord = `${y}년 ${h === '1' ? '상반기' : '하반기'}`
    await page.goto(`/ko/settings/changes?${range}&work=SELF_REQUEST`)
    const cond = page.locator('.work-condition')
    await expect(cond).toContainText(new RegExp(`^자기 요청 처리만 · ${halfWord} · [1-9][\\d,]*건`))
    await expect(cond.locator('span')).toHaveAttribute('title', /^\d{4}\/\d{2}\/\d{2} ~ \d{4}\/\d{2}\/\d{2}$/)
    await expect(page.locator('.changes__table tbody')).toContainText(`가상 메신저 ${tag}`)
    await shot(page, 'changes-light-1280')
    await dark(page)
    await shot(page, 'changes-dark-1280')
    await page.evaluate(() => { delete document.documentElement.dataset.theme })
    await cond.getByRole('link', { name: '조건 해제' }).click()
    await expect(page).toHaveURL(new RegExp(`/ko/settings/changes\\?${range}$`))
    await expect(page.locator('.work-condition')).toHaveCount(0)
    await expect(page.locator('#from')).toHaveValue(range.slice(5, 15).replaceAll('-', '/'))
    await expect(page.locator('#to')).toHaveValue(range.slice(-10).replaceAll('-', '/'))
    // 권한 변경 기록 — 주소의 기간 조건, 필터 칸 없음
    await page.goto(`/ko/admin/log?work=PERMISSION&${range}`)
    await expect(page.locator('.work-condition')).toContainText(new RegExp(`^권한 변경만 · ${halfWord} · [\\d,]+건`))
    await shot(page, 'permission-log-light-1280')
    await page.locator('.work-condition').getByRole('link', { name: '조건 해제' }).click()
    await expect(page).toHaveURL(/\/ko\/admin\/log$/)
    expect(errors).toEqual([])
  } finally {
    await c.$disconnect()
  }
})
