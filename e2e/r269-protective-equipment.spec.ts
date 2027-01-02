import { expect, test, type Page } from '@playwright/test'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@prisma/client'
import { uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-269 — 보호설비 분류 · 분기 보호설비 점검 줄(03-flows 23 · 26 "보호설비 점검 줄", 03-decisions 13-317, 2.4.4).
 * - 기본 속성 템플릿에 "보호설비"(종류 · 설치 위치 · 용량 · 점검 주기 · 마지막 점검일)
 * - 자산 상세: 마지막 점검일 옆 주황 "n일 지남"(기능이 켜졌을 때만), 수정 화면은 입력 칸 없이 글자
 * - 정기 점검 분기 줄: 완료 창에 주기가 돌아온 설비만(자산번호 · 이름 · 종류 · 이상 유무 · 메모, 종류 칸 title 에 주기)
 * - 완료하면 그 설비의 마지막 점검일이 오늘로 바뀐다
 * 저장 규칙(대상 다시 읽기 · 대상 없음 · 원장 값 유지)은 DB 테스트 `tests/app/protective-equipment.db.test.ts` 가 본다.
 * 기능 "보호설비" 는 저장 api 로 켜고 끝에서 다시 끈다. 이름은 지어낸 값, 제조사 이름은 쓰지 않는다. 캡처는 `SHOT_DIR` 이 있을 때만(docs/review/captures/r269/).
 */
test.describe.configure({ mode: 'serial' })
test.use({ deviceScaleFactor: 2 })

const db = () => new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) })

async function shot(page: Page, name: string) {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true })
}

async function feature(page: Page, on: boolean) {
  const r = await page.request.put('/api/settings/features', { data: { id: 'protective-equipment', on, reason: '테스트 — 보호설비' } })
  expect(r.status()).toBe(200)
}

async function theme(page: Page, t: 'light' | 'dark', width: number) {
  await page.setViewportSize({ width, height: 900 })
  if (t === 'dark') {
    await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
    await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(23, 24, 28)')
  }
}

/** 한국 날짜 `YYYY-MM-DD` */
const kstDay = (d = new Date()) => new Date(d.getTime() + 9 * 3600_000).toISOString().slice(0, 10)
const shiftMonths = (day: string, n: number) => {
  const [y, m, dd] = day.split('-').map(Number) as [number, number, number]
  const t = new Date(Date.UTC(y, m - 1 + n, 1))
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate()
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}-${String(Math.min(dd, last)).padStart(2, '0')}`
}
const shiftDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)
const slash = (day: string) => day.replaceAll('-', '/')

test.afterAll(async ({ browser }) => {
  const page = await browser.newPage({ baseURL: 'http://localhost:3000', storageState: 'e2e/.auth/state.json' })
  await feature(page, false)
  await page.close()
})

test('관리자 — 보호설비 템플릿 · 상세 n일 지남 · 분기 점검 완료 창 · 마지막 점검일 갱신 (R-269)', async ({ page }) => {
  test.setTimeout(180_000)
  const errors = watchErrors(page)
  const tag = uniqueTag(5)
  const letters = () => Array.from({ length: 3 }, () => String.fromCharCode(65 + Math.floor(Math.random() * 26))).join('')
  const today = kstDay()
  // 반기 주기 · 지난 점검이 6개월 + 12일쯤 전. 달마다 날수가 달라 지난 날은 다음 점검일(지난 점검 + 6개월)에서 계산한다
  const upsLast = shiftDays(shiftMonths(today, -6), -12)
  const upsLate = (Date.parse(today) - Date.parse(shiftMonths(upsLast, 6))) / 86_400_000
  const c = db()
  // 캡처는 이 테스트가 만든 설비만 보여야 한다 — 지난 회차의 설비 · 점검 기록을 먼저 치운다(이 테스트가 만든 이름 · 업무만)
  await c.asset.updateMany({ where: { assetNo: { startsWith: 'FC-' }, name: { in: ['전산실 UPS-1', '항온항습기 A', '전산실 소화설비'] } }, data: { opStatus: 'DISPOSED' } })
  await c.periodicCheck.deleteMany({ where: { task: 'PROTECTIVE_EQUIPMENT_REVIEW' } })
  let classId = ''
  const ids: Record<string, string> = {}
  try {
    const top = await c.classification.create({ data: { name: `보호설비 ${tag}`, code: `P${letters()}`, level: 1 } })
    classId = top.id
    await c.attrDef.createMany({ data: [
      { classId: top.id, key: 'equip_kind', label: '종류', type: 'select', options: ['UPS', '항온항습', '화재감지', '소화', '누수감지', '비상발전기', '기타'], order: 1 },
      { classId: top.id, key: 'install_location', label: '설치 위치', type: 'text', order: 2 },
      { classId: top.id, key: 'capacity', label: '용량', type: 'text', order: 3 },
      { classId: top.id, key: 'inspect_cycle', label: '점검 주기', type: 'select', options: ['분기', '반기', '연 1회'], order: 4 },
      { classId: top.id, key: 'last_inspected', label: '마지막 점검일', type: 'date', order: 5 },
    ] })
    const rows = [
      { assetNo: `FC-${tag}-01`, name: '전산실 UPS-1', attrs: { equip_kind: 'UPS', install_location: '본사 2층 서버실', capacity: '10kVA', inspect_cycle: '반기', last_inspected: upsLast } },
      { assetNo: `FC-${tag}-02`, name: '항온항습기 A', attrs: { equip_kind: '항온항습', install_location: '본사 2층 서버실', capacity: '5RT', inspect_cycle: '분기' } },
      { assetNo: `FC-${tag}-03`, name: '전산실 소화설비', attrs: { equip_kind: '소화', install_location: '본사 2층 서버실', capacity: '청정 소화약제', inspect_cycle: '연 1회', last_inspected: today } },
    ]
    for (const r of rows) ids[r.assetNo] = (await c.asset.create({ data: { ...r, classId: top.id } })).id
  } finally {
    await c.$disconnect()
  }
  const ups = ids[`FC-${tag}-01`]!

  // 기본 속성 템플릿 — "보호설비" 가 있다
  await page.goto(`/ko/settings/classification?class=${classId}`)
  await page.getByRole('button', { name: /기본 속성 템플릿/ }).first().click()
  const tpl = page.getByRole('dialog', { name: '기본 속성 템플릿' })
  await tpl.getByRole('button', { name: '보호설비', exact: true }).click()
  await expect(tpl.getByRole('button', { name: '보호설비', exact: true })).toHaveAttribute('aria-pressed', 'true')
  // 이 분류에 이미 다섯 칸이 있어 모두 "이미 있음"
  await expect(tpl.getByText('5개 · 새로 추가할 수 있는 것 0개')).toBeVisible()
  for (const key of ['equip_kind', 'install_location', 'capacity', 'inspect_cycle', 'last_inspected']) await expect(tpl.getByRole('checkbox', { name: new RegExp(key) })).toBeDisabled()
  await theme(page, 'light', 1280)
  await shot(page, 'template-light-1280')

  // 기능이 꺼져 있으면 태그가 없다
  await page.goto(`/ko/assets/${ups}`)
  const lastDd = page.locator('dt', { hasText: '마지막 점검일' }).locator('xpath=following-sibling::dd[1]')
  await expect(lastDd).toContainText(slash(upsLast))
  await expect(lastDd).toHaveAttribute('title', '정기 점검 완료 기록')
  await expect(lastDd.locator('.tag--late')).toHaveCount(0)

  await feature(page, true)
  await page.goto(`/ko/assets/${ups}`)
  await theme(page, 'light', 1280)
  await expect(lastDd.locator('.tag--late')).toHaveText(`${upsLate}일 지남`)
  await shot(page, 'detail-light-1280')
  await theme(page, 'dark', 1280)
  await shot(page, 'detail-dark-1280')

  // 수정 화면 — 마지막 점검일은 입력 칸 없이 글자
  await page.goto(`/ko/assets/${ups}/edit`)
  await theme(page, 'light', 1280)
  const auto = page.locator('#attr-last_inspected')
  await expect(auto).toHaveText(slash(upsLast))
  await expect(auto).toHaveAttribute('title', '정기 점검 완료 기록')
  await expect(page.locator('input#attr-last_inspected')).toHaveCount(0)
  await shot(page, 'edit-light-1280')

  // 정기 점검 분기 줄 — 완료 창에 주기가 돌아온 두 대만(소화설비는 오늘 점검해 다음 해)
  await page.goto('/ko/settings/checks')
  await theme(page, 'light', 1280)
  const row = page.locator('tr[data-task="PROTECTIVE_EQUIPMENT_REVIEW"]').first()
  await expect(row.locator('th.checks__task')).toHaveText('보호설비 점검')
  await expect(row.getByRole('link', { name: '자산 목록 →' })).toBeVisible()
  await shot(page, 'checks-light-1280')
  await row.getByRole('button', { name: '완료 기록' }).click()
  const dlg = page.getByRole('dialog', { name: /보호설비 점검 · .* 완료 기록/ })
  await expect(dlg).toBeVisible()
  const table = dlg.locator('.log-review__items')
  await expect(table.locator('caption')).toHaveText('보호설비')
  await expect(table.locator('thead th')).toHaveText(['자산번호', '이름', '종류', '이상 유무', '메모'])
  const mine = table.locator(`tbody tr[data-asset^="FC-${tag}-"]`)
  await expect(mine).toHaveCount(2)
  const first = table.locator(`tbody tr[data-asset="FC-${tag}-01"]`)
  await expect(first.locator('td').nth(2)).toHaveText('UPS')
  await expect(first.locator('td').nth(2)).toHaveAttribute('title', '점검 주기 반기')
  await expect(table.locator(`tbody tr[data-asset="FC-${tag}-03"]`)).toHaveCount(0)

  // 항온항습기를 이상 있음으로 — 위 결과가 잠기고 메모가 있어야 저장된다
  const second = table.locator(`tbody tr[data-asset="FC-${tag}-02"]`)
  await second.getByRole('radio', { name: '이상 있음' }).check()
  await expect(dlg.locator('fieldset.log-review__seg-box')).toHaveAttribute('disabled', '')
  await second.getByRole('textbox').fill('필터 교체 필요')
  await shot(page, 'dialog-light-1280')
  await theme(page, 'dark', 1280)
  await shot(page, 'dialog-dark-1280')
  await dlg.getByRole('button', { name: '저장' }).click()
  await expect(dlg).toBeHidden()

  // 완료 줄 — "자산 n · 이상 있음 n", 마지막 점검일은 오늘로
  await theme(page, 'light', 1280)
  const doneRow = page.locator('tr[data-task="PROTECTIVE_EQUIPMENT_REVIEW"]').first()
  await expect(doneRow.locator('td.checks__state')).toContainText('자산 2 · 이상 있음 1')
  const c2 = db()
  try {
    const saved = await c2.periodicCheck.findFirstOrThrow({ where: { task: 'PROTECTIVE_EQUIPMENT_REVIEW' }, orderBy: { checkedAt: 'desc' } })
    expect(saved.result).toBe('ISSUE')
    const items = saved.items as { assetNo: string; kind: string; result: string; memo: string | null }[]
    expect(items.filter((i) => i.assetNo.startsWith(`FC-${tag}-`)).map((i) => [i.assetNo, i.kind, i.result, i.memo])).toEqual([
      [`FC-${tag}-01`, 'UPS', 'OK', null], [`FC-${tag}-02`, '항온항습', 'ISSUE', '필터 교체 필요'],
    ])
    const attrs = (await c2.asset.findUniqueOrThrow({ where: { id: ups } })).attrs as Record<string, unknown>
    expect(attrs.last_inspected).toBe(today)
  } finally {
    await c2.$disconnect()
  }
  await page.goto(`/ko/assets/${ups}`)
  await expect(lastDd).toContainText(slash(today))
  await expect(lastDd.locator('.tag--late')).toHaveCount(0)

  expect(errors.filter((e) => !e.includes('409'))).toEqual([])
})
