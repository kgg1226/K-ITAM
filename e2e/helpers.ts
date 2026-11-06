import { expect, type Page } from '@playwright/test'

/**
 * **비밀번호를 코드에 적지 않는다.** `.env` 의 값을 읽고 없으면 멈춘다 —
 * 기본값을 두면 시드와 어긋난 채 로그인만 조용히 실패한다(단계 5-C 에서 그랬다).
 * `playwright.config.ts` 가 `.env` 를 읽어 둔다.
 */
export const ADMIN = {
  email: process.env.E2E_EMAIL ?? 'admin@asset-ledger.local',
  password: must('E2E_PASSWORD'),
  /** 최초 로그인 뒤 강제되는 변경에 쓸 값. 12자 이상이어야 한다. */
  newPassword: must('E2E_NEW_PASSWORD'),
}

function must(name: string): string {
  const v = process.env[name]
  if (!v) throw new Error(`${name} 가 없습니다. .env 에 적은 뒤 다시 돌립니다.`)
  return v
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

  // **`aside nav a` 로는 들어왔는지 알 수 없다.** 레이아웃이 메뉴를 그리므로 비밀번호
  // 변경 화면에도 메뉴가 14개 보인다 — 그것을 성공으로 읽어 로그인이 조용히 실패했다
  // (07-pitfalls 47). `/password` 가 아닌 곳에 도달한 것으로 판정한다.
  await page.waitForSelector('#cur, aside nav a', { timeout: 20_000 })

  // 시드 계정은 최초 로그인에서 비밀번호 변경이 강제된다. 빈 DB 에 시드만 넣고
  // 돌리면 반드시 만나는 길이다. 두 번째 실행부터는 이미 바뀌어 있어 건너뛴다.
  if (page.url().includes('/password')) {
    await page.fill('#cur', ADMIN.password)
    await page.fill('#new', ADMIN.newPassword)
    await page.fill('#again', ADMIN.newPassword)
    await page.click('button[type=submit]')
  }
  await page.waitForURL((u) => !u.pathname.includes('/password'), { timeout: 20_000 })
  await page.waitForSelector('aside nav a', { timeout: 20_000 })
}

/**
 * 두 번째 실행부터는 비밀번호가 바뀌어 있으므로 **바뀐 값으로 들어가야 한다.**
 * 처음 값으로만 시도하면 재실행이 막힌다.
 */
export async function loginEither(page: Page) {
  try {
    await login(page)
  } catch {
    await page.goto('/ko/login')
    await page.fill('#email', ADMIN.email)
    await page.fill('#password', ADMIN.newPassword)
    await page.click('button[type=submit]')
    // 바뀐 값으로 들어오면 강제 화면은 지나갔다. 그래도 플래그가 남아 있을 수 있으므로
    // 마무리 버튼이 보이면 눌러 준다.
    await page.waitForSelector('#cur, aside nav a', { timeout: 20_000 })
    if (page.url().includes('/password')) {
      const finish = page.locator('button:has-text("마무리하고 들어가기")')
      if (await finish.count()) await finish.click()
      else {
        await page.fill('#cur', ADMIN.newPassword)
        await page.fill('#new', ADMIN.newPassword)
        await page.fill('#again', ADMIN.newPassword)
        await page.click('button[type=submit]')
      }
    }
    await page.waitForURL((u) => !u.pathname.includes('/password'), { timeout: 20_000 })
    await page.waitForSelector('aside nav a', { timeout: 20_000 })
  }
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
