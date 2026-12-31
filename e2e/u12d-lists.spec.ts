import { expect, test, type Page } from '@playwright/test'
import { planNamed, releaseAccountsOf, setPlanSeats, softwareNamed, uniqueTag } from './helpers'

/**
 * U-12d(03-decisions ⑩ S-3 · S-6 · S-7, 정본 Ex03 · Ex04) — 소프트웨어 목록은 표 + 우측 할당 영역 + 요약 카드,
 * 계정 목록은 조회 전용 + 처리할 줄에만 행 끝 버튼 + 요약 카드. 카드는 필터 버튼과 같은 건수이고 누르면 그 버튼만 고른다.
 * 빈 DB 를 전제하지 않는다 — 검색어 · 소프트웨어로 자기가 만든 것만 걸러 본다. 실제 개인정보를 쓰지 않는다.
 */

async function person(page: Page, tag: string, n: number) {
  const res = await page.request.post('/api/directory/people', {
    data: { email: `e2e-u12d-${tag}-${n}@example.com`, name: `목록 ${tag} ${n}`, orgId: null, jobRoleId: null },
  })
  expect(res.status()).toBe(201)
  return (await res.json()) as { id: string; version: number }
}

async function software(page: Page, name: string) {
  const sw = await page.request.post('/api/account/software', { data: { name, vendor: null, type: 'SAAS', note: null } })
  expect(sw.status()).toBe(201)
  return ((await sw.json()) as { id: string }).id
}

async function plan(page: Page, softwareId: string, name: string, seatTotal: number | null) {
  const res = await page.request.post('/api/account/plans', { data: { softwareId, name, seatTotal, unitPrice: null, currency: null } })
  expect(res.ok()).toBe(true)
  return ((await res.json()) as { id: string }).id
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

test('소프트웨어 목록 — 표의 이용자/시트는 상한 있는 플랜의 합, 플랜은 "외 n", 시트 카드를 누르면 시트 초과만', async ({ page }) => {
  const tag = uniqueTag(6)
  const a = await person(page, tag, 1)
  const b = await person(page, tag, 2)
  const c = await person(page, tag, 3)
  // 가: 상한 2석에 3명(1석 초과) + 상한 없는 플랜 → 3 / 2. 나: 상한 5석에 1명 → 1 / 5
  const ga = await software(page, `E2E 목록 SW ${tag} 가`)
  // 넘는 할당은 막히므로(13-223) 상한 없이 할당한 뒤 2석으로 줄인다 — 상한을 넘겨 쓰는 기존 데이터
  const gaFull = await plan(page, ga, '기본', null)
  await plan(page, ga, '뷰어', null)
  for (const [i, p] of [a, b, c].entries()) await account(page, ga, gaFull, p.id, `u12d-${tag}-ga-${i}`)
  await setPlanSeats(page, ga, gaFull, 2)
  const na = await software(page, `E2E 목록 SW ${tag} 나`)
  await account(page, na, await plan(page, na, '팀', 5), a.id, `u12d-${tag}-na`)

  await page.goto(`/ko/software?view=table&q=${encodeURIComponent(`E2E 목록 SW ${tag}`)}`)
  const rows = page.locator('.software__table tbody tr')
  await expect(rows).toHaveCount(2)
  const rowGa = rows.filter({ hasText: `${tag} 가` })
  await expect(rowGa.locator('.seat__count')).toContainText('3 / 2')
  // 막대 색만으로 알리지 않는다 — 초과는 글자로
  await expect(rowGa.locator('.seat__over')).toHaveText('1시트 초과')
  await expect(rowGa).toContainText('기본 외 1')
  await expect(rows.filter({ hasText: `${tag} 나` }).locator('.seat__count')).toContainText('1 / 5')

  // 위 세 카드(인포그래픽형, 리뷰 R-154 — 예전 요약 띠) — 필터 버튼과 같은 줄을 센다. 카드 제목이 예전 띠와 같은 곳으로 간다
  const cards = page.getByRole('region', { name: '소프트웨어 요약' })
  const seatBox = cards.getByRole('region', { name: '시트 사용' })
  const seatCard = seatBox.getByRole('link', { name: '시트 사용' })
  await expect(seatBox.locator('.info-card__big')).toHaveText('4 / 7')
  // 빈 좌석은 플랜마다 남은 좌석의 합 — 가의 초과가 나의 빈 4석을 지우지 않는다. 넘긴 좌석 수를 함께 적어
  // 7 − 4 = 3 이 아니라 미사용 4 · 초과 1석으로 셈이 맞는다(리뷰 55)
  await expect(seatBox.locator('.sw-figures__sub')).toHaveText('미사용 4 · 초과 1곳 1시트')
  await expect(cards.getByRole('link', { name: /월간 비용/ })).toBeVisible()
  await expect(cards.getByRole('link', { name: '90일 안 갱신', exact: true })).toBeVisible()
  await seatCard.click()
  await expect(page).toHaveURL(/state=over/)
  await expect(rows).toHaveCount(1)
  await expect(rows.first()).toContainText(`${tag} 가`)
  await expect(page.getByRole('region', { name: '소프트웨어 요약' }).getByRole('link', { name: '시트 사용' })).toHaveAttribute('aria-current', 'true')
})

test('계정 목록 — 조회 전용, 퇴사자 계정은 "회수 필요" 와 행 끝 "회수 완료", 관리 전용 꼬리표, 필터 버튼 건수', async ({ page }) => {
  const tag = uniqueTag(6)
  const leaver = await person(page, tag, 1)
  const stay = await person(page, tag, 2)
  // 소프트웨어는 이름으로 다시 쓴다(리뷰 R-104) — 계정 관리의 소프트웨어 거르기는 이름 차례 500개 안의 id 만 받아(`listSoftware`),
  // 돌릴 때마다 새로 만들면 앞선 실행이 남긴 소프트웨어에 밀려 거르기가 조용히 빠지고 줄 수가 틀어진다. 숫자로 시작해 맨 앞에 두고,
  // 앞선 실행의 계정은 해제해 이 테스트의 둘만 남긴다(해제한 계정은 계정 관리 목록에 없다)
  const sw = (await softwareNamed(page, '0E2E 목록 계정')).id
  await releaseAccountsOf(page, sw)
  const p = (await planNamed(page, sw, '기본', null)).id
  await account(page, sw, p, leaver.id, `u12d-acc-${tag}-1`)
  await account(page, sw, null, stay.id, `u12d-acc-${tag}-2`)
  expect((await page.request.patch(`/api/directory/people/${leaver.id}`, {
    data: { version: leaver.version, status: 'LEFT', retainUntil: '2999-01-01' },
  })).status()).toBe(204)

  await page.goto(`/ko/accounts?softwareId=${sw}&view=all`)
  const table = page.locator('table.accounts')
  const rows = table.locator('tbody tr')
  await expect(rows).toHaveCount(2)
  // 고치는 칸이 없다 — 플랜 · 관리자 · 좌석 · 상태는 소프트웨어 상세에서
  await expect(table.locator('select')).toHaveCount(0)
  await expect(table.locator('input[aria-label="시트"], input[aria-label="관리자"]')).toHaveCount(0)
  // 처리할 줄에만 행 끝 버튼 — 퇴사자 계정은 "회수 완료", 관리 전용 줄에는 없다
  const left = rows.filter({ hasText: `목록 ${tag} 1` })
  const admin = rows.filter({ hasText: `목록 ${tag} 2` })
  await expect(left).toContainText('(퇴사)')
  await expect(left.locator('.accounts__status')).toContainText('회수 필요')
  await expect(admin.locator('.accounts__status')).toContainText('관리 전용')
  await expect(admin.getByRole('button')).toHaveCount(0)
  // 줄 안의 링크는 연결 이동(U-12k)의 이름뿐 — 사람 · 소프트웨어 상세로 간다. 처리 링크는 없다
  const hrefs = await admin.getByRole('link').evaluateAll((as) => as.map((a) => a.getAttribute('href') ?? ''))
  expect(hrefs.length).toBeGreaterThan(0)
  expect(hrefs.filter((h) => !/^\/ko\/(people|software)\/[^/?#]+$/.test(h))).toEqual([])

  // 요약 띠가 없다(13-117, 리뷰 R-47) — 예전 카드 "퇴사자 계정 · 회수 필요" · "전체 계정" 은 바로 아래 필터 버튼 "확인 필요" · "전체" 와
  // 같은 숫자 · 같은 링크였다. 같은 건수 · 같은 이동을 필터 버튼에서 본다(기댓값을 옮긴 것 — 약하게 하지 않았다)
  await expect(page.getByRole('region', { name: '계정 요약' })).toHaveCount(0)
  const buttons = page.getByRole('navigation', { name: '소프트웨어 계정' })
  await expect(buttons.getByRole('link', { name: /확인 필요/ })).toContainText('1')
  await expect(buttons.getByRole('link', { name: /^전체/ })).toContainText('2')
  await expect(buttons.getByRole('link', { name: /^전체/ })).toHaveAttribute('aria-current', 'true')
  await buttons.getByRole('link', { name: /확인 필요/ }).click()
  await expect(page).not.toHaveURL(/view=all/)
  await expect(rows).toHaveCount(1)

  // "회수 완료" 는 해제다 — 누르면 확인 필요에서 빠진다
  await rows.first().getByRole('button', { name: '회수 완료' }).click()
  await expect(rows).toHaveCount(0)
  await expect(buttons.getByRole('link', { name: /확인 필요/ })).toContainText('0')
})

test('390px — 소프트웨어 · 계정 목록이 옆으로 밀리지 않는다', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  for (const path of ['/ko/software', '/ko/accounts?view=all']) {
    await page.goto(path)
    const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(over, `${path} 가로 넘침`).toBeLessThanOrEqual(0)
  }
})
