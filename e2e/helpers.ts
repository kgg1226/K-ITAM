import { randomInt } from 'node:crypto'
import { expect, type Locator, type Page } from '@playwright/test'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@prisma/client'

/**
 * **비밀번호를 코드에 적지 않는다.** `.env` 의 값을 읽고 없으면 멈춘다 —
 * 기본값을 두면 시드와 어긋난 채 로그인만 조용히 실패한다(단계 5-C 에서 그랬다).
 * `playwright.config.ts` 가 `.env` 를 읽어 둔다.
 */
export const ADMIN = {
  email: process.env.E2E_EMAIL ?? 'admin@asset-ledger.local',
  password: must('E2E_PASSWORD'),
  /** 최초 로그인 뒤 강제되는 변경에 쓸 값. 15자 이상이어야 한다(13-306). */
  newPassword: must('E2E_NEW_PASSWORD'),
}

function must(name: string): string {
  const v = process.env[name]
  if (!v) throw new Error(`${name} 가 없습니다. .env 에 적은 뒤 다시 돌립니다.`)
  return v
}

/**
 * 로그인 화면에서 한 번 시도한다. **속도 제한(10초 1회, 03-flows 1)에 걸리면 화면이 보여 주는
 * 남은 초를 기다렸다가 다시 누른다** — 틀린 비밀번호 뒤 바른 비밀번호로 곧바로 다시 들어가는
 * 길(재실행)이 그렇다. `BETTER_AUTH_URL` 이 localhost 라 127.0.0.1 로 들어가면 403 이 난다 —
 * baseURL 을 그대로 쓴다.
 *
 * @returns 들어갔으면(메뉴나 변경 화면) true, 비밀번호가 틀렸으면 false
 */
/** 공용 로그인 상태 — playwright.config 의 screens 프로젝트가 읽는다 */
export const STATE_FILE = 'e2e/.auth/state.json'

async function submitLogin(page: Page, password: string): Promise<boolean> {
  if (!page.url().includes('/login')) await page.goto('/ko/login')
  // 회사 계정을 켠 서버(03-flows 32, R-236)는 아이디 · 비밀번호 칸이 "관리자 로그인" 아래 접혀 있다 — 펼친다
  const admin = page.locator('details.login__admin:not([open]) > summary')
  if (await admin.count()) await admin.click()
  const button = page.locator('button[type=submit]')
  for (let i = 0; i < 4; i++) {
    await page.fill('#email', ADMIN.email)
    await page.fill('#password', password)
    await expect(button).toBeEnabled({ timeout: 15_000 })
    // 화면의 문구가 아니라 **응답 코드로** 판정한다. 앞 시도의 오류 문구가 남아 있으면 새 결과로 잘못 읽는다.
    const [res] = await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/auth/sign-in/email'), { timeout: 20_000 }),
      button.click(),
    ])
    if (res.status() === 429) {
      // 화면이 남은 초를 보여 주는지도 여기서 본다 — 보여 주지 않으면 "먹통" 이다(R-9)
      await expect(page.locator('main.login p[role=alert]')).toContainText('초 뒤에 다시 시도')
      await expect(button).toBeEnabled({ timeout: 15_000 })
      continue
    }
    if (!res.ok()) return false
    // **`aside nav a` 만으로는 들어왔는지 알 수 없다.** 비밀번호 변경 화면에도 메뉴가 보인다 —
    // 그것을 성공으로 읽어 로그인이 조용히 실패했다(07-pitfalls 47). 변경 화면이면 #cur 가 있다.
    await page.waitForSelector('#cur, aside nav a', { timeout: 20_000 })
    // 한 사람 한 세션(13-348 ①) — 새로 로그인하면 공용 로그인 상태(state.json)의 세션이 끝난다. 다음 테스트가 쓰게 새 세션으로 바꿔 둔다
    await page.context().storageState({ path: STATE_FILE })
    return true
  }
  throw new Error('속도 제한이 풀리지 않는다 — 네 번 기다려도 429 다')
}

/** 시드 계정은 최초 로그인에서 비밀번호 변경이 강제된다. 빈 DB 에 시드만 넣고 돌리면 반드시 만나는 길이다. */
async function finishForcedChange(page: Page, current: string) {
  if (!page.url().includes('/password')) return
  const finish = page.locator('button:has-text("마무리하고 들어가기")')
  if (await finish.count()) await finish.click()
  else {
    await page.fill('#cur', current)
    await page.fill('#new', ADMIN.newPassword)
    await page.fill('#again', ADMIN.newPassword)
    await page.click('button[type=submit]')
  }
}

export async function login(page: Page) {
  if (!(await submitLogin(page, ADMIN.password))) throw new Error('처음 비밀번호로 들어가지 못했다')
  await finishForcedChange(page, ADMIN.password)
  await page.waitForURL((u) => !u.pathname.includes('/password'), { timeout: 20_000 })
  await page.waitForSelector('aside nav a', { timeout: 20_000 })
}

/**
 * 두 번째 실행부터는 비밀번호가 바뀌어 있으므로 **바뀐 값으로 들어가야 한다.**
 * 한 값으로만 시도하면 첫 실행이나 재실행이 막힌다. 먼저 시도한 값이 틀리면 그 시도가 속도 제한 바구니를 쓰므로
 * 다음 값은 남은 초(10초)를 기다린 뒤에 간다(submitLogin). 그래서 맞을 값을 먼저 쓴다 — 테스트는 준비(auth.setup.ts)가
 * 비밀번호를 바꾼 뒤에 돌므로 바뀐 값이 먼저이고, 준비만 처음 값이 먼저다(`fresh`)
 */
export async function loginEither(page: Page, { fresh = false }: { fresh?: boolean } = {}) {
  const order = fresh ? [ADMIN.password, ADMIN.newPassword] : [ADMIN.newPassword, ADMIN.password]
  const ok = (await submitLogin(page, order[0]!)) || (await submitLogin(page, order[1]!))
  if (!ok) throw new Error('처음 값으로도 바뀐 값으로도 들어가지 못했다')
  // 바뀐 값으로 들어와도 플래그가 남아 있을 수 있다 — 마무리 버튼이 보이면 눌러 준다
  await finishForcedChange(page, ADMIN.password)
  await page.waitForURL((u) => !u.pathname.includes('/password'), { timeout: 20_000 })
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
  // 임직원 추가 칸은 머리 주 단추가 `?new=1` 로 연다(03-decisions 13-119, 리뷰 R-47 — 예전에는 늘 열린 폼)
  await page.goto('/ko/people?new=1')
  for (let i = 1; i <= want; i++) {
    // 예시 도메인 example.com 만 쓴다(03-decisions 13-150, R-217). 실제 개인정보를 쓰지 않는다.
    const email = `e2e-person-${i}@example.com`
    // 임직원 목록은 쪽으로 나뉘어(13-329 ② · R-280) 첫 쪽에 없을 수 있다 — 있는지는 api 로 본다
    const has = async () => ((await (await page.request.get('/api/directory/people')).json()) as { email?: string }[]).some((p) => p.email === email)
    if (await has()) continue
    await page.fill('#name', `점검 대상 ${i}`)
    await page.fill('#email', email)
    await page.click('.people__form button[type=submit]')
    await expect.poll(has).toBe(true)
  }
}

/**
 * 테스트 계정을 임직원과 잇는다 — 공용 계정은 만든 사람이 임시 책임자라 **임직원과 이어진 계정만 만든다**
 * (03-flows 21 "공용 계정을 만들 때", 01-structure R-30). 시드는 임직원 없는 계정만 만들므로, 같은 이메일의 임직원
 * "테스트 관리자" 를 두고 계정 생성으로 잇는다(이미 있으면 잇기만 — 임시 비밀번호는 나오지 않는다). 그 임직원 이름을 돌려준다.
 */
export async function ensureAdminPerson(page: Page): Promise<string> {
  const people = (await (await page.request.get('/api/directory/people')).json()) as { id: string; name: string; email?: string }[]
  let me = people.find((p) => p.email?.toLowerCase() === ADMIN.email.toLowerCase())
  if (!me) {
    const made = await page.request.post('/api/directory/people', {
      data: { name: '테스트 관리자', email: ADMIN.email, orgId: null, jobRoleId: null },
    })
    expect(made.ok()).toBe(true)
    me = (await made.json()) as { id: string; name: string }
  }
  const linked = await page.request.post('/api/admin/accounts', { data: { personId: me.id } })
  expect(linked.ok()).toBe(true)
  return me.name
}

/**
 * 대시보드 "오늘 할 일" 의 접힌 구역을 모두 펼친다 — 0건 항목은 접혀 있다(03-decisions 13-378). 접힌 구역이 없으면 아무것도 하지 않는다.
 * 화면이 막 열려 버튼이 아직 듣지 않을 수 있어 펼쳐질 때까지 누른다
 */
export async function openToday(page: Page): Promise<void> {
  await expect(page.locator('.today')).toBeVisible()
  for (const more of await page.locator('.today button.today__more').all()) {
    await expect(async () => {
      if ((await more.getAttribute('aria-expanded')) === 'false') await more.click()
      await expect(more).toHaveAttribute('aria-expanded', 'true', { timeout: 500 })
    }).toPass()
  }
}

/**
 * 대시보드 "곧 만료" 의 자리를 비운다 — 가까운 순 다섯 줄이라, 앞선 테스트가 남긴 줄이 많으면 이 테스트의 줄이 밀려난다(리뷰 R-311).
 * **이 테스트의 자료를 만들기 전에** 부른다. 계약은 테스트가 만든 이름(E2E · 예시)만 지우고(결제 · 첨부가 있어 지울 수 없으면 그대로),
 * 무상 수리 만료 · 반납 · 반입 예정일 · 외부 인력 종료 예정일은 400일 뒤로 미룬다.
 */
export async function clearDueSoon(page: Page, days = 30): Promise<void> {
  const rows = (await (await page.request.get('/api/cost/contracts')).json()) as { id: string; name: string; renewDays: number | null }[]
  for (const c of rows) {
    if (c.renewDays === null || c.renewDays > days || !/^\d?(E2E|예시)/.test(c.name)) continue
    expect([204, 409], c.name).toContain((await page.request.delete(`/api/cost/contracts/${c.id}`)).status())
  }
  const lte = new Date(`${kstDay({ days })}T00:00:00Z`)
  const later = new Date(`${kstDay({ days: 400 })}T00:00:00Z`)
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: must('DATABASE_URL') }) })
  try {
    await db.asset.updateMany({ where: { warrantyUntil: { lte } }, data: { warrantyUntil: later } })
    await db.asset.updateMany({ where: { loanDueAt: { lte } }, data: { loanDueAt: later } })
    await db.asset.updateMany({ where: { carryInDueAt: { lte } }, data: { carryInDueAt: later } })
    await db.person.updateMany({ where: { endsOn: { lte } }, data: { endsOn: later } })
  } finally {
    await db.$disconnect()
  }
}

/**
 * **이름으로 찾아 다시 쓰는 소프트웨어**(리뷰 R-104) — 같은 이름이 있으면 그것을, 없으면 새로 만든다. 소프트웨어 이름은 겹칠 수
 * 없고 계정 · 계약 대상이 붙으면 지울 수 없어, 돌릴 때마다 새로 만들면 앞선 실행이 남긴 것이 쌓인다. 쌓이면 이름 차례 500개 목록
 * (`listSoftware` · `JOB_DEFAULT_MAX_ITEMS`)에서 뒤 차례 이름이 밀린다. 그런 목록에서 찾는 테스트는 이름을 숫자로 시작해 맨 앞에 둔다.
 */
export async function softwareNamed(page: Page, name: string): Promise<{ id: string }> {
  const res = await page.request.get(`/api/account/software?q=${encodeURIComponent(name)}`)
  expect(res.status(), name).toBe(200)
  const hit = ((await res.json()) as { id: string; name: string }[]).find((s) => s.name === name)
  if (hit) return { id: hit.id }
  const made = await page.request.post('/api/account/software', { data: { name, vendor: null, type: 'SAAS', note: null } })
  expect(made.status(), name).toBe(201)
  return { id: ((await made.json()) as { id: string }).id }
}

/** 다시 쓰는 소프트웨어의 플랜 — 같은 이름이 있으면 그것을, 없으면 새로 만든다(리뷰 R-104). 플랜 이름은 소프트웨어 안에서 겹칠 수 없다 */
export async function planNamed(page: Page, softwareId: string, name: string, seatTotal: number | null): Promise<{ id: string }> {
  const sw = (await (await page.request.get(`/api/account/software/${softwareId}`)).json()) as { plans: { id: string; name: string }[] }
  const hit = sw.plans.find((p) => p.name === name)
  if (hit) return { id: hit.id }
  const made = await page.request.post('/api/account/plans', { data: { softwareId, name, seatTotal, unitPrice: null, currency: null } })
  expect(made.status(), name).toBe(201)
  return { id: ((await made.json()) as { id: string }).id }
}

/**
 * 플랜의 시트 상한을 바꾼다 — 상한을 넘겨 쓰는 기존 데이터(가져오기 · 상한을 줄인 경우, 03-flows 10)를 만들 때 쓴다. 넘는 할당은 막히므로
 * (03-decisions 13-223) 상한 없이 만든 플랜에 할당을 마친 뒤 상한을 줄인다.
 */
export async function setPlanSeats(page: Page, softwareId: string, planId: string, seatTotal: number | null): Promise<void> {
  const sw = (await (await page.request.get(`/api/account/software/${softwareId}`)).json()) as { plans: { id: string; version: number }[] }
  const version = sw.plans.find((p) => p.id === planId)!.version
  expect((await page.request.patch(`/api/account/plans/${planId}`, { data: { version, seatTotal } })).status()).toBe(204)
}

/** 앞선 실행이 그 소프트웨어에 남긴 계정을 해제한다 — 다시 쓰는 소프트웨어가 빈 좌석 · 빈 계정 목록에서 시작하게(리뷰 R-104) */
export async function releaseAccountsOf(page: Page, softwareId: string): Promise<void> {
  const left = (await (await page.request.get(`/api/account/accounts?softwareId=${softwareId}`)).json()) as { id: string; version: number }[]
  for (const a of left) {
    expect((await page.request.delete(`/api/account/accounts/${a.id}`, { data: { version: a.version } })).status()).toBe(204)
  }
}

export const SEAT_SW = 'E2E 시트 고정'
export const SEAT_PLAN = '상한 3시트'

/**
 * 좌석을 쓰는 계정이 상한 있는 플랜에 하나는 붙어 있게 만든다.
 * 없으면 좌석 테스트가 고를 행이 없어 건너뛰고, **건너뛴 검사는 가드가 아니다.**
 */
export async function ensureSeatFixture(page: Page): Promise<string> {
  await ensurePeople(page, 3)

  // 검색으로 찾는다 — 소프트웨어 목록은 이름 차례 500개까지라(`listSoftware`) 앞선 실행이 남긴 것이 쌓이면 이 이름이 목록에서
  // 빠지고, 없는 줄 알고 다시 등록하다 같은 이름으로 막힌다(리뷰 R-104). 검색은 상한 앞에서 거른다
  await page.goto(`/ko/software?view=table&q=${encodeURIComponent(SEAT_SW)}`)
  const card = page.locator('.software__table tbody tr').filter({ hasText: SEAT_SW })
  if ((await card.count()) === 0) {
    await page.click('.page-head a:has-text("소프트웨어 등록")')
    await page.fill('#sw-name', SEAT_SW)
    await page.click('.inline-form button:has-text("저장")')
    await expect(card).toHaveCount(1)
  }

  // 이름은 할당 영역을 여닫는 버튼 — 상세는 영역 머리의 "상세 보기 →"(13-251, 리뷰 R-189)
  await card.first().locator('.software__open').click()
  await page.locator('#assign-panel .software__panel-detail').click()
  await page.waitForURL(/\/ko\/software\/[0-9a-f-]{36}$/)
  const detail = page.url()

  // 플랜은 계정 탭(처음 탭)의 플랜 요약 표에 있고, "플랜 추가" · "계정 할당" 은 오른쪽 영역에 칸을 연다(03-decisions 13-54 · 13-64)
  await page.goto(detail)
  const plan = page.locator('.plan-summary tbody tr').filter({ hasText: SEAT_PLAN })
  if ((await plan.count()) === 0) {
    await page.getByRole('link', { name: '플랜 추가' }).click()
    await page.fill('#plan-name', SEAT_PLAN)
    await page.fill('#plan-seats', '3')
    await page.click('.plan-form button:has-text("플랜 추가")')
    await expect(plan).toHaveCount(1)
  }

  // 좌석이 0 이면 한 명 붙인다. 숫자로 보므로 두 번 붙지 않는다.
  const count = ((await plan.locator('.seat-use__used').textContent()) ?? '').trim()
  if (count === '사용 0시트') {
    await page.goto(detail)
    await page.getByRole('link', { name: '계정 할당' }).click()
    await pickFirstChips(page.locator('.assign fieldset .pick--many'), 1)
    await page.locator('.assign').getByLabel('플랜', { exact: true }).selectOption({ label: SEAT_PLAN })
    await page.click('.assign button:has-text("계정 할당")')
    await expect(page.locator('.assign .field-done')).toBeVisible()
    await page.goto(detail)
    await expect(plan.locator('.seat-use__used')).not.toHaveText('사용 0시트')
  }
  return detail
}

/**
 * 테스트가 만든 퇴사자 한 사람의 파기 예정일을 **지난 날로 당긴다** — 보유기간이 지난 퇴사자(파기 대상)를 만드는 길이 이것뿐이다.
 * 화면 · api 는 내일보다 이른 파기 예정일을 받지 않으므로(03-decisions 13-172 ②, 리뷰 R-79) 보유기간이 지난 사람은 날이 흘러야만
 * 생긴다. e2e 한 회차 안에서는 DB 의 그 칸 하나만 바꾼다 — 서버와 같은 `.env` 의 `DATABASE_URL` 을 쓴다.
 * 퇴사(`LEFT`) 상태인 그 사람 한 줄이 아니면 멈춘다(다른 줄 · 재직자를 건드리지 않는다).
 */
export async function backdateRetain(personId: string, day = '2020-01-01') {
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: must('DATABASE_URL') }) })
  try {
    const { count } = await db.person.updateMany({
      where: { id: personId, status: 'LEFT' },
      data: { retainUntil: new Date(`${day}T00:00:00Z`) },
    })
    expect(count, '보유기간을 당길 퇴사자 한 사람').toBe(1)
  } finally {
    await db.$disconnect()
  }
}

/**
 * 테스트가 만든 자산 하나의 이력 시각을 **지난 날로 당긴다** — 라이프사이클 띠(03-decisions 13-252 · 리뷰 R-190)의 구간은 이력 시각으로 만들어지는데,
 * 앱은 이력을 지금 시각으로만 적는다. 이력은 화면과 같은 api 로 남기고(상태 변경 · 이력이 한 트랜잭션), 그 자산의 이력 시각만 바꾼다.
 * 이력을 시각 순으로(같은 시각이면 묶어) `days`(KST 'YYYY-MM-DD', 정오)를 하나씩 준다. 묶음 수와 날 수가 다르면 이력 목록을 보이고 멈춘다.
 */
export async function backdateAssetEvents(assetId: string, days: string[]) {
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: must('DATABASE_URL') }) })
  try {
    const rows = await db.assetEvent.findMany({ where: { assetId }, select: { type: true, occurredAt: true }, orderBy: [{ occurredAt: 'asc' }, { seq: 'asc' }] })
    const groups = [...new Set(rows.map((r) => r.occurredAt.getTime()))]
    expect(groups.length, `이력 묶음 수 = 당길 날 수 — ${rows.map((r) => `${r.occurredAt.toISOString()} ${r.type}`).join(', ')}`).toBe(days.length)
    for (const [i, t] of groups.entries()) {
      await db.assetEvent.updateMany({
        where: { assetId, occurredAt: new Date(t) },
        data: { occurredAt: new Date(`${days[i]}T03:00:00Z`) },
      })
    }
  } finally {
    await db.$disconnect()
  }
}

/**
 * 테스트가 만든 대여 자산 하나의 반납 예정일을 **원하는 날로 옮긴다** — 보조저장매체 대여(리뷰 R-193)의 "30일 안" · "지남" 모습은 날이 흘러야만
 * 생긴다(화면 · api 는 오늘보다 뒤만 받는다, 03-flows 28). 대여는 화면과 같은 api 로 만들고 그 자산의 그 칸 하나만 바꾼다.
 * 사용 중이고 대여 중인 그 자산 한 줄이 아니면 멈춘다.
 */
export async function moveLoanDue(assetId: string, day: string) {
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: must('DATABASE_URL') }) })
  try {
    const { count } = await db.asset.updateMany({
      where: { id: assetId, opStatus: 'IN_USE', loanDueAt: { not: null } },
      data: { loanDueAt: new Date(`${day}T00:00:00Z`) },
    })
    expect(count, '반납 예정일을 옮길 대여 자산 한 대').toBe(1)
  } finally {
    await db.$disconnect()
  }
}

/**
 * 테스트가 만든 반출 자산 하나의 반입 예정일을 **원하는 날로 옮긴다** — 기기 반출입(리뷰 R-194)의 "30일 안" · "반입 지연" 모습은 날이 흘러야만
 * 생긴다(화면 · api 는 반출일 뒤만 받는다, 03-flows 29). 반출은 화면과 같은 api 로 만들고 그 자산의 그 칸 하나만 바꾼다(`moveLoanDue` 와 같은 꼴).
 */
export async function moveCarryDue(assetId: string, day: string) {
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: must('DATABASE_URL') }) })
  try {
    const { count } = await db.asset.updateMany({
      where: { id: assetId, carryInDueAt: { not: null } },
      data: { carryInDueAt: new Date(`${day}T00:00:00Z`) },
    })
    expect(count, '반입 예정일을 옮길 반출 자산 한 대').toBe(1)
  } finally {
    await db.$disconnect()
  }
}

/**
 * 오늘(한국 날짜)에서 `months` 개월 · `days` 일 뒤를 ISO(`2026-12-03`)로 — 서버 · 화면 코드와 **따로** 셈한 테스트의 기댓값.
 * 달을 더한 날이 그 달에 없으면 그 달의 마지막 날이다(1월 31일 + 1개월 = 2월 28일).
 */
export function kstDay({ months = 0, days = 0 }: { months?: number; days?: number } = {}): string {
  const now = new Date(Date.now() + 9 * 3_600_000)
  const y = now.getUTCFullYear()
  const m = now.getUTCMonth() + months
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate()
  const at = Date.UTC(y, m, Math.min(now.getUTCDate(), last)) + days * 86_400_000
  return new Date(at).toISOString().slice(0, 10)
}

/** ISO 날짜(`2026-12-03`)를 날짜 칸에 보이는 꼴(`2026/12/03`)로 */
export const shownDay = (iso: string) => iso.replaceAll('-', '/')

const B36 = '0123456789abcdefghijklmnopqrstuvwxyz'

/**
 * **겹치지 않는 꼬리표**(리뷰 R-107 가, 03-decisions 13-190 ①). `String(Date.now()).slice(-6)` 은 1,000초(`-7` 은 1만 초)마다
 * 돌아 쌓인 e2e DB 에서 앞선 실행의 메일 · 이름과 겹쳤다(`u12k-links` 임직원 만들기 409).
 *
 * - 길이를 주지 않으면 시각 전부(36진 8자) + 무작위 3자 = 11자 — 시각이 돌지 않으니 앞선 실행과 겹칠 수 없다.
 * - 길이를 주면 그 길이의 무작위 36진 글자 — 화면에 보이는 이름 길이가 단언에 걸려 예전 길이를 지켜야 하는 곳. 6자면 약 21억 가지라
 *   쌓인 DB 의 수천 값과 겹칠 확률이 백만분의 몇이고, 같은 앞글자(`e2e-…-`)끼리만 겹침이 문제가 된다.
 *
 * 영문 소문자와 숫자만 — 메일 · 이름 · 자산번호 어디에 붙여도 된다. 숫자만이어야 하는 곳(숫자로 셈하는 곳)에는 쓰지 않는다.
 */
export function uniqueTag(len?: number): string {
  const rand = (n: number) => Array.from({ length: n }, () => B36[randomInt(36)]).join('')
  return len === undefined ? `${Date.now().toString(36)}${rand(3)}` : rand(len)
}

/**
 * **쓰이지 않은 분류 코드**(리뷰 R-107 가) — `head` 한 글자 + 영문 대문자 세 글자. 분류 코드는 트리 전체에서 유일해 쌓인 DB 에서
 * 시각으로 고른 코드(26³ = 17,576 가지가 돈다)가 앞선 실행과 겹치면 서버가 막는다. 지금 트리를 읽어 비어 있는 코드를 고른다.
 */
export async function unusedClassCode(page: Page, head: string): Promise<string> {
  type Node = { code: string; children: Node[] }
  const used = new Set<string>()
  const walk = (ns: Node[]) => { for (const n of ns) { used.add(n.code); walk(n.children) } }
  const res = await page.request.get('/api/classification/classes')
  expect(res.status()).toBe(200)
  walk((await res.json()) as Node[])
  for (;;) {
    const code = head + Array.from({ length: 3 }, () => String.fromCharCode(65 + randomInt(26))).join('')
    if (!used.has(code)) return code
  }
}

/**
 * **실사 회차를 닫기 전에, 이 테스트가 보지 않는 항목을 확인해 둔다**(리뷰 R-107 나, 03-decisions 13-190 ②).
 *
 * 회차는 폐기되지 않은 모든 자산으로 열리고, 마감하면 확인하지 못한 항목이 모두 미확인(유예)으로 남아 "지난 회차" 표에 실린다.
 * `operations` · `r80-four` 가 실행마다 회차를 열고 거의 전부를 미확인으로 닫아, 쌓인 e2e DB 에서 줄이 자산 수 × 회차 수로 커졌고
 * `/ko/audit` 이 12초 · 6MB 가 되어 "회차 열기" 칸이 제때 그려지지 못했다. 실사 화면(앱 코드)은 바꾸지 않는다(13-190 ②) —
 * 테스트가 남기는 미확인 줄을 줄인다.
 *
 * - 기본 — 열린 회차의 미확인(`PENDING`) 항목을 `keep`(자산번호)에 든 것만 남기고 확인한다. 마감하면 `keep` 만 미확인이 된다.
 * - `past: true` — 닫힌 회차의 유예 중(`MISSING`) 항목(앞선 실행이 남긴 것)을 확인한다. 유예 중 확인은 화면에 있는 길이다(03-flows 9).
 *   조사 대상으로 넘어간(`ESCALATED`) 항목은 확인할 수 없어 그대로 둔다. 이 정리는 `auth.setup.ts` 가 실행마다 한 번 한다 —
 *   예전 테스트가 쌓은 수천 줄을 처음 한 번 걷어 내고, 그 뒤로는 남는 줄이 거의 없다.
 *
 * 무엇을 확인할지는 DB 에서 읽기만 하고(서버와 같은 `.env` 의 `DATABASE_URL`), 확인은 화면과 같은 api(`/api/audit/check`)로 한다 —
 * 상태 변경 · 자산 이력이 앱의 한 트랜잭션으로 남는다. 화면을 열기 **전에** 부른다(쌓인 표를 그리는 데 드는 시간을 기다리지 않게).
 *
 * @returns 확인한 항목 수
 */
export async function settleAudit(page: Page, keep: string[] = [], { past = false } = {}): Promise<number> {
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: must('DATABASE_URL') }) })
  let ids: string[]
  try {
    const rows = await db.auditItem.findMany({
      where: past
        ? { status: 'MISSING', round: { status: 'CLOSED' }, asset: { assetNo: { notIn: keep }, opStatus: { not: 'DISPOSED' } } }
        // 회차 시작 뒤 폐기한 자산은 대상이 아니다 — 확인은 409(리뷰 R-385)
        : { status: 'PENDING', round: { status: 'OPEN' }, asset: { assetNo: { notIn: keep }, opStatus: { not: 'DISPOSED' } } },
      select: { id: true },
    })
    ids = rows.map((r) => r.id)
  } finally {
    await db.$disconnect()
  }
  // 여덟 개씩 나란히 보낸다 — 서버가 항목 하나를 약 11ms 에 처리해(자산 760대 ≈ 8.6초, 2026-12-05 로컬) 더 나란히 해도 빨라지지 않았다.
  // 회차는 폐기되지 않은 모든 자산으로 열리므로 이 시간은 자산 수에 비례한다(PR 의 남은 위험)
  for (let i = 0; i < ids.length; i += 8) {
    await Promise.all(ids.slice(i, i + 8).map(async (itemId) => {
      const res = await page.request.post('/api/audit/check', { data: { itemId } })
      expect(res.status(), '실사 항목 확인').toBe(200)
    }))
  }
  return ids.length
}

/**
 * 열린 실사 회차 표에서 `text` 가 있는 줄의 쪽으로 간다 — 표가 쪽을 나누므로(screens/inventory-audit "페이지 나눔", 리뷰 R-380)
 * 한 쪽 500건으로 1쪽부터 차례로 본다. 회차가 열려 있어야 한다. 찾은 주소를 돌려준다.
 */
export async function gotoAuditRow(page: Page, text: string): Promise<string> {
  await expect(page.locator('.audit__controls')).toBeVisible({ timeout: 15_000 })
  for (let p = 1; p <= 40; p += 1) {
    const url = `/ko/audit?size=500${p > 1 ? `&page=${p}` : ''}`
    await page.goto(url)
    const row = page.locator('.audit__table').first().locator('tbody tr').filter({ hasText: text })
    if (await row.count()) return url
    if (!(await page.locator('.pager__nav a[rel=next]').count())) break
  }
  throw new Error(`실사 표에 ${text} 줄이 없습니다`)
}

/**
 * 검색형 사람 선택 칸(`core/ui/person-pick.tsx`, 13-362 · 리뷰 R-280)에서 한 사람을 고른다.
 * `field` 는 칸 단추(한 사람 칸) 또는 펼침 단추(여러 사람 칸). 이름을 쳐서 후보가 뜨면 그 이름의 첫 줄을 누른다.
 */
/** 폼 안 여러 사람 칸(13-365)에서 한 사람을 찾아 칩으로 고르고, 목록을 닫는다(열린 목록이 아래 버튼을 덮지 않게) */
export async function pickChip(scope: Locator, name: string, id?: string): Promise<void> {
  const search = scope.locator('input.pick__search')
  await search.fill(name)
  // 후보 목록 안에서만 — 칸 위 한 줄의 직무 선택 칸(13-367 ⑤)도 option 을 가진다
  await (id ? scope.locator(`[role="option"][data-id="${id}"]`) : scope.getByRole('listbox').getByRole('option').filter({ hasText: name }).first()).click()
  await search.fill('')
  await search.press('Escape')
}

/** 여러 사람 칸에서 검색어 `q` 의 후보(최대 20명) 앞 n명을 칩으로 고르고 닫는다. 고른 수를 돌려준다 */
export async function pickFirstChips(scope: Locator, n: number, q = '점검 대상'): Promise<number> {
  const search = scope.locator('input.pick__search')
  await search.fill(q)
  const options = scope.getByRole('listbox').getByRole('option')
  await expect(options.first()).toBeVisible()
  const k = Math.min(n, await options.count())
  for (let i = 0; i < k; i++) await options.nth(i).click()
  await search.press('Escape')
  return k
}

export async function pickPerson(scope: Page | Locator, field: Locator, name: string, id?: string): Promise<void> {
  await field.click()
  const search = scope.locator('input.pick__search')
  await search.fill(name)
  // 같은 이름이 여럿일 수 있으면 id 로 그 줄을 고른다(줄의 `data-id`)
  await (id ? scope.locator(`[role="option"][data-id="${id}"]`) : scope.getByRole('option').filter({ hasText: name }).first()).click()
}

/**
 * 지난 회차의 유예 중 항목 하나를 **조사 대상으로 올린다** — 유예 만료(매일 03:00 작업 `runAuditEscalation`)는 1개월이 지나야 생긴다
 * (리뷰 R-385 지난 회차의 판정 결과). 작업과 같은 값(항목 `ESCALATED` · 승격 시각, 자산 사고 상태 `INVESTIGATING`)을 그 한 줄에만 적는다.
 * 닫힌 회차의 유예 중인 그 자산 한 줄이 아니면 멈춘다.
 */
export async function escalateAuditItem(assetId: string) {
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: must('DATABASE_URL') }) })
  try {
    const { count } = await db.auditItem.updateMany({
      where: { assetId, status: 'MISSING', round: { status: 'CLOSED' } },
      data: { status: 'ESCALATED', escalatedAt: new Date(Date.now() - 60_000) },
    })
    expect(count, '닫힌 회차의 유예 중 항목 한 줄').toBe(1)
    await db.asset.update({ where: { id: assetId }, data: { incidentStatus: 'INVESTIGATING', version: { increment: 1 } } })
  } finally {
    await db.$disconnect()
  }
}
