import { expect, test, type Page } from '@playwright/test'
import { openToday, overflowsX, watchErrors } from './helpers'

/**
 * 리뷰 R-182 — 대시보드 글 줄이기(03-decisions 13-247, design-system v3.9 "화면 글", `docs/design/mockup/text-min-1217/README.md` "대시보드").
 * 머리 설명 · IP 띠 둘째 문장과 띠 아래 줄 · 오늘 할 일 "목록 보기 →" · 재무 개요 머리 안내 · 추이 칸마다 이름 · 금액 · 정의 한 줄 ·
 * 이번 달에 셀 비용 표 아래 식이 없고, 값 · 링크 · 범례 · 빈 상태 첫 줄은 그대로다.
 * 값이 적을 때(감가상각 "계산 대상 0대 · 제외 n대", 내년 예상 "인상률 미입력")는 **빈 테스트 DB 에서만** — `E2E_EMPTY_DB=1`.
 * 캡처는 `SHOT_DIR` 이 있을 때만(docs/review/captures/r182/).
 */

/** 화면에서 뺀 글(문구 하나씩) */
const GONE = [
  '오늘 처리할 업무를 우선 표시합니다',
  '지정한 장소(예: 사무실)에서만',
  '"표시하지 않기"를 누른 뒤에는',
  '목록 보기',
  '인상 근거(갱신 이력 · 회사 평균 · 소비자물가)',
  '항목을 누르면 상세 페이지로 이동합니다',
  '전체 월간 비용은 소프트웨어 월간 비용과',
  '월 아래 숫자는 전월 대비 증감률입니다',
  '취득가 · 취득일 · 내용연수가 모두 있는',
  '이번 달에 걸친 계약의',
]
const TODAY = ['판정 대기', '초기화 필요', '계약 갱신', '무상 수리 만료', '실사 미확인']

async function shot(page: Page, name: string) {
  if (!process.env.SHOT_DIR) return
  await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true })
}

async function openDashboard(page: Page, width: number) {
  await page.setViewportSize({ width, height: 900 })
  await page.goto('/ko')
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light' })
  await expect(page.getByRole('heading', { level: 1, name: '대시보드' })).toBeVisible()
}

for (const width of [1280, 390]) {
  test(`대시보드 — 뺀 글이 없고 값 · 링크 · 범례는 그대로 — ${width}px (R-182)`, async ({ page }) => {
    const errors = watchErrors(page)
    // IP 제한 안내 띠를 켜 두고 본다(dashboard.spec 과 같은 길)
    expect((await page.request.post('/api/settings/guides', { data: { key: 'ip-restriction', dismissed: false } })).status()).toBe(204)
    await openDashboard(page, width)
    const dash = page.locator('.dash')

    for (const text of GONE) await expect(dash.getByText(text, { exact: false }), text).toHaveCount(0)
    // 머리는 제목뿐
    await expect(page.locator('.dash > .page-head p')).toHaveCount(0)

    // IP 띠 — 첫 문장 + 버튼 둘(띠가 보일 때만 — 앞선 테스트가 IP 제한을 켰으면 띠가 없다)
    const band = page.locator('.ip-notice')
    if (await band.count()) {
      await expect(band.locator('.band')).toContainText('최고 관리자 계정에 IP 제한이 해제되어 있습니다.')
      await expect(band.locator('.band p')).toHaveCount(0)
      await expect(band.getByRole('link', { name: 'IP 제한 설정' })).toBeVisible()
      await expect(band.getByRole('button', { name: '표시하지 않기' })).toBeVisible()
      await expect(band.locator('.ip-notice__again')).toHaveCount(0)
    }

    // 오늘 할 일 — 카드 전체가 링크, 보조 설명 한 줄은 남는다
    await openToday(page)
    for (const label of TODAY) {
      const card = page.getByRole('link', { name: new RegExp(`^\\d+ ${label} `) })
      await expect(card).toBeVisible()
      await expect(card.locator('.today-card__sub')).toHaveText(/^\S/)
      expect(await card.getAttribute('href')).toMatch(/^\/ko\//)
    }

    // 곧 만료 — 대상 끝 "갱신" 링크는 없고, 계약 줄은 꼬리표 "계약 갱신" 이 갱신 링크다
    const soon = page.locator('.soon-card')
    await expect(soon.locator('.renew-link')).toHaveCount(0)
    for (const tag of await soon.locator('a.soon-card__kind--link').all()) {
      await expect(tag).toHaveText('계약 갱신')
      expect(await tag.getAttribute('href')).toMatch(/\/renew$|renew/)
    }

    // 재무 개요 — 줄 이름 링크 넷, 추이는 막대 위 합계 · 전월 대비, 범례는 머리 한 번
    const fin = page.getByRole('region', { name: '재무 개요' })
    if (await fin.count()) {
      await expect(fin.locator('.fin__note')).toHaveCount(0)
      const cols = fin.locator('.fin-stack__col')
      if (await cols.count()) {
        await expect(fin.locator('.fin-stack__legend')).toHaveCount(1)
        await expect(cols.last().locator('.fin-stack__total')).toHaveText(/^₩(0|[\d,]+\.\d만)$/)
        await expect(cols.locator('dl, dt, dd')).toHaveCount(0)
      }
    }
    expect(await overflowsX(page)).toBe(false)
    await shot(page, `r182-dashboard-light-${width}`)
    expect(errors).toEqual([])
  })
}

test('값이 적을 때 — 감가상각 "계산 대상 0대 · 제외 n대" · 내년 예상 "인상률 미입력" (R-182)', async ({ page }) => {
  test.skip(process.env.E2E_EMPTY_DB !== '1', '빈 테스트 DB 에서만 — E2E_EMPTY_DB=1')
  const errors = watchErrors(page)
  await openDashboard(page, 1280)
  const dash = page.locator('.dash')
  for (const text of GONE) await expect(dash.getByText(text, { exact: false }), text).toHaveCount(0)

  const fin = page.getByRole('region', { name: '재무 개요' })
  const hw = fin.locator('tr').filter({ hasText: '하드웨어 자산 감가액 · 잔존가' })
  await expect(hw.locator('.fin__empty')).toHaveText(/^계산 대상 0대 · 제외 \d+대$/)
  // 0 대일 때 교체 예상 ₩0 · 계산 제외 줄을 따로 적지 않는다
  await expect(hw.locator('.fin__foot')).toHaveCount(0)

  const forecast = page.getByRole('region', { name: '내년 소프트웨어 예상 비용' })
  await expect(forecast.getByText('인상률 미입력', { exact: true })).toBeVisible()
  expect(await forecast.getByText('인상률 미입력', { exact: true }).evaluate((e) => getComputedStyle(e).fontSize)).toBe('13px')
  // 13-228 ③ 안내 줄은 그대로
  await expect(forecast.getByText('예상할 비용이 없습니다.')).toBeVisible()
  await shot(page, 'r182-dashboard-empty-light-1280')
  expect(errors).toEqual([])
})
