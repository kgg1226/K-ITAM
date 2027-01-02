import { expect, test, type Page } from '@playwright/test'
import { overflowsX, uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-323 — 가져오기 안내 문장을 형식 태그 줄과 대조 칸으로 교체(screens/integrity "대조 칸과 형식 태그", 03-decisions 13-387 ②).
 * - 다섯 종류 모두 같은 조각(core/ui/import-guide) — 태그 줄은 파일 칸 안, 대조 칸은 파일 칸 아래. 안내 문장(목록 · 문단)은 남지 않는다.
 * - 숫자 태그는 title 이 아니라 details 라 키보드로 펼쳐 목록을 읽는다.
 * - 삭제한 안내의 규칙(미등록 조직 · 직무, 같은 이름의 조직, 퇴사한 임직원)은 미리보기 오류 행의 사유로 보인다.
 * 원격 접속 기록은 접속 위치 기록이 켜진 서버에서만 본다(꺼져 있으면 그 종류가 없다). 이름은 지어낸 값, 메일은 example.com.
 * 캡처는 `SHOT_DIR` 이 있을 때만.
 */

const shot = async (page: Page, name: string) => {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true })
}

async function post<T = { id: string; version: number }>(page: Page, url: string, data: unknown): Promise<T> {
  const res = await page.request.post(url, { data })
  expect([200, 201, 204], `${url} ${res.status()}`).toContain(res.status())
  const text = await res.text()
  return (text ? JSON.parse(text) : null) as T
}

/** 종류마다 화면이 보여야 할 태그 · 숫자 태그 · 대조 칸 결과(screens/integrity 표 그대로) */
const KINDS = [
  { kind: 'asset', tags: ['1MB · 2,000행', '빈 칸 = 그대로'], more: ['변경하지 않는 필드', 13, '관리 책임자', 7], results: ['변경 · 변경된 칸만', '신규', '충돌 · 제외'], tone: 'is-warn' },
  { kind: 'people', tags: ['1MB · 2,000행', '직책 빈 칸 = 그대로'], more: ['먼저 등록할 것', 2, '직무', 2], results: ['변경 · 변경된 칸만', '신규', '오류 · 제외'], tone: 'is-error' },
  { kind: 'training', tags: ['1MB · 2,000행'], more: ['날짜 형식', 2, 'YYYY/MM/DD', 2], results: ['이수', '미등록 · 제외'], tone: 'is-muted' },
  { kind: 'purchase', tags: ['1MB · 2,000행', '빈 칸 = 그대로'], more: null, results: ['변경 · 변경된 칸만', '계약 연결 · 제외', '오류 · 제외'], tone: 'is-error' },
  { kind: 'access', tags: ['5MB · 20,000행'], more: null, results: ['국내 · 해외', '미등록 · 제외', '오류 · 제외'], tone: 'is-error' },
] as const

test('다섯 종류 — 형식 태그 줄 · 대조 칸이 같은 자리에 보이고 안내 문장은 없다 (R-323)', async ({ page }) => {
  test.setTimeout(120_000)
  const errors = watchErrors(page)
  await page.setViewportSize({ width: 1280, height: 1000 })
  await page.goto('/ko/import')
  const accessOn = (await page.getByRole('navigation', { name: '가져올 종류' }).getByRole('link', { name: '원격 접속 기록' }).count()) > 0

  for (const k of KINDS) {
    if (k.kind === 'access' && !accessOn) continue
    await page.goto(`/ko/import?kind=${k.kind}`)
    const tags = page.locator('.import-guide__tags')
    await expect(tags).toHaveCount(1)
    // 파일 칸 안 — 파일 입력이 이 줄을 설명으로 읽는다
    await expect(page.locator('.import__drop .import-guide__tags')).toHaveCount(1)
    const id = await tags.getAttribute('id')
    await expect(page.locator(`input[type="file"][aria-describedby="${id}"]`)).toHaveCount(1)
    for (const t of k.tags) await expect(tags.locator(':scope > li', { hasText: t }).first()).toBeVisible()

    if (k.more) {
      // 줄 수 — 자산은 변경할 수 있는 위치별 묶음 7줄에 이름 13개(리뷰 R-415)
      const [label, n, item, lines] = k.more
      const summary = tags.locator('summary', { hasText: label })
      await expect(summary).toHaveText(`${label} ${n}`)
      const list = tags.locator('details').filter({ has: page.locator('summary', { hasText: label }) }).locator(':scope > ul')
      await expect(list).toBeHidden()
      // 키보드로 펼친다 — title 로만 두지 않는다(04-ui 접근성)
      await summary.focus()
      await page.keyboard.press('Enter')
      await expect(list).toBeVisible()
      await expect(list).toContainText(item)
      await expect(list.locator('li:not(.import-guide__note)')).toHaveCount(lines)
      await page.keyboard.press('Enter')
      await expect(list).toBeHidden()
      await summary.blur()
    } else {
      await expect(tags.locator('summary')).toHaveCount(0)
    }

    const rules = page.locator('.import-guide__rules > li')
    await expect(rules).toHaveCount(k.results.length)
    for (const [i, r] of k.results.entries()) await expect(rules.nth(i).locator('.import-guide__then')).toHaveText(`→ ${r}`)
    await expect(rules.last()).toHaveClass(new RegExp(k.tone))
    // 안내 문장 목록 · 문단은 남지 않는다
    await expect(page.locator('.import__notes')).toHaveCount(0)
    await expect(page.locator('.import__upload > p.form-help, .import-flow__card > p.form-help + ul')).toHaveCount(0)
    expect(await overflowsX(page), `${k.kind} 1280px 가로 넘침`).toBe(false)
    await shot(page, `r323-${k.kind}-start-1280`)
  }

  // 390px — 대조 칸이 한 열로 내려가고 넘치지 않는다
  await page.setViewportSize({ width: 390, height: 900 })
  await page.goto('/ko/import?kind=people')
  expect(await overflowsX(page), '390px 가로 넘침').toBe(false)
  await shot(page, 'r323-people-start-390')
  expect(errors).toEqual([])
})

test('삭제한 안내의 규칙 — 미등록 조직 · 직무, 같은 이름의 조직, 퇴사한 임직원은 미리보기 오류 행에 사유가 보인다 (R-323)', async ({ page }) => {
  test.setTimeout(120_000)
  const errors = watchErrors(page)
  const tag = uniqueTag(5)
  const roleName = `가이드 직무 ${tag}`
  const top = await post(page, '/api/directory/orgs', { parentId: null, name: `가이드 ${tag}` })
  const a = await post(page, '/api/directory/orgs', { parentId: top.id, name: `가이드 본부A ${tag}` })
  const b = await post(page, '/api/directory/orgs', { parentId: top.id, name: `가이드 본부B ${tag}` })
  const same = `가이드 동명팀 ${tag}`
  await post(page, '/api/directory/orgs', { parentId: a.id, name: same })
  await post(page, '/api/directory/orgs', { parentId: b.id, name: same })
  await post(page, '/api/directory/job-roles', { name: roleName, cia: { c: 1, i: 1, a: 1 } })
  const left = await post(page, '/api/directory/people', { email: `e2e-r323-${tag}-left@example.com`, name: `예시 퇴사 ${tag}`, orgId: top.id, jobRoleId: null })
  const res = await page.request.patch(`/api/directory/people/${left.id}`, { data: { version: left.version, status: 'LEFT', retainUntil: '2999-01-01' } })
  expect([200, 204]).toContain(res.status())

  const head = ['이름', '이메일', '조직', '직책', '직무']
  const rows = [
    ['예시 하나', `e2e-r323-${tag}-1@example.com`, `가이드 없는팀 ${tag}`, '', roleName], // 2행 — 미등록 조직
    ['예시 두리', `e2e-r323-${tag}-2@example.com`, `가이드 ${tag}`, '', `없는 직무 ${tag}`], // 3행 — 미등록 직무
    ['예시 세나', `e2e-r323-${tag}-3@example.com`, same, '', roleName], // 4행 — 같은 이름의 조직
    ['예시 퇴사', `e2e-r323-${tag}-left@example.com`, `가이드 ${tag}`, '', roleName], // 5행 — 퇴사한 임직원
    ['예시 네온', `e2e-r323-${tag}-4@example.com`, `가이드 ${tag} › 가이드 본부A ${tag} › ${same}`, '', roleName], // 6행 — 경로로 적으면 신규
  ]
  const body = '\uFEFF' + [head, ...rows].map((r) => r.map((c) => `"${c}"`).join(',')).join('\r\n') + '\r\n'

  await page.setViewportSize({ width: 1280, height: 1000 })
  await page.goto('/ko/import?kind=people')
  await page.setInputFiles('#people-import-file', { name: `r323-${tag}.csv`, mimeType: 'text/csv', buffer: Buffer.from(body) })
  await page.getByRole('button', { name: '미리보기', exact: true }).click()
  const preview = page.getByRole('region', { name: '미리보기' })
  await expect(preview.locator('.people-import__counts')).toHaveText(/신규\s*1\s*변경\s*0\s*그대로\s*0\s*오류\s*4/)
  const errs = preview.locator('.people-import__errors li')
  await expect(errs).toHaveCount(4)
  await expect(errs.nth(0)).toContainText('2행')
  await expect(errs.nth(0)).toContainText(`조직을 찾을 수 없습니다: "가이드 없는팀 ${tag}"`)
  await expect(errs.nth(1)).toContainText('3행')
  await expect(errs.nth(1)).toContainText(`직무를 찾을 수 없습니다: "없는 직무 ${tag}"`)
  await expect(errs.nth(2)).toContainText('4행')
  await expect(errs.nth(2)).toContainText(`같은 이름의 조직이 여럿입니다. "상위 › 하위" 로 입력하십시오: "${same}"`)
  await expect(errs.nth(3)).toContainText('5행')
  await expect(errs.nth(3)).toContainText('퇴사한 임직원입니다.')
  await preview.getByRole('button', { name: '취소' }).click()
  expect(errors).toEqual([])
})
