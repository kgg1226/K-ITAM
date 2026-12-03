import { expect, test } from '@playwright/test'
import { ADMIN, watchErrors } from './helpers'

/**
 * 리뷰 R-76 마(QA 순회 2026-12-03 셋째 #8, 03-decisions 13-171 ③) — 임직원과 이어지지 않은 계정(설치 때의 기본 계정)에게는
 * "공용계정 등록" 단추 대신 "임직원과 이어진 계정만 공용 계정을 만들 수 있습니다." 한 줄. 폼을 다 채운 뒤 막지 않는다.
 * 서버의 막음(400)은 그대로다.
 *
 * **이 파일은 시드 최고 관리자를 임직원과 잇는 시험(`ensureAdminPerson` — 첫째가 `asset-manager-form.spec.ts`)보다 앞서 돈다.**
 * 시험 파일은 이름 순으로 돈다(workers 1). 한 번 이으면 되돌리는 길이 없으므로(계정의 임직원 연결은 풀지 않는다) 빈 DB 에 시드만
 * 넣고 돌린 회차(verify "화면 왕복")에서만 이어지지 않은 쪽을 본다 — 그 밖에는 이어진 쪽(단추가 있고 그 줄이 없다)을 본다.
 * 어느 쪽을 봤는지 시험 결과의 주석(`linked`)에 남긴다. 이름을 바꿀 때는 이 순서를 지킨다.
 */
test('임직원과 이어지지 않은 시드 최고 관리자 — 공용계정 등록 단추 대신 한 줄, 서버는 그대로 400 (R-76 마)', async ({ page }) => {
  const errors = watchErrors(page)
  // 시드 관리자를 잇는 길은 그 메일의 임직원(`ensureAdminPerson`)뿐이다 — 없으면 이어지지 않았다
  const people = (await (await page.request.get('/api/directory/people')).json()) as { email?: string }[]
  const linked = people.some((p) => p.email?.toLowerCase() === ADMIN.email.toLowerCase())
  test.info().annotations.push({ type: 'linked', description: String(linked) })

  await page.goto('/ko/accounts/shared')
  const create = page.getByRole('button', { name: '공용계정 등록' })
  const line = page.getByText('임직원과 이어진 계정만 공용 계정을 만들 수 있습니다.', { exact: true })
  if (linked) {
    await expect(create).toHaveCount(1)
    await expect(line).toHaveCount(0)
    expect(errors).toEqual([])
    return
  }
  await expect(create).toHaveCount(0)
  await expect(line).toBeVisible()

  // 서버의 막음은 그대로 — 화면을 거치지 않고 보내도 400 이고 같은 말이다
  const tag = String(Date.now()).slice(-6)
  const sw = await page.request.post('/api/account/software', { data: { name: `E2E 연결 없음 ${tag}`, vendor: null, type: 'SAAS', note: null } })
  expect(sw.status()).toBe(201)
  const { id: softwareId } = (await sw.json()) as { id: string }
  // 사람 칸은 모양만 맞춘다 — 만든 사람의 연결을 먼저 보고 막으므로 그 사람이 있는지까지 가지 않는다
  const anyone = '00000000-0000-4000-8000-000000000000'
  const res = await page.request.post('/api/account/accounts', {
    data: {
      softwareId, planId: null, personId: null, isAdmin: true, consumesSeat: false, isShared: true,
      sharedAccountResponsibleId: anyone, loginId: `unlinked-${tag}`, access: [anyone],
    },
  })
  expect(res.status()).toBe(400)
  expect(((await res.json()) as { message?: string }).message).toBe('임직원과 이어진 계정만 공용 계정을 만들 수 있습니다.')
  expect(errors).toEqual([])
})
