import { expect, test, type Page } from '@playwright/test'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@prisma/client'
import { uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-274 — 인터넷 접속 통제 대상 PC 자동 식별 · 분기 확인(03-flows 26 "인터넷 접속 통제 확인 줄", 03-decisions 13-322, ISMS-P 2.6.7).
 * - 관리자 설정 › 접속 보안: "인터넷 접속 통제" 구획 — 체크 칸 둘 · 칸마다 자동값 "n명 · 단말 m대" · 변경 사유 · 저장
 * - 자산 목록: 대상 PC 이름 뒤 무채색 태그 "인터넷 통제"(title 대상 이유), "표시" 칸 값 "인터넷 통제"
 * - 정기 점검 분기 줄: 완료 창 자동 줄 "대상 n명 · 단말 m대 · 단말 없음 k명" · 자산번호 · 자산 · 사용자 · 대상 이유 · 이상 유무 · 메모
 * - 이상 있음으로 완료하면 그 PC 의 태그가 주황
 * 대상 규칙(퇴사 · 공용 · 폐기 · 로그인 막힘 · 숨김 · 기능 꺼짐)은 DB 테스트 `tests/app/internet-control.db.test.ts` 가 본다.
 * 기능 "인터넷 접속 통제" 는 저장 api 로 켜고 끝에서 기준 · 기능을 다시 끈다. 이름은 지어낸 값. 캡처는 `SHOT_DIR` 이 있을 때만(docs/review/captures/r274/).
 */
test.describe.configure({ mode: 'serial' })
test.use({ deviceScaleFactor: 2 })

const db = () => new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) })

async function shot(page: Page, name: string) {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true })
}

async function feature(page: Page, on: boolean) {
  const r = await page.request.put('/api/settings/features', { data: { id: 'internet-control', on, reason: '테스트 — 인터넷 접속 통제' } })
  expect(r.status()).toBe(200)
}

async function theme(page: Page, t: 'light' | 'dark', width: number) {
  await page.setViewportSize({ width, height: 900 })
  if (t === 'dark') {
    await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
    await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(23, 24, 28)')
  }
}

test.afterAll(async ({ browser }) => {
  const page = await browser.newPage({ baseURL: 'http://localhost:3000', storageState: 'e2e/.auth/state.json' })
  await page.request.put('/api/settings/internet-control', { data: { keyRoles: false, exporters: false, reason: '테스트 끝' } })
  await feature(page, false)
  await page.close()
})

test('관리자 — 대상 기준 저장 · 목록 태그 · 표시 필터 · 분기 확인 완료 창 · 이상 있음이면 주황 (R-274)', async ({ page }) => {
  test.setTimeout(180_000)
  const errors = watchErrors(page)
  const tag = uniqueTag(5)
  const letters = () => Array.from({ length: 3 }, () => String.fromCharCode(65 + Math.floor(Math.random() * 26))).join('')
  const c = db()
  // 캡처는 이 테스트가 만든 대상만 보여야 한다 — 지난 회차의 PC 를 폐기하고 이 업무 기록을 치운다(이 테스트가 만든 것만)
  await c.asset.updateMany({ where: { assetNo: { startsWith: 'IC-' } }, data: { opStatus: 'DISPOSED', holderId: null } })
  await c.periodicCheck.deleteMany({ where: { task: 'INTERNET_CONTROL_REVIEW' } })
  const ids: Record<string, string> = {}
  let lackId = ''
  try {
    const ops = await c.jobRole.create({ data: { name: `서버 운영 ${tag}`, ciaC: 3, ciaI: 3, ciaA: 3 } })
    const desk = await c.jobRole.create({ data: { name: `안내 ${tag}`, ciaC: 1, ciaI: 1, ciaA: 1 } })
    const a = await c.person.create({ data: { email: `haneul.${tag}@example.com`, name: '김하늘', jobRoleId: ops.id } })
    // 다른 테스트도 '이서준' 을 만든다 — 줄은 이름이 아니라 이 사람의 상세 주소로 찾는다
    lackId = (await c.person.create({ data: { email: `seojun.${tag}@example.com`, name: '이서준', jobRoleId: ops.id } })).id
    const b = await c.person.create({ data: { email: `jiwoo.${tag}@example.com`, name: '박지우', jobRoleId: desk.id } })
    const nb = await c.classification.create({ data: { name: `노트북 ${tag}`, code: `N${letters()}`, level: 1 } })
    await c.attrDef.create({ data: { classId: nb.id, key: 'disk_enc', label: '디스크 암호화', type: 'boolean', order: 1 } })
    const rows = [
      { assetNo: `IC-${tag}-01`, name: '김하늘 노트북', classId: nb.id, opStatus: 'IN_USE' as const, holderId: a.id },
      { assetNo: `IC-${tag}-02`, name: '박지우 노트북', classId: nb.id, opStatus: 'IN_USE' as const, holderId: b.id },
    ]
    for (const r of rows) ids[r.assetNo] = (await c.asset.create({ data: r })).id
  } finally {
    await c.$disconnect()
  }

  // 기능이 꺼져 있으면 구획 · 줄이 없다
  await page.goto('/ko/settings/ip')
  await expect(page.locator('#internet-control')).toHaveCount(0)
  await feature(page, true)

  // 접속 보안 — 구획 · 자동값(꺼진 기준도 센다) · 저장
  await page.goto('/ko/settings/ip')
  await theme(page, 'light', 1280)
  const sec = page.locator('#internet-control')
  await expect(sec.getByRole('heading', { name: '인터넷 접속 통제' })).toBeVisible()
  const key = sec.getByRole('checkbox', { name: '1등급 직무' })
  await expect(key).not.toBeChecked()
  await expect(sec.locator('.ip-guard__ic-row', { hasText: '1등급 직무' }).locator('a')).toHaveText(/^\d+명 · 단말 \d+대$/)
  await expect(sec.locator('.ip-guard__ic-row', { hasText: '1등급 직무' }).locator('a')).toHaveAttribute('href', /mark=internet/)
  await key.check()
  const save = sec.getByRole('button', { name: '저장' })
  await expect(save).toBeDisabled()
  await sec.getByLabel('변경 사유').fill('ISMS-P 2.6.7 대상 지정')
  await shot(page, 'settings-light-1280')
  await save.click()
  await expect(sec.getByRole('status')).toBeVisible()
  await expect(key).toBeChecked()

  // 자산 목록 — 대상 PC 이름 뒤 태그, "표시: 인터넷 통제"
  await page.goto(`/ko/assets?mark=internet&q=IC-${tag}`)
  await theme(page, 'light', 1280)
  await expect(page.locator('select#mark option[value="internet"]')).toHaveText('인터넷 통제')
  const listed = page.locator('tbody tr', { hasText: `IC-${tag}-` })
  await expect(listed).toHaveCount(1)
  const t1 = listed.first().locator('.tag', { hasText: '인터넷 통제' })
  await expect(t1).toHaveAttribute('title', '1등급 직무')
  await expect(t1).not.toHaveClass(/tag--late/)
  await shot(page, 'list-light-1280')

  // 정기 점검 분기 줄 — 링크 · 완료 창
  await page.goto('/ko/settings/checks')
  await theme(page, 'light', 1280)
  const row = page.locator('tr[data-task="INTERNET_CONTROL_REVIEW"]').first()
  await expect(row.locator('th.checks__task')).toHaveText('인터넷 접속 통제 확인')
  await expect(row.getByRole('link', { name: /→/ })).toHaveAttribute('href', /mark=internet/)
  await shot(page, 'checks-light-1280')
  await row.getByRole('button', { name: '완료 기록' }).click()
  const dlg = page.getByRole('dialog', { name: /인터넷 접속 통제 확인 · .* 완료 기록/ })
  await expect(dlg).toBeVisible()
  await expect(dlg.locator('.log-review__auto-line')).toContainText(/대상 \d+명 · 단말 \d+대 · 단말 없음 \d+명/)
  // "단말 없음 k명" — 숫자 자체가 펼침 버튼, 처음엔 접힘. 펼치면 이름 · 조직 · 대상 이유, 이름은 임직원 상세 새 탭(13-358)
  const toggle = dlg.locator('.log-review__auto-line').getByRole('button', { name: /^\d+명/ })
  await expect(toggle).toHaveClass(/is-warn/)
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  const peopleBox = dlg.locator('.log-review__people')
  await expect(peopleBox).toBeHidden()
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
  await expect(peopleBox).toBeVisible()
  await expect(peopleBox.locator('thead th')).toHaveText(['이름', '조직', '대상 이유'])
  const lacking = peopleBox.locator('tbody tr', { has: page.locator(`a[href$="/people/${lackId}"]`) })
  await expect(lacking).toHaveCount(1)
  await expect(lacking.locator('td').nth(2).locator('.tag')).toHaveText('1등급 직무')
  const personLink = lacking.getByRole('link', { name: '이서준' })
  await expect(personLink).toHaveAttribute('target', '_blank')
  await expect(personLink).toHaveAttribute('href', /\/people\/[0-9a-f-]+$/)
  await shot(page, 'dialog-people-light-1280')
  await theme(page, 'dark', 1280)
  await shot(page, 'dialog-people-dark-1280')
  await page.evaluate(() => { delete document.documentElement.dataset.theme })
  await toggle.click()
  await expect(peopleBox).toBeHidden()
  const items = dlg.locator('.log-review__items')
  await expect(items.locator('thead th')).toHaveText(['자산번호', '자산', '사용자', '대상 이유', '이상 유무', '메모'])
  const mine = items.locator(`tr[data-asset="IC-${tag}-01"]`)
  await expect(mine.locator('td').nth(2)).toHaveText('김하늘')
  await expect(mine.locator('td').nth(3)).toHaveText('1등급 직무')
  await mine.getByRole('radio', { name: '이상 있음' }).check()
  await mine.getByRole('textbox').fill('차단 정책 빠짐')
  await shot(page, 'dialog-light-1280')
  await theme(page, 'dark', 1280)
  await shot(page, 'dialog-dark-1280')
  await dlg.getByRole('textbox', { name: /메모/ }).last().fill('차단 정책 빠진 PC 1대 — 조치 요청')
  await dlg.getByRole('button', { name: '저장' }).click()
  await expect(dlg).toBeHidden()
  await expect(row.locator('.checks__counts')).toContainText('단말')

  // 이상 있음으로 남긴 PC 는 다음 완료까지 주황
  await page.goto(`/ko/assets?mark=internet&q=IC-${tag}`)
  await theme(page, 'light', 1280)
  await expect(page.locator('tbody tr', { hasText: `IC-${tag}-01` }).locator('.tag', { hasText: '인터넷 통제' })).toHaveClass(/tag--late/)
  await shot(page, 'list-issue-light-1280')
  await theme(page, 'dark', 1280)
  await shot(page, 'list-issue-dark-1280')
  await page.goto(`/ko/assets/${ids[`IC-${tag}-01`]}`)
  await theme(page, 'light', 1280)
  await expect(page.locator('.tag', { hasText: '인터넷 통제' }).first()).toHaveClass(/tag--late/)
  await shot(page, 'detail-light-1280')

  // 0명이면 무채색 일반 글자 · 누를 수 없음(13-358 ③) — 이서준에게 PC 를 배정하고 이 테스트의 완료 기록을 치워 완료 창을 다시 연다.
  // 공용 테스트 DB 에 다른 1등급 직무자가 남아 있으면 0명이 아니므로, 그때는 이서준이 목록에서 빠졌는지만 본다
  const c2 = db()
  try {
    const seojun = (await c2.person.findFirst({ where: { email: `seojun.${tag}@example.com` } }))!
    const nbClass = (await c2.asset.findUnique({ where: { id: ids[`IC-${tag}-01`] } }))!.classId!
    await c2.asset.create({ data: { assetNo: `IC-${tag}-03`, name: '이서준 노트북', classId: nbClass, opStatus: 'IN_USE', holderId: seojun.id } })
    await c2.periodicCheck.deleteMany({ where: { task: 'INTERNET_CONTROL_REVIEW' } })
  } finally {
    await c2.$disconnect()
  }
  await page.goto('/ko/settings/checks')
  const row2 = page.locator('tr[data-task="INTERNET_CONTROL_REVIEW"]').first()
  await row2.getByRole('button', { name: '완료 기록' }).click()
  const dlg2 = page.getByRole('dialog', { name: /인터넷 접속 통제 확인 · .* 완료 기록/ })
  const line2 = dlg2.locator('.log-review__auto-line')
  await expect(line2).toContainText(/단말 없음 \d+명/)
  if (/단말 없음 0명/.test((await line2.textContent()) ?? '')) {
    await expect(line2.getByRole('button')).toHaveCount(0)
    await expect(line2.locator('.is-warn')).toHaveCount(0)
    await expect(dlg2.locator('.log-review__people')).toHaveCount(0)
    await shot(page, 'dialog-zero-light-1280')
  } else {
    await line2.getByRole('button').click()
    await expect(dlg2.locator(`.log-review__people tbody a[href$="/people/${lackId}"]`)).toHaveCount(0)
  }
  await dlg2.getByRole('button', { name: '취소' }).click()

  expect(errors.filter((e) => !e.includes('409'))).toEqual([])
})
