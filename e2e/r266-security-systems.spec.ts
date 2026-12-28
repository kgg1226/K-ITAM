import { expect, test, type Page } from '@playwright/test'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@prisma/client'
import { uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-266 — 보안시스템 표시 · 분기 보안시스템 정책 검토 줄(03-flows "보안시스템 정책 검토 줄", 03-decisions 13-314, 2.10.1).
 * - 분류 화면: 기능이 켜지면 "보안시스템" 체크(보조저장매체 옆), 하위 분류는 물려받아 켜진 채 잠김
 * - 정기 점검 분기 줄: 완료 창에 대상 자산 표(자산번호 · 이름 · 이상 유무 · 메모), 한 줄이라도 이상 있음이면 위 결과가 잠김
 * - 완료 줄: "자산 n · 이상 있음 n"
 * 저장 규칙(대상 다시 읽기 · 맞지 않으면 거절)은 DB 테스트 `tests/app/security-system-check.db.test.ts` 가 본다.
 * 기능 "보안시스템" 은 저장 api 로 켜고 끝에서 다시 끈다. 이름은 지어낸 값. 캡처는 `SHOT_DIR` 이 있을 때만(docs/review/captures/r266/).
 */
test.describe.configure({ mode: 'serial' })
test.use({ deviceScaleFactor: 2 })

const db = () => new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) })

async function shot(page: Page, name: string) {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true })
}

async function feature(page: Page, on: boolean) {
  const r = await page.request.put('/api/settings/features', { data: { id: 'security-systems', on, reason: '테스트 — 보안시스템' } })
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
  await feature(page, false)
  await page.close()
})

test('관리자 — 분류 보안시스템 표시, 정기 점검 자산 표 · 결과 잠김 · 완료 줄 (R-266)', async ({ page }) => {
  test.setTimeout(240_000)
  const errors = watchErrors(page)
  const tag = uniqueTag(5)
  // 분류 코드는 영문 대문자 2~4자(서버가 검사한다)
  const letters = () => Array.from({ length: 3 }, () => String.fromCharCode(65 + Math.floor(Math.random() * 26))).join('')
  const c = db()
  // 캡처는 이 테스트가 만든 줄만 보여야 한다 — 지난 회차가 켠 표시와 남긴 점검 기록을 먼저 되돌린다(이 테스트가 만든 이름 · 업무만)
  await c.classification.updateMany({ where: { name: { startsWith: '보안 장비 ' } }, data: { securitySystem: false } })
  await c.periodicCheck.deleteMany({ where: { task: 'SECURITY_SYSTEM_REVIEW' } })
  let topId = ''
  let fwId = ''
  try {
    const top = await c.classification.create({ data: { name: `보안 장비 ${tag}`, code: `Q${letters()}`, level: 1 } })
    const fw = await c.classification.create({ data: { name: `방화벽 ${tag}`, code: `F${letters()}`, level: 2, parentId: top.id } })
    topId = top.id
    fwId = fw.id
    await c.asset.createMany({ data: [
      { assetNo: `SEC-${tag}-01`, name: '본사 방화벽', classId: fw.id },
      { assetNo: `SEC-${tag}-02`, name: '웹 방화벽', classId: fw.id },
      { assetNo: `SEC-${tag}-03`, name: '침입 탐지 장비', classId: top.id },
    ] })
  } finally {
    await c.$disconnect()
  }

  // 기능이 꺼져 있으면 체크가 없다
  await page.goto(`/ko/settings/classification?class=${topId}`)
  await expect(page.getByRole('checkbox', { name: '보조저장매체' })).toBeVisible()
  await expect(page.getByRole('checkbox', { name: '보안시스템' })).toHaveCount(0)

  await feature(page, true)
  await page.goto(`/ko/settings/classification?class=${topId}`)
  await theme(page, 'light', 1280)
  const box = page.getByRole('checkbox', { name: '보안시스템' })
  await expect(box).not.toBeChecked()
  await expect(page.locator('label.class-edit__check', { hasText: '보안시스템' })).toHaveAttribute('title', '정기 점검 정책 검토 대상')
  await box.check()
  await page.getByRole('button', { name: '저장', exact: true }).click()
  await expect(page.getByText('저장했습니다.')).toBeVisible()
  await shot(page, 'class-light-1280')

  // 하위 분류는 물려받아 켜진 채 잠긴다
  await page.goto(`/ko/settings/classification?class=${fwId}`)
  await expect(page.getByRole('checkbox', { name: '보안시스템' })).toBeChecked()
  await expect(page.getByRole('checkbox', { name: '보안시스템' })).toBeDisabled()
  await theme(page, 'dark', 1280)
  await shot(page, 'class-child-dark-1280')

  // 정기 점검 분기 줄 — 완료 창 자산 표
  await page.goto('/ko/settings/checks')
  await theme(page, 'light', 1280)
  const row = page.locator('tr[data-task="SECURITY_SYSTEM_REVIEW"]').first()
  await expect(row.locator('th.checks__task')).toHaveText('보안시스템 정책 검토')
  await expect(row.getByRole('link', { name: '자산 목록 →' })).toBeVisible()
  await row.getByRole('button', { name: '완료 기록' }).click()
  const dlg = page.getByRole('dialog', { name: /보안시스템 정책 검토 · .* 완료 기록/ })
  await expect(dlg).toBeVisible()
  const table = dlg.locator('.log-review__items')
  await expect(table.locator('thead th')).toHaveText(['자산번호', '이름', '이상 유무', '메모'])
  const mine = table.locator(`tbody tr[data-asset^="SEC-${tag}-"]`)
  await expect(mine).toHaveCount(3)
  await shot(page, 'dialog-light-1280')

  // 한 줄을 이상 있음으로 — 위 결과가 이상 있음으로 잠기고, 메모 없이 저장하면 그 줄을 말한다
  const second = table.locator(`tbody tr[data-asset="SEC-${tag}-02"]`)
  await second.getByRole('radio', { name: '이상 있음' }).check()
  const main = dlg.locator('fieldset.log-review__seg-box')
  await expect(main).toHaveAttribute('disabled', '')
  await expect(main.getByRole('radio', { name: '이상 없음' })).toBeDisabled()
  await expect(main).toHaveAttribute('title', '이상 있음 줄이 있어 결과가 이상 있음으로 정해집니다')
  await expect(main.getByRole('radio', { name: '이상 있음' })).toBeChecked()
  await dlg.getByRole('button', { name: '저장' }).click()
  await expect(dlg.getByRole('alert')).toContainText(`SEC-${tag}-02 — 이상 있음이면 메모를 적어 주십시오.`)
  await second.getByRole('textbox').fill('허용 규칙 2건 정리 필요')
  await shot(page, 'dialog-issue-light-1280')
  await theme(page, 'dark', 1280)
  await shot(page, 'dialog-issue-dark-1280')
  await dlg.getByRole('button', { name: '저장' }).click()
  await expect(dlg).toBeHidden()

  // 저장한 기록 — 자산마다 결과 · 메모(완료 줄 "자산 n · 이상 있음 n" 은 DB 테스트가 본다)
  const c2 = db()
  try {
    const saved = await c2.periodicCheck.findFirstOrThrow({ where: { task: 'SECURITY_SYSTEM_REVIEW' } })
    expect(saved.result).toBe('ISSUE')
    const items = saved.items as { assetNo: string; result: string; memo: string | null }[]
    expect(items.filter((i) => i.assetNo.startsWith(`SEC-${tag}-`)).map((i) => [i.assetNo, i.result, i.memo])).toEqual([
      [`SEC-${tag}-01`, 'OK', null], [`SEC-${tag}-02`, 'ISSUE', '허용 규칙 2건 정리 필요'], [`SEC-${tag}-03`, 'OK', null],
    ])
  } finally {
    await c2.$disconnect()
  }

  expect(errors.filter((e) => !e.includes('409'))).toEqual([])
})
