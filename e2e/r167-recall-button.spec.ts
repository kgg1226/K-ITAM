import { expect, test, type Page } from '@playwright/test'
import { overflowsX, planNamed, uniqueTag } from './helpers'

/**
 * 리뷰 R-167 — 계정 관리 행 끝 "회수 완료" 버튼이 390px 에서도 칸 안에 다 들어가고 말줄임 점이 없다. 1280px 모습은 그대로.
 * 퇴사자 계정 둘(회수 필요)과 관리 전용 계정 하나를 이 테스트가 만든다(지어낸 이름 · example.com). 소프트웨어로 걸러 이 테스트의 줄만 본다.
 * 캡처는 `SHOT_DIR` 이 있을 때만.
 */
async function person(page: Page, tag: string, n: number, name: string) {
  const res = await page.request.post('/api/directory/people', {
    data: { email: `r167-${tag}-${n}@example.com`, name: `${name} ${tag}`, orgId: null, jobRoleId: null },
  })
  expect(res.status()).toBe(201)
  return (await res.json()) as { id: string; version: number }
}

async function account(page: Page, softwareId: string, planId: string | null, personId: string, loginId: string) {
  const res = await page.request.post('/api/account/accounts', {
    data: {
      softwareId, planId, personId, isAdmin: planId === null, consumesSeat: planId !== null,
      isShared: false, sharedAccountResponsibleId: null, loginId,
    },
  })
  expect(res.ok()).toBe(true)
}

test('계정 관리 — 행 끝 "회수 완료" 가 390px 에서도 칸 안에 다 들어가고, 1280px 은 고르게 나눈 폭 그대로(리뷰 R-167)', async ({ page }) => {
  const tag = uniqueTag(6)
  const sw = await page.request.post('/api/account/software', { data: { name: `0예시 협업 도구 ${tag}`, vendor: null, type: 'SAAS', note: null } })
  expect(sw.status()).toBe(201)
  const swId = ((await sw.json()) as { id: string }).id
  const planId = (await planNamed(page, swId, '기본', null)).id
  const people = [await person(page, tag, 1, '예시 김하늘'), await person(page, tag, 2, '예시 박바다'), await person(page, tag, 3, '예시 이구름')]
  await account(page, swId, planId, people[0].id, `r167-${tag}-1`)
  await account(page, swId, planId, people[1].id, `r167-${tag}-2`)
  await account(page, swId, null, people[2].id, `r167-${tag}-3`)
  for (const p of people.slice(0, 2)) {
    expect((await page.request.patch(`/api/directory/people/${p.id}`, { data: { version: p.version, status: 'LEFT', retainUntil: '2999-01-01' } })).status()).toBe(204)
  }

  for (const theme of ['light', 'dark'] as const) {
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 900 })
      await page.goto(`/ko/accounts?softwareId=${swId}&view=all`)
      if (theme === 'dark') await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
      const table = page.locator('table.accounts--read')
      await expect(table.locator('tbody tr')).toHaveCount(3)
      const ends = table.locator('tbody td.num')
      await expect(ends.getByRole('button', { name: '회수 완료' })).toHaveCount(2)
      for (const td of await ends.all()) {
        expect(await td.evaluate((el) => el.scrollWidth <= el.clientWidth), `${theme} ${width}px 행 끝 칸`).toBe(true)
      }
      const wrap = page.getByRole('region', { name: '소프트웨어 계정' })
      // 1280px 은 래퍼 안에 다 들어가고, 390px 은 표만 옆으로 민다 — 문서는 밀리지 않는다
      expect(await wrap.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(width === 390)
      expect(await overflowsX(page), `${theme} ${width}px 가로 넘침`).toBe(false)
      if (width === 1280) {
        // 넓은 화면은 열을 고르게 나눈 지금 폭 그대로 — 행 끝 칸이 다른 칸(로그인 아이디)과 같은 폭
        const w = await table.locator('thead th').evaluateAll((ths) => ths.map((th) => Math.round(th.getBoundingClientRect().width)))
        expect(Math.abs(w[w.length - 1] - w[w.length - 4])).toBeLessThanOrEqual(1)
      }
      if (process.env.SHOT_DIR && !(theme === 'dark' && width === 1280)) {
        if (width === 390) await wrap.evaluate((el) => { el.scrollLeft = el.scrollWidth })
        await wrap.screenshot({ path: `${process.env.SHOT_DIR}/r167-recall-${theme}-${width}.png` })
      }
    }
  }
})
