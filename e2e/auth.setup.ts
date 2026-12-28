import { test as setup } from '@playwright/test'
import { loginEither, settleAudit } from './helpers'

export const STATE = 'e2e/.auth/state.json'

/**
 * 로그인은 한 번만 한다. 테스트마다 새로 로그인하면 **앞 세션이 살아 있는 동안
 * 다시 들어가지 못해** 뒤 테스트가 통째로 막힌다 — 실제로 다섯 번째에서 걸렸다.
 */
setup('로그인 상태를 만든다', async ({ page }) => {
  await loginEither(page, { fresh: true })
  await page.context().storageState({ path: STATE })
})

/**
 * **앞선 실행이 남긴 실사 미확인을 확인해 둔다**(리뷰 R-107 나, 03-decisions 13-190 ②). 예전 `operations` · `r80-four` 는 회차를 닫을
 * 때마다 원장의 자산을 거의 전부 미확인으로 남겨, 쌓인 DB 의 `/ko/audit` 이 "지난 회차" 표를 그리느라 느려졌다. 이제 두 테스트는 닫기 전에
 * 확인해 두어 줄을 남기지 않는다 — 여기서는 그 전에 쌓인 줄을 걷어 낸다. 처음 한 번은 쌓인 줄 수만큼(약 11ms × 줄) 걸리고, 그 뒤로는
 * 걷어 낼 것이 거의 없다. 테스트 하나의 제한(60초)을 그 한 번에만 넓힌다 — 화면을 기다리는 시간이 아니라 쌓인 자료를 정리하는 시간이다.
 */
setup('앞선 실행이 남긴 실사 미확인을 확인해 둔다', async ({ browser }) => {
  setup.setTimeout(600_000)
  const ctx = await browser.newContext({ storageState: STATE })
  try {
    await settleAudit(await ctx.newPage(), [], { past: true })
  } finally {
    await ctx.close()
  }
})
