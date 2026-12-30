import { test as setup } from '@playwright/test'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@prisma/client'
import { loginEither, settleAudit } from './helpers'

export const STATE = 'e2e/.auth/state.json'

/**
 * 로그인은 한 번만 한다. 테스트마다 새로 로그인하면 **앞 세션이 살아 있는 동안
 * 다시 들어가지 못해** 뒤 테스트가 통째로 막힌다 — 실제로 다섯 번째에서 걸렸다.
 */
setup('로그인 상태를 만든다', async ({ page }) => {
  await loginEither(page, { fresh: true })
  await page.context().storageState({ path: STATE })
})

/**
 * **대시보드 시작 순서를 숨겨 둔다**(flows/core-common 49 · 03-decisions 13-396 · 리뷰 R-342). 등록이 없는 DB 에서는 e2e 계정(최고 관리자)에게
 * 시작 순서가 보이고 그동안 값이 없는 카드가 숨는다 — 새 DB 의 대시보드 카드를 보는 기존 테스트가 단언을 그대로 지키도록 준비 단계에서 숨긴다.
 * 시작 순서 자체는 `r342-start-order.spec.ts` 가 다시 켜고 보고 끝나면 다시 숨긴다. 일반 설정의 "모두 다시 보기" 를 누르는 테스트도 끝에 다시 숨긴다
 */
setup('대시보드 시작 순서를 숨겨 둔다', async ({ browser }) => {
  const ctx = await browser.newContext({ storageState: STATE, extraHTTPHeaders: { origin: 'http://localhost:3000' } })
  const res = await ctx.request.post('http://localhost:3000/api/settings/guides', { data: { key: 'start-order' } })
  await ctx.close()
  if (res.status() !== 204) throw new Error(`시작 순서를 숨기지 못했다: ${res.status()}`)
})

/**
 * **설치한 날을 2년 전으로 앞당긴다**(03-flows 26 "설치한 날", 03-decisions 13-395 · 리뷰 R-341). 정기 점검은 설치한 날 — 가장 먼저 생성된
 * 로그인 계정(시드의 기본 계정)의 생성일 — 이 속한 기간부터 확인하므로, 빈 DB 에 시드만 넣은 CI 에서는 "기한 지남" 줄이 하나도 없다.
 * 기한 지남 · 앞 기간 줄을 보는 화면 테스트(r188 · r264 · r191 · r197 · r224 · r239 · r278 등)가 단언을 그대로 지키도록 준비 단계에서
 * 그 계정의 생성일만 앞당긴다. 이미 2년보다 앞이면 그대로 둔다. 새 설치 모습은 DB 테스트(periodic-check.db.test)가 본다.
 */
setup('설치한 날을 2년 전으로 앞당긴다', async () => {
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) })
  try {
    const twoYearsAgo = new Date(Date.now() - 2 * 365 * 86_400_000)
    const first = await db.user.findFirst({ orderBy: { createdAt: 'asc' }, select: { id: true, createdAt: true } })
    if (first && first.createdAt > twoYearsAgo) await db.user.update({ where: { id: first.id }, data: { createdAt: twoYearsAgo } })
  } finally {
    await db.$disconnect()
  }
})

/**
 * **앞선 실행이 남긴 실사 미확인을 확인해 둔다**(리뷰 R-107 나, 03-decisions 13-190 ②). 예전 `operations` · `r80-four` 는 회차를 닫을
 * 때마다 원장의 자산을 거의 전부 미확인으로 남겨, 쌓인 DB 의 `/ko/audit` 이 "지난 회차" 표를 그리느라 느려졌다. 이제 두 테스트는 닫기 전에
 * 확인해 두어 줄을 남기지 않는다 — 여기서는 그 전에 쌓인 줄을 걷어 낸다. 처음 한 번은 쌓인 줄 수만큼(약 11ms × 줄) 걸리고, 그 뒤로는
 * 걷어 낼 것이 거의 없다. 테스트 하나의 제한(60초)을 그 한 번에만 넓힌다 — 화면을 기다리는 시간이 아니라 쌓인 자료를 정리하는 시간이다.
 */
setup('앞선 실행이 남긴 실사 미확인을 확인해 둔다', async ({ browser }) => {
  setup.setTimeout(600_000)
  const ctx = await browser.newContext({ storageState: STATE })
  try {
    await settleAudit(await ctx.newPage(), [], { past: true })
  } finally {
    await ctx.close()
  }
})
