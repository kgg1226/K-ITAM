import { expect, test, type Page } from '@playwright/test'
import { overflowsX, uniqueTag } from './helpers'

/**
 * 임직원 상세 둘째 판(03-decisions 13-22 ~ 13-24, 정본 Ex06) — 두 조각을 건수 붙은 탭으로(고른 탭의 조각만 그림, `?tab=`),
 * 보유 계정 표의 체크칸 · 일괄 해제 · 플랜 링크, ⋯ "변경 이력 보기"(그 사람 줄의 기록만).
 * 테스트 계정은 최고 관리자라 두 탭이 다 보인다 — 공개 범위로 탭이 빠지는 것은 DB 테스트(person-assets · job-defaults)이 본다.
 * 빈 DB 를 전제하지 않는다. 실제 개인정보를 쓰지 않는다.
 */

const tag = () => uniqueTag(6)

async function post(page: Page, url: string, data: unknown) {
  const res = await page.request.post(url, { data })
  expect(res.ok(), url).toBe(true)
  return res.json().catch(() => null) as Promise<{ id: string; version: number } | null>
}

async function person(page: Page, t: string, n: number) {
  return (await post(page, '/api/directory/people', {
    email: `e2e-u12f2-${t}-${n}@example.com`, name: `E2E 탭 ${t} ${n}`, orgId: null, jobRoleId: null,
  }))!
}

/** 소프트웨어 하나 · 플랜 하나를 만들고 그 사람에게 계정을 준다 */
async function grant(page: Page, t: string, name: string, personId: string) {
  const sw = (await post(page, '/api/account/software', { name: `E2E 탭 ${t} ${name}`, vendor: null, type: 'SAAS', note: null }))!
  const plan = (await post(page, '/api/account/plans', { softwareId: sw.id, name: `${name} 플랜`, seatTotal: 10, unitPrice: null, currency: null }))!
  await post(page, '/api/account/accounts', {
    softwareId: sw.id, planId: plan.id, personId, isAdmin: false, consumesSeat: true,
    isShared: false, sharedAccountResponsibleId: null, loginId: `u12f2-${t}-${name}`,
  })
  return sw
}

const tabs = (page: Page) => page.getByRole('navigation', { name: '임직원 상세 내용' })

test('탭 — "보유 자산 n" · "계정 · 라이선스 n", 고른 탭의 조각만 그리고 주소에 남는다', async ({ page }) => {
  const t = tag()
  const p = await person(page, t, 1)
  await grant(page, t, '가', p.id)
  await grant(page, t, '나', p.id)

  await page.goto(`/ko/people/${p.id}`)
  const assets = tabs(page).getByRole('link', { name: '보유 자산 0' })
  const licenses = tabs(page).getByRole('link', { name: '계정 · 라이선스 2' })
  // 처음은 첫 탭 — 고른 탭은 aria-current, 보유 계정 조각은 그리지 않는다
  await expect(assets).toHaveAttribute('aria-current', 'page')
  await expect(licenses).not.toHaveAttribute('aria-current', 'page')
  await expect(page.getByRole('region', { name: /보유 자산/ })).toBeVisible()
  await expect(page.getByRole('region', { name: /보유 계정/ })).toHaveCount(0)

  await licenses.click()
  await expect(page).toHaveURL(/\?tab=licenses$/)
  await expect(licenses).toHaveAttribute('aria-current', 'page')
  await expect(page.getByRole('region', { name: /보유 계정/ })).toBeVisible()
  await expect(page.getByRole('region', { name: /보유 자산/ })).toHaveCount(0)

  // 모르는 탭 값은 첫 탭으로
  await page.goto(`/ko/people/${p.id}?tab=nope`)
  await expect(assets).toHaveAttribute('aria-current', 'page')
})

test('보유 계정 표 — 체크칸으로 여러 건을 고르면 막대가 뜨고 "해제" 는 건마다 보낸다, 플랜은 소프트웨어 상세 링크', async ({ page }) => {
  const t = tag()
  const p = await person(page, t, 2)
  const ga = await grant(page, t, '가', p.id)
  await grant(page, t, '나', p.id)
  await grant(page, t, '다', p.id)

  await page.goto(`/ko/people/${p.id}?tab=licenses`)
  const owned = page.getByRole('region', { name: /보유 계정/ })
  // 플랜은 글자 + 소프트웨어 상세 링크(13-23 (나)) — 바꾸는 곳은 소프트웨어 상세 하나
  await expect(owned.getByRole('link', { name: '가 플랜' })).toHaveAttribute('href', `/ko/software/${ga.id}`)
  // 플랜 링크로 갈 곳을 알 수 있으니 설명 문장은 두지 않는다(13-394 ②, 리뷰 R-340)
  await expect(owned).not.toContainText('플랜은 소프트웨어 상세에서 바꿉니다')

  await owned.getByRole('checkbox', { name: `E2E 탭 ${t} 가 계정 선택` }).check()
  await owned.getByRole('checkbox', { name: `E2E 탭 ${t} 나 계정 선택` }).check()
  const bar = owned.getByRole('region', { name: '선택한 항목 일괄 처리' })
  await expect(bar).toContainText('2개 선택')
  await bar.getByRole('button', { name: '해제', exact: true }).click()
  await expect(owned.getByRole('status')).toHaveText('2건을 해제했습니다.')
  await expect(bar).toHaveCount(0)
  // 남은 것은 "다" 하나 — 탭 건수도 같이 준다
  await expect(owned.getByRole('row', { name: new RegExp(`E2E 탭 ${t} 다`) })).toBeVisible()
  await expect(owned.getByRole('row', { name: new RegExp(`E2E 탭 ${t} 가`) })).toHaveCount(0)
  await expect(tabs(page).getByRole('link', { name: '계정 · 라이선스 1' })).toBeVisible()
})

test('계정 · 라이선스 — 표 · 부여 구획에 설명 문장과 "n건 선택됨" 이 없고, 부여 근거의 정의는 열 제목 title 하나(13-394 ②)', async ({ page }) => {
  const t = tag()
  const p = await person(page, t, 6)
  await grant(page, t, '가', p.id)
  await post(page, '/api/account/software', { name: `E2E 탭 ${t} 나`, vendor: null, type: 'SAAS', note: null })

  await page.goto(`/ko/people/${p.id}?tab=licenses`)
  const owned = page.getByRole('region', { name: /보유 계정/ })
  await expect(owned.getByRole('columnheader', { name: '부여 근거' })).toHaveAttribute('title', '라이선스를 부여한 사유입니다.')
  await page.locator('.person-grant > summary').click()
  const grantBox = page.getByRole('region', { name: /라이선스 부여/ })
  await grantBox.getByRole('searchbox').fill(`E2E 탭 ${t}`)
  await grantBox.getByRole('checkbox', { name: new RegExp(`E2E 탭 ${t} 나`) }).check()
  await expect(grantBox.getByRole('button', { name: '1개 부여' })).toBeEnabled()
  for (const gone of ['플랜은 소프트웨어 상세에서 바꿉니다', '퇴사 처리하면', '여럿이면 첫 플랜으로 붙습니다', '건 선택됨']) {
    await expect(owned).not.toContainText(gone)
  }
  await expect(owned.locator('.person-card__note')).toHaveCount(0)
})

test('더 보기 "변경 이력 보기" — 그 사람 줄의 기록만, 안내와 "모두 보기"', async ({ page }) => {
  const t = tag()
  const p = await person(page, t, 3)
  const other = await person(page, t, 4)
  expect((await page.request.patch(`/api/directory/people/${p.id}`, {
    data: { version: p.version, name: `E2E 탭 ${t} 3 고침`, orgId: null, jobRoleId: null },
  })).ok()).toBe(true)

  await page.goto(`/ko/people/${p.id}`)
  await page.locator('.page-head').getByRole('button', { name: '더 보기' }).click()
  await page.getByRole('link', { name: '변경 이력 보기' }).click()
  await expect(page).toHaveURL(new RegExp(`/ko/settings/changes\\?entity=person&id=${p.id}$`))
  await expect(page.locator('.changes__target')).toHaveText('임직원 한 명의 기록만 보고 있습니다. 모두 보기')
  const rows = page.locator('.changes__table tbody tr')
  await expect(rows).toHaveCount(2)
  await expect(page.locator('.changes__table')).toContainText(`E2E 탭 ${t} 3 고침`)
  await expect(page.locator('.changes__table')).not.toContainText(`E2E 탭 ${t} 4`)
  expect(other.id).not.toBe(p.id)

  await page.getByRole('link', { name: '모두 보기' }).click()
  await expect(page).toHaveURL(/\/ko\/settings\/changes$/)
  await expect(page.locator('.changes__target')).toHaveCount(0)
})

test('390px — 탭과 고른 줄의 막대가 옆으로 밀리지 않는다', async ({ page }) => {
  const t = tag()
  const p = await person(page, t, 5)
  await grant(page, t, '가', p.id)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(`/ko/people/${p.id}?tab=licenses`)
  await page.getByRole('checkbox', { name: `E2E 탭 ${t} 가 계정 선택` }).check()
  await expect(page.getByRole('region', { name: '선택한 항목 일괄 처리' })).toBeVisible()
  expect(await overflowsX(page)).toBe(false)
})
