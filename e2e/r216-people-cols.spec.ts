import { expect, test, type Page } from '@playwright/test'
import { backdateRetain, uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-216 — 임직원 목록은 1280px 에서 이름 13자 · 흔한 길이(30자)의 메일이 잘리지 않는다.
 * 리뷰 R-379(13-423) — 메일은 이름 칸 둘째 줄이고 열은 7개다. 조직 9자 · 직책 5자 · 직무 7자도 한 줄에 다 보인다.
 * 동작 칸은 퇴사자의 "퇴사 되돌리기 · 파기" 두 버튼이 한 줄에 칸 안으로 든다. 390px 은 가로 스크롤(`.people__scroll`) 그대로.
 * 상태 칸은 파기 예정일 꼬리표가 두 줄 안에 든다(줄이지 않은 칸). 이름 · 메일은 지어낸 값(example.com). 캡처는 `SHOT_DIR` 이 있을 때만 —
 * 이 테스트가 만든 사람만 보이게 빈 캡처 DB 에서 찍는다.
 */

/** 목록은 한 쪽 50명이다(R-280) — 쌓인 DB 에서도 이 테스트의 사람이 첫 쪽에 있게 가장 크게 연다 */
const ALL = '/ko/people?size=500'

async function person(page: Page, name: string, email: string, more: { orgId?: string; jobRoleId?: string; title?: string } = {}) {
  const res = await page.request.post('/api/directory/people', { data: { name, email, orgId: null, jobRoleId: null, ...more } })
  expect(res.status()).toBe(201)
  return (await res.json()) as { id: string; version: number }
}

/** 그 사람 줄의 이름 · 메일 · 조직 · 직책 · 직무 · 동작 — 잘림(scrollWidth > clientWidth) · 메일 줄 수 · 버튼이 칸 안 한 줄인지.
 *  메일은 이름 칸 둘째 줄(.people__mail, R-379), 조직 · 직책 · 직무는 열 머리 클래스의 순번으로 찾는다 */
async function rowOf(page: Page, email: string) {
  const row = page.locator('.people__table tbody tr').filter({ hasText: email })
  await expect(row).toHaveCount(1)
  return row.evaluate((tr) => {
    // 같은 줄의 상자도 꼭대기가 1px 안팎 다를 수 있다(기준선 · 반올림) — 4px 넘게 벌어질 때만 다른 줄로 센다
    const rows = (tops: number[]) => tops.sort((a, b) => a - b).filter((t, i, a) => i === 0 || t - a[i - 1]! > 4).length
    const name = tr.children[0] as HTMLElement
    const mail = name.querySelector('.people__mail') as HTMLElement
    const heads = [...tr.closest('table')!.querySelectorAll('thead th')]
    const cellOf = (cls: string) => tr.children[heads.findIndex((h) => h.classList.contains(cls))] as HTMLElement | undefined
    // 말줄임 칸은 scrollWidth 가 칸 폭과 같게 나올 수 있다 — 글자 폭(Range)을 여백을 뺀 글자 영역과 비교한다
    const cut = (el: HTMLElement | undefined) => {
      if (!el) return null
      const r = document.createRange()
      r.selectNodeContents(el)
      const cs = getComputedStyle(el)
      return r.getBoundingClientRect().width > el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) + 0.01
    }
    const range = document.createRange()
    range.selectNodeContents(mail)
    const lines = rows([...range.getClientRects()].map((r) => r.top))
    const tag = tr.querySelector('td.people__status .tag')
    const tagRange = document.createRange()
    if (tag) tagRange.selectNodeContents(tag)
    const act = tr.querySelector('td.people__actions') as HTMLElement
    const box = act.getBoundingClientRect()
    const btns = [...act.querySelectorAll('.btn')].map((b) => b.getBoundingClientRect())
    return {
      nameCut: name.scrollWidth > name.clientWidth,
      mailCut: mail.scrollWidth > mail.clientWidth,
      orgCut: cut(cellOf('people__c-org')),
      titleCut: cut(cellOf('people__c-title')),
      jobCut: cut(cellOf('people__c-job')),
      mailLines: lines,
      tagLines: tag ? rows([...tagRange.getClientRects()].map((r) => r.top)) : 0,
      btnCount: btns.length,
      btnRows: rows(btns.map((b) => b.top)),
      btnInside: btns.every((b) => b.left >= box.left - 0.5 && b.right <= box.right + 0.5),
    }
  })
}

test('임직원 목록 1280 — 이름 13자 · 메일 30자 · 조직 9자 · 직책 5자 · 직무 7자가 잘리지 않고, 퇴사자 버튼 둘이 칸 안 한 줄 (R-216 · R-379)', async ({ page }) => {
  const errors = watchErrors(page)
  const tag = uniqueTag(6)
  const name = `예시임직원이름${tag}`
  const mail = `person.r216.${tag}@example.com`
  expect([...name]).toHaveLength(13)
  expect(mail).toHaveLength(30)
  // 조직 9자 · 직책 5자 · 직무 7자(R-379) — 지어낸 이름. 영문 · 숫자보다 넓은 한글로만 채운다(태그 글자를 한글 음절로 바꿈)
  const hangul = (t: string) => [...t].map((ch) => '가나다라마바사아자차카타파하거너더러머버서어저처커터퍼허고노도로모보'[parseInt(ch, 36) % 32]).join('')
  const orgName = `예시조직${hangul(tag.slice(0, 5))}`
  const roleName = `예시직무${hangul(tag.slice(0, 3))}`
  expect([...orgName]).toHaveLength(9)
  expect([...roleName]).toHaveLength(7)
  const org = await page.request.post('/api/directory/orgs', { data: { parentId: null, name: orgName } })
  expect(org.status()).toBe(201)
  expect((await page.request.post('/api/directory/job-roles', { data: { name: roleName, cia: { c: 1, i: 1, a: 1 } } })).ok()).toBe(true)
  const role = ((await (await page.request.get('/api/directory/job-roles')).json()) as { id: string; name: string }[]).find((r) => r.name === roleName)!
  await person(page, name, mail, { orgId: ((await org.json()) as { id: string }).id, jobRoleId: role.id, title: '수석연구원' })
  const leftMail = `left.r216.${tag}@example.com`
  const left = await person(page, `퇴사예시이름이길다${tag.slice(0, 4)}`, leftMail)
  expect((await page.request.patch(`/api/directory/people/${left.id}`, { data: { version: left.version, status: 'LEFT' } })).status()).toBe(204)
  await backdateRetain(left.id)

  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto(ALL)
  const cur = await rowOf(page, mail)
  expect(cur).toMatchObject({ nameCut: false, mailCut: false, mailLines: 1, orgCut: false, titleCut: false, jobCut: false, btnRows: 1, btnInside: true })
  // 열은 7개 — 메일은 열이 아니라 이름 칸 둘째 줄(R-379)
  await expect(page.locator('.people__table thead th')).toHaveText(['이름', '조직', '직책', '직무', '상태', '보유 자산', '작업'])
  expect(await page.locator('.people__scroll').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/r216-people-light-1280.png` })

  await page.goto(`${ALL}&status=LEFT`)
  const gone = await rowOf(page, leftMail)
  expect(gone).toMatchObject({ nameCut: false, mailCut: false, mailLines: 1, btnCount: 2, btnRows: 1, btnInside: true })
  // 상태 칸은 줄이지 않았다 — 파기 예정일 꼬리표는 예전처럼 두 줄 안
  expect(gone.tagLines).toBeGreaterThan(0)
  expect(gone.tagLines).toBeLessThanOrEqual(2)
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/r216-people-left-light-1280.png` })

  // 390 — 표는 그대로 넓고 스크롤 래퍼가 가로로 민다(문서 전체는 넘치지 않는다)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(ALL)
  const scroll = await page.locator('.people__scroll').evaluate((el) => ({ over: el.scrollWidth > el.clientWidth, x: getComputedStyle(el).overflowX }))
  expect(scroll.over).toBe(true)
  expect(['auto', 'scroll']).toContain(scroll.x)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  // 스크롤 안의 표도 최소 폭(940px)에서 칸 배분이 같아 이름 · 메일 · 조직 · 직책 · 직무가 한 줄이다
  expect(await rowOf(page, mail)).toMatchObject({ nameCut: false, mailCut: false, mailLines: 1, orgCut: false, titleCut: false, jobCut: false })
  // 표가 보이는 자리에서 찍는다(390 은 사이드바 · 카드가 위에 쌓인다)
  await page.locator('.people__scroll').scrollIntoViewIfNeeded()
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/r216-people-light-390.png` })
  expect(errors).toEqual([])
})
