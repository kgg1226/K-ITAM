import { expect, test, type Locator, type Page } from '@playwright/test'
import { ensurePeople, watchErrors } from './helpers'

/**
 * 소프트웨어 · 플랜 칸(리뷰 R-90 · 03-decisions 13-176 ② · ③ · ④ · ⑦). 플랜 순서(가)는 DB 테스트
 * (`modules/account/tests/plan-order.db.test.ts`)이, 통화 목록 밖 400 · 금액 네 문장의 api 는 단위 테스트
 * (`modules/account/api/price-input.test.ts`)이 본다. 여기서는 화면 셋을 본다.
 * - 나 — "직무로 고르기" 고르기 칸이 세 자리(소프트웨어 상세 계정 탭 · 목록의 할당 영역 · 계정 관리의 계정 할당 칸)에서 같은 모양.
 * - 다 — 삭제 칸 설명과, 막힐 때 걸린 것을 다 적은 한 문장.
 * - 라 · 마 — 플랜 칸의 통화는 고르기 칸(KRW 와 고시 통화 여섯), 틀린 금액은 무엇이 틀렸는지 말한다.
 * 소프트웨어는 이름으로 찾아 다시 쓴다 — 돌릴 때마다 쌓이지 않게. 실제 개인정보를 쓰지 않는다.
 */

const SW = 'E2E R-90 선택 칸'
const PLAN = 'Team'

async function ok<T>(page: Page, method: 'post' | 'get', url: string, data?: unknown): Promise<T> {
  const res = method === 'post' ? await page.request.post(url, { data }) : await page.request.get(url)
  expect(res.status(), url).toBeLessThan(300)
  const text = await res.text()
  return (text ? JSON.parse(text) : {}) as T
}

type Sw = { id: string; name: string; plans: { id: string; name: string | null }[] }

/** R-90 소프트웨어 — 이름으로 찾고 없으면 만든다. 이름 있는 플랜 하나 · 점검 대상 1 의 계정 하나 */
async function r90Software(page: Page): Promise<{ id: string; planId: string }> {
  const found = (await ok<Sw[]>(page, 'get', `/api/account/software?q=${encodeURIComponent(SW)}`)).find((s) => s.name === SW)
  const id = found?.id ?? (await ok<{ id: string }>(page, 'post', '/api/account/software', { name: SW, vendor: null, type: 'SAAS', note: null })).id
  let plan = found?.plans.find((p) => p.name === PLAN)
  if (!plan) {
    plan = await ok<{ id: string; name: string }>(page, 'post', '/api/account/plans', {
      softwareId: id, name: PLAN, seatTotal: 10, unitPrice: null, currency: null, moveDefaultAccounts: false,
    })
  }
  const accounts = await ok<unknown[]>(page, 'get', `/api/account/accounts?softwareId=${id}`)
  if (accounts.length === 0) {
    await ensurePeople(page, 1)
    const people = await ok<{ id: string; email?: string }[]>(page, 'get', '/api/directory/people')
    const person = people.find((p) => p.email === 'e2e-person-1@example.com')!
    await ok(page, 'post', '/api/account/accounts', {
      softwareId: id, planId: plan.id, personId: person.id, isAdmin: false, consumesSeat: true,
      isShared: false, sharedAccountResponsibleId: null, loginId: null,
    })
  }
  return { id, planId: plan.id }
}

/** 고르기 칸의 모양 — design-system "입력"(높이 32px · 테두리 1px · 둥글기 6px)과 바탕 · 글자 크기 */
const look = (select: Locator) => select.evaluate((el) => {
  const s = getComputedStyle(el)
  return { height: s.height, border: `${s.borderTopWidth} ${s.borderTopStyle}`, radius: s.borderTopLeftRadius, bg: s.backgroundColor, font: s.fontSize }
})

test('나 — "직무로 고르기" 고르기 칸은 세 자리 모두 같은 모양 · 높이 32px · 테두리 1px · 둥글기 6px (R-90 나)', async ({ page }) => {
  const errors = watchErrors(page)
  const { id } = await r90Software(page)

  // 소프트웨어 상세의 계정 탭(처음 탭) — 예전에는 여기만 브라우저 기본 모양이었다
  await page.goto(`/ko/software/${id}`)
  const tab = page.locator('.role-pick select')
  await expect(tab).toBeVisible()
  const first = await look(tab)
  expect(first).toMatchObject({ height: '32px', border: '1px solid', radius: '6px' })

  // 소프트웨어 목록의 우측 할당 영역
  await page.goto(`/ko/software?assign=${id}`)
  const panel = page.locator('#assign-panel .role-pick select')
  await expect(panel).toBeVisible()
  expect(await look(panel)).toEqual(first)

  // 계정 관리 머리 "계정 할당" 칸
  await page.goto('/ko/accounts?new=1')
  const box = page.getByRole('region', { name: '계정 할당' })
  await box.getByLabel('소프트웨어').selectOption({ label: SW })
  const fresh = box.locator('.role-pick select')
  await expect(fresh).toBeVisible()
  expect(await look(fresh)).toEqual(first)
  expect(errors).toEqual([])
})

test('다 — 삭제 칸 설명은 거절 이유를 모두 적고(요청 · 직무 기본은 R-386), 막히면 걸린 것을 다 적은 한 문장이다 (R-90 다)', async ({ page }) => {
  const { id } = await r90Software(page)
  await page.goto(`/ko/software/${id}?do=delete`)
  const box = page.getByRole('region', { name: '소프트웨어 삭제' })
  await expect(box.locator('.contract__confirm > p')).toHaveText('플랜 · 계정 · 요청 · 직무 기본 · 계약 대상 · 비용 기록이 없는 소프트웨어만 삭제할 수 있습니다. 복원할 수 없습니다.')
  await box.getByRole('button', { name: '삭제' }).click()
  await expect(box.locator('.field-error')).toHaveText('삭제할 수 없습니다 — 플랜 1개 · 계정 1개')
  // 지워지지 않았다
  await page.goto(`/ko/software/${id}`)
  await expect(page.locator('.page-head h1')).toContainText(SW)
})

test('라 · 마 — 플랜 칸의 통화는 고르기 칸(KRW · USD · JPY · EUR · CNH · GBP), 틀린 금액은 무엇이 틀렸는지 말한다 (R-90 라 · 마)', async ({ page }) => {
  const { id } = await r90Software(page)
  await page.goto(`/ko/software/${id}?do=plan`)
  const form = page.locator('form.plan-form')
  const currency = form.getByLabel('통화')
  await expect(currency).toHaveJSProperty('tagName', 'SELECT')
  await expect(currency.locator('option')).toHaveText(['KRW', 'USD', 'JPY', 'EUR', 'CNH', 'GBP'])
  await expect(currency).toHaveValue('KRW')

  const before = await page.locator('.plan-summary tbody tr').count()
  await form.locator('#plan-name').fill('E2E R-90 틀린 단가')
  for (const [price, message] of [
    ['-5', '금액은 0 이상으로 입력하십시오.'],
    ['1234567890123', '금액은 999,999,999,999 까지 입력할 수 있습니다.'],
    ['1.005', '소수점은 두 자리까지입니다.'],
    // 세 자리 쉼표(`1,000`)는 해석해 저장한다(13-440 · R-401) — 세 자리가 아닌 쉼표는 그대로 보내 거절된다
    ['12,00', '금액은 숫자로 입력하십시오.'],
  ] as const) {
    await form.getByLabel('시트당 단가').fill(price)
    await currency.selectOption('USD')
    await form.getByRole('button', { name: '플랜 추가' }).click()
    await expect(form.locator('.field-error')).toHaveText(message)
  }
  // 막혔으니 플랜이 늘지 않았다
  await expect(page.locator('.plan-summary tbody tr')).toHaveCount(before)
})
