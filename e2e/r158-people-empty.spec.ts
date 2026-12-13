import { expect, test, type Page } from '@playwright/test'
import { kstDay, overflowsX, watchErrors } from './helpers'

/**
 * 리뷰 R-158 — 임직원 목록의 값이 적을 때 · 예시 데이터 · 많을 때. **빈 시험 DB(마이그레이션 · 시드만)에서만 돈다** — `E2E_EMPTY_DB=1` 일 때.
 * 이 화면은 전체 임직원을 세므로 공용 시험 DB 에서는 다른 시험의 사람이 늘 보인다(리뷰 207 캡처 원칙).
 * ① 임직원이 없으면 — 세 카드 모두 그림 대신 "아직 기록이 없습니다", 목록 카드는 빈 안내 한 줄.
 * ② 시안과 같은 아홉 명(재직 7 · 휴직 1 · 퇴사 1, 직무 넷, 조직 여섯, 자산 7대) — 사람 점 9 · 직무 막대 · 조직 칩 · 보유 자산 줄.
 * ③ 많을 때 — 재직 21명이 넘으면 점 대신 비율 막대, 직무 일곱 이상은 "그 외 n개", 조직 열 곳이 넘으면 "그 외 n곳".
 * 밝은 · 어두운 × 1280 · 390px 캡처는 `SHOT_DIR` 이 있을 때만. 이름은 지어낸 값, 메일은 example.com.
 */
test.skip(process.env.E2E_EMPTY_DB !== '1', '빈 시험 DB 에서만 — E2E_EMPTY_DB=1')

async function post<T = { id: string }>(page: Page, url: string, data: unknown): Promise<T> {
  const res = await page.request.post(url, { data })
  expect([200, 201, 204], `${url} ${res.status()}`).toContain(res.status())
  const text = await res.text()
  return (text ? JSON.parse(text) : null) as T
}

const card = (page: Page, name: string) => page.getByRole('region', { name, exact: true })

type View = readonly ['light' | 'dark', number]
const ALL: readonly View[] = [['light', 1280], ['light', 390], ['dark', 1280], ['dark', 390]]

async function eachView(page: Page, name: string, check: () => Promise<void>, views: readonly View[] = ALL) {
  for (const [theme, width] of views) {
    await page.setViewportSize({ width, height: 1000 })
    await page.goto('/ko/people')
    if (theme === 'dark') {
      await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
      await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(23, 24, 28)')
    }
    await check()
    expect(await overflowsX(page), `${theme} ${width}px 가로 넘침`).toBe(false)
    if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/r158-people-${name}-${theme}-${width}.png`, fullPage: true })
  }
}

async function role(page: Page, name: string): Promise<string> {
  await post(page, '/api/directory/job-roles', { name, cia: { c: 2, i: 2, a: 1 } })
  return ((await (await page.request.get('/api/directory/job-roles')).json()) as { id: string; name: string }[]).find((r) => r.name === name)!.id
}

async function person(page: Page, mail: string, name: string, orgId: string, jobRoleId: string | null, title: string | null, assets: number) {
  const p = await post<{ id: string; version?: number }>(page, '/api/directory/people', { email: `${mail}@example.com`, name, orgId, jobRoleId, title })
  for (let i = 0; i < assets; i++) {
    const a = await post(page, '/api/lifecycle/assets', {
      name: `예시 노트북 ${name} ${i + 1}`, classId: null, serial: null, attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null,
    })
    await post(page, `/api/lifecycle/assets/${a.id}/action`, { action: 'ASSIGN', holderId: p.id })
  }
  return p
}

async function status(page: Page, id: string, to: 'ON_LEAVE' | 'LEFT') {
  const cur = ((await (await page.request.get('/api/directory/people')).json()) as { id: string; version: number }[]).find((p) => p.id === id)!
  const res = await page.request.patch(`/api/directory/people/${id}`, { data: { version: cur.version, status: to, ...(to === 'LEFT' ? { retainUntil: kstDay({ months: 12 }) } : {}) } })
  expect(res.status(), `${to} ${res.status()}`).toBe(204)
}

test('값이 적을 때 · 예시 데이터 · 많을 때 — 안내 줄, 사람 점 · 직무 막대 · 조직 칩, 비율 막대 · 그 외 묶음 (R-158)', async ({ page }) => {
  test.setTimeout(300_000)
  const errors = watchErrors(page)

  // ① 임직원 없음
  await eachView(page, 'empty', async () => {
    for (const name of ['재직 상태', '직무', '조직별 재직자']) {
      await expect(card(page, name).locator('.info-card__empty')).toHaveText('아직 기록이 없습니다')
      await expect(card(page, name).getByRole('img')).toHaveCount(0)
    }
    await expect(card(page, '조직별 재직자').locator('.info-card__foot')).toHaveCount(0)
    await expect(card(page, '임직원 목록').locator('.people__empty')).toBeVisible()
  })

  // ② 시안과 같은 아홉 명
  const hq = await post(page, '/api/directory/orgs', { parentId: null, name: '개발본부' })
  const dev = await post(page, '/api/directory/orgs', { parentId: hq.id, name: '개발팀' })
  const plat = await post(page, '/api/directory/orgs', { parentId: hq.id, name: '플랫폼팀' })
  const app = await post(page, '/api/directory/orgs', { parentId: hq.id, name: '앱팀' })
  const ops = await post(page, '/api/directory/orgs', { parentId: null, name: '운영팀' })
  const fin = await post(page, '/api/directory/orgs', { parentId: null, name: '재무팀' })
  const [eng, op, des, acc] = [await role(page, '개발자'), await role(page, '운영'), await role(page, '디자이너'), await role(page, '재무')]
  await person(page, 'jiwoo.han', '한지우', dev.id, eng, '선임', 1)
  await person(page, 'harin.moon', '문하린', ops.id, op, '팀장', 1)
  await person(page, 'seojin.bae', '배서진', ops.id, des, null, 0)
  await person(page, 'doyun.seo', '서도윤', hq.id, eng, '본부장', 2)
  await person(page, 'taeyun.oh', '오태윤', plat.id, eng, null, 1)
  await person(page, 'narae.ga', '가나래', fin.id, acc, null, 1)
  await person(page, 'hajun.do', '도하준', app.id, eng, null, 1)
  const yun = await person(page, 'chaea.yun', '윤채아', dev.id, eng, null, 0)
  await status(page, yun.id, 'ON_LEAVE')
  const kwon = await person(page, 'sihu.kwon', '권시후', ops.id, null, null, 0)
  await status(page, kwon.id, 'LEFT')

  await eachView(page, 'example', async () => {
    const st = card(page, '재직 상태')
    await expect(st.locator('.info-card__note')).toHaveText('9명')
    await expect(st.locator('.info-card__big')).toHaveText('7')
    await expect(st.locator('.people-fig__dot')).toHaveCount(9)
    await expect(st.getByRole('img')).toHaveAttribute('aria-label', '재직 상태 — 재직 7, 휴직 1, 퇴사 1')
    const job = card(page, '직무')
    await expect(job.locator('.info-card__note')).toHaveText('재직자 7명 기준')
    await expect(job.getByRole('img')).toHaveAttribute('aria-label', '재직자 직무 — 개발자 4명, 디자이너 1명, 운영 1명, 재무 1명')
    const org = card(page, '조직별 재직자')
    // 하위 조직 포함 · 퇴사자만 뺌(13-235) — 개발본부 = 본부 1 + 개발팀 2(휴직 포함) + 플랫폼 1 + 앱 1
    await expect(org.locator('.people-fig__chip')).toHaveText(['개발본부 5', '개발팀 2', '운영팀 2', '앱팀 1', '재무팀 1', '플랫폼팀 1'])
    await expect(org.locator('.info-card__foot')).toHaveText('보유 자산 7대 · 자산 없는 재직자 1명')
    await expect(org.locator('.info-card__foot b.is-warn')).toHaveText('1명')
    await expect(card(page, '임직원 목록').locator('.info-card__note')).toHaveText('9건')
  })

  // ③ 많을 때 — 재직 열넷을 더해 21명(점 상한 20 초과), 직무 일곱 이상, 조직 열 곳 초과
  const more = ['기획', '보안', '인사', '법무']
  const moreRoles = await Promise.all(more.map(async (n) => role(page, n)))
  for (let i = 0; i < 14; i++) {
    const o = await post(page, '/api/directory/orgs', { parentId: null, name: `예시 ${i + 1}팀` })
    await person(page, `extra${i + 1}`, `예시 사람 ${i + 1}`, o.id, moreRoles[i % moreRoles.length], null, 0)
  }
  await eachView(page, 'many', async () => {
    const st = card(page, '재직 상태')
    await expect(st.locator('.info-card__note')).toHaveText('23명')
    await expect(st.locator('.people-fig__dot')).toHaveCount(0)
    await expect(st.locator('.people-fig__ratio span')).toHaveCount(3)
    await expect(st.getByRole('img')).toHaveAttribute('aria-label', '재직 상태 — 재직 21, 휴직 1, 퇴사 1')
    const job = card(page, '직무')
    await expect(job.locator('.people-fig__jobs > li')).toHaveCount(7)
    await expect(job.locator('.people-fig__job').last()).toHaveText('그 외 2개')
    const chips = card(page, '조직별 재직자').locator('.people-fig__chip')
    await expect(chips).toHaveCount(10)
    // 상위 · 하위 인원이 겹쳐 더한 값이 사람 수가 아니므로 "그 외 n곳" 은 숫자 없이(R-160)
    await expect(chips.last()).toHaveText(/^그 외 \d+곳$/)
  }, [['light', 1280], ['dark', 390]])

  expect(errors).toEqual([])
})
