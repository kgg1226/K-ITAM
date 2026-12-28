import { expect, test, type Page } from '@playwright/test'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@prisma/client'
import { clearDueSoon, overflowsX, uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-237 — 도메인 · 인증서 만료일 자동 확인(03-flows 33 · 03-decisions 13-283).
 * 확인 자체(DNS · TLS · RDAP · 사설 주소 거절 · 실패 일수)는 DB 테스트 `tests/app/domain-check.db.test.ts` 가 가짜 응답으로 본다 — 여기서는 화면만.
 * 테스트가 "도메인" 분류와 자산을 만들고, 매일 확인이 남겼을 상태(`domain_check`)를 DB 에 넣는다.
 * 캡처는 `SHOT_DIR` 이 있을 때만(docs/review/captures/r237/).
 */

async function shot(page: Page, name: string) {
  if (!process.env.SHOT_DIR) return
  await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true })
}

const db = () => new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) })
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000)
const dayAfter = (n: number) => new Date(Date.now() + n * 86_400_000 + 9 * 3_600_000).toISOString().slice(0, 10)
const blank = { serial: null, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null }

test('도메인 자산 — 상세 머리 줄 · 실패 태그 · 양식 체크 칸 · 곧 만료 · 오늘 할 일(리뷰 R-237)', async ({ page }) => {
  test.setTimeout(120_000)
  const errs = watchErrors(page)
  const tag = uniqueTag(5).toLowerCase()
  const c = db()
  try {
    // 곧 만료 다섯 줄에 이 테스트의 도메인이 들게 — 지난 회차의 도메인은 폐기하고, 다른 테스트가 남긴 줄은 치운다
    await c.asset.updateMany({ where: { name: { startsWith: 'shop-', endsWith: '.example' } }, data: { opStatus: 'DISPOSED', holderId: null } })
    await clearDueSoon(page)
    const cls = await c.classification.create({ data: { level: 1, name: `도메인 ${tag}`, code: `DM${tag.slice(0, 2).toUpperCase()}` } })
    const defs = [['registrar', '등록 기관', 'text'], ['domain_expires', '만료일', 'date'], ['auto_renew', '자동 갱신', 'boolean'],
      ['dns_provider', 'DNS 관리처', 'text'], ['ssl_expires', 'SSL 인증서 만료일', 'date']] as const
    for (const [i, [key, label, type]] of defs.entries()) await c.attrDef.create({ data: { classId: cls.id, key, label, type, order: i } })

    const make = async (name: string, attrs: Record<string, unknown>) => {
      const res = await page.request.post('/api/lifecycle/assets', { data: { name, classId: cls.id, attrs, ...blank } })
      expect(res.status()).toBe(201)
      return ((await res.json()) as { id: string }).id
    }
    // ① 잘 읽는 도메인 — 12일 뒤 만료 · 자동 갱신 켬 ② 9일째 실패 ③ RDAP 없는 도메인(직접 입력)
    const ok = await make(`shop-${tag}.example`, { registrar: '예시 등록 기관', auto_renew: true, dns_provider: '예시 DNS' })
    const bad = await make(`intra-${tag}.example`, { registrar: '예시 등록 기관' })
    const manual = await make(`www.${tag}.invalidtld`, {})
    const put = async (id: string, attrs: Record<string, string | boolean>, check: Record<string, unknown>) => {
      const a = await c.asset.findUniqueOrThrow({ where: { id } })
      await c.asset.update({ where: { id }, data: { attrs: { ...(a.attrs as Record<string, string | boolean>), ...attrs } as Record<string, string | boolean> } })
      await c.domainCheck.update({ where: { assetId: id }, data: check })
    }
    await put(ok, { domain_expires: dayAfter(12), ssl_expires: dayAfter(25) }, { rdap: true, checkedAt: daysAgo(0), okAt: daysAgo(0) })
    await put(bad, { domain_expires: dayAfter(200), ssl_expires: dayAfter(40) }, { rdap: true, checkedAt: daysAgo(0), okAt: daysAgo(9), failSince: daysAgo(8), failReason: 'PRIVATE' })
    await put(manual, { ssl_expires: dayAfter(60), domain_expires: dayAfter(90) }, { rdap: false, checkedAt: daysAgo(0), okAt: daysAgo(0) })

    for (const w of [1280, 390]) {
      await page.setViewportSize({ width: w, height: 900 })
      // 상세 — 머리 줄 "자동 확인 · 날짜"
      await page.goto(`/ko/assets/${ok}`)
      const head = page.locator('.asset-page__auto-check')
      await expect(head).toContainText('자동 확인 · ')
      await expect(page.locator('.asset-page__more .tag', { hasText: '확인 실패' })).toHaveCount(0)
      await shot(page, `detail-ok-${w}`)
      // 9일째 실패 — 자동 칸 둘에 주황 태그
      await page.goto(`/ko/assets/${bad}`)
      const fail = page.locator('.asset-page__more .tag', { hasText: '확인 실패 · 9일' })
      await expect(fail).toHaveCount(2)
      await expect(fail.first()).toHaveClass(/tag--late/)
      expect(await overflowsX(page)).toBe(false)
      await shot(page, `detail-fail-${w}`)
    }
    // RDAP 없음 — 머리 줄 title
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.goto(`/ko/assets/${manual}`)
    await expect(page.locator('.asset-page__auto-check')).toHaveAttribute('title', '도메인 만료일은 직접 입력(등록 정보 조회 미지원)')

    // 양식 — 켜짐이면 인증서는 글자, RDAP 없는 도메인 만료일은 입력 칸. 끄면 둘 다 입력 칸
    await page.goto(`/ko/assets/${manual}/edit`)
    const box = page.getByRole('checkbox', { name: '자동 확인' })
    await expect(box).toBeChecked()
    await expect(page.locator('#attr-ssl_expires')).toHaveText(new RegExp(dayAfter(60).replaceAll('-', '/')))
    await expect(page.locator('input#attr-domain_expires, #attr-domain_expires input').first()).toBeVisible()
    await shot(page, 'form-auto-1280')
    await box.uncheck()
    await expect(page.locator('p#attr-ssl_expires')).toHaveCount(0)
    await shot(page, 'form-manual-1280')
    await page.setViewportSize({ width: 390, height: 900 })
    await box.check()
    expect(await overflowsX(page)).toBe(false)
    await shot(page, 'form-auto-390')

    // 대시보드 — 곧 만료 "도메인" · "인증서" 줄(자동 갱신 태그) · 오늘 할 일 "자동 확인 실패"
    for (const w of [1280, 390]) {
      await page.setViewportSize({ width: w, height: 900 })
      await page.goto('/ko')
      const soon = page.locator('.soon-card tr', { hasText: `shop-${tag}.example` })
      await expect(soon.filter({ hasText: '도메인' })).toHaveCount(1)
      await expect(soon.filter({ hasText: '도메인' }).locator('.tag', { hasText: '자동 갱신' })).toHaveCount(1)
      await expect(soon.filter({ hasText: '인증서' })).toHaveCount(1)
      const today = page.locator('.today-card', { hasText: '자동 확인 실패' })
      await expect(today).toBeVisible()
      await expect(today.locator('.today-card__num')).toHaveClass(/is-warn/)
      await shot(page, `dashboard-${w}`)
    }
    // 오늘 할 일 → 목록 `domain=fail`
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.locator('.today-card', { hasText: '자동 확인 실패' }).click()
    await expect(page).toHaveURL(/domain=fail/)
    await expect(page.locator('main tbody tr', { hasText: `intra-${tag}.example` })).toHaveCount(1)
    await expect(page.locator('main tbody tr', { hasText: `shop-${tag}.example` })).toHaveCount(0)
    await shot(page, 'list-fail-1280')
  } finally {
    await c.$disconnect()
  }
  expect(errs).toEqual([])
})
