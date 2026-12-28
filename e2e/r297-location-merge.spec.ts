import { expect, test, type Page } from '@playwright/test'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@prisma/client'
import { uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-297 — 설치 위치 합침 확인 창(03-flows 26 "이름 변경", 03-decisions 13-353, screens "설치 위치" 2026-12-24 줄).
 * - 다른 위치와 같은 이름(대소문자만 달라도)으로 저장하면 확인 창: 제목 · 본문 세 줄 · 경고 한 줄 · [취소] · [합침]
 * - [취소] 면 두 위치 그대로, [합침] 이면 목록에서 한 줄이 사라지고 자산 수가 합해진다
 * - 이름이 겹치지 않으면 창 없이 저장
 * 확인 표시 없는 합침 요청의 서버 거절은 DB 테스트 `tests/app/install-location.db.test.ts` 가 본다(화면 밖 요청도 이 테스트가 본다).
 * 이름은 지어낸 값. 캡처는 `SHOT_DIR` 이 있을 때만(docs/review/captures/r297/).
 */
test.describe.configure({ mode: 'serial' })
test.use({ deviceScaleFactor: 2 })

const db = () => new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) })
const KEY = 'install_location'

async function shot(page: Page, name: string) {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true })
}

async function dark(page: Page, on: boolean) {
  await page.evaluate((d) => { if (d) document.documentElement.dataset.theme = 'dark'; else delete document.documentElement.dataset.theme }, on)
  if (on) await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(23, 24, 28)')
}

test('관리자 — 같은 이름으로 변경하면 합침 확인 창, [취소] 는 그대로 · [합침] 은 한 줄로 (R-297)', async ({ page }) => {
  test.setTimeout(180_000)
  const errors = watchErrors(page)
  const tag = uniqueTag(5)
  const letters = () => Array.from({ length: 3 }, () => String.fromCharCode(65 + Math.floor(Math.random() * 26))).join('')
  const keep = `2층 서버실 ${tag}`
  const typo = `2층서버실 ${tag}`
  const other = `3층 통신실 ${tag}`
  const c = db()
  const ids: Record<string, string> = {}
  try {
    const srv = await c.classification.create({ data: { name: `서버 ${tag}`, code: `M${letters()}`, level: 1 } })
    await c.attrDef.create({ data: { classId: srv.id, key: KEY, label: '설치 위치', type: 'text' } })
    for (const [name, zone] of [[keep, true], [typo, false], [other, false]] as const) {
      ids[name] = (await c.installLocation.create({ data: { name, protectedZone: zone } })).id
    }
    const at = [keep, keep, typo, typo, typo]
    for (const [i, loc] of at.entries()) {
      await c.asset.create({ data: { assetNo: `M${tag}-${i}`, name: `서버 ${i + 1}`, classId: srv.id, attrs: { [KEY]: loc } } })
    }
  } finally {
    await c.$disconnect()
  }
  const row = (n: string) => page.locator(`tr[data-location="${n}"]`)
  // 조사는 이름 끝 글자를 따른다(리뷰 R-299) — 이름 끝이 실행마다 다른 태그라 둘 다 받는다
  const dialog = page.getByRole('dialog', { name: new RegExp(`^'${keep}' (과|와) 합침$`) })

  // 겹치지 않는 이름 — 창 없이 저장
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto(`/ko/settings/locations?edit=${ids[other]}`)
  await row(other).getByLabel('위치 이름').fill(`${other} B`)
  await row(other).getByRole('button', { name: '저장' }).click()
  await expect(row(`${other} B`)).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)

  // 같은 이름(대소문자 · 앞뒤 공백 무시 — 여기서는 띄어쓰기를 고친 이름) → 창
  await page.goto(`/ko/settings/locations?edit=${ids[typo]}`)
  await row(typo).getByLabel('위치 이름').fill(`  ${keep} `)
  await row(typo).getByRole('button', { name: '저장' }).click()
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('listitem')).toHaveText(['자산 3대 이동', `'${typo}' 위치 삭제`, `보호구역 · 기타 값은 '${keep}' 기준`])
  await expect(dialog.getByText('합친 뒤 나눌 수 없음')).toBeVisible()
  await expect(dialog.getByRole('button', { name: '취소' })).toBeFocused()
  await shot(page, 'merge-light-1280')
  await dark(page, true)
  await shot(page, 'merge-dark-1280')
  await dark(page, false)

  // [취소] — 두 위치 그대로
  await dialog.getByRole('button', { name: '취소' }).click()
  await expect(dialog).toBeHidden()
  await page.goto('/ko/settings/locations')
  await expect(row(typo)).toBeVisible()
  await expect(row(keep).locator('td.num')).toHaveText('2')

  // [합침] — 한 줄이 사라지고 자산 수가 합해진다
  await page.goto(`/ko/settings/locations?edit=${ids[typo]}`)
  await row(typo).getByLabel('위치 이름').fill(keep.toUpperCase())
  await row(typo).getByRole('button', { name: '저장' }).click()
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: '합침' }).click()
  await expect(row(typo)).toHaveCount(0)
  await expect(row(keep).locator('td.num')).toHaveText('5')
  await shot(page, 'merged-light-1280')

  // 변경 이력 — 남는 위치 한 줄 "위치 합침 · '변경한 이름' · 자산 n대"
  await page.goto('/ko/settings/changes?entity=install_location')
  await expect(page.getByText(`위치 합침 · '${typo}' · 자산 3대`).first()).toBeVisible()
  await shot(page, 'history-light-1280')

  expect(errors).toEqual([])
})
