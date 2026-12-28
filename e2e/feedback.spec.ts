import { expect, test, type Page } from '@playwright/test'
import { overflowsX, watchErrors } from './helpers'

/**
 * 의견 보내기 · 의견함(03-flows 24, 03-decisions 13-71 · 13-75 · 13-111 ~ 13-115, 리뷰 R-46)을 **화면으로** 본다.
 * 테스트 계정은 최고 관리자라 의견함이 열린다(다른 사람의 404 · 권한은 DB 테스트가 본다). 서버는 `FEEDBACK_REPO` 를 예시 저장소로 띄운다
 * (verify.md "화면 왕복"). GitHub 로 실제로 나가지 않게 github.com 요청은 이 테스트 안에서 가짜로 답한다.
 */

const REPO = process.env.E2E_FEEDBACK_REPO ?? 'example-owner/example-repo'
/** GitHub 로 넘어가기 전 안내 줄(13-146, 리뷰 R-61) — 설정값 저장소 이름이 실린다 */
const GUIDE = new RegExp(`github\\.com 의 K-ITAM 제보 저장소\\(${REPO.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}\\)가 새 창으로 열립니다\\. GitHub 계정으로 로그인해야 등록할 수 있으며, K-ITAM 은 GitHub 계정 정보를 받지 않습니다\\. 제보 저장소에 등록한 의견만 K-ITAM 개발에 반영됩니다\\.`)

async function openDialog(page: Page) {
  await page.getByRole('button', { name: '의견 보내기' }).click()
  const dlg = page.getByRole('dialog', { name: '의견 보내기' })
  await expect(dlg).toBeVisible()
  return dlg
}

async function sendOne(page: Page, input: { kind: string; title: string; happened: string; expected?: string }) {
  const dlg = await openDialog(page)
  await dlg.getByRole('radio', { name: input.kind, exact: true }).check()
  await dlg.getByRole('textbox', { name: '제목' }).fill(input.title)
  await dlg.getByRole('textbox', { name: '현상', exact: true }).fill(input.happened)
  if (input.expected) await dlg.getByRole('textbox', { name: /^기대 결과/ }).fill(input.expected)
  await dlg.getByRole('button', { name: '보내기' }).click()
  const done = dlg.getByRole('status')
  await expect(done).toContainText(/보냈습니다 — 의견 #\d+/)
  const no = Number(/#(\d+)/.exec((await done.textContent()) ?? '')![1])
  await dlg.getByRole('button', { name: '닫기' }).click()
  await expect(dlg).toBeHidden()
  return no
}

test('머리의 의견 보내기 — 보던 화면 위의 창, 화면 경로가 미리 들고, Esc 로 닫아도 적던 글이 남고 초점은 단추로 돌아온다', async ({ page }) => {
  const errors = watchErrors(page)
  await page.goto('/ko/software?view=table&q=x#top')
  // 단추는 프로필 바로 왼쪽(13-71)
  const send = page.getByRole('button', { name: '의견 보내기' })
  const order = await page.locator('.top__tools').evaluate((el) => [...el.querySelectorAll('button')].map((b) => b.textContent?.trim() ?? ''))
  expect(order.indexOf('의견 보내기')).toBeGreaterThan(-1)
  expect(order.indexOf('의견 보내기')).toBe(order.findIndex((t) => t.includes('최고 관리자')) - 1)

  const dlg = await openDialog(page)
  // 칸 이름은 격식 문서체 — 구분 · 제목 · 현상 · 기대 결과 · 발생 화면(13-154, 리뷰 R-64)
  await expect(dlg.getByRole('group', { name: '구분' }).getByRole('radio')).toHaveCount(4)
  await expect(dlg.locator('.fb-field > span, .fb-field > label')).toHaveText(['제목', '현상', /^기대 결과 — 적지 않아도 됨$/, /^발생 화면 미리 채움$/])
  await expect(dlg.getByRole('radio', { name: '버그', exact: true })).toBeChecked()
  await expect(dlg).toContainText('결함 — 기능이나 흐름이 업무에 맞지 않음')
  // 질의 문자열 · # 뒤 · 언어 앞머리는 싣지 않는다
  await expect(dlg.getByRole('textbox', { name: '발생 화면' })).toHaveValue('/software')
  await expect(dlg.getByRole('textbox', { name: '발생 화면' })).toHaveAccessibleDescription(/창을 연 화면 주소가 미리 들어갑니다/)
  await expect(dlg.getByRole('textbox', { name: '제목' })).toBeFocused()
  await dlg.getByRole('textbox', { name: '제목' }).fill('적다 만 글')
  await page.keyboard.press('Escape')
  await expect(dlg).toBeHidden()
  await expect(send).toBeFocused()
  await send.click()
  await expect(dlg.getByRole('textbox', { name: '제목' })).toHaveValue('적다 만 글')
  // × 로 발생 화면을 지운다 — 단추 이름이 칸 이름을 담는다
  await dlg.getByRole('button', { name: '발생 화면 지우기' }).click()
  await expect(dlg.getByRole('textbox', { name: '발생 화면' })).toHaveValue('')
  await dlg.getByRole('button', { name: '취소' }).click()
  await expect(dlg).toBeHidden()
  expect(errors).toEqual([])
})

test('상세 화면에서 연 의견 창 — 화면 경로의 ID 자리는 :id(13-145, 리뷰 R-60)', async ({ page }) => {
  const errors = watchErrors(page)
  const res = await page.request.post('/api/lifecycle/assets', {
    data: { name: `E2E 경로 ${Date.now().toString(36)}`, classId: null, attrs: {}, serial: null, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null },
  })
  expect(res.status()).toBe(201)
  const { id } = (await res.json()) as { id: string }
  await page.goto(`/ko/assets/${id}?tab=history#top`)
  const dlg = await openDialog(page)
  await expect(dlg.getByRole('textbox', { name: '발생 화면' })).toHaveValue('/assets/:id')
  await dlg.getByRole('button', { name: '취소' }).click()
  await page.goto('/ko/assets/new')
  const dlg2 = await openDialog(page)
  await expect(dlg2.getByRole('textbox', { name: '발생 화면' })).toHaveValue('/assets/new')
  await dlg2.getByRole('button', { name: '취소' }).click()
  expect(errors).toEqual([])
})

test('의견함 — 보낸 의견이 접수로 들고, 반려는 사유가 있어야 저장되고, 목록은 직무 · 상세는 이름', async ({ page }) => {
  const errors = watchErrors(page)
  const tag = Date.now().toString(36)
  await page.goto('/ko/assets')
  const no = await sendOne(page, { kind: '결함', title: `E2E 결함 ${tag}`, happened: '흐름이 맞지 않습니다.' })

  // 프로필 메뉴 "의견함"(관리자 설정 옆)
  await page.locator('.top__me').click()
  await page.getByRole('navigation', { name: '내 메뉴' }).getByRole('link', { name: '의견함' }).click()
  await expect(page).toHaveURL(/\/ko\/feedback$/)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('의견함')
  await expect(page.locator('.top__crumb')).toHaveText('의견함')
  const filters = page.getByRole('navigation', { name: '상태 필터' })
  await expect(filters.getByRole('link')).toHaveText([/^전체/, /^접수/, /^검토 중/, /^Git 작업 등록/, /^닫힘/])

  await expect(page.locator('.fb-table thead th').first()).toHaveText('구분')
  const row = page.locator('.fb-table tbody tr').filter({ hasText: `E2E 결함 ${tag}` })
  await expect(row.locator('td').nth(0)).toHaveText('결함')
  // 목록의 적은 사람 칸은 직무만 — 이름(테스트 계정의 이름 admin)은 상세에만(13-114)
  await expect(row.locator('td').nth(2)).not.toContainText('admin')
  await expect(row.locator('.tag')).toHaveText('접수')
  await row.getByRole('link', { name: `E2E 결함 ${tag}` }).click()
  await expect(page).toHaveURL(/\/ko\/feedback\?id=[0-9a-f-]{36}$/)
  const detail = page.locator('.fb-detail')
  await expect(detail).toContainText(`의견 #${no}`)
  await expect(detail).toContainText('/assets')
  await expect(detail.locator('.fb-detail__meta')).toContainText(/적은 사람 admin\(/)
  // 상세의 칸 이름도 창과 같다(13-154)
  await expect(detail.locator('.fb-detail__body dt')).toHaveText(['발생 화면', '현상', '기대 결과'])

  // 단계 줄(13-374 ④ · 리뷰 R-306) — 네 단계, 지금 단계는 접수. 색 설명 문단은 없고 알림은 버튼 옆 한 줄 + title
  const steps = detail.getByRole('list', { name: '상태' })
  await expect(steps.getByRole('listitem')).toHaveText(['접수', '검토 중', 'Git 작업 등록', '완료'])
  await expect(steps.locator('[aria-current="step"]')).toHaveText('접수')
  await expect(detail).not.toContainText('노랑 · 할 일')
  await expect(detail.locator('.fb-detail__notify')).toHaveText('적은 사람에게 알림 감')
  await expect(detail.locator('.fb-detail__notify')).toHaveAttribute('title', '상태를 변경하면 적은 사람의 알림함에 갑니다.')

  // [다음 단계로] — 한 단계씩 저장된다
  await detail.getByRole('button', { name: '다음 단계로' }).click()
  await expect(row.locator('.tag')).toHaveText('검토 중')
  await expect(steps.locator('[aria-current="step"]')).toHaveText('검토 중')
  await expect(steps.locator('li.is-done')).toHaveText(['접수'])

  // 상태 직접 지정(⋯) — 건너뛰기 · 앞 단계로 바로잡기. 기존 선택 칸 + 저장
  await detail.getByRole('button', { name: '상태 메뉴' }).click()
  await detail.getByRole('button', { name: '상태 직접 지정' }).click()
  await detail.getByRole('combobox', { name: '상태 직접 지정' }).selectOption({ label: '접수' })
  await detail.getByRole('button', { name: '저장', exact: true }).click()
  await expect(row.locator('.tag')).toHaveText('접수')
  await expect(steps.locator('[aria-current="step"]')).toHaveText('접수')

  // [반려] — 사유가 비면 브라우저가 막고(오류 한 줄), 적으면 저장된다
  await detail.getByRole('button', { name: '반려', exact: true }).click()
  const reason = detail.getByRole('textbox', { name: '반려 사유' })
  await expect(reason).toBeVisible()
  await detail.getByRole('button', { name: '반려 저장' }).click()
  await expect(reason).toHaveJSProperty('validity.valueMissing', true)
  await reason.fill('이번 범위가 아닙니다')
  await detail.getByRole('button', { name: '반려 저장' }).click()
  await expect(row.locator('.tag')).toHaveText('반려')
  // 반려 뒤 — 어느 단계도 지금이 아니고 [다음 단계로] · [반려] 는 흐림(다른 상태는 ⋯ 상태 직접 지정)
  await expect(steps.locator('[aria-current="step"]')).toHaveCount(0)
  await expect(detail.getByRole('button', { name: '다음 단계로' })).toBeDisabled()
  await expect(detail.getByRole('button', { name: '반려', exact: true })).toBeDisabled()
  await filters.getByRole('link', { name: /^닫힘/ }).click()
  await expect(page.locator('.fb-table tbody tr').filter({ hasText: `E2E 결함 ${tag}` })).toHaveCount(1)
  expect(errors).toEqual([])
})

test('Git 작업 — 서버가 거른 미리보기("n곳을 가렸습니다"), 확인하면 새 창 주소에도 이름 · 이메일이 없고, 상태와 이슈 주소가 붙는다', async ({ page, context }) => {
  // github.com 으로 나가지 않는다 — 새 창이 받는 주소만 본다
  await context.route('https://github.com/**', (r) => r.fulfill({ status: 200, contentType: 'text/plain', body: 'stub' }))
  const tag = Date.now().toString(36)
  await page.goto('/ko/costs')
  await sendOne(page, {
    kind: '버그', title: `E2E 버그 ${tag} — admin 계정`,
    happened: '연락은 admin@asset-ledger.local 로 주십시오.', expected: '월 환산이 나와야 합니다.',
  })
  await page.goto('/ko/feedback')
  await page.locator('.fb-table tbody tr').filter({ hasText: `E2E 버그 ${tag}` }).getByRole('link').click()
  const detail = page.locator('.fb-detail')
  // 공개 등록 경고 — 주황 태그 + 넣지 않는 네 가지 취소선 칩(13-374 ④), 긴 설명은 title
  const warn = detail.locator('.fb-warn')
  await expect(warn.locator('.tag--caution')).toHaveText('등록하면 누구나 봄 · GitHub 에서만 수정')
  await expect(warn.locator('.tag--caution')).toHaveAttribute('title', /GitHub 수정 기록에 누구나 볼 수 있게 남습니다/)
  await expect(warn.getByRole('list', { name: '넣지 않는 정보' }).locator('s')).toHaveText(['이름', '이메일', '자산번호', '시리얼'])
  await expect(detail.getByRole('button', { name: 'Git 작업으로 등록' })).toHaveAttribute('title', /올라갈 내용을 먼저 보여 줍니다/)
  await expect(detail).not.toContainText('누르면 아래에 올라갈 내용을 먼저 보여 줍니다')
  await detail.getByRole('button', { name: 'Git 작업으로 등록' }).click()

  const preview = page.locator('.fb-preview')
  await expect(preview.getByRole('heading')).toHaveText('공개 저장소에 그대로 등록됩니다 — 등록 전에 여기서 수정하십시오')
  // 갈 곳 · 로그인 안내 한 줄 — 노란 상자 머리 바로 아래, 확인 단추가 그 줄을 설명으로 가리킨다(13-146, 리뷰 R-61)
  const guide = preview.locator('.fb-preview__guide')
  await expect(guide).toHaveText(GUIDE)
  // 마지막 문장 — 올린 의견만 개발에 반영된다(13-154, 리뷰 R-64). 올리지 않아도 된다는 말은 없다
  await expect(guide).toContainText('제보 저장소에 등록한 의견만 K-ITAM 개발에 반영됩니다.')
  await expect(guide).not.toContainText('등록하지 않아도')
  expect(await preview.locator('h3 + p').getAttribute('class')).toContain('fb-preview__guide')
  await expect(preview.getByRole('button', { name: /확인하고 GitHub 열기/ })).toHaveAccessibleDescription(GUIDE)
  const title = preview.getByRole('textbox', { name: '이슈 제목' })
  // 공개 제보 이슈의 표지(13-138) — [의견] · 구분 줄 · 칸 순서(13-154) · 끝 줄 K-ITAM 판, 의견 번호 · 직무 없음
  await expect(title).toHaveValue(/^\[의견\] E2E 버그 .+ — \[이름\] 계정$/)
  const body = preview.getByRole('textbox', { name: '이슈 본문' })
  await expect(body).toHaveValue(/^## 구분\n버그\n\n## 발생 화면\n\/costs\n\n## 현상\n연락은 \[이메일\] 로 주십시오\.\n\n## 기대 결과\n월 환산이 나와야 합니다\.\n\n— K-ITAM 버전 /)
  await expect(body).toHaveValue(/\n\n— K-ITAM 버전 v\d+\.\d+\.\d+$/)
  await expect(body).not.toHaveValue(/직무|의견 #/)
  await expect(preview).toContainText('2곳을 마스킹했습니다.')
  await expect(preview.locator('.tag')).toHaveText(['의견함', 'bug'])

  // 미리보기에서 이메일을 되살려도 확인 때 서버가 다시 가린다
  await body.fill(`${await body.inputValue()}\n추가: admin@asset-ledger.local`)
  const [popup] = await Promise.all([page.waitForEvent('popup'), preview.getByRole('button', { name: /확인하고 GitHub 열기/ }).click()])
  const u = new URL(popup.url())
  expect(`${u.origin}${u.pathname}`).toBe(`https://github.com/${REPO}/issues/new`)
  expect(u.searchParams.get('title')).toMatch(/^\[의견\] E2E 버그/)
  expect(u.searchParams.get('body')).not.toContain('admin@asset-ledger.local')
  // 라벨 권한 없는 사람이 열면 GitHub 가 404 를 낸다 — 라벨은 제보 저장소의 작업이 붙인다(13-140)
  expect(u.searchParams.has('labels')).toBe(false)
  await popup.close()

  const row = page.locator('.fb-table tbody tr').filter({ hasText: `E2E 버그 ${tag}` })
  await expect(row.locator('.tag').first()).toHaveText('Git 작업 등록')
  await expect(row).toContainText('이슈 주소 없음')
  await expect(detail.getByRole('link', { name: /GitHub 새 이슈 화면 열기/ })).toHaveAttribute('rel', 'noopener noreferrer')

  // 이슈 주소 — 다른 저장소는 막고, 그 저장소의 번호는 #번호 링크로
  const issue = detail.getByRole('textbox', { name: '이슈 주소' })
  await issue.fill('https://github.com/other/repo/issues/9')
  await detail.getByRole('button', { name: '이슈 주소 저장' }).click()
  await expect(detail.getByRole('alert')).toContainText(`https://github.com/${REPO}/issues/<번호>`)
  await issue.fill(`https://github.com/${REPO}/issues/12`)
  await detail.getByRole('button', { name: '이슈 주소 저장' }).click()
  await expect(row.getByRole('link', { name: '#12' })).toHaveAttribute('href', `https://github.com/${REPO}/issues/12`)
  await expect(row).not.toContainText('이슈 주소 없음')
})

test('보안 의견 — 공개 이슈 단추가 없고 GitHub 칸은 "비공개", 비공개 취약점 신고 단추는 글을 싣지 않은 새 창(13-75 · 13-129 · 리뷰 R-55)', async ({ page }) => {
  const tag = Date.now().toString(36)
  await page.goto('/ko')
  await sendOne(page, { kind: '보안', title: `E2E 보안 ${tag}`, happened: '다른 조직 사람의 이메일이 보입니다.' })
  await page.goto('/ko/feedback')
  const row = page.locator('.fb-table tbody tr').filter({ hasText: `E2E 보안 ${tag}` })
  await expect(row.locator('td').nth(0)).toHaveText('보안')
  await expect(row).toContainText('비공개')
  await row.getByRole('link').click()
  const detail = page.locator('.fb-detail')
  // R-46b 의 "저장소가 공개되면 …" 안내 자리에 비공개 취약점 신고 단추(R-55 로 옮김) — 제목 · 본문을 주소에 싣지 않는다
  const report = detail.getByRole('link', { name: /비공개 취약점 신고로 등록/ })
  await expect(report).toHaveAttribute('href', `https://github.com/${REPO}/security/advisories/new`)
  await expect(report).toHaveAttribute('target', '_blank')
  await expect(report).toHaveAttribute('rel', 'noopener noreferrer')
  await expect(report).toHaveAccessibleDescription(/제목 · 본문은 미리 채우지 않습니다/)
  // 갈 곳 · 로그인 안내 줄도 단추 아래 · 단추의 설명에(13-146, 리뷰 R-61)
  await expect(report).toHaveAccessibleDescription(GUIDE)
  await expect(detail.locator('.fb-detail__git')).toContainText('제보 저장소에 등록한 의견만 K-ITAM 개발에 반영됩니다.')
  await expect(detail.locator('.fb-detail__git')).not.toContainText('등록하지 않아도')
  await expect(detail.getByRole('button', { name: 'Git 작업으로 등록' })).toHaveCount(0)
  await expect(detail.getByRole('textbox', { name: '이슈 주소' })).toHaveCount(0)
  // 비공개 신고 안내는 버튼 title + 칩 줄 — 화면에 문단이 없다(13-374 ④)
  await expect(report).toHaveAttribute('title', /제목 · 본문은 미리 채우지 않습니다/)
  await expect(detail.locator('.fb-detail__git p.sr-only')).toHaveText(/제목 · 본문은 미리 채우지 않습니다/)
  await expect(detail.locator('.fb-detail__git').getByRole('list', { name: '넣지 않는 정보' }).getByRole('listitem')).toHaveText(['이름', '이메일', '자산번호', '시리얼', '넣지 않음'])
  // 보안은 Git 작업 등록 단계가 없다 — 단계 줄 셋, 상태 직접 지정의 선택 칸도 넷
  await expect(detail.getByRole('list', { name: '상태' }).getByRole('listitem')).toHaveText(['접수', '검토 중', '완료'])
  await detail.getByRole('button', { name: '상태 메뉴' }).click()
  await detail.getByRole('button', { name: '상태 직접 지정' }).click()
  await expect(detail.getByRole('combobox', { name: '상태 직접 지정' }).locator('option')).toHaveText(['접수', '검토 중', '완료', '반려'])
})

test('미리보기 격리 안내 — 명령 · SQL · 코드처럼 보이면 한 줄(막지 않음), 고치면 사라지고 다시 걸리면 다시 보인다(13-130 ① · 리뷰 R-55)', async ({ page, context }) => {
  await context.route('https://github.com/**', (r) => r.fulfill({ status: 200, contentType: 'text/plain', body: 'stub' }))
  const errors = watchErrors(page)
  const tag = Date.now().toString(36)
  await page.goto('/ko')
  await sendOne(page, { kind: '버그', title: `E2E 격리 ${tag}`, happened: "아이디 칸에 ' OR 1=1 -- 를 넣으면 SELECT * FROM person 오류가 납니다" })
  await page.goto('/ko/feedback')
  await page.locator('.fb-table tbody tr').filter({ hasText: `E2E 격리 ${tag}` }).getByRole('link').click()
  await page.locator('.fb-detail').getByRole('button', { name: 'Git 작업으로 등록' }).click()

  const preview = page.locator('.fb-preview')
  const note = preview.getByRole('note')
  await expect(note).toHaveText('명령 · SQL · 코드처럼 보이는 글은 격리됩니다 — 증상을 말로 적어 주십시오')
  const body = preview.getByRole('textbox', { name: '이슈 본문' })
  await expect(body).toHaveAccessibleDescription(/격리됩니다/)

  // 증상을 말로 고치면 사라진다 — 같은 검사 함수가 고칠 때마다 다시 본다
  await body.fill('## 현상\n아이디 칸에 따옴표를 넣으면 오류 화면이 나옵니다')
  await expect(note).toHaveCount(0)
  await expect(body).not.toHaveAccessibleDescription(/격리됩니다/)
  // 제목에 걸리는 글을 넣으면 다시 보인다 — 막지는 않는다(확인 단추는 그대로)
  await preview.getByRole('textbox', { name: '이슈 제목' }).fill(`E2E 격리 ${tag} — rm -rf / 로 지워 주세요`)
  await expect(note).toBeVisible()
  await expect(preview.getByRole('button', { name: /확인하고 GitHub 열기/ })).toBeEnabled()
  expect(errors).toEqual([])
})

test('390px — 창과 의견함이 옆으로 밀리지 않는다', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/ko/feedback')
  expect(await overflowsX(page), '의견함').toBe(false)
  const dlg = await openDialog(page)
  const fits = await dlg.evaluate((el) => el.getBoundingClientRect().right <= window.innerWidth && el.scrollWidth <= el.clientWidth)
  expect(fits, '창이 화면 밖으로 나간다').toBe(true)
})
