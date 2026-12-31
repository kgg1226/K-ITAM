import { expect, test, type Locator, type Page } from '@playwright/test'
import { openToday, overflowsX, uniqueTag } from './helpers'

/**
 * 대시보드 비용과 구매 정보(단계 U-7), 곧 만료 · 최근 변경(단계 U-7b) — screens.md "대시보드" · "자산 상세". 테스트 계정은
 * 최고 관리자라 조각이 다 보인다 — 권한 · 공개 범위로 조각 · 이름이 빠지는 것은 DB 테스트(modules/cost/tests/dashboard.db.test.ts ·
 * modules/expiry/tests/service.db.test.ts · modules/asset-map/tests/service.db.test.ts)이 본다.
 * 빈 DB 를 전제하지 않는다 — 숫자는 보지 않고 자리 · 전환 · 자기가 만든 자산만 본다.
 */

const blank = {
  serial: null, attrs: {}, model: null, osProduct: null, osRelease: null,
  osEdition: null, warrantyUntil: null, eolUntil: null,
}

async function newAsset(page: Page, name: string): Promise<string> {
  const res = await page.request.post('/api/lifecycle/assets', { data: { name, classId: null, ...blank } })
  expect(res.status()).toBe(201)
  return (await res.json()).id as string
}

test('대시보드 — 오늘 할 일 넷 · 인포그래픽 카드(월간 비용 맨 앞, 재무 개요 없음), 비용 카드 둘은 비용·계약 비교 탭에서 비교 기준을 누르면 그 카드 안만 바뀐다(리뷰 R-98 · R-337)', async ({ page }) => {
  // 하드웨어 카드의 비교 기준(분류별 …)은 구매가가 적힌 자산이 하나라도 있어야 나온다(13-152 ③, 리뷰 R-63 사) — 앞 테스트에 기대지 않고
  // 여기서 하나 만든다. 하나도 없을 때의 안내 문구는 DB 테스트(dashboard.db.test.ts)이 본다
  const priced = await newAsset(page, `E2E 구매가 ${uniqueTag(6)}`)
  const { version } = (await (await page.request.get(`/api/lifecycle/assets/${priced}`)).json()) as { version: number }
  const put = await page.request.put(`/api/cost/assets/${priced}/purchase`, { data: { version, purchasePrice: '1200000', purchasedAt: '2026-01-02' } })
  expect(put.status()).toBe(204)
  // 소프트웨어 카드의 팀별 그림도 이번 달 비용이 있어야 나온다 — 월 결제 플랜을 쓰는 사람 하나를 여기서 만든다
  const make = async (url: string, data: object): Promise<string> => {
    const res = await page.request.post(url, { data })
    expect(res.status(), url).toBe(201)
    return ((await res.json()) as { id: string }).id
  }
  const costTag = uniqueTag(6)
  const softwareId = await make('/api/account/software', { name: `E2E 팀별 비용 ${costTag}`, vendor: null, type: 'SAAS', note: null })
  const planId = await make('/api/account/plans', { softwareId, name: '팀', seatTotal: 2, unitPrice: '15000', unitPriceMonths: 1, currency: 'KRW', order: 1 })
  const personId = await make('/api/directory/people', { email: `e2e-cost-${costTag}@example.com`.toLowerCase(), name: `팀별 ${costTag}`, orgId: null, jobRoleId: null })
  await make('/api/account/accounts', {
    softwareId, planId, personId, isAdmin: false, consumesSeat: true, isShared: false, sharedAccountResponsibleId: null, loginId: `cost-${costTag}`,
  })
  await page.goto('/ko')
  // 머리에 "자산 등록" 단추가 없다 — 자산 등록은 자산 화면에서(03-decisions 13-58, 리뷰 R-41). 테스트 계정은 등록할 수 있는 최고 관리자다
  await expect(page.getByRole('heading', { level: 1, name: '대시보드' })).toBeVisible()
  await expect(page.locator('.dash').getByRole('link', { name: '자산 등록' })).toHaveCount(0)
  // 0건 항목은 접혀 있다(13-378) — 펼치고 본다
  await openToday(page)
  for (const label of ['판정 대기', '초기화 필요', '30일 안에 만료', '실사 미확인']) {
    // 카드 전체가 목록으로 가는 링크 — "목록 보기 →" 글은 없다(03-decisions 13-247, R-182). 숫자 아래 보조 설명 한 줄은 0 일 때도 비지 않는다(⑩ S-16)
    const card = page.getByRole('link', { name: new RegExp(`^\\d+ ${label} `) })
    await expect(card).toBeVisible()
    await expect(card.locator('.today-card__sub')).toHaveText(/^\S/)
    await expect(card).not.toContainText('목록 보기')
  }
  // 재무 개요는 없다(리뷰 R-337, 13-393 ①) — 월별 추이는 월간 비용 카드의 누적 막대 12달로 옮겼다. 두 비용 카드도 대시보드에 없다(13-186)
  await expect(page.getByRole('region', { name: '재무 개요' })).toHaveCount(0)
  await expect(page.locator('main .month-share')).toHaveCount(0)
  await expect(page.getByRole('region', { name: '소프트웨어 비용' })).toHaveCount(0)
  await expect(page.getByRole('region', { name: '하드웨어 비용' })).toHaveCount(0)
  // 인포그래픽 카드(03-decisions 13-226, 리뷰 R-126) — 예전 카드 줄 넷(13-102)을 대신한다. 하드웨어 자산(상태별 도넛) · 월간 비용 · 시트 사용 ·
  // 내년 예상 · 갱신 일정. 소프트웨어 연 비용은 월간 비용 카드의 보조 줄로, 계약 갱신 n건은 갱신 일정 카드 머리로 옮겼다
  await expect(page.locator('.dash__figures .info-card__title')).toHaveText(['월간 비용', '하드웨어 자산', '시트 사용', '내년 소프트웨어 예상 비용', '앞으로 12개월 갱신 일정'])
  // 비용 카드 넷의 제목이 상세 화면으로 가는 링크다(예전 재무 개요 줄의 링크를 대신한다). 하드웨어 자산 카드는 대수 줄이 링크다
  await expect(page.locator('.dash__figures .info-card__title').getByRole('link')).toHaveText(['월간 비용', '시트 사용', '내년 소프트웨어 예상 비용', '앞으로 12개월 갱신 일정'])
  await expect(page.getByRole('region', { name: '월간 비용', exact: true })).toContainText(/소프트웨어 연 비용 ₩[\d,]+/)
  await expect(page.getByRole('region', { name: '앞으로 12개월 갱신 일정' })).toContainText(/90일 안 \d+건/)
  // 그래프는 같은 값을 글로도 준다 — 도넛 · 12개월 막대 · 시트 격자. 공용 테스트 DB 는 다른 테스트가 값을 바꾸므로,
  // 값이 적을 때의 안내 한 줄(시안 InfographicEmpty)도 함께 받아 준다
  await expect(page.getByRole('region', { name: '하드웨어 자산' }).getByRole('link', { name: /^하드웨어 자산 \d+대/ })).toHaveCount(1)
  const month = page.getByRole('region', { name: '월간 비용', exact: true })
  // 누적 막대 12달은 이름 있는 가로 스크롤 구역이고, 칸마다 숨은 글로 "YYYY/MM ₩n · …" 을 읽는다(리뷰 R-337)
  await expect(month.getByRole('region', { name: /^\d{4}\/\d\d부터 \d{4}\/\d\d까지 달마다 월간 비용$/ }).or(month.locator('.info-card__empty'))).toHaveCount(1)
  const seats = page.getByRole('region', { name: '시트 사용' })
  await expect(seats.getByRole('img', { name: /^사용 \d+시트, 미사용 \d+시트$/ }).or(seats.getByText('상한이 있는 유료 플랜이 없습니다.'))).toHaveCount(1)

  await page.goto('/ko/costs')
  // 비용·계약의 탭 한 줄(리뷰 R-336) — 화면 안의 월별 · 비교 탭 줄은 없다
  const views = page.locator('nav.tabs')
  await expect(views).toHaveCount(1)
  await expect(views.getByRole('link', { name: '월별 비용' })).toHaveAttribute('aria-current', 'page')
  await views.getByRole('link', { name: '비교' }).click()
  await expect(page).toHaveURL(/\/ko\/costs\?tab=compare$/)
  const sw = page.getByRole('region', { name: '소프트웨어 비용' })
  const hw = page.getByRole('region', { name: '하드웨어 비용' })
  await expect(sw.locator('.cost-card__figures dt')).toHaveText(['미사용 시트'])
  await expect(sw).not.toContainText('지난달 대비')
  await expect(sw.locator('.cost-card__basis')).toHaveText(/^\d{4}\/\d\d 기준$/)
  await expect(hw.locator('.cost-card__basis')).toHaveText(/^\d{4}\/\d\d 기준$/)
  await expect(sw).toContainText('미사용 시트')
  await expect(hw).toContainText('보유 자산 구매가')
  await expect(hw).toContainText('교체 예상가는 기간 안에 내용연수가 끝나는 자산의 구매가 합계입니다.')

  // 소프트웨어 카드의 "팀별" — 그 카드만 바뀌고 하드웨어 카드는 분류별 그대로
  await sw.getByRole('tab', { name: '팀별' }).click()
  await expect(sw.getByRole('tab', { name: '팀별' })).toHaveAttribute('aria-selected', 'true')
  await expect(sw.getByRole('tabpanel').getByRole('img')).toHaveAttribute('aria-label', /^팀별 비율/)
  await expect(hw.getByRole('tab', { name: '분류별' })).toHaveAttribute('aria-selected', 'true')
  await sw.getByRole('tab', { name: '사용자별' }).click()
  await expect(sw.getByRole('tabpanel')).toContainText(/1인당 평균 비용|이번 달 비용이 없습니다/)

  expect(await overflowsX(page)).toBe(false)
})

test('대시보드 — 곧 만료 · 최근 변경이 오늘 할 일 · 인포그래픽 카드 아래에 있고, 방금 한 할당이 최근 변경 맨 위에 "→ 이름" 으로 보인다', async ({ page }) => {
  const tag = uniqueTag(6)
  const name = `E2E 최근 ${tag}`
  const res = await page.request.post('/api/directory/people', {
    data: { email: `e2e-recent-${tag}@example.com`, name, orgId: null, jobRoleId: null },
  })
  expect(res.status()).toBe(201)
  const person = (await res.json()) as { id: string }
  const id = await newAsset(page, `E2E 최근 변경 ${tag}`)
  expect((await page.request.post(`/api/lifecycle/assets/${id}/action`, { data: { action: 'ASSIGN', holderId: person.id } })).status()).toBe(204)

  await page.goto('/ko')
  const soon = page.getByRole('region', { name: '곧 만료' })
  const recent = page.getByRole('region', { name: '최근 변경' })
  await expect(soon).toBeVisible()
  await expect(recent).toBeVisible()
  // 자리 — 오늘 할 일 · 인포그래픽 카드 다음(step-U U-7b). 재무 개요는 리뷰 R-337 에서 삭제했다
  const top = async (l: Locator) => (await l.boundingBox())!.y
  expect(await top(page.locator('.today'))).toBeLessThan(await top(soon))
  expect(await top(page.locator('.dash__figures'))).toBeLessThan(await top(soon))

  const first = recent.getByRole('listitem').first()
  await expect(first.locator('.tag')).toHaveText('할당')
  await expect(first).toContainText(`→ ${name}`)
  await expect(first).toContainText('방금')
  await first.getByRole('link').click()
  await expect(page).toHaveURL(new RegExp(`/ko/assets/${id}$`))

  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/ko')
  await expect(page.getByRole('region', { name: '최근 변경' })).toBeVisible()
  expect(await overflowsX(page)).toBe(false)
})

test('구매 정보 — 연동한 계약이 없으면 개별 입력으로 저장하고, 변경 이력에 남는다', async ({ page }) => {
  const id = await newAsset(page, `E2E 구매가 ${uniqueTag(6)}`)
  await page.goto(`/ko/assets/${id}`)
  const box = page.getByRole('region', { name: '구매 정보' })
  // 값이 없으면 "—" 만 — 입력 칸이 곧 안내다(13-247, R-183)
  await expect(box.locator('.purchase__none')).toHaveText('—')
  await expect(box.getByText('구매가가 없습니다.')).toHaveCount(0)
  // 입력 칸은 값 줄 끝의 "입력" 을 눌러야 열린다(13-407 ② · 리뷰 R-360)
  await box.getByRole('button', { name: '구매 정보 입력' }).click()
  await box.getByLabel('구매가(원)').fill('1234000')
  await box.getByLabel('취득일').fill('2026/03/01')
  await box.getByRole('button', { name: '저장' }).click()
  await expect(box.locator('.purchase__done')).toHaveText('저장했습니다.')
  await page.reload()
  const after = page.getByRole('region', { name: '구매 정보' })
  await expect(after).toContainText('2026/03/01 · ₩1,234,000')
  await expect(after.locator('.tag')).toHaveText('개별 입력')
  // 자산 이력도 작업명 꼬리표 — 정보 수정은 "수정"(03-decisions 13-101)
  await expect(page.locator('.asset-history li').first().locator('.tag--work-change')).toHaveText('수정')
})

test('구매 정보 — 일회성 구매 계약에 연동하면 "계약 연동" 과 나눈 대수를 보이고 입력 칸이 없다', async ({ page }) => {
  const tag = uniqueTag(6)
  const a = await newAsset(page, `E2E 연동 A ${tag}`)
  const b = await newAsset(page, `E2E 연동 B ${tag}`)
  const res = await page.request.post('/api/cost/contracts', {
    data: {
      name: `E2E 구매 ${tag}`, vendor: null, cycle: 'ONETIME', amount: '2000000', currency: 'KRW',
      startDate: '2026-02-03', endDate: '2029-02-02', renewDate: null, autoRenew: false, assetIds: [a, b],
    },
  })
  expect(res.status()).toBe(201)
  await page.goto(`/ko/assets/${a}`)
  const box = page.getByRole('region', { name: '구매 정보' })
  await expect(box.locator('.tag')).toHaveText('계약 연동')
  await expect(box).toContainText('₩1,000,000')
  await expect(box).toContainText(`"E2E 구매 ${tag}" ÷ 2대`)
  await expect(box.getByRole('link', { name: '계약 보기' })).toBeVisible()
  await expect(box.getByLabel('구매가(원)')).toHaveCount(0)
  await expect(box.getByRole('button', { name: /^구매 정보 (수정|입력)$/ })).toHaveCount(0)
})

/**
 * IP 제한 안내 띠(03-flows 2 "설정 권유", 03-decisions ⑩ S-14) — 대시보드에만, "표시하지 않기" 로 닫고 일반 설정 › 화면 안내의
 * 스위치로 다시 켠다. 테스트 계정은 최고 관리자이고, IP 제한은 access.spec 이 끄고 나간다(테스트는 하나씩 차례로 돈다).
 */
test('IP 제한 안내 — 대시보드에만 띠, "표시하지 않기" 로 닫고 일반 설정의 스위치로 다시 켠다', async ({ page }) => {
  // 앞선 실행이 닫아 두었으면 켜 두고 시작한다
  expect((await page.request.post('/api/settings/guides', { data: { key: 'ip-restriction', dismissed: false } })).status()).toBe(204)

  const band = page.locator('.ip-notice')
  await page.goto('/ko')
  await expect(band).toContainText('최고 관리자 계정에 IP 제한이 해제되어 있습니다.')
  await expect(band.getByRole('link', { name: 'IP 제한 설정' })).toHaveAttribute('href', '/ko/settings/ip')
  // 머리(제목) 아래에 있다 — 다른 화면에는 없다
  await expect(page.locator('.dash > .page-head + .ip-notice')).toHaveCount(1)
  await page.goto('/ko/assets')
  await expect(page.locator('.ip-notice')).toHaveCount(0)

  await page.goto('/ko')
  await band.getByRole('button', { name: '표시하지 않기' }).click()
  await expect(band).toHaveCount(0)
  await page.reload()
  await expect(page.locator('.ip-notice')).toHaveCount(0)

  await page.goto('/ko/settings')
  const sw = page.getByRole('switch', { name: 'IP 제한 안내 (대시보드)' })
  await expect(sw).toHaveAttribute('aria-checked', 'false')
  await expect(page.locator('#guides')).toContainText('표시하지 않음 · 켜면 대시보드에 다시 표시합니다')
  // 스위치는 먼저 켜진 모양이 되고 저장은 그 뒤에 끝난다 — 저장 응답을 기다린 뒤 대시보드로 간다(기다리지 않으면 이동이 저장을 앞지른다)
  const saved = page.waitForResponse((r) => r.url().endsWith('/api/settings/guides') && r.request().method() === 'POST')
  await sw.click()
  expect((await saved).status()).toBe(204)
  await expect(sw).toHaveAttribute('aria-checked', 'true')
  await page.goto('/ko')
  await expect(page.locator('.ip-notice')).toBeVisible()
})

/**
 * 곧 만료 테스트가 만드는 자산의 이름 머리와 무상 수리 만료일. 곧 만료는 가까운 순 다섯 줄이고 같은 날이면 "자산번호 이름" 순이다
 * (`listDueSoon`). 앞선 실행이 남긴 같은 날의 자산이 다섯 대가 되면 새 자산(자산번호가 가장 큼)이 여섯째로 밀려 보이지 않는다
 * (2026-12-03 e2e DB 에 여섯 대). 그래서 이 테스트의 자산은 끝에 폐기하고, 시작할 때 앞선 실행이 남긴 것(중간에 멈춘 실행 · 이 정리가
 * 없던 때의 실행)도 이 머리로 찾아 폐기한다. 자산을 지우는 api 는 없고(자산번호 영구결번, R-35), 폐기한 자산은 곧 만료에서 빠진다
 * (`listWarrantyDue` 가 폐기를 거른다).
 */
const SOON_NAME = 'E2E 곧 만료 이름이 아주 긴 개발용 노트북'
const SOON_WARRANTY = '1990-01-01'

/** 폐기 확인(R-35)을 api 로 보낸다 — 시리얼이 없는 자산은 자산번호만 대조한다. 응답 상태를 돌려준다 */
async function dispose(page: Page, id: string, assetNo: string): Promise<number> {
  const res = await page.request.post(`/api/lifecycle/assets/${id}/action`, {
    data: { action: 'DISPOSE', confirmAssetNo: assetNo, confirmSerial: null, reason: 'e2e 정리 — 곧 만료 테스트' },
  })
  return res.status()
}

test('곧 만료 — 종류 꼬리표 · 남은 날 "n일 지남" 이 390px 에서도 보이고, 이름만 말줄임 · 전체 글은 title(리뷰 R-63 라 · 13-193 ③)', async ({ page }) => {
  // 앞선 실행이 남긴 이 테스트의 자산 — 이름 머리와 날짜가 같고 아직 폐기하지 않은 것만 폐기한다
  const left = await page.request.get('/api/lifecycle/assets', { params: { q: SOON_NAME } })
  expect(left.status()).toBe(200)
  type Row = { id: string; assetNo: string; name: string; opStatus: string; warrantyUntil: string | null }
  for (const a of (await left.json()) as Row[]) {
    if (!a.name.startsWith(`${SOON_NAME} `) || a.warrantyUntil !== SOON_WARRANTY || a.opStatus === 'DISPOSED') continue
    expect(await dispose(page, a.id, a.assetNo), `앞선 실행이 남긴 ${a.assetNo} 폐기`).toBe(204)
  }

  const tag = uniqueTag(6)
  const name = `${SOON_NAME} ${tag}`
  // 아주 오래전에 끝난 무상 수리 — 지난 것이 맨 위라 다섯 줄 안에 든다
  const res = await page.request.post('/api/lifecycle/assets', { data: { name, classId: null, ...blank, warrantyUntil: SOON_WARRANTY } })
  expect(res.status()).toBe(201)
  const { id } = (await res.json()) as { id: string }
  const { assetNo } = (await (await page.request.get(`/api/lifecycle/assets/${id}`)).json()) as { assetNo: string }
  try {
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 900 })
      await page.goto('/ko')
      const row = page.getByRole('region', { name: '곧 만료' }).locator('tbody tr').filter({ hasText: tag })
      await expect(row).toHaveCount(1)
      const link = row.locator('.soon-card__name')
      await expect(link).toHaveAttribute('title', new RegExp(`${name}$`))
      // 종류 꼬리표는 첫 칸(13-193 ③) — 칸 안에 다 보인다
      const kind = row.locator('.soon-card__kind')
      await expect(kind).toHaveText('무상 수리')
      const cell = (await row.locator('td').first().boundingBox())!
      const kb = (await kind.boundingBox())!
      expect(kb.x + kb.width).toBeLessThanOrEqual(cell.x + cell.width + 0.5)
      expect(kb.width).toBeGreaterThan(20)
      // 날짜(yyyy/mm/dd)도 좁은 카드에서 잘리지 않는다 — 좁은 카드는 고정 칸을 줄인다(@container soon)
      const date = await row.locator('td').nth(2).evaluate((el) => ({ text: el.scrollWidth, cell: el.clientWidth }))
      expect(date.text, `${width}px 날짜 칸 ${date.cell}px`).toBeLessThanOrEqual(date.cell)
      // 남은 날은 "n일 지남" 한 꼴(13-193 ③) — 사건의 말을 붙이지 않는다(꼬리표가 말한다). 지남은 위험색. 자르지 않는다
      const days = row.locator('td').last()
      await expect(days).toHaveText(/^\d+일 지남$/)
      await expect(days).toHaveClass(/is-past/)
      expect(await days.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    }
    expect(await overflowsX(page)).toBe(false)
  } finally {
    // 다음 실행의 다섯 줄을 차지하지 않게 폐기한다. soft 라 본문이 실패했으면 그 오류를 덮지 않고 함께 알린다
    expect.soft(await dispose(page, id, assetNo), `${assetNo} 정리 — 폐기`).toBe(204)
  }
})
