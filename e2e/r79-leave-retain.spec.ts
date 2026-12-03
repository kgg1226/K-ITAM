import { expect, test, type Page } from '@playwright/test'
import { kstDay, shownDay, watchErrors } from './helpers'

/**
 * 리뷰 R-79 — 퇴사 칸의 파기 예정일(03-decisions 13-172 ②, screens 임직원 상세 "퇴사 처리").
 *
 * 퇴사 칸을 열면 파기 예정일이 오늘(한국 날짜) + 12개월로 채워져 있고 자리 글이 없다. 맨 위 상자는 로그인 막힘 한 문장뿐이다.
 * 가장 이른 날은 내일 — 달력은 그 앞을 고를 수 없고(`min`), 지난 날 · 오늘을 쳐서 누르면 칸의 문장이 단추 위에 나오고 상태는
 * 그대로다. api 도 같은 날을 400 으로 막는다. 내일은 받고, 칸을 비우면 서버 기본값(12개월 뒤)이다.
 *
 * 빈 DB 를 전제하지 않는다 — 자기가 만든 사람만 본다. 메일은 example.com, 이름은 지어낸 것이다(03-decisions 13-150).
 */

const TOO_EARLY = '파기 예정일은 내일 이후로 정하십시오.'

async function person(page: Page, tag: string, n: number): Promise<{ id: string; version: number; name: string }> {
  // 이름에 상태 글자("재직" · "퇴사")를 넣지 않는다 — 머리글의 상태로 처리가 끝났는지 본다
  const name = `E2E 보유기간 ${tag}-${n}`
  const res = await page.request.post('/api/directory/people', {
    data: { email: `e2e-r79-${tag}-${n}@example.com`, name, orgId: null, jobRoleId: null },
  })
  expect(res.status()).toBe(201)
  return { ...((await res.json()) as { id: string; version: number }), name }
}

async function retainOf(page: Page, id: string): Promise<string | null | undefined> {
  const res = await page.request.get('/api/directory/people?status=LEFT')
  expect(res.status()).toBe(200)
  return ((await res.json()) as { id: string; retainUntil: string | null }[]).find((p) => p.id === id)?.retainUntil
}

test('퇴사 칸 — 파기 예정일이 12개월 뒤로 채워져 열리고, 지난 날 · 오늘은 칸과 api 가 함께 막고, 내일은 받는다 (R-79)', async ({ page }) => {
  const errors = watchErrors(page)
  const tag = String(Date.now()).slice(-7)
  const p = await person(page, tag, 1)

  await page.goto(`/ko/people/${p.id}?do=leave`)
  const h1 = page.getByRole('heading', { level: 1 })
  await expect(h1).toContainText('재직')
  const leave = page.getByRole('region', { name: '퇴사 처리' })

  // ── 맨 위 상자는 로그인 막힘 한 문장 — 회수 조건은 단추 아래 한 곳(정리할 것 없는 사람에게는 없다) ──
  await expect(leave.locator('.person-action__warn')).toHaveText('같은 이메일의 로그인 계정은 막혀 더는 로그인할 수 없습니다.')
  await expect(leave).not.toContainText('회수한 뒤에만')
  await expect(leave).not.toContainText('보유 자산을 모두 회수 접수해야')

  // ── 12개월 뒤로 채워져 열린다 · 자리 글 없음 · 달력은 내일부터 ──
  const field = leave.getByLabel('파기 예정일')
  await expect(field).toHaveValue(shownDay(kstDay({ months: 12 })))
  await expect(field).toHaveAttribute('placeholder', '')
  await expect(leave.locator('input.date-field__native')).toHaveAttribute('min', kstDay({ days: 1 }))
  const confirm = leave.getByRole('button', { name: '퇴사 확정' })
  await expect(confirm).toBeEnabled()

  // ── 어제 · 오늘을 쳐서 누르면 칸의 문장이 단추 위에 나오고, 초점은 칸, 상태는 재직 그대로 ──
  for (const day of [kstDay({ days: -1 }), kstDay()]) {
    await field.fill(shownDay(day))
    await confirm.click()
    await expect(leave.getByRole('alert'), day).toHaveText(TOO_EARLY)
    await expect(field, day).toBeFocused()
    await expect(field, day).toHaveAttribute('aria-invalid', 'true')
    await expect(field, day).toHaveAttribute('aria-describedby', 'person-leave-error')
    await expect(h1, day).toContainText('재직')
  }

  // ── api 도 같은 날을 400 으로 막는다 — 상태 · 판 그대로 ──
  for (const day of ['2020-01-01', kstDay({ days: -1 }), kstDay()]) {
    const res = await page.request.patch(`/api/directory/people/${p.id}`, { data: { version: p.version, status: 'LEFT', retainUntil: day } })
    expect(res.status(), day).toBe(400)
    expect(((await res.json()) as { message: string }).message, day).toBe(TOO_EARLY)
  }
  expect(await retainOf(page, p.id)).toBeUndefined()

  // ── 내일로 고치면 문장이 걷히고, 누르면 퇴사 — 파기 예정일은 내일 ──
  await field.fill(shownDay(kstDay({ days: 1 })))
  await expect(leave.getByRole('alert')).toHaveCount(0)
  await expect(field).not.toHaveAttribute('aria-invalid')
  await confirm.click()
  await expect(h1).toContainText('퇴사')
  await expect.poll(() => retainOf(page, p.id)).toBe(kstDay({ days: 1 }))

  // ── 칸을 비우고 누르면 서버 기본값(오늘 + 12개월) ──
  const q = await person(page, tag, 2)
  await page.goto(`/ko/people/${q.id}?do=leave`)
  const field2 = page.getByRole('region', { name: '퇴사 처리' }).getByLabel('파기 예정일')
  await field2.fill('')
  await page.getByRole('region', { name: '퇴사 처리' }).getByRole('button', { name: '퇴사 확정' }).click()
  await expect(h1).toContainText('퇴사')
  await expect.poll(() => retainOf(page, q.id)).toBe(kstDay({ months: 12 }))

  expect(errors).toEqual([])
})
