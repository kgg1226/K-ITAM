import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { uniqueTag } from './helpers'

/**
 * 플랜 단가 기준 비용 화면(03-flows 13 "플랜 단가로 세는 비용", 03-decisions 13-74 · 13-121 ~ 13-126, 리뷰 R-38).
 * - 플랜 요약 표의 "월 환산" 칸 — 단가 플랜은 "좌석 n석 × 월 ₩x" 와 그 곱, 단가 없는 플랜은 "계약으로 셈"
 * - 단가 플랜을 덮는 계약 — 계약 탭에 "계약 ₩a · 단가로 센 값 ₩b · 차이 ₩c", 단가 없는 플랜이 섞이면 경고(13-122)
 * - 좌석 초과 경고 상자의 비용 문장 "그래도 할당하면 비용도 n석(월 ₩x)으로 셉니다"(13-88)
 * - 소프트웨어 등록 · 수정 칸의 기본 플랜(좌석 상한 · 좌석당 단가 · 단가 기준), 플랜을 처음 더할 때 기본 플랜 계정 옮기기(13-123)
 * 빈 DB 를 전제하지 않는다 — 자기가 만든 것만 본다. 사람 이름 · 메일은 지어낸 값이다.
 */

async function post<T>(page: Page, url: string, data: unknown): Promise<T | null> {
  const res = await page.request.post(url, { data })
  expect([200, 201, 204], `${url} ${res.status()}`).toContain(res.status())
  const text = await res.text()
  return text ? (JSON.parse(text) as T) : null
}

const tagOf = () => uniqueTag(7)

/** 한국 날짜 기준 이번 달 1일 · 그다음 해 같은 달 말일(12개월 계약) */
function thisYear(): { start: string; end: string } {
  const k = new Date(Date.now() + 9 * 3600_000)
  const y = k.getUTCFullYear()
  const m = k.getUTCMonth()
  const pad = (n: number) => String(n).padStart(2, '0')
  const last = new Date(Date.UTC(y + 1, m, 0)).getUTCDate()
  const endM = new Date(Date.UTC(y + 1, m - 1, 1))
  return { start: `${y}-${pad(m + 1)}-01`, end: `${endM.getUTCFullYear()}-${pad(endM.getUTCMonth() + 1)}-${pad(last)}` }
}

async function person(page: Page, tag: string, n: number) {
  const name = `단가 ${tag}-${n}`
  const p = (await post<{ id: string }>(page, '/api/directory/people', {
    email: `e2e-plancost-${tag}-${n}@example.com`, name, orgId: null, jobRoleId: null,
  }))!
  return { id: p.id, name }
}
async function account(page: Page, softwareId: string, planId: string | null, personId: string, loginId: string) {
  await post(page, '/api/account/accounts', {
    softwareId, planId, personId, isAdmin: false, consumesSeat: planId !== null, isShared: false, sharedAccountResponsibleId: null, loginId,
  })
}

test('단가 플랜 — 요약 표의 월 환산 · 덮인 계약의 비교 줄 · 섞인 계약 경고 · 좌석 초과 상자의 비용 문장', async ({ page }) => {
  const tag = tagOf()
  const sw = (await post<{ id: string }>(page, '/api/account/software', { name: `E2E 단가 ${tag}`, vendor: null, type: 'SAAS', note: null }))!
  // 단가 플랜 — 상한 2 · 좌석당 월 ₩10,000. 단가 없는 플랜 — 상한 없음
  const priced = (await post<{ id: string }>(page, '/api/account/plans', {
    softwareId: sw.id, name: '단가 둘', seatTotal: 2, unitPrice: '10000', unitPriceMonths: 1, currency: 'KRW', order: 1,
  }))!
  await post(page, '/api/account/plans', { softwareId: sw.id, name: '단가 없음', seatTotal: null, unitPrice: null, currency: null, order: 2 })
  const [p1, p2, p3] = await Promise.all([1, 2, 3].map((n) => person(page, tag, n)))
  await account(page, sw.id, priced.id, p1!.id, `pc-${tag}-1`)
  await account(page, sw.id, priced.id, p2!.id, `pc-${tag}-2`)

  // ── 요약 표 — 단가 플랜은 2석 × ₩10,000 = ₩20,000, 단가 없는 플랜은 "계약으로 셈". 빈 기본 플랜 줄은 걷혔다 ──
  await page.goto(`/ko/software/${sw.id}`)
  const summary = page.locator('.plan-summary')
  await expect(summary.locator('thead th')).toContainText(['월간 비용'])
  const row = (name: string) => summary.locator('tbody tr').filter({ hasText: name })
  await expect(row('단가 둘').locator('td[data-label="월간 비용"] b')).toHaveText('₩20,000')
  await expect(row('단가 둘').locator('td[data-label="월간 비용"] .plan-summary__cost')).toHaveText('좌석 2석 × ₩10,000')
  await expect(row('단가 없음').locator('td[data-label="월간 비용"]')).toHaveText('계약으로 셈')
  await expect(summary.locator('tbody tr').filter({ hasText: '기본 플랜' })).toHaveCount(0)
  // 계약이 아직 없으니 섞인 계약 경고도 없다
  await expect(page.getByText(/단가 없는 플랜\(.*\)의 비용이 빠집니다/)).toHaveCount(0)

  // ── 좌석 초과 경고 상자 — 꽉 찬 단가 플랜에 한 명 더: 3석(월 ₩30,000)으로 센다고 적는다(13-88) ──
  await page.goto(`/ko/software/${sw.id}?do=assign`)
  const form = page.locator('#sw-side form.assign')
  await form.getByRole('searchbox').fill(p3!.name)
  await form.getByLabel(p3!.name, { exact: true }).check()
  await form.getByLabel('플랜', { exact: true }).selectOption({ label: '단가 둘' })
  await form.getByRole('button', { name: '계정 할당' }).click()
  const box = form.getByRole('alert')
  await expect(box).toContainText('단가 둘 좌석 2석을 모두 쓰고 있습니다. 할당하면 쓰는 좌석이 3석이 되어 1석 초과됩니다.')
  await expect(box.locator('.seat-over__cost')).toHaveText('그래도 할당하면 비용도 3석(월 ₩30,000)으로 셉니다.')
  // 단가 없는 플랜은 비용 문장이 없다 — 비용이 계약이라 사실이 아니다
  await box.getByRole('button', { name: '취소' }).click()

  // ── 소프트웨어 전체를 덮는 계약(연 ₩1,200,000 → 이달 ₩100,000) — 단가 플랜은 비교에만, 단가 없는 플랜은 경고 ──
  const { start, end } = thisYear()
  const contract = (await post<{ id: string }>(page, '/api/cost/contracts', {
    name: `E2E 단가 계약 ${tag}`, vendor: null, cycle: 'ANNUAL', amount: '1200000', currency: 'KRW',
    startDate: start, endDate: end, renewDate: null, autoRenew: false, softwareIds: [sw.id],
  }))!
  await page.goto(`/ko/software/${sw.id}`)
  await expect(page.getByRole('note').filter({ hasText: '단가 없는 플랜(단가 없음)의 비용이 빠집니다 — 플랜마다 계약을 나누거나 단가를 넣으십시오.' })).toBeVisible()
  await page.goto(`/ko/software/${sw.id}?tab=contracts`)
  const line = page.locator('.costs__rank li').filter({ has: page.locator(`a[href$="/contracts/${contract.id}"]`) })
  await expect(line.locator('.software-detail__compare')).toHaveText('계약 ₩100,000 · 단가로 센 값 ₩20,000 · 차이 ₩80,000')
  await expect(page.getByRole('note').filter({ hasText: '단가 없는 플랜(단가 없음)의 비용이 빠집니다' })).toBeVisible()
})

test('소프트웨어 등록 · 수정 칸의 기본 플랜 — 상한 · 좌석당 단가로 세고, 플랜을 처음 더하면 계정을 옮길지 묻는다', async ({ page }) => {
  const tag = tagOf()
  // 이름에 "기본 플랜" 을 넣지 않는다 — 다른 시험이 화면 전체에서 그 글자가 없음을 본다(13-127)
  const name = `E2E 기본칸 ${tag}`

  // ── 등록 — 기본 플랜 칸에 상한 5 · 좌석당 월 ₩12,000 ──
  await page.goto('/ko/software?new=1')
  const form = page.locator('.software__new form')
  await form.getByLabel('이름', { exact: true }).fill(name)
  const plan = form.getByRole('group', { name: '기본 플랜 — 좌석 · 단가' })
  await expect(plan).toBeVisible()
  await plan.getByLabel('좌석 상한').fill('5')
  await plan.getByLabel('좌석당 단가').fill('12000')
  await expect(plan.locator('.plan-form__monthly output b')).toHaveText('₩12,000')
  await form.getByRole('button', { name: '저장' }).click()
  await expect(page.locator('.software__new')).toHaveCount(0)

  const list = (await (await page.request.get(`/api/account/software?q=${encodeURIComponent(name)}`)).json()) as { id: string; name: string }[]
  const sw = list.find((s) => s.name === name)!

  // ── 상세 — 플랜을 따로 두지 않아도 기본 플랜의 상한 5석 × ₩12,000 = ₩60,000 으로 센다. 기본 플랜 하나뿐이면
  //    플랜 이름 · 요약 표 · 플랜 칩은 숨기고(13-74) 요약 줄에 좌석 · 월 환산을 보인다 ──
  await page.goto(`/ko/software/${sw.id}`)
  const monthly = page.locator('.software-detail__summary div').filter({ has: page.locator('dt', { hasText: '월간 비용' }) }).locator('dd')
  await expect(monthly).toHaveText('₩60,000')
  await expect(page.locator('.plan-summary')).toHaveCount(0)
  await expect(page.getByText('기본 플랜', { exact: true })).toHaveCount(0)

  // ── 수정 — 칸에 지금 값이 차 있고, 상한을 3 으로 줄이면 ₩36,000 ──
  await page.goto(`/ko/software/${sw.id}?edit=1`)
  const edit = page.locator('.software-edit form')
  const editPlan = edit.getByRole('group', { name: '기본 플랜 — 좌석 · 단가' })
  await expect(editPlan.getByLabel('좌석 상한')).toHaveValue('5')
  await expect(editPlan.getByLabel('좌석당 단가')).toHaveValue('12000')
  await editPlan.getByLabel('좌석 상한').fill('3')
  await edit.getByRole('button', { name: '저장' }).click()
  await expect(page.locator('.software-edit')).toHaveCount(0)
  await expect(monthly).toHaveText('₩36,000')

  // ── 기본 플랜에 계정 하나 — 플랜을 처음 더할 때 "기본 플랜의 계정 1개를 이 플랜으로 옮기기" 가 켜진 채로 묻는다 ──
  const p1 = await person(page, tag, 9)
  const plans = (await (await page.request.get(`/api/account/software?q=${encodeURIComponent(name)}`)).json()) as { id: string; plans: { id: string; isDefault: boolean }[] }[]
  const def = plans[0]!.plans.find((p) => p.isDefault)!
  await account(page, sw.id, def.id, p1.id, `pc-${tag}-9`)
  await page.goto(`/ko/software/${sw.id}?do=plan`)
  const add = page.locator('#sw-side form.plan-form')
  await add.getByLabel('플랜 이름').fill('팀')
  const move = add.getByRole('checkbox', { name: '기본 플랜의 계정 1개를 이 플랜으로 옮기기' })
  await expect(move).toBeChecked()
  await add.getByRole('button', { name: '플랜 만들기' }).click()
  await expect(page.locator('#sw-side form.plan-form')).toHaveCount(0)
  // 옮긴 뒤 빈 기본 플랜은 걷혔다(지난 달 기록이 없다) — 요약 표에 "팀" 한 줄, 그 칩에 계정 1
  await expect(page.locator('.plan-summary tbody tr').filter({ hasText: '기본 플랜' })).toHaveCount(0)
  await expect(page.locator('.plan-summary tbody tr').filter({ hasText: '팀' })).toHaveCount(1)
  await expect(page.locator('.plan-summary tbody tr').filter({ hasText: '팀' }).locator('.plan-summary__seat .num')).toHaveText(/^1 \//)
})

/** 플랜 이름 "기본 플랜" — 부여 칸 도움말의 "직무 기본 플랜"(규칙 설명)은 플랜 이름이 아니라 뺀다 */
const PLAN_WORD = /(?<!직무 )기본 플랜/

/** zip 의 파일 하나를 글자로(무압축 묶음 — exports-r45.spec.ts 와 같은 방법) */
function zipText(z: Buffer, want: string): string {
  const end = z.length - 22
  let p = z.readUInt32LE(end + 16)
  for (let i = 0; i < z.readUInt16LE(end + 10); i++) {
    const size = z.readUInt32LE(p + 24)
    const nameLen = z.readUInt16LE(p + 28)
    const local = z.readUInt32LE(p + 42)
    if (z.subarray(p + 46, p + 46 + nameLen).toString('utf8') === want) {
      const at = local + 30 + z.readUInt16LE(local + 26)
      return z.subarray(at, at + size).toString('utf8')
    }
    p += 46 + nameLen
  }
  throw new Error(`${want} 이 묶음에 없다`)
}

test('기본 플랜만 있는 소프트웨어 — 할당 묶음 · 임직원 부여 · 계정 관리 · 임직원 상세 · 내보내기 다섯 곳에 "기본 플랜" 글자가 없다(13-127)', async ({ page }) => {
  const tag = tagOf()
  const swName = `E2E 기본만 ${tag}`
  const sw = (await post<{ id: string }>(page, '/api/account/software', { name: swName, vendor: null, type: 'SAAS', note: null }))!
  const [p1, p2] = await Promise.all([1, 2].map((n) => person(page, tag, 20 + n)))

  // ① 할당 묶음 — 플랜 고르기가 없고, 기본 플랜으로 붙는다
  await page.goto(`/ko/software/${sw.id}?do=assign`)
  const form = page.locator('#sw-side form.assign')
  await expect(form.getByLabel('플랜', { exact: true })).toHaveCount(0)
  await form.getByRole('searchbox').fill(p1!.name)
  await form.getByLabel(p1!.name, { exact: true }).check()
  await form.getByRole('button', { name: '계정 할당' }).click()
  await expect(form.locator('.field-done')).toHaveText('1명에게 붙였습니다.')
  await expect(page.locator('main')).not.toContainText(PLAN_WORD)

  // ② 임직원 상세의 라이선스 부여 — 그 소프트웨어 줄에 플랜 이름 · 고르기가 없다
  await page.goto(`/ko/people/${p2!.id}?tab=licenses`)
  await page.locator('.person-grant > summary').click()
  const grant = page.getByRole('region', { name: /라이선스 부여/ })
  await grant.getByRole('searchbox').fill(swName)
  const row = grant.getByRole('listitem').filter({ hasText: swName })
  await expect(row).not.toContainText('기본 플랜')
  await expect(row.getByRole('combobox')).toHaveCount(0)
  await grant.getByRole('checkbox', { name: swName }).check()
  await grant.getByRole('button', { name: '1개 부여' }).click()
  const owned = page.getByRole('region', { name: /보유 계정/ })
  await expect(owned.getByRole('row', { name: new RegExp(swName) })).toHaveCount(1)

  // ③ 임직원 상세의 라이선스 — 보유 계정 줄의 플랜 칸이 비어 있다
  await expect(owned.getByRole('row', { name: new RegExp(swName) })).not.toContainText('기본 플랜')
  await expect(page.locator('main')).not.toContainText(PLAN_WORD)

  // ④ 계정 관리 목록 — 그 소프트웨어의 두 줄 모두 플랜 칸이 비어 있다
  await page.goto(`/ko/accounts?softwareId=${sw.id}&view=all`)
  const rows = page.getByRole('row').filter({ hasText: swName })
  await expect(rows).toHaveCount(2)
  for (const r of await rows.all()) await expect(r).not.toContainText(PLAN_WORD)

  // ⑤ 내보내기 — 계정 목록 · 소프트웨어 파일의 플랜 열이 빈 칸
  await page.goto('/ko/exports')
  const ex = page.locator('.exports__new')
  await ex.getByRole('checkbox', { name: '자산 목록', exact: true }).uncheck()
  await ex.getByRole('checkbox', { name: '계정 목록', exact: true }).check()
  await ex.getByRole('checkbox', { name: '소프트웨어', exact: true }).check()
  await ex.getByRole('button', { name: '파일 생성' }).click()
  const result = page.locator('.exports__result')
  await expect(result).toContainText('생성 완료', { timeout: 30_000 })
  const [download] = await Promise.all([page.waitForEvent('download'), result.getByRole('link', { name: '내려받기' }).click()])
  const zip = await readFile((await download.path())!)
  const linesOf = (file: string) => zipText(zip, file).replace(/^\uFEFF/, '').split('\r\n').filter((l) => l.startsWith(`"${swName}"`))
  const cell = (line: string, i: number) => line.split(',')[i]!.replaceAll('"', '')
  const accounts = linesOf('계정 목록.csv')
  expect(accounts).toHaveLength(2)
  for (const l of accounts) expect(cell(l, 1)).toBe('')
  const software = linesOf('소프트웨어.csv')
  expect(software).toHaveLength(1)
  expect(cell(software[0]!, 2)).toBe('')
  // 좌석 · 이용자는 그대로 적는다 — 이름만 숨긴다
  expect(cell(software[0]!, 3)).toBe('2 / 무제한')
  for (const l of [...accounts, ...software]) expect(l).not.toContain('기본 플랜')
})
