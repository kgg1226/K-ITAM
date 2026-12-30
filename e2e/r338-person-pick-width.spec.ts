import { randomInt } from 'node:crypto'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { pickPerson, uniqueTag, watchErrors } from './helpers'

/**
 * 사람 한 명 선택 칸의 너비(03-decisions 13-362 ② · 리뷰 R-338, 04-ui "사람 한 명 선택 칸").
 *
 * - 비어 있어도 너비 12.5rem — 내용 너비를 따라 22px 로 축소되지 않는다. 칸 안에 "사용자 선택" 을 보인다.
 * - 이름을 선택해도 너비가 변하지 않는다(긴 이름은 말줄임).
 * - 480px 이하에서는 줄 전체를 쓰고 가로로 넘치지 않는다.
 */
async function post<T = { id: string; name: string }>(page: Page, url: string, data: unknown): Promise<T> {
  const res = await page.request.post(url, { data })
  expect(res.ok(), `${url} ${res.status()}`).toBeTruthy()
  return (await res.json()) as T
}
const width = async (l: Locator) => (await l.boundingBox())!.width
const noOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
const code = () => Array.from({ length: 3 }, () => String.fromCharCode(65 + randomInt(26))).join('')
const blank = { serial: null, attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null }

test('자산 상세 할당 · 자산 목록 사용자 지정 — 빈 선택 칸의 너비와 빈 칸 글 (R-338)', async ({ page }) => {
  const errors = watchErrors(page)
  const tag = uniqueTag(5)
  const top = await post(page, '/api/classification/classes', { parentId: null, name: `E2E 너비 ${tag}`, code: code() })
  const sub = await post(page, '/api/classification/classes', { parentId: top.id, name: `E2E 너비 노트북 ${tag}`, code: code() })
  const person = await post(page, '/api/directory/people', { email: `e2e-r338-${tag}@example.com`, name: `이름이아주긴임직원테스트계정 ${tag}`, orgId: null, jobRoleId: null })
  const asset = await post<{ id: string }>(page, '/api/lifecycle/assets', { ...blank, classId: sub.id, name: `E2E 너비 노트북 ${tag}` })

  for (const vw of [1280, 390]) {
    await page.setViewportSize({ width: vw, height: 900 })
    // 자산 상세 › [할당]
    await page.goto(`/ko/assets/${asset.id}`)
    await page.getByRole('button', { name: '할당', exact: true }).click()
    const panel = page.locator('.actions__panel')
    const holder = panel.locator('.pick--one').first()
    await expect(panel.locator('#holder')).toHaveText('사용자 선택')
    const empty = await width(holder)
    if (vw === 1280) {
      expect(empty).toBeGreaterThanOrEqual(180)
      await pickPerson(panel, panel.locator('#holder'), person.name, person.id)
      await expect(panel.locator('#holder')).toHaveText(person.name)
      expect(await width(holder)).toBe(empty) // 이름을 선택해도 너비가 변하지 않는다
      await panel.getByRole('button', { name: `${person.name} 선택 지우기` }).click()
      expect(await width(holder)).toBe(empty)
    } else {
      expect(empty).toBeGreaterThan(300) // 줄 전체
      expect(await noOverflow(page)).toBe(0)
    }

    // 자산 목록 › 자산 선택 › [사용자 지정]
    await page.goto(`/ko/assets?q=${encodeURIComponent(`E2E 너비 노트북 ${tag}`)}`)
    await page.getByRole('checkbox', { name: '이 페이지의 자산 모두 선택' }).check()
    const bar = page.locator('.bulk-bar')
    await bar.getByRole('button', { name: '사용자 지정' }).click()
    await expect(bar.locator('#bulk-holder')).toHaveText('사용자 선택')
    const pick = bar.locator('.pick--one')
    if (vw === 1280) expect(await width(pick)).toBeGreaterThanOrEqual(180)
    else expect(await noOverflow(page)).toBe(0)
  }
  expect(errors).toEqual([])
})
