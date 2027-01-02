import { expect, test, type Page } from '@playwright/test'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@prisma/client'
import { uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-272 — 무선 AP 템플릿 · 약한 설정 표시 · 반기 비인가 무선 점검 줄(03-flows 23 · 26 "무선 AP · 비인가 무선 점검 줄", 03-decisions 13-320, 2.6.5).
 * - 기본 속성 템플릿에 "무선 AP"(용도 · 암호화 방식 · 관리자 비밀번호)
 * - 자산 목록: 이름 뒤 주황 "약한 설정" 태그(title 에 약한 값), "표시" 칸 값 "약한 설정"
 * - 자산 상세: 머리 태그 + 약한 값 자체를 주황 글자로
 * - 정기 점검 반기 줄: 완료 창에 업무 · 외부인 · 합계 × 등록 AP · 약한 설정 표(약한 설정 1 이상은 주황 링크, 새 탭)
 * 집계 규칙(빈 값 · 폐기 · 용도 빈 AP · 기능 꺼짐)은 DB 테스트 `tests/app/wireless-check.db.test.ts` 가 본다.
 * 기능 "무선 AP 점검" 은 저장 api 로 켜고 끝에서 다시 끈다. 이름은 지어낸 값, 제조사 이름은 쓰지 않는다. 캡처는 `SHOT_DIR` 이 있을 때만(docs/review/captures/r272/).
 */
test.describe.configure({ mode: 'serial' })
test.use({ deviceScaleFactor: 2 })

const db = () => new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) })

async function shot(page: Page, name: string) {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true })
}

async function feature(page: Page, on: boolean) {
  const r = await page.request.put('/api/settings/features', { data: { id: 'wireless-check', on, reason: '테스트 — 무선 AP 점검' } })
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

test('관리자 — 무선 AP 템플릿 · 약한 설정 태그 · 표시 값 · 반기 점검 완료 창 (R-272)', async ({ page }) => {
  test.setTimeout(180_000)
  const errors = watchErrors(page)
  const tag = uniqueTag(5)
  const letters = () => Array.from({ length: 3 }, () => String.fromCharCode(65 + Math.floor(Math.random() * 26))).join('')
  const c = db()
  // 캡처는 이 테스트가 만든 AP 만 보여야 한다 — 지난 회차의 AP · 점검 기록을 먼저 치운다(이 테스트가 만든 이름 · 업무만)
  const names = ['본관 2층 AP', '회의실 AP', '로비 손님 AP', '창고 AP']
  await c.asset.updateMany({ where: { assetNo: { startsWith: 'AP-' }, name: { in: names } }, data: { opStatus: 'DISPOSED' } })
  await c.periodicCheck.deleteMany({ where: { task: 'WIRELESS_REVIEW' } })
  let classId = ''
  const ids: Record<string, string> = {}
  try {
    const top = await c.classification.create({ data: { name: `무선 AP ${tag}`, code: `W${letters()}`, level: 1 } })
    classId = top.id
    await c.attrDef.createMany({ data: [
      { classId: top.id, key: 'ap_use', label: '용도', type: 'select', options: ['업무', '외부인'], required: true, order: 1 },
      { classId: top.id, key: 'wifi_encryption', label: '암호화 방식', type: 'select', options: ['WPA3', 'WPA2-Enterprise', 'WPA2-Personal', 'WPA', 'WEP', '없음'], order: 2 },
      { classId: top.id, key: 'admin_pw', label: '관리자 비밀번호', type: 'select', options: ['변경함', '기본값'], order: 3 },
    ] })
    const rows = [
      { assetNo: `AP-${tag}-01`, name: names[0]!, attrs: { ap_use: '업무', wifi_encryption: 'WPA3', admin_pw: '변경함' } },
      { assetNo: `AP-${tag}-02`, name: names[1]!, attrs: { ap_use: '업무', wifi_encryption: 'WEP', admin_pw: '기본값' } },
      { assetNo: `AP-${tag}-03`, name: names[2]!, attrs: { ap_use: '외부인', wifi_encryption: 'WPA2-Personal', admin_pw: '기본값' } },
      { assetNo: `AP-${tag}-04`, name: names[3]!, attrs: { ap_use: '업무', wifi_encryption: 'WPA2-Enterprise', admin_pw: '변경함' } },
    ]
    for (const r of rows) ids[r.assetNo] = (await c.asset.create({ data: { ...r, classId: top.id } })).id
  } finally {
    await c.$disconnect()
  }
  const wep = ids[`AP-${tag}-02`]!

  // 기본 속성 템플릿 — "무선 AP" 가 있다(이 분류에 이미 세 칸이 있어 모두 "이미 있음")
  await page.goto(`/ko/settings/classification?class=${classId}`)
  await page.getByRole('button', { name: /기본 속성 템플릿/ }).first().click()
  const tpl = page.getByRole('dialog', { name: '기본 속성 템플릿' })
  await tpl.getByRole('button', { name: '무선 AP', exact: true }).click()
  await expect(tpl.getByRole('button', { name: '무선 AP', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(tpl.getByText('3개 · 새로 추가할 수 있는 것 0개')).toBeVisible()
  await theme(page, 'light', 1280)
  await shot(page, 'template-light-1280')

  // 기능이 꺼져 있으면 태그 · 주황 글자 · 표시 값이 없다
  await page.goto(`/ko/assets/${wep}`)
  await expect(page.locator('.asset-page__weak')).toHaveCount(0)
  await expect(page.getByText('약한 설정', { exact: true })).toHaveCount(0)
  await page.goto('/ko/assets')
  await expect(page.locator('select#mark option[value="weak"]')).toHaveCount(0)

  await feature(page, true)
  // 상세 — 머리 태그(title 에 약한 값) · 약한 값만 주황 글자
  await page.goto(`/ko/assets/${wep}`)
  await theme(page, 'light', 1280)
  const head = page.locator('.tag.tag--late', { hasText: '약한 설정' })
  await expect(head).toHaveAttribute('title', '암호화 WEP · 관리자 비밀번호 기본값')
  await expect(page.locator('.asset-page__weak')).toHaveText(['WEP', '기본값'])
  await expect(page.locator('dt', { hasText: '용도' }).locator('xpath=following-sibling::dd[1]').locator('.asset-page__weak')).toHaveCount(0)
  expect(await page.locator('.asset-page__weak').first().evaluate((e) => getComputedStyle(e).color)).not.toBe(
    await page.locator('dt', { hasText: '용도' }).locator('xpath=following-sibling::dd[1]').evaluate((e) => getComputedStyle(e).color),
  )
  await shot(page, 'detail-light-1280')
  await theme(page, 'dark', 1280)
  await shot(page, 'detail-dark-1280')

  // 목록 — "표시: 약한 설정" 은 약한 AP 둘만, 이름 뒤 주황 태그
  await page.goto(`/ko/assets?mark=weak&q=AP-${tag}`)
  await theme(page, 'light', 1280)
  await expect(page.locator('select#mark')).toHaveValue('weak')
  const listed = page.locator('tbody tr', { hasText: `AP-${tag}-` })
  await expect(listed).toHaveCount(2)
  await expect(page.locator('tbody tr', { hasText: `AP-${tag}-03` }).locator('.tag--late')).toHaveAttribute('title', '관리자 비밀번호 기본값')
  await shot(page, 'list-weak-light-1280')
  await page.goto(`/ko/assets?q=AP-${tag}`)
  await expect(page.locator('tbody tr', { hasText: `AP-${tag}-` })).toHaveCount(4)
  await expect(page.locator('tbody tr', { hasText: `AP-${tag}-01` }).locator('.tag--late')).toHaveCount(0)

  // 정기 점검 반기 줄 — 줄 끝 링크 없음, 완료 창 표
  await page.goto('/ko/settings/checks')
  await theme(page, 'light', 1280)
  const row = page.locator('tr[data-task="WIRELESS_REVIEW"]').first()
  await expect(row.locator('th.checks__task')).toHaveText('비인가 무선 점검')
  await expect(row.getByRole('link', { name: /→/ })).toHaveCount(0)
  await shot(page, 'checks-light-1280')
  await row.getByRole('button', { name: '완료 기록' }).click()
  const dlg = page.getByRole('dialog', { name: /비인가 무선 점검 · .* 완료 기록/ })
  await expect(dlg).toBeVisible()
  const table = dlg.locator('.log-review__auto-table')
  await expect(table.locator('caption')).toHaveText('무선 AP 현황(자동)')
  await expect(table.locator('thead th')).toHaveText(['구분', '등록 AP', '약한 설정'])
  await expect(table.locator('tbody tr')).toHaveText([/업무\s*3\s*1/, /외부인\s*1\s*1/, /합계\s*4\s*2/])
  const weakLink = table.locator('tbody tr').nth(2).locator('a.is-warn')
  await expect(weakLink).toHaveText('2')
  await expect(weakLink).toHaveAttribute('target', '_blank')
  await expect(weakLink).toHaveAttribute('href', /mark=weak/)
  await shot(page, 'dialog-light-1280')
  await theme(page, 'dark', 1280)
  await shot(page, 'dialog-dark-1280')
  await dlg.getByRole('button', { name: '저장' }).click()
  await expect(dlg).toBeHidden()

  const c2 = db()
  try {
    const saved = await c2.periodicCheck.findFirstOrThrow({ where: { task: 'WIRELESS_REVIEW' }, orderBy: { checkedAt: 'desc' } })
    expect(saved.counts).toEqual({ aps: 4, weak: 2, workAps: 3, workWeak: 1, guestAps: 1, guestWeak: 1 })
  } finally {
    await c2.$disconnect()
  }

  expect(errors.filter((e) => !e.includes('409'))).toEqual([])
})
