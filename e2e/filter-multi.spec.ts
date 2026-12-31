import { expect, test, type Page } from '@playwright/test'
import { ensurePeople, planNamed, releaseAccountsOf, setPlanSeats, softwareNamed, uniqueTag } from './helpers'

/**
 * 필터 여러 개 고르기(03-decisions 13-7 · 13-9, 01-structure R-36) — 화면마다 **겹칠 수 있는 줄** 하나씩.
 * 한 줄 안은 OR(기본) · AND, 줄과 줄 사이는 AND, 표 위 결과 문장은 AND · OR 그대로, 버튼 건수는 그 버튼 하나만 골랐을 때.
 * 빈 DB 를 전제하지 않는다 — 검색어 · 소프트웨어로 자기가 만든 것만 걸러 본다. 실제 개인정보를 쓰지 않는다.
 */

const blank = {
  serial: null, attrs: {}, model: null, osProduct: null, osRelease: null,
  osEdition: null, warrantyUntil: null, eolUntil: null,
}
/** 오늘(한국)에서 n 일 — 실행한 날에 따라 깨지지 않게 */
function day(n: number): string {
  const d = new Date(Date.now() + 9 * 3600_000)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
const button = (page: Page, row: string, name: RegExp) =>
  page.getByRole('navigation', { name: row }).getByRole('link', { name })
const andOf = (page: Page, row: string) =>
  page.getByRole('navigation', { name: row }).getByRole('link', { name: 'AND — 모두 맞음' })
const sentence = (page: Page) => page.locator('.filter-sentence')
/**
 * 주소의 검색 조건 **전체**(이름 · 값 · 순서)가 같은가(리뷰 R-63 아). 정규식(`/state=renew&state=terminated/`)은 앞에 `state=live&` 가 붙어도
 * 지나가 필터 버튼의 경합 — 앞 상태가 섞인 주소 — 를 못 잡았다.
 */
const expectQuery = (page: Page, pairs: [string, string][]) =>
  // 소프트웨어 현황의 목록 보기(`view=table`)는 필터가 아니라 빼고 본다 — 계정 관리의 `view` 는 필터다(소프트웨어 현황 카드 · 목록, 리뷰 R-154)
  expect.poll(() => [...new URL(page.url()).searchParams].filter(([k, v]) => !(k === 'view' && v === 'table'))).toEqual(pairs)

async function person(page: Page, tag: string, n: number) {
  const res = await page.request.post('/api/directory/people', {
    data: { email: `e2e-multi-${tag}-${n}@example.com`, name: `여럿 ${tag} ${n}`, orgId: null, jobRoleId: null },
  })
  expect(res.status()).toBe(201)
  return (await res.json()) as { id: string; version: number; name?: string }
}

test('자산 — 사용 중 OR 분실, AND 로 바꾸면 둘 다 맞는 자산만, 예전 주소(opStatus 하나)도 열린다', async ({ page }) => {
  const tag = uniqueTag(6)
  await ensurePeople(page, 1)
  const people = (await (await page.request.get('/api/directory/people')).json()) as { id: string; email?: string }[]
  const holder = people.find((p) => p.email === 'e2e-person-1@example.com')!
  const make = async (name: string, use: boolean, lost: boolean) => {
    const r = await page.request.post('/api/lifecycle/assets', { data: { name: `E2E 여럿 ${tag} ${name}`, classId: null, ...blank } })
    expect(r.status()).toBe(201)
    const { id } = (await r.json()) as { id: string }
    if (use) expect((await page.request.post(`/api/lifecycle/assets/${id}/action`, { data: { action: 'ASSIGN', holderId: holder.id } })).status()).toBe(204)
    if (lost) expect((await page.request.post('/api/loss/report', { data: { assetId: id, reason: 'e2e 분실 신고' } })).ok()).toBe(true)
  }
  await make('가', true, true)
  await make('나', true, false)
  await make('다', false, true)
  const q = encodeURIComponent(`E2E 여럿 ${tag}`)
  const rows = page.locator('.assets__table tbody tr')

  await page.goto(`/ko/assets?q=${q}`)
  const Q: [string, string] = ['q', `E2E 여럿 ${tag}`]
  await button(page, '운영 상태', /^사용 중/).click()
  await expectQuery(page, [Q, ['status', 'IN_USE']])
  await expect(rows).toHaveCount(2)
  // 둘째 버튼 — 넣으면 OR(기본). 건수는 버튼 하나만 골랐을 때의 수라 그대로다
  await expect(button(page, '운영 상태', /^분실/)).toContainText('2')
  await button(page, '운영 상태', /^분실/).click()
  await expectQuery(page, [Q, ['status', 'IN_USE'], ['status', 'LOST']])
  await expect(rows).toHaveCount(3)
  await expect(sentence(page)).toHaveText(`사용 중 OR 분실 · AND 검색어 "E2E 여럿 ${tag}" → 3건`)

  // AND — 사용 중이면서 분실(의심)인 자산만
  await andOf(page, '운영 상태').click()
  await expectQuery(page, [Q, ['status', 'IN_USE'], ['status', 'LOST'], ['statusOp', 'and']])
  await expect(rows).toHaveCount(1)
  await expect(rows.first()).toContainText(`E2E 여럿 ${tag} 가`)
  await expect(sentence(page)).toHaveText(`사용 중 AND 분실 · AND 검색어 "E2E 여럿 ${tag}" → 1건`)
  // 고른 버튼을 다시 누르면 그 값만 풀린다 — 하나 남으면 묶음은 뜻이 없다
  await button(page, '운영 상태', /^분실/).click()
  await expectQuery(page, [Q, ['status', 'IN_USE'], ['statusOp', 'and']])
  await expect(rows).toHaveCount(2)

  // 예전 주소(값 하나) — 대시보드 카드가 쓰던 opStatus
  await page.goto(`/ko/assets?opStatus=IN_USE&q=${q}`)
  await expect(rows).toHaveCount(2)
  await expect(button(page, '운영 상태', /^사용 중/)).toHaveAttribute('aria-current', 'true')
  // 모르는 값은 무시한다
  await page.goto(`/ko/assets?status=NOPE&statusOp=xor&q=${q}`)
  await expect(rows).toHaveCount(3)
})

test('소프트웨어 — 시트 초과 OR 빈 시트 많음, AND 면 둘 다인 소프트웨어만. "시트 한도 도달" 버튼은 없다(13-65)', async ({ page }) => {
  const tag = uniqueTag(6)
  const p = await person(page, tag, 1)
  const make = async (name: string, plans: { seats: number; used: number }[]) => {
    const sw = await page.request.post('/api/account/software', { data: { name: `E2E 여럿 SW ${tag} ${name}`, vendor: null, type: 'SAAS', note: null } })
    expect(sw.status()).toBe(201)
    const softwareId = ((await sw.json()) as { id: string }).id
    for (const [i, plan] of plans.entries()) {
      const r = await page.request.post('/api/account/plans', {
        // 넘는 할당은 막히므로(13-223) 상한 없이 만들어 할당한 뒤 상한을 줄인다 — 상한을 넘겨 쓰는 기존 데이터
        data: { softwareId, name: `플랜 ${i}`, seatTotal: null, unitPrice: null, currency: null },
      })
      expect(r.status()).toBe(201)
      const planId = ((await r.json()) as { id: string }).id
      for (let k = 0; k < plan.used; k++) {
        const a = await page.request.post('/api/account/accounts', {
          data: {
            softwareId, planId, personId: p.id, isAdmin: false, consumesSeat: true, isShared: false,
            sharedAccountResponsibleId: null, loginId: `multi-${tag}-${name}-${i}-${k}`,
          },
        })
        expect(a.ok()).toBe(true)
      }
      await setPlanSeats(page, softwareId, planId, plan.seats)
    }
  }
  // 가: 한 플랜은 초과(1/0 — 상한 0 에 한 명), 다른 플랜은 비어 있음(0/10) — 둘 다. 나: 초과만. 다: 꽉 참(1/1) — 어느 쪽도 아니다
  await make('가', [{ seats: 0, used: 1 }, { seats: 10, used: 0 }])
  await make('나', [{ seats: 0, used: 1 }])
  await make('다', [{ seats: 1, used: 1 }])
  const cards = page.locator('.software__table tbody tr')

  await page.goto(`/ko/software?view=table&q=${encodeURIComponent(`E2E 여럿 SW ${tag}`)}`)
  await expect(cards).toHaveCount(3)
  // "좌석 한도 도달" 은 버튼도 꼬리표도 없다(13-65, 리뷰 R-48) — 꽉 찬 "다" 는 꼬리표 없이 1 / 1 만 보인다
  await expect(page.getByText('시트 한도 도달')).toHaveCount(0)
  await expect(cards.filter({ hasText: `E2E 여럿 SW ${tag} 다` }).locator('.seat__over')).toHaveCount(0)
  await expect(cards.filter({ hasText: `E2E 여럿 SW ${tag} 나` }).locator('.seat__over')).toHaveText('1시트 초과')
  // 예전 주소의 값(state=full)은 무시하고 연다
  await page.goto(`/ko/software?view=table&state=full&q=${encodeURIComponent(`E2E 여럿 SW ${tag}`)}`)
  await expect(cards).toHaveCount(3)
  const SQ: [string, string] = ['q', `E2E 여럿 SW ${tag}`]
  await button(page, '소프트웨어', /^시트 초과/).click()
  // 예전 값(state=full)은 따라오지 않는다
  await expectQuery(page, [SQ, ['state', 'over']])
  await expect(cards).toHaveCount(2)
  await button(page, '소프트웨어', /^미사용 시트 많음/).click()
  await expectQuery(page, [SQ, ['state', 'over'], ['state', 'idle']])
  await expect(cards).toHaveCount(2)
  await expect(sentence(page)).toContainText('시트 초과 OR 미사용 시트 많음')
  await andOf(page, '소프트웨어').click()
  await expectQuery(page, [SQ, ['state', 'over'], ['state', 'idle'], ['stateOp', 'and']])
  await expect(cards).toHaveCount(1)
  await expect(cards.first()).toContainText(`E2E 여럿 SW ${tag} 가`)
  await expect(sentence(page)).toContainText('시트 초과 AND 미사용 시트 많음')
})

test('계정 — 확인 필요 AND 관리 전용(퇴사자가 쓰던 관리 전용 계정), 결과 문장에 상태 OR · 소프트웨어', async ({ page }) => {
  const tag = uniqueTag(6)
  const leaver = await person(page, tag, 1)
  const stay = await person(page, tag, 2)
  // 소프트웨어는 이름으로 다시 쓴다(리뷰 R-104) — 계정 관리의 소프트웨어 거르기는 이름 차례 500개 안의 id 만 받아(`listSoftware`),
  // 돌릴 때마다 새로 만들면 앞선 실행이 남긴 소프트웨어에 밀려 거르기가 조용히 빠지고 줄 수가 틀어진다. 숫자로 시작해 맨 앞에 두고,
  // 앞선 실행의 계정은 해제해 이 테스트의 셋만 남긴다(해제한 계정은 계정 관리 목록에 없다)
  const swName = '0E2E 여럿 계정'
  const { id: softwareId } = await softwareNamed(page, swName)
  await releaseAccountsOf(page, softwareId)
  const { id: planId } = await planNamed(page, softwareId, '기본', null)
  const account = (personId: string, adminOnly: boolean, n: number) => page.request.post('/api/account/accounts', {
    data: {
      softwareId, planId: adminOnly ? null : planId, personId, isAdmin: adminOnly, consumesSeat: !adminOnly,
      isShared: false, sharedAccountResponsibleId: null, loginId: `acc-${tag}-${n}`,
    },
  })
  expect((await account(leaver.id, false, 1)).ok()).toBe(true)
  expect((await account(leaver.id, true, 2)).ok()).toBe(true)
  expect((await account(stay.id, true, 3)).ok()).toBe(true)
  expect((await page.request.patch(`/api/directory/people/${leaver.id}`, {
    data: { version: leaver.version, status: 'LEFT', retainUntil: '2999-01-01' },
  })).status()).toBe(204)
  const rows = page.locator('table.accounts tbody tr')

  // 기본은 "확인 필요" — 퇴사자가 쓰던 둘
  await page.goto(`/ko/accounts?softwareId=${softwareId}`)
  await expect(button(page, '소프트웨어 계정', /^확인 필요/)).toHaveAttribute('aria-current', 'true')
  await expect(rows).toHaveCount(2)
  // 관리 전용을 더하면 OR — 셋
  const SW: [string, string] = ['softwareId', softwareId]
  await button(page, '소프트웨어 계정', /^관리 전용/).click()
  await expectQuery(page, [SW, ['view', 'check'], ['view', 'admin']])
  await expect(rows).toHaveCount(3)
  // AND — 퇴사자가 쓰던 관리 전용 계정 하나
  await andOf(page, '소프트웨어 계정').click()
  await expectQuery(page, [SW, ['view', 'check'], ['view', 'admin'], ['viewOp', 'and']])
  await expect(rows).toHaveCount(1)
  await expect(sentence(page)).toHaveText(`확인 필요 AND 관리 전용 · AND 상태가 활성 OR 비활성 · AND 소프트웨어가 ${swName} → 1건`)
  // "전체" 는 줄을 모두 푼다 — 주소에는 view=all
  await button(page, '소프트웨어 계정', /^전체/).click()
  await expectQuery(page, [SW, ['view', 'all']])
  await expect(rows).toHaveCount(3)
})

test('계약 — 진행 중 AND 90일 안 갱신, 90일 안 갱신 OR 해지, 주기는 체크 펼침 목록(닫을 때 거른다)', async ({ page }) => {
  const tag = uniqueTag(6)
  // 계약은 대상이 하나 이상 있어야 한다 — 소프트웨어 하나를 대상으로. 이름으로 찾아 다시 쓴다 — 돌릴 때마다 새로 만들면 쌓인다(리뷰 R-104)
  const softwareId = (await softwareNamed(page, 'E2E 여럿 계약 대상 고정')).id
  const make = async (name: string, cycle: string, endDate: string) => {
    const r = await page.request.post('/api/cost/contracts', {
      data: {
        name: `E2E 여럿 계약 ${tag} ${name}`, vendor: null, cycle, amount: '1200000', currency: 'KRW',
        startDate: day(-60), endDate, renewDate: null, autoRenew: false, softwareIds: [softwareId],
      },
    })
    expect(r.status()).toBe(201)
    return (await r.json()) as { id: string }
  }
  await make('곧', 'ANNUAL', day(30))
  await make('멀리', 'MONTHLY', day(300))
  const ended = await make('해지', 'ONETIME', day(300))
  expect((await page.request.post(`/api/cost/contracts/${ended.id}/state`, { data: { version: 0, action: 'TERMINATE', on: day(0) } })).ok()).toBe(true)
  const rows = page.locator('.contracts__table tbody tr')

  await page.goto(`/ko/contracts?q=${encodeURIComponent(`E2E 여럿 계약 ${tag}`)}`)
  const CQ: [string, string] = ['q', `E2E 여럿 계약 ${tag}`]
  await button(page, '계약', /^진행 중/).click()
  await expectQuery(page, [CQ, ['state', 'live']])
  await expect(rows).toHaveCount(2)
  await button(page, '계약', /^90일 안 갱신/).click()
  await expectQuery(page, [CQ, ['state', 'live'], ['state', 'renew']])
  await andOf(page, '계약').click()
  await expectQuery(page, [CQ, ['state', 'live'], ['state', 'renew'], ['stateOp', 'and']])
  await expect(rows).toHaveCount(1)
  await expect(rows.first()).toContainText('곧')
  // 진행 중을 빼고 해지를 넣으면(AND 는 유지) — 90일 안 갱신 AND 해지 → 0건. OR 로 돌리면 둘.
  // 주소가 바뀌자마자 다음 단추를 누른다 — 화면이 다시 그려지기 전의 단추도 누를 때의 주소에서 다음 주소를 만든다(리뷰 R-63 아)
  await button(page, '계약', /^진행 중/).click()
  await expectQuery(page, [CQ, ['state', 'renew'], ['stateOp', 'and']])
  await button(page, '계약', /^해지/).click()
  await expectQuery(page, [CQ, ['state', 'renew'], ['state', 'terminated'], ['stateOp', 'and']])
  await expect(rows).toHaveCount(0)
  await page.getByRole('navigation', { name: '계약' }).getByRole('link', { name: 'OR — 하나라도 맞음' }).click()
  await expectQuery(page, [CQ, ['state', 'renew'], ['state', 'terminated']])
  await expect(rows).toHaveCount(2)
  await expect(sentence(page)).toContainText('90일 안 갱신 OR 해지')

  // 주기 — 체크 펼침 목록. 체크해도 곧바로 거르지 않고, 닫을 때 한 번 거른다
  await page.goto(`/ko/contracts?q=${encodeURIComponent(`E2E 여럿 계약 ${tag}`)}`)
  await expect(rows).toHaveCount(3)
  const menu = page.getByRole('group', { name: '주기', exact: true })
  await menu.locator('summary').click()
  await menu.getByLabel('월 결제', { exact: true }).check()
  await menu.getByLabel('연 결제', { exact: true }).check()
  await expect(page).not.toHaveURL(/cycle=/)
  await page.keyboard.press('Escape')
  await expectQuery(page, [['cycle', 'ANNUAL'], ['cycle', 'MONTHLY'], CQ])
  await expect(rows).toHaveCount(2)
  await expect(sentence(page)).toContainText('주기가 연 결제 OR 월 결제')
})
