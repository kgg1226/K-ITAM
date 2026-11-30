import { expect, test, type Page } from '@playwright/test'
import { ADMIN } from './helpers'

/**
 * 설정 재편과 설정 검색(단계 U-6, screens.md "설정"). 시험 계정은 최고 관리자라 세 탭이 모두 보인다 — 탭 · 검색이 권한으로
 * 걸러지는 것은 단위 시험(core/app/settings/admin-tabs.test.ts)이 실제 모듈 등록으로 본다. 빈 DB 를 전제하지 않고, 바꾼 것은
 * 끝에서 되돌린다.
 */

test('설정 검색 — "슬랙" 과 "Slack" 이 같은 결과를 내고, 누르면 그 자리로 간다', async ({ page }) => {
  await page.goto('/ko/settings')
  await expect(page.locator('h1')).toHaveText('일반 설정')
  const box = page.getByRole('combobox', { name: '설정 검색' })
  await box.fill('슬랙')
  const res = page.locator('.sset__res a')
  await expect(res.first()).toBeVisible()
  const ko = await res.allTextContents()
  await box.fill('Slack')
  await expect(res).toHaveCount(ko.length)
  expect(await res.allTextContents()).toEqual(ko)
  // 결과는 "탭 › 항목" 과 "설정 이름 · 설명"
  const conn = res.filter({ hasText: 'Slack 연결' })
  await expect(conn.locator('b')).toHaveText('알림 · Slack › Slack 연결')
  await expect(conn.locator('span')).toHaveText('관리자 설정 · 연결 상태와 시험 발송')
  await conn.click()
  await page.waitForURL(/\/ko\/settings\/admin\/notify#slack$/)
  await expect(page.locator('#slack')).toBeVisible()
  // 없는 말은 안내를 보인다
  await page.getByRole('combobox', { name: '설정 검색' }).fill('없는설정말')
  await expect(page.locator('.sset__none')).toHaveText('찾는 설정이 없습니다. 다른 말로 찾아 보십시오.')
})

test('관리자 설정 — 첫 탭으로 보내고, 권한 그룹 줄 · 탭 셋이 보이며, 알림함에서 받는 계정 정하기가 옮겨 왔다', async ({ page }) => {
  await page.goto('/ko/settings/admin')
  await page.waitForURL(/\/ko\/settings\/admin\/company$/)
  await expect(page.locator('h1')).toHaveText('관리자 설정')
  await expect(page.locator('.settings__strip')).toContainText('최고 관리자')
  // 라이선스 탭(직무 기본 라이선스 자동 요청, 단계 U-8 · R-27)은 시안에 없어 맨 뒤다
  await expect(page.locator('.tabs a')).toHaveText(['회사 정보', '알림 · Slack', '접속 보안', '라이선스'])
  // 상단 경로는 설정 이름 › 탭
  await expect(page.locator('.top__crumb')).toHaveText(/관리자 설정\s*›\s*회사 정보/)

  await page.locator('.tabs a', { hasText: '접속 보안' }).click()
  await page.waitForURL(/\/ko\/settings\/ip$/)
  // 자동 차단 목록과 세션 정책 줄이 이 탭에 있다(X-8 (ㄱ), 단계 U-6a — 값은 코드의 설정에서 만든다)
  await expect(page.locator('#blocks')).toBeVisible()
  await expect(page.locator('#session')).toContainText('세션 만료 8시간 · 유휴 30분 (고정)')
  // 설정 검색의 "세션" 이 그 줄로 간다
  await page.getByRole('combobox', { name: '설정 검색' }).fill('세션')
  await page.locator('.sset__res a', { hasText: '세션 정책' }).click()
  await page.waitForURL(/\/ko\/settings\/ip#session$/)

  // 로그인 이력에는 접속 보안 탭도 차단 목록도 없다. 2026-12-01 리뷰 R-50 으로 탭 줄은 묶음 메뉴 "기록" 의 것 하나다
  await page.goto('/ko/settings/login-log')
  await expect(page.locator('.tabs a')).toHaveText(['변경 이력', '로그인 이력', '내보내기'])
  await expect(page.locator('.login-log__blocks')).toHaveCount(0)
})

test('회사 정보 — {seq:N} 이 없으면 저장이 막히고, 회사명은 로그인 화면 제목 아래에 보인다', async ({ page, browser }) => {
  await page.goto('/ko/settings/admin/company')
  const name = page.locator('#company-name')
  const format = page.locator('#asset-no')
  const before = { name: await name.inputValue(), format: await format.inputValue() }
  const save = page.getByRole('button', { name: '저장' })

  // 미리보기 — 서버와 같은 함수로 다음 번호를 보인다
  await expect(page.locator('.settings__preview')).toContainText('다음 번호 예시(분류 코드 NB)')
  // 일련번호 자리가 없으면 고칠 방법을 적고 저장 단추를 막는다
  await format.fill('{분류}-{YYYY}')
  await expect(page.locator('.settings__card .field-error')).toContainText('일련번호 자리')
  await expect(save).toBeDisabled()
  await format.fill(before.format)
  await expect(save).toBeEnabled()

  // 회사명만 바꾼다 — 자산번호 양식은 다른 시험이 쓰므로 그대로 둔다
  const tag = `E2E 회사 ${String(Date.now()).slice(-6)}`
  await name.fill(tag)
  await save.click()
  await expect(page.locator('.field-done')).toHaveText('저장했습니다.')

  // 로그인 화면(로그인 전) 제목 아래
  const anon = await browser.newContext({ storageState: { cookies: [], origins: [] } })
  const login = await anon.newPage()
  await login.goto('/ko/login')
  await expect(login.locator('.login__company')).toHaveText(tag)
  await anon.close()

  // 바꾼 것은 변경 이력에 남는다
  await page.goto('/ko/settings/changes?entity=app_setting')
  // 영문 이벤트 코드는 화면에 보이지 않는다 — 작업명 "수정"(13-70) · 대상 종류 "설정"(06-glossary "변경 이력의 작업명", step-U U-12g)
  await expect(page.locator('.changes__table tbody tr').filter({ hasText: '수정' }).filter({ hasText: '설정 · ' }).filter({ hasText: '회사명' }).first()).toBeVisible()
  await expect(page.locator('.changes__table')).not.toContainText('SETTING_UPDATE')

  // 되돌린다
  await page.goto('/ko/settings/admin/company')
  await page.locator('#company-name').fill(before.name || '회사명')
  await page.getByRole('button', { name: '저장' }).click()
  await expect(page.locator('.field-done')).toBeVisible()
})

/** 관리자 설정 › 알림 · Slack 의 "저장" 한 번(S-13) — 저장 결과 글이 막대에 나올 때까지 기다린다 */
async function saveNotify(page: Page) {
  await page.getByRole('button', { name: '저장', exact: true }).click()
  await expect(page.locator('.receivers__dirty')).toHaveText('저장했습니다. 다음 알림부터 적용됩니다.')
}

test('알림 · Slack — 종류마다 Slack 발송을 켜고 끄며(아래 저장 한 번), 연결 상태가 보인다', async ({ page }) => {
  await page.goto('/ko/settings/admin/notify')
  await expect(page.locator('#slack')).toContainText('Slack 연결')
  await expect(page.locator('#slack .tag').first()).toHaveText(/연결 안 됨|발송 기록 없음|연결됨|발송 실패/)

  const sw = page.locator('.receivers__table tbody tr').filter({ hasText: '만료 알림' }).getByRole('switch', { name: '만료 알림 Slack 발송' })
  const was = (await sw.getAttribute('aria-checked')) === 'true'
  await sw.click()
  await expect(page.locator('.receivers__dirty')).toHaveText('저장하지 않은 변경 1건')
  await saveNotify(page)
  await page.reload()
  await expect(sw).toHaveAttribute('aria-checked', String(!was))
  // 되돌린다
  await sw.click()
  await saveNotify(page)
  await expect(sw).toHaveAttribute('aria-checked', String(was))
})

test('받을 알림 — 수신 계정으로 지정된 종류는 끌 수 있고, 최고 관리자로 받는 종류는 끌 수 없다', async ({ page }) => {
  const meName = new RegExp(ADMIN.email.replace(/[.]/g, '\\.'))
  // 분실 신고의 받는 계정에 시험 계정을 넣는다
  await page.goto('/ko/settings/admin/notify')
  const lostRow = page.locator('.receivers__table tbody tr').filter({ hasText: '분실 신고' })
  await lostRow.getByRole('button', { name: '분실 신고 받는 계정 변경' }).click()
  const me = lostRow.getByRole('checkbox', { name: meName })
  // 앞선 실행이 남긴 상태를 견딘다 — 이미 받는 계정이면 저장할 것이 없다
  if (!(await me.isChecked())) {
    await me.check()
    await saveNotify(page)
  }

  await page.goto('/ko/settings')
  const lostBox = () => page.locator('.mute-list__row').filter({ hasText: '분실 신고' }).getByRole('checkbox', { name: '분실 신고' })
  const flip = async (on: boolean) => {
    const done = page.waitForResponse((r) => r.url().endsWith('/api/settings/mutes') && r.request().method() === 'PUT')
    await lostBox().setChecked(on)
    expect((await done).status()).toBe(204)
    await page.reload()
  }
  await expect(page.locator('.mute-list__row').filter({ hasText: '분실 신고' })).toContainText('수신 계정 지정')
  await expect(lostBox()).toBeEnabled()
  if (!(await lostBox().isChecked())) await flip(true)
  // 끄면 새로 불러와도 꺼져 있고, 켜면 다시 받는다
  await flip(false)
  await expect(lostBox()).not.toBeChecked()
  await flip(true)
  await expect(lostBox()).toBeChecked()

  // 최고 관리자 전원에게 가는 종류는 잠겨 있다
  const action = page.locator('.mute-list__row').filter({ hasText: '관리 책임자 처리 내역' })
  await expect(action).toContainText('끌 수 없음')
  await expect(action.getByRole('checkbox')).toBeDisabled()

  // ── 최고 관리자에게는 줄마다 "Slack 발송" 스위치(S-12) — 관리자 설정 › 알림 · Slack 과 같은 값이고 누르면 곧바로 저장된다 ──
  const lostSlack = page.locator('.mute-list__row').filter({ hasText: '분실 신고' }).getByRole('switch', { name: '분실 신고 Slack 발송' })
  await expect(action.getByRole('switch', { name: '관리 책임자 처리 내역 Slack 발송' })).toBeVisible()
  const slackWas = (await lostSlack.getAttribute('aria-checked')) === 'true'
  const put = page.waitForResponse((r) => r.url().endsWith('/api/notifications/slack') && r.request().method() === 'PUT')
  await lostSlack.click()
  expect((await put).status()).toBe(204)
  await page.goto('/ko/settings/admin/notify')
  await expect(lostRow.getByRole('switch', { name: '분실 신고 Slack 발송' })).toHaveAttribute('aria-checked', String(!slackWas))
  await page.goto('/ko/settings')
  const back1 = page.waitForResponse((r) => r.url().endsWith('/api/notifications/slack') && r.request().method() === 'PUT')
  await lostSlack.click()
  expect((await back1).status()).toBe(204)
  await page.reload()
  await expect(lostSlack).toHaveAttribute('aria-checked', String(slackWas))

  // 되돌린다
  await page.goto('/ko/settings/admin/notify')
  await lostRow.getByRole('button', { name: '분실 신고 받는 계정 변경' }).click()
  await lostRow.getByRole('checkbox', { name: meName }).uncheck()
  await saveNotify(page)
})

test('화면 안내 — "다시 보지 않기" 로 닫고, 일반 설정의 "모두 다시 보기" 가 되살린다', async ({ page }) => {
  await page.goto('/ko/settings')
  // 앞선 실행이 남긴 것을 비우고 시작한다
  const reset = page.getByRole('button', { name: '모두 다시 보기' })
  if (await reset.isEnabled()) {
    await reset.click()
    await expect(page.locator('#guides')).toContainText('닫아 둔 안내 0개')
  }

  await page.goto('/ko/settings/attributes')
  const panel = page.getByRole('region', { name: '속성 정의 사용 안내' })
  await expect(panel).toBeVisible()
  await panel.getByRole('button', { name: '다시 보지 않기' }).click()
  await expect(panel).toBeHidden()
  await page.reload()
  await expect(page.getByRole('region', { name: '속성 정의 사용 안내' })).toBeHidden()
  // 닫아 둔 안내도 머리의 "사용 안내" 단추로 다시 연다
  await page.getByRole('button', { name: '사용 안내' }).click()
  await expect(page.getByRole('region', { name: '속성 정의 사용 안내' })).toBeVisible()

  await page.goto('/ko/settings')
  await expect(page.locator('#guides')).toContainText('닫아 둔 안내 1개')
  await page.getByRole('button', { name: '모두 다시 보기' }).click()
  await expect(page.locator('#guides')).toContainText('닫아 둔 안내 0개')
  await page.goto('/ko/settings/attributes')
  await expect(page.getByRole('region', { name: '속성 정의 사용 안내' })).toBeVisible()
})
