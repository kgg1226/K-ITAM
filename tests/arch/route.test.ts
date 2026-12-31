import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

/**
 * 경로의 id 는 화면이 `uuidOr404` 로 거른다 — rulebook/04-ui "도메인 오류는 화면에서 404 로".
 *
 * 걸러지지 않은 값은 Prisma 까지 내려가 DB 가 거절할 때까지 간다. 404 로 끝나야 할 요청이
 * 오류 경로로 빠진다. `cost` 의 세 화면은 거르고 `lifecycle` 의 두 화면은 거르지 않았다 —
 * 모듈마다 기억에 기대고 있었다(리뷰 01 R-7).
 *
 * `app/` 의 페이지는 한 줄 재수출(`export { default } from '@/modules/…'`)이라 가드가 낄
 * 자리는 **모듈 화면**이다. 재수출을 따라가 그 화면을 본다.
 */

const ROOT = process.cwd()
const APP = join(ROOT, 'app')
const rel = (f: string) => relative(ROOT, f).replace(/\\/g, '/')

/** `[locale]` 은 경로 앞머리다. 그 밖의 동적 칸은 모두 행 id 다. */
const DYNAMIC = /\[(?!locale\])([^\]]+)\]/g

/**
 * uuid 가 아닌 동적 칸. **남기는 쪽에 이유를 적는다.** 행 id 는 모두 uuid 다(02-data-model).
 */
const NOT_UUID: Record<string, string> = {
  // 등록되지 않은 주소를 메뉴 안의 404 화면으로 그리는 경로다 — 값을 읽지 않고 곧바로 notFound() 한다(13-404 · 리뷰 R-357)
  '...rest': '등록되지 않은 주소 — 값을 읽지 않는다',
}

function pages(dir: string): string[] {
  if (!existsSync(dir)) return []
  let out: string[] = []
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) out = out.concat(pages(p))
    else if (name === 'page.tsx' || name === 'page.ts') out.push(p)
  }
  return out
}

/** 주석을 걷어낸다. 주석 처리한 호출을 호출로 세면 가드가 거짓 초록이 된다(PR #4 리뷰). */
function code(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')
}

/** 한 줄 재수출이면 가리키는 모듈 화면, 아니면 그 페이지 자신. */
function screenOf(page: string): string {
  const m = /export\s*\{\s*default(?:\s*,\s*(?:metadata|generateMetadata))?\s*\}\s*from\s*['"]@\/([^'"]+)['"]/.exec(code(readFileSync(page, 'utf8')))
  if (!m) return page
  for (const ext of ['.tsx', '.ts', '/index.tsx', '/index.ts']) {
    const f = join(ROOT, m[1]! + ext)
    if (existsSync(f)) return f
  }
  throw new Error(`${rel(page)} 이 가리키는 @/${m[1]} 을 찾지 못했다`)
}

describe('경로의 id 는 uuidOr404 로 거른다', () => {
  const routes = pages(APP)
    .map((page) => ({ page, segs: [...rel(page).matchAll(DYNAMIC)].map((m) => m[1]!) }))
    .filter((r) => r.segs.length > 0)

  it('가드가 빈 것을 보고 있지 않다', () => {
    // 경로를 하나도 못 모으면 아래 검사는 늘 초록이다(07-pitfalls 41).
    expect(routes.length, 'app/ 의 [id] 경로를 못 찾았다').toBeGreaterThanOrEqual(5)
    for (const r of routes) expect(() => screenOf(r.page), rel(r.page)).not.toThrow()
  })

  it('[id] 화면이 경로 값을 uuidOr404 로 받는다', () => {
    const bad: string[] = []
    for (const r of routes) {
      const screen = screenOf(r.page)
      const src = code(readFileSync(screen, 'utf8'))
      for (const seg of r.segs) {
        if (seg in NOT_UUID) continue
        const where = `${rel(r.page)} → ${rel(screen)}`
        if (!new RegExp(`uuidOr404\\(\\s*\\(\\s*await\\s+props\\.params\\s*\\)\\.${seg}\\s*\\)`).test(src)) {
          bad.push(`${where}: ${seg} 를 uuidOr404((await props.params).${seg}) 로 받지 않는다`)
        }
        // 거른 값 옆에서 날 값을 또 꺼내면 그쪽으로 새어 나간다 — R-7 의 모양이 이것이었다.
        if (new RegExp(`\\{[^}]*\\b${seg}\\b[^}]*\\}\\s*=\\s*await\\s+props\\.params`).test(src)) {
          bad.push(`${where}: ${seg} 를 props.params 에서 거르지 않고 꺼낸다`)
        }
      }
    }
    expect(bad).toEqual([])
  })

  it('uuid 예외는 실제로 있는 동적 칸만 가리킨다', () => {
    const segs = new Set(routes.flatMap((r) => r.segs))
    const stale = Object.keys(NOT_UUID).filter((s) => !segs.has(s))
    expect(stale, '더는 없는 칸의 예외는 지운다').toEqual([])
  })
})
