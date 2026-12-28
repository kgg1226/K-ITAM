import { expect, test, type Page } from '@playwright/test'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@prisma/client'
import { overflowsX, uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-302 — 지원 종료 OS 기기의 업그레이드 가능 여부 자동 판정(03-decisions 13-366 ② ③ ④).
 * ① 연동하지 않은 서버(기본): 기기 값이 DB 에 남아 있어도 판정 글에 출처 title · 둘째 줄이 없고 모델 값으로 판정한다.
 * ② `E2E_ENDPOINT=1`(서버를 `ENDPOINT_PROVIDER=intune` 으로 띄웠을 때만): 기기 값 교체(이유 셋 → "외 1") · 기기 값 업그레이드 ·
 *    모델 값 판정 · 판정 보류가 섞인 표. 수집 자체(응답 · 대조 · 실패한 날)는 DB 테스트 `tests/app/eol-upgrade.db.test.ts` 가 본다.
 * 자기가 만든 OS 판(`windows 10-e2e302`)만 보고, 캡처는 `SHOT_DIR` 이 있을 때만(docs/review/captures/r302/).
 */

const configured = process.env.E2E_ENDPOINT === '1'
const RELEASE = '10-e2e302'
const db = () => new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) })

async function shot(page: Page, name: string) {
  if (!process.env.SHOT_DIR) return
  await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true })
}

async function makeAsset(page: Page, name: string, serial: string, model: string): Promise<string> {
  const res = await page.request.post('/api/lifecycle/assets', {
    data: { name, classId: null, serial, attrs: {}, model, osProduct: 'windows', osRelease: RELEASE, osEdition: '', warrantyUntil: null, eolUntil: null },
  })
  expect(res.status()).toBe(201)
  return ((await res.json()) as { id: string }).id
}

/** 테스트 전용 OS 판 — 지원이 30일 전에 끝남. 상위 OS 는 지원 중인 11 판(없으면 만든다) */
async function seedEol(c: PrismaClient) {
  const past = new Date(Date.now() - 30 * 86_400_000)
  const future = new Date(Date.now() + 400 * 86_400_000)
  const link = 'https://learn.microsoft.com/windows/release-health/'
  await c.osEol.upsert({
    where: { product_release_edition: { product: 'windows', release: RELEASE, edition: '' } },
    create: { product: 'windows', release: RELEASE, edition: '', label: '10 E2E302', eolDate: past, policyLink: link }, update: { eolDate: past },
  })
  await c.osEol.upsert({
    where: { product_release_edition: { product: 'windows', release: '11-e2e302', edition: '' } },
    create: { product: 'windows', release: '11-e2e302', edition: '', label: '11 E2E302', eolDate: future, policyLink: link }, update: { eolDate: future },
  })
}

const rowOf = (page: Page, name: string) => page.locator('table.eol tbody tr', { hasText: name })
const verdict = (page: Page, name: string) => rowOf(page, name).locator('.eol__verdict')

test('연동하지 않은 설치처 — 남은 기기 값을 쓰지 않고 출처 title · 둘째 줄이 없다(리뷰 R-302)', async ({ page }) => {
  test.skip(configured, '연동한 서버에서는 ② 가 본다')
  const errs = watchErrors(page)
  const tag = uniqueTag(6)
  const model = `Nova E2E-${tag}`
  const c = db()
  let id: string
  try {
    await seedEol(c)
    id = await makeAsset(page, `노트북 ${tag}`, `EXW-${tag}`, model)
    await c.endpointStatus.create({ data: {
      assetId: id, provider: 'INTUNE', collectedAt: new Date(), upgradeEligibility: 'notCapable', upgradeFailed: ['tpmCheckFailed'], upgradeAt: new Date(),
    } })
  } finally {
    await c.$disconnect()
  }
  const res = await page.request.post('/api/eol/hw-support', { data: { model, maxOs: 'windows 11-e2e302' } })
  expect(res.ok()).toBe(true)
  await page.goto('/ko/eol')
  await expect(verdict(page, `노트북 ${tag}`)).toHaveText('OS 업그레이드 필요')
  expect(await verdict(page, `노트북 ${tag}`).getAttribute('title')).toBeNull()
  await expect(rowOf(page, `노트북 ${tag}`).locator('.eol__reason')).toHaveCount(0)
  expect(errs).toEqual([])
})

test('연동한 설치처 — 기기 값 · 모델 값 · 판정 보류가 섞인 표(리뷰 R-302)', async ({ page }) => {
  test.skip(!configured, 'E2E_ENDPOINT=1 · 서버 ENDPOINT_PROVIDER=intune 일 때만')
  test.setTimeout(120_000)
  const errs = watchErrors(page)
  const tag = uniqueTag(6)
  const known = `Nova E2E-${tag}`
  const unknownModel = `Orbit E2E-${tag}`
  const names = { rep: `노트북 ${tag}-교체`, up: `노트북 ${tag}-업그레이드`, model: `노트북 ${tag}-모델`, hold: `노트북 ${tag}-보류`, rep2: `노트북 ${tag}-메모리` }
  await page.goto('/ko/eol')
  const holdCell = page.locator('.eol-stats__cell', { hasText: '판정 보류' }).locator('dd')
  const holdBefore = Number((await holdCell.textContent())!.replace(/\D/g, ''))

  const c = db()
  const at = new Date()
  try {
    await seedEol(c)
    const rep = await makeAsset(page, names.rep, `EXW-${tag}1`, unknownModel)
    const up = await makeAsset(page, names.up, `EXW-${tag}2`, unknownModel)
    await makeAsset(page, names.model, `EXW-${tag}3`, known)
    await makeAsset(page, names.hold, `EXW-${tag}4`, unknownModel)
    const rep2 = await makeAsset(page, names.rep2, `EXW-${tag}5`, known)
    await c.endpointStatus.createMany({ data: [
      { assetId: rep, provider: 'INTUNE', collectedAt: at, upgradeEligibility: 'notCapable', upgradeAt: at,
        upgradeFailed: ['tpmCheckFailed', 'processorFamilyCheckFailed', 'processorSpeedCheckFailed', 'secureBootCheckFailed', 'ramCheckFailed'] },
      { assetId: up, provider: 'INTUNE', collectedAt: at, upgradeEligibility: 'capable', upgradeAt: at, upgradeFailed: [] },
      // 모델 값은 업그레이드인데 기기 값이 교체 — 기기 값이 앞선다
      { assetId: rep2, provider: 'INTUNE', collectedAt: at, upgradeEligibility: 'notCapable', upgradeAt: at, upgradeFailed: ['ramCheckFailed'] },
    ] })
  } finally {
    await c.$disconnect()
  }
  const res = await page.request.post('/api/eol/hw-support', { data: { model: known, maxOs: 'windows 11-e2e302' } })
  expect(res.ok()).toBe(true)

  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/ko/eol')
  const day = (() => { const d = new Date(at.getTime() + 9 * 3_600_000); return d.toISOString().slice(0, 10).replaceAll('-', '/') })()
  await expect(verdict(page, names.rep)).toHaveText('기기 교체')
  await expect(verdict(page, names.rep)).toHaveAttribute('title', `PC 관리 프로그램 · ${day}`)
  const why = rowOf(page, names.rep).locator('.eol__reason')
  await expect(why).toHaveText('메모리 부족 · 프로세서 미지원 외 2')
  await expect(why).toHaveAttribute('title', '메모리 부족 · 프로세서 미지원 · 보안 칩 미지원 · 보안 부팅 미지원')
  await expect(rowOf(page, names.rep2).locator('.eol__reason')).toHaveText('메모리 부족')
  await expect(verdict(page, names.rep2)).toHaveText('기기 교체')

  await expect(verdict(page, names.up)).toHaveText('OS 업그레이드 필요')
  await expect(verdict(page, names.up)).toHaveAttribute('title', `PC 관리 프로그램 · ${day}`)
  await expect(rowOf(page, names.up).locator('.eol__reason')).toHaveCount(0)

  await expect(verdict(page, names.model)).toHaveText('OS 업그레이드 필요')
  await expect(verdict(page, names.model)).toHaveAttribute('title', '모델 값')
  await expect(rowOf(page, names.model).locator('.eol__reason')).toHaveCount(0)

  await expect(verdict(page, names.hold)).toHaveText('판정 보류')
  expect(await verdict(page, names.hold).getAttribute('title')).toBeNull()
  // 판정 보류 칸 — 형태는 그대로, 기기 값이 있는 둘은 보류로 세지 않는다(모델 미등록인 셋 가운데 하나만 늘어남)
  await expect(holdCell).toHaveText(`${holdBefore + 1}대`)
  expect(await overflowsX(page)).toBe(false)

  // 캡처 — 테스트가 만든 줄만 보이게 다른 줄을 숨긴다
  await page.evaluate((tag) => {
    for (const tr of document.querySelectorAll<HTMLTableRowElement>('table.eol tbody tr')) if (!tr.textContent?.includes(tag)) tr.style.display = 'none'
    for (const tr of document.querySelectorAll<HTMLTableRowElement>('.hw tbody tr')) if (!tr.textContent?.includes(tag)) tr.style.display = 'none'
  }, tag)
  await shot(page, 'mixed-light-1280')
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'))
  await shot(page, 'mixed-dark-1280')
  await page.emulateMedia({ colorScheme: 'light' })
  await page.evaluate(() => document.documentElement.removeAttribute('data-theme'))
  await page.setViewportSize({ width: 390, height: 844 })
  await page.reload()
  await page.evaluate((tag) => {
    for (const tr of document.querySelectorAll<HTMLTableRowElement>('table.eol tbody tr, .hw tbody tr')) if (!tr.textContent?.includes(tag)) tr.style.display = 'none'
  }, tag)
  // 좁은 화면은 표가 가로로 밀린다(기존 꼴) — 판정 칸이 보이게 표를 밀어 찍는다
  await rowOf(page, names.rep).locator('.eol__reason').scrollIntoViewIfNeeded()
  await expect(rowOf(page, names.rep).locator('.eol__reason')).toBeInViewport()
  await shot(page, 'mixed-390')
  expect(errs).toEqual([])
})
