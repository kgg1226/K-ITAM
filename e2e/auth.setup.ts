import { test as setup } from '@playwright/test'
import { loginEither } from './helpers'

export const STATE = 'e2e/.auth/state.json'

/**
 * 로그인은 한 번만 한다. 테스트마다 새로 로그인하면 **앞 세션이 살아 있는 동안
 * 다시 들어가지 못해** 뒤 테스트가 통째로 막힌다 — 실제로 다섯 번째에서 걸렸다.
 */
setup('로그인 상태를 만든다', async ({ page }) => {
  await loginEither(page)
  await page.context().storageState({ path: STATE })
})
