import type { Page } from '@playwright/test'

export const ADMIN = {
  email: process.env.E2E_EMAIL ?? 'admin@asset-ledger.local',
  password: process.env.E2E_PASSWORD ?? 'Asset-Ledger-2026!verify',
}

/**
 * 로그인. `BETTER_AUTH_URL` 이 localhost 라 127.0.0.1 로 들어가면 403 이 난다 —
 * baseURL 을 그대로 쓴다.
 */
export async function login(page: Page) {
  await page.goto('/ko/login')
  await page.fill('#email', ADMIN.email)
  await page.fill('#password', ADMIN.password)
  await page.click('button[type=submit]')
  // 로그인 화면에는 세션이 없어 메뉴가 비어 있다. 메뉴가 그려지면 들어온 것이다.
  await page.waitForSelector('aside nav a', { timeout: 20_000 })
}

/** 화면이 조용히 깨지지 않았는지. 콘솔 오류와 가로 넘침을 함께 본다. */
export function watchErrors(page: Page): string[] {
  const errs: string[] = []
  page.on('console', (m) => {
    if (m.type() === 'error') errs.push(m.text())
  })
  return errs
}

export async function overflowsX(page: Page): Promise<boolean> {
  return page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
}
