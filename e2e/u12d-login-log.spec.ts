import { randomInt } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { ADMIN, watchErrors, uniqueTag } from './helpers'

/**
 * U-12d 둘째 — 로그인 이력 화면(screens "로그인 이력", 03-decisions 13-39 · 13-41 · 13-42).
 *
 * - 요약 카드 넷(최근 7일) · 결과 버튼 다섯(공통 필터 버튼)
 * - 등록되지 않은 아이디는 화면에서도 가린다 — 원문이 쪽 어디에도 없다(03-flows 15)
 * - 머리 "내보내기" — 내보내기 화면으로, 로그인 이력만 골라 두고 기간에 최근 7일을 담는다
 *
 * 출처 IP 는 문서용 예약 대역(RFC 5737)만 쓴다. 돌릴 때마다 다른 주소 — 같은 주소로 10초 안에 다시 시도하면
 * 속도 제한(429)에 걸린다(access.spec 과 겹치지 않는 198.51.100.100~199).
 */
const BASE = 'http://localhost:3000'

/** 한국 날짜 `yyyy-mm-dd` 와 화면 꼴 `yyyy/mm/dd` */
const kstDay = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(d)
const slash = (day: string) => day.replaceAll('-', '/')
const minusDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10)

test('로그인 이력 — 카드 넷 · 버튼 다섯, 없는 아이디는 가려서 꼬리표로, 내보내기는 로그인 이력 · 최근 7일을 골라 둔다 (U-12d 둘째, 13-39 · 13-41 · 13-42)', async ({ page, playwright }) => {
  const errors = watchErrors(page)
  const tail = uniqueTag(7)
  // 가린 값은 `@` 앞 3글자 + 도메인만 남는다 — 돌릴 때마다 다른 값은 **도메인**에 넣는다(앞 실행이 남긴 줄과 겹치지 않게)
  const local = `hidden${tail}`
  const domain = `ll${tail}.example`
  const email = `${local}@${domain}`
  const ip = `198.51.100.${100 + randomInt(100)}`

  // 등록되지 않은 아이디로 한 번 — 로그인 전 상태로(쿠키 없이)
  const anon = await playwright.request.newContext({ baseURL: BASE, storageState: { cookies: [], origins: [] } })
  const res = await anon.post('/api/auth/sign-in/email', {
    headers: { 'x-real-ip': ip, origin: BASE, 'content-type': 'application/json' },
    data: { email, password: 'e2e-not-a-password' },
  })
  expect(res.status()).toBe(401)
  await anon.dispose()

  await page.goto('/ko/settings/login-log')

  // 요약 띠 — 최근 7일(13-41). 예전 요약 카드 넷이 표 위 한 줄로(13-117, 리뷰 R-47) — 이름 넷은 그대로
  const cards = page.getByRole('region', { name: '최근 7일 로그인 시도' })
  await expect(cards.locator('.summary-band__label')).toHaveText([
    '성공 · 최근 7일', '비밀번호 오류 · 최근 7일', '허용되지 않은 IP · 최근 7일', '잠긴 계정 · 최근 7일',
  ])

  // 결과 버튼 다섯(13-42) — "없는 아이디" 는 버튼이 없다
  const filter = page.getByRole('navigation', { name: '결과 필터' })
  // 버튼 글자는 건수 앞의 글 마디다
  const names = await filter.locator('.status-btn').evaluateAll((els) => els.map((e) => e.firstChild?.textContent ?? ''))
  expect(names).toEqual(['전체', '성공', '비밀번호 오류', '허용되지 않은 IP', '잠김'])

  // 등록되지 않은 아이디 — 가린 값과 "없는 아이디" 꼬리표. 원문은 쪽 어디에도 없다
  const masked = `${local.slice(0, 3)}***@${domain}`
  const row = page.locator('.login-log__table tbody tr').filter({ hasText: masked })
  await expect(row).toHaveCount(1)
  await expect(row.locator('.login-log__tag')).toHaveText('없는 아이디')
  await expect(row).toContainText(ip)
  expect(await page.content()).not.toContain(local)

  // 등록된 계정 — 이름 · 이메일
  const ok = page.locator('.login-log__table tbody tr').filter({ has: page.locator('.login-log__tag', { hasText: '성공' }) }).first()
  await expect(ok.locator('.login-log__email')).toHaveText(ADMIN.email)
  await expect(ok.locator('.login-log__name')).not.toBeEmpty()

  // "비밀번호 틀림" 버튼 — 없는 아이디도 든다
  await filter.getByRole('link', { name: /^비밀번호 오류/ }).click()
  await expect(page).toHaveURL(/\/ko\/settings\/login-log\?result=FAIL$/)
  await expect(filter.getByRole('link', { name: /^비밀번호 오류/ })).toHaveAttribute('aria-current', 'true')
  await expect(row).toHaveCount(1)

  // 카드 "성공" — 그 버튼 하나만 고른 목록. 없는 아이디 줄은 빠진다
  await cards.getByRole('link', { name: /^성공 · 최근 7일/ }).click()
  await expect(page).toHaveURL(/\/ko\/settings\/login-log\?result=SUCCESS$/)
  await expect(cards.getByRole('link', { name: /^성공 · 최근 7일/ })).toHaveAttribute('aria-current', 'true')
  await expect(row).toHaveCount(0)

  // 머리 "내보내기" — 내보내기 화면으로, 로그인 이력만 골라 두고 기간은 최근 7일(13-39)
  const today = kstDay()
  const from = minusDays(today, 6)
  await page.locator('.page-head').getByRole('link', { name: '내보내기' }).click()
  await expect(page).toHaveURL(new RegExp(`/ko/exports\\?target=logins&start=${from}&end=${today}$`))
  const form = page.locator('.exports__new')
  await expect(form.getByRole('checkbox', { name: '로그인 이력', exact: true })).toBeChecked()
  await expect(form.getByRole('checkbox', { name: '자산 목록' })).not.toBeChecked()
  await expect(form.getByRole('checkbox', { name: '소프트웨어 계정 목록' })).not.toBeChecked()
  await expect(form.getByRole('textbox', { name: '시작일' })).toHaveValue(slash(from))
  await expect(form.getByRole('textbox', { name: '종료일' })).toHaveValue(slash(today))
  expect(errors).toEqual([])
})
