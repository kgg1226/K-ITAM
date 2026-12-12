import { expect, test, type Page } from '@playwright/test'
import { overflowsX, watchErrors, uniqueTag } from './helpers'

/**
 * 끝나는 날 세 이름(03-decisions 13-97, 리뷰 R-52) — 무엇이 끝나는지 이름에 붙인다.
 *
 * - 자산 상세 — 세 날짜가 "끝나는 날" 한 묶음이다. 순서는 무상 수리(보증) 만료 · 보안 지원 종료(EOS) · 내용연수 만료.
 *   줄마다 한 줄 설명이 보이고, 날짜 칸이 `aria-describedby` 로 그 설명을 가리킨다. 가운데 줄은 eol(층 2)의 조각이다.
 * - 세 줄의 이름 칸 · 날짜 칸이 같은 세로줄에 선다(묶음이 `dl` 의 두 칸을 물려받는다).
 * - 자산 목록 — 열 "무상 수리 만료", 필터 "무상 수리 만료" · "내용연수 만료", 자산 화면 탭 "보안 지원 종료".
 * - 390px 에서 상세가 가로로 밀리지 않는다.
 */
const blank = { serial: null, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null }

async function post(page: Page, data: Record<string, unknown>): Promise<string> {
  const res = await page.request.post('/api/lifecycle/assets', { data: { classId: null, attrs: {}, ...blank, ...data } })
  expect(res.status(), await res.text()).toBe(201)
  return ((await res.json()) as { id: string }).id
}

/** 한국 달력의 오늘에서 n 일 — 화면의 남은 날은 한국 시각으로 센다 */
function kstDay(n: number): string {
  const d = new Date(Date.now() + 9 * 3600_000)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

const LABELS = ['무상 수리(보증) 만료', '보안 지원 종료(EOS)', '내용연수 만료']
const HELPS = ['제조사 무상 A/S 가 끝나는 날', 'OS · 기기의 보안 업데이트가 끝나는 날', '회계상 쓰는 기간이 끝나는 날']

test('자산 상세 — 끝나는 날 세 줄, 줄마다 설명이 보이고 날짜 칸에 이어진다 (R-52)', async ({ page }) => {
  const errors = watchErrors(page)
  const tag = uniqueTag(6)
  // 수집 범위 밖 릴리스 — 보안 지원 종료 줄은 "—" 와 "종료일 미수집"
  const id = await post(page, {
    name: `E2E 끝나는 날 ${tag}`, warrantyUntil: kstDay(30), eolUntil: kstDay(-400), osProduct: 'windows', osRelease: '99-e2e',
  })
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto(`/ko/assets/${id}`)

  // 끝나는 날은 따로 된 카드 — 위 타임라인, 아래 세 칸(인포그래픽형, 리뷰 R-153)
  const box = page.getByRole('region', { name: '끝나는 날' })
  await expect(box.getByRole('heading', { name: '끝나는 날' })).toBeVisible()
  const list = box.locator('dl.end-dates')
  await expect(list.locator('dt')).toHaveText(LABELS)
  await expect(list.locator('dd.end-dates__help')).toHaveText(HELPS)
  // 날짜 칸마다 설명을 가리킨다 — 그 설명이 바로 아래 보이는 글자다
  const days = list.locator('dd.end-dates__day')
  await expect(days).toHaveCount(3)
  for (let i = 0; i < 3; i++) {
    const helpId = await days.nth(i).getAttribute('aria-describedby')
    expect(helpId, LABELS[i]).toBeTruthy()
    await expect(page.locator(`[id="${helpId}"]`)).toHaveText(HELPS[i]!)
  }
  // 날짜와 남은 날 — 무상 수리는 30일 뒤, 보안 지원 종료는 모으기 전, 내용연수는 1년 넘게 지남
  // 줄 이름이 무엇이 끝나는지 말하므로 보이는 글은 사건의 말이 없다 — 화면 읽기 프로그램은 "만료 30일 전" 을 읽는다(13-224, R-124)
  await expect(days.nth(0).locator('.dday [aria-hidden="true"]')).toHaveText('30일 전')
  await expect(days.nth(0).locator('.dday .sr-only')).toHaveText('만료 30일 전')
  await expect(days.nth(1)).toContainText('—')
  await expect(days.nth(1)).toContainText('종료일 미수집')
  await expect(days.nth(2)).toContainText('내용연수 끝남')
  // 가운데 줄은 eol 의 조각 — 조각 상자가 그 줄의 묶음이다
  await expect(list.locator(':scope > .panel[data-place="asset.endDates"] > dt')).toHaveText('보안 지원 종료(EOS)')
  // 기본 정보에는 끝나는 날이 없다 — 한 곳에만
  await expect(page.getByRole('region', { name: '기본 정보' })).not.toContainText('만료')

  // 세 칸이 한 줄에 나란히 선다 — 이름 · 날짜가 칸마다 같은 높이(시안 AssetDetailInfo)
  const ys = async (sel: string) => Promise.all((await list.locator(sel).all()).map(async (el) => Math.round((await el.boundingBox())!.y)))
  const dtY = await ys('dt')
  const ddY = await ys('dd.end-dates__day')
  expect(new Set(dtY).size, `이름 칸 ${dtY}`).toBe(1)
  expect(new Set(ddY).size, `날짜 칸 ${ddY}`).toBe(1)
  expect(ddY[0]!).toBeGreaterThan(dtY[0]!)

  // OS 를 적지 않은 자산 — 까닭이 다르다
  const noOs = await post(page, { name: `E2E 끝나는 날 OS 없음 ${tag}` })
  await page.goto(`/ko/assets/${noOs}`)
  await expect(page.locator('dl.end-dates dd.end-dates__day').nth(1)).toContainText('OS 가 적혀 있지 않습니다')

  // 좁은 화면 — 가로로 밀리지 않는다
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(`/ko/assets/${id}`)
  await expect(page.locator('dl.end-dates dt').first()).toBeVisible()
  expect(await overflowsX(page)).toBe(false)
  expect(errors).toEqual([])
})

test('자산 목록 · 탭 · 등록 칸 — 무엇이 끝나는지 붙인 이름 (R-52)', async ({ page }) => {
  await page.goto('/ko/assets')
  await expect(page.getByRole('columnheader', { name: '무상 수리 만료' })).toBeVisible()
  // 거르기 칸 — 같은 이름의 무상 수리 만료 카드(R-152)와 가른다
  await expect(page.getByRole('combobox', { name: '무상 수리 만료', exact: true })).toBeVisible()
  // 둘째 필터는 예전부터 내용연수(`eolUntil`)를 거른다 — 이름만 뜻에 맞췄다
  await expect(page.getByLabel('내용연수 만료', { exact: true })).toBeVisible()
  await expect(page.getByRole('navigation', { name: '화면 묶음' }).getByRole('link', { name: '보안 지원 종료', exact: true })).toBeVisible()
  // 결과 문장도 같은 이름
  await page.goto('/ko/assets?eol=past')
  await expect(page.getByText('내용연수 만료가', { exact: false }).first()).toBeVisible()

  await page.goto('/ko/assets/new')
  await expect(page.getByLabel('무상 수리(보증) 만료', { exact: true })).toBeVisible()
  await expect(page.getByLabel('내용연수 만료', { exact: true })).toBeVisible()
})
