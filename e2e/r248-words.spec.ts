import { test, type Page } from '@playwright/test'
import { writeFileSync } from 'node:fs'

/**
 * 리뷰 R-248 — 화면 파일의 한국어 문구를 locales 로 옮겨도 보이는 글자가 같은지 본다(03-decisions 13-294).
 * 변경 이력 · 비밀번호 변경 · 테마 선택(관리자 설정) 세 화면을 1280 · 390 으로 찍고, 화면 글(aria-label · title 포함)을
 * `SHOT_DIR` 에 적는다. 옮기기 전후 두 번 돌려 글을 비교한다. `SHOT_DIR` 이 없으면 아무것도 남기지 않는다.
 */

const PAGES = [
  ['changes', '/ko/settings/changes'],
  ['password', '/ko/password'],
  ['theme', '/ko/settings'],
] as const

async function words(page: Page): Promise<string> {
  return page.evaluate(() => {
    const out: string[] = [document.body.innerText]
    for (const el of document.querySelectorAll('[aria-label],[title],[placeholder]')) {
      for (const a of ['aria-label', 'title', 'placeholder']) { const v = el.getAttribute(a); if (v) out.push(`${a}=${v}`) }
    }
    return out.join('\n')
  })
}

for (const [name, path] of PAGES) {
  for (const width of [1280, 390]) {
    test(`${name} ${width} — 화면 글을 남긴다`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 })
      await page.goto(path)
      await page.waitForLoadState('networkidle')
      const dir = process.env.SHOT_DIR
      if (!dir) return
      await page.screenshot({ path: `${dir}/${name}-${width}.png`, fullPage: true })
      writeFileSync(`${dir}/${name}-${width}.txt`, await words(page))
    })
  }
}
