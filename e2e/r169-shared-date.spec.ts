import { expect, test, type Locator, type Page } from '@playwright/test'
import { ADMIN, ensureAdminPerson, uniqueTag } from './helpers'

/**
 * 리뷰 R-169 — 공용계정 카드 "접근 가능자" 이름과 명단 시점 날짜가 붙지 않는다. 지난 명단 줄의 날짜와 사람 이름도 띄운다.
 * 1280 · 390px 에서 이름 상자와 날짜 상자 사이 4px 이상.
 * 공용 계정 하나를 이 테스트가 만들고(테스트 계정이 책임자), 접근 가능자 명단을 두 번 기록해 지난 명단 줄도 생기게 한다.
 * 사람 · 소프트웨어 이름은 지어낸 값이고 메일은 example.com 이다. 캡처는 `SHOT_DIR` 이 있을 때만.
 */
async function person(page: Page, tag: string, n: number, name: string) {
  const res = await page.request.post('/api/directory/people', {
    data: { email: `r169-${tag}-${n}@example.com`, name: `${name} ${tag}`, orgId: null, jobRoleId: null },
  })
  expect(res.status()).toBe(201)
  return ((await res.json()) as { id: string }).id
}

/** 요소 안 첫 글자 조각(텍스트 노드)의 상자 — 이름은 날짜 span 과 같은 부모의 텍스트 노드라 Range 로 잰다 */
async function textBox(el: Locator, which: 'first' | 'afterAt') {
  return el.evaluate((node, w) => {
    const texts = [...node.childNodes].filter((c) => c.nodeType === Node.TEXT_NODE && c.textContent!.trim())
    const at = node.querySelector('.shared-card__at')!
    const t = w === 'first' ? texts[0] : texts.find((c) => at.compareDocumentPosition(c) & Node.DOCUMENT_POSITION_FOLLOWING)!
    const r = document.createRange()
    r.selectNodeContents(t)
    const box = r.getBoundingClientRect()
    const atBox = at.getBoundingClientRect()
    return { text: { left: box.left, right: box.right }, at: { left: atBox.left, right: atBox.right } }
  }, which)
}

test('공용계정 — "접근 가능자" 와 명단 날짜 · 지난 명단의 날짜와 이름 사이가 1280 · 390px 에서 4px 이상(리뷰 R-169)', async ({ page }) => {
  const tag = uniqueTag(6)
  // 공용 계정 책임자는 테스트 계정과 이어진 임직원이다(R-30)
  await ensureAdminPerson(page)
  const people = (await (await page.request.get('/api/directory/people')).json()) as { id: string; email?: string }[]
  const me = people.find((p) => p.email?.toLowerCase() === ADMIN.email.toLowerCase())!.id
  const swName = `0예시 디자인 도구 R169 ${tag}`
  const sw = await page.request.post('/api/account/software', { data: { name: swName, vendor: null, type: 'SAAS', note: null } })
  expect(sw.status()).toBe(201)
  const softwareId = ((await sw.json()) as { id: string }).id
  const a = await person(page, tag, 1, '예시 김하늘')
  const b = await person(page, tag, 2, '예시 박바다')

  const acc = await page.request.post('/api/account/accounts', {
    data: {
      softwareId, planId: null, personId: null, isAdmin: true, consumesSeat: false, isShared: true,
      sharedAccountResponsibleId: me, loginId: `r169-${tag}`, access: [a],
    },
  })
  expect(acc.ok()).toBe(true)
  const accountId = ((await acc.json()) as { id: string }).id
  // 둘째 기록 — 첫 기록은 "지난 명단" 으로 내려간다
  const rec = await page.request.post(`/api/account/accounts/${accountId}/shared`, { data: { personIds: [a, b] } })
  expect(rec.status()).toBeLessThan(300)

  for (const width of [1280, 390]) {
    for (const theme of ['light', 'dark'] as const) {
      await page.setViewportSize({ width, height: 900 })
      await page.goto('/ko/accounts/shared')
      if (theme === 'dark') await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
      const card = page.locator('.shared-card').filter({ hasText: swName })
      await expect(card).toHaveCount(1)

      // 머리 줄: "접근 가능자" 다음에 날짜
      const dt = card.locator('.shared-card__facts dt').first()
      await expect(dt.locator('.shared-card__at')).toHaveCount(1)
      const head = await textBox(dt, 'first')
      expect(head.at.left - head.text.right, `${width} 머리 줄`).toBeGreaterThanOrEqual(4)

      // 지난 명단 줄: 날짜 다음에 이름
      await card.locator('.shared-card__history summary').click()
      const li = card.locator('.shared-card__history li').first()
      await expect(li).toContainText(`예시 김하늘 ${tag}`)
      const row = await textBox(li, 'afterAt')
      expect(row.text.left - row.at.right, `${width} 지난 명단`).toBeGreaterThanOrEqual(4)

      if (process.env.SHOT_DIR && (theme === 'light' || width === 1280)) {
        await card.screenshot({ path: `${process.env.SHOT_DIR}/r169-shared-date-${theme}-${width}.png` })
      }
    }
  }
})
