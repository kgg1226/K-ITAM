import { expect, type Page } from '@playwright/test'

export const ADMIN = {
  email: process.env.E2E_EMAIL ?? 'admin@asset-ledger.local',
  password: process.env.E2E_PASSWORD ?? 'Asset-Ledger-2026!verify',
}

/**
 * 로그인. `BETTER_AUTH_URL` 이 localhost 라 127.0.0.1 로 들어가면 403 이 난다 —
 * baseURL 을 그대로 쓴다.
 */
export async function login(page: Page) {
  await page.goto('/ko/login')
  await page.fill('#email', ADMIN.email)
  await page.fill('#password', ADMIN.password)
  await page.click('button[type=submit]')
  // 로그인 화면에는 세션이 없어 메뉴가 비어 있다. 메뉴가 그려지면 들어온 것이다.
  await page.waitForSelector('aside nav a', { timeout: 20_000 })
}

/** 화면이 조용히 깨지지 않았는지. 콘솔 오류와 가로 넘침을 함께 본다. */
export function watchErrors(page: Page): string[] {
  const errs: string[] = []
  page.on('console', (m) => {
    if (m.type() === 'error') errs.push(m.text())
  })
  return errs
}

/**
 * **실제로 옆으로 밀리는지**를 본다. `scrollWidth` 로 재면 오탐한다 —
 * `overflow-x: auto` 안의 넓은 표 때문에 문서 `scrollWidth` 가 688 로 나오지만
 * 밀리지는 않는 경우가 있고, 그 반대도 있다. 밀어 보고 되돌린다.
 */
export async function overflowsX(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    window.scrollTo(9999, 0)
    const x = window.scrollX
    window.scrollTo(0, 0)
    return x > 0
  })
}

/**
 * 임직원 몇 명을 **화면으로** 확보한다. 시드는 계정만 만들고 임직원은 만들지
 * 않아, 비운 DB 에서 돌리면 할당을 확인하는 테스트가 조용히 건너뛰어졌다.
 * 고정 이메일로 찾으므로 몇 번을 돌려도 같다.
 */
export async function ensurePeople(page: Page, want = 3) {
  await page.goto('/ko/people')
  for (let i = 1; i <= want; i++) {
    // 실존하지 않는 내부 도메인. 실제 개인정보를 쓰지 않는다.
    const email = `e2e-person-${i}@asset-ledger.local`
    const row = page.locator('.people__table tbody tr').filter({ hasText: email })
    if ((await row.count()) > 0) continue
    await page.fill('#name', `점검 대상 ${i}`)
    await page.fill('#email', email)
    await page.click('.people__form button[type=submit]')
    await expect(row).toHaveCount(1)
  }
}

export const SEAT_SW = 'E2E 좌석 고정'
export const SEAT_PLAN = '상한 3석'

/**
 * 좌석을 쓰는 계정이 상한 있는 플랜에 하나는 붙어 있게 만든다.
 * 없으면 좌석 테스트가 고를 행이 없어 건너뛰고, **건너뛴 검사는 가드가 아니다.**
 */
export async function ensureSeatFixture(page: Page) {
  await ensurePeople(page, 3)

  await page.goto('/ko/software')
  const card = page.locator('.software__card').filter({ hasText: SEAT_SW })
  if ((await card.count()) === 0) {
    await page.click('button:has-text("소프트웨어 등록")')
    await page.fill('#sw-name', SEAT_SW)
    await page.click('.inline-form button:has-text("저장")')
    await expect(card).toHaveCount(1)
  }

  await card.first().locator('a').click()
  await page.waitForURL(/\/ko\/software\/[0-9a-f-]{36}$/)
  const detail = page.url()

  const plan = page.locator('.plans__row').filter({ hasText: SEAT_PLAN })
  if ((await plan.count()) === 0) {
    await page.click('.costs__block:has-text("플랜") button:has-text("추가")')
    await page.fill('#plan-name', SEAT_PLAN)
    await page.fill('#plan-seats', '3')
    await page.click('.inline-form button:has-text("저장")')
    await expect(plan).toHaveCount(1)
  }

  // 좌석이 0 이면 한 명 붙인다. 숫자로 보므로 두 번 붙지 않는다.
  const count = ((await plan.locator('.plans__seat .num').textContent()) ?? '').trim()
  if (count.startsWith('0 ')) {
    await page.click('button:has-text("계정 할당")')
    const people = page.locator('.assign fieldset input[type=checkbox]')
    await expect(people.first()).toBeVisible()
    await people.first().check()
    await page.locator('#assign-plan').selectOption({ label: SEAT_PLAN })
    await page.click('.assign button:has-text("계정 할당")')
    await expect(page.locator('.assign .field-done')).toBeVisible()
    await page.goto(detail)
    await expect(plan.locator('.plans__seat .num')).not.toContainText('0 / 3')
  }
}
