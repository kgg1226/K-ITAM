import { expect, test, type Page } from '@playwright/test'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@prisma/client'
import pkg from '../package.json'
import { overflowsX, watchErrors } from './helpers'

/**
 * 리뷰 R-267 — 관리자 설정 머리의 버전 줄 · "업데이트 확인" 줄, 대시보드 오늘 할 일 "보안 업데이트 미적용"
 * (screens "관리자 설정" · 대시보드, 03-decisions 13-315, 기준 그림 releases-1222 1안).
 * 확인 기록(release_check)은 매일 작업이 쓰는 줄 하나라 테스트가 직접 넣고, 끝에 원래대로 돌린다. 버전 · 날짜는 지어낸 값.
 * 캡처는 `SHOT_DIR` 이 있을 때만(docs/review/captures/r267/).
 */

const db = () => new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) })
const shot = async (page: Page, name: string) => {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: false })
}
const [maj, min] = pkg.version.split('.').map(Number) as [number, number]
const SEC = `${maj}.${min + 1}.0`
const NEW = `${maj}.${min + 2}.0`
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000)

async function view(page: Page, path: string, theme: 'light' | 'dark', width: number) {
  await page.setViewportSize({ width, height: 900 })
  await page.goto(path)
  if (theme === 'dark') {
    await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
    await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(23, 24, 28)')
  }
}

test('버전 줄 · 업데이트 확인 줄 · 보안 업데이트 미적용 원 (R-267)', async ({ page }) => {
  test.setTimeout(120_000)
  const errors = watchErrors(page)
  const c = db()
  const before = await c.releaseCheck.findUnique({ where: { id: 1 } })
  const commit = '7e57c0de'.padEnd(40, '0')
  let deployId: string | null = null
  try {
    const firstOk = await c.deployRecord.findFirst({ where: { version: pkg.version, result: 'OK' } })
    if (!firstOk) deployId = (await c.deployRecord.create({ data: { at: daysAgo(3), commit, pr: null, result: 'OK', restored: false, stage: null, version: pkg.version }, select: { id: true } })).id
    const releases = [
      { version: NEW, publishedAt: daysAgo(1).toISOString(), security: false },
      { version: SEC, publishedAt: daysAgo(12).toISOString(), security: true },
    ]
    const data = { checkedAt: new Date(), okAt: new Date(), failSince: null, releases }
    await c.releaseCheck.upsert({ where: { id: 1 }, create: { id: 1, ...data }, update: data })

    // 관리자 설정 머리에는 버전 줄만 — 업데이트 확인 줄은 외부 연동 탭(13-383 ① · 리뷰 R-315)
    await view(page, '/ko/settings/admin', 'light', 1280)
    const version = page.locator('.release-head__version')
    await expect(version).toHaveText(new RegExp(`^v${pkg.version.replaceAll('.', '\\.')} · \\d{4}/\\d{2}/\\d{2} 설치$`))
    await expect(version).toHaveAttribute('title', /^커밋 [0-9a-f]{7}$/)
    await expect(page.locator('#update-check')).toHaveCount(0)
    await view(page, '/ko/settings/admin/integrations', 'light', 1280)
    const head = page.locator('#update-check')
    await expect(head.locator('.settings__label')).toHaveText('업데이트 확인')
    await expect(head.locator('.form-help')).toHaveText(new RegExp(`^최신 v${NEW.replaceAll('.', '\\.')} · 마지막 확인 \\d{4}/\\d{2}/\\d{2} \\d{2}:\\d{2}$`))
    const tag = head.locator('.tag--late')
    await expect(tag).toHaveText(`새 버전 v${NEW}`)
    await expect(tag).toHaveAttribute('title', /^공개 \d{4}\/\d{2}\/\d{2}$/)
    // 주황 태그 — 다른 화면의 tag--late 와 같은 색
    expect(await tag.evaluate((e) => getComputedStyle(e).color)).not.toBe(await head.locator('.settings__label').evaluate((e) => getComputedStyle(e).color))
    await expect(head.locator('.tag--quiet', { hasText: '서버 설정' })).toBeVisible()
    await shot(page, 'admin-1280-light')
    await view(page, '/ko/settings/admin/integrations', 'dark', 1280)
    await shot(page, 'admin-1280-dark')
    await view(page, '/ko/settings/admin/integrations', 'light', 390)
    expect(await overflowsX(page)).toBe(false)
    await shot(page, 'admin-390-light')

    // 대시보드 오늘 할 일 — 최고 관리자(테스트 계정)에게 원 하나, 숫자 = 공개 뒤 날수
    await view(page, '/ko', 'light', 1280)
    const card = page.locator('a.today-card', { has: page.locator('.today-card__label', { hasText: '보안 업데이트 미적용' }) })
    await expect(card).toHaveCount(1)
    await expect(card.locator('.today-card__num')).toHaveText('12')
    await expect(card.locator('.today-card__sub')).toHaveText(`v${SEC} · 공개 뒤 12일`)
    await expect(card).toHaveAttribute('href', '/ko/settings/admin/integrations#update-check')
    await card.scrollIntoViewIfNeeded()
    await shot(page, 'dashboard-1280-light')

    // 실패 3일째 — 주황 "확인 실패 · 3일" + 마지막 성공
    await c.releaseCheck.update({ where: { id: 1 }, data: { failSince: daysAgo(3), okAt: daysAgo(4) } })
    await view(page, '/ko/settings/admin/integrations', 'light', 1280)
    await expect(head.locator('.tag--late').first()).toHaveText('확인 실패 · 3일')
    await expect(head.locator('.form-help')).toHaveText(/^마지막 성공 \d{4}\/\d{2}\/\d{2} \d{2}:\d{2}$/)
    await shot(page, 'admin-1280-failing')
    expect(errors).toEqual([])
  } finally {
    if (before) await c.releaseCheck.update({ where: { id: 1 }, data: { checkedAt: before.checkedAt, okAt: before.okAt, failSince: before.failSince, releases: before.releases ?? [] } })
    else await c.releaseCheck.deleteMany({ where: { id: 1 } })
    if (deployId) await c.deployRecord.delete({ where: { id: deployId } })
    await c.$disconnect()
  }
})
