import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

/**
 * 모든 화면(`page.tsx`)에 브라우저 탭 제목이 있다 — rulebook 04-ui "브라우저 탭 제목"(03-decisions 13-404 · 리뷰 R-357).
 *
 * 탭 제목이 없으면 루트 레이아웃의 기본값 "K-ITAM" 이 되어 탭 · 방문 기록 · 북마크를 구분할 수 없다(WCAG 2.4.2). 형식
 * "화면 이름 · K-ITAM" 은 루트 레이아웃의 `title.template` 이 만들고, 화면은 `metadata` 또는 `generateMetadata` 로 화면 이름만 준다.
 * `app/` 의 한 줄 재수출(`export { default, metadata } from '@/modules/…'`)은 재수출 목록과 모듈 화면 둘 다 본다 —
 * 모듈 화면이 내보내도 재수출하지 않으면 Next.js 가 읽지 않는다.
 *
 * 화면을 그리지 않고 다른 주소로 보내기만 하는 페이지(`redirect` 만 있고 JSX 가 없음)는 탭 제목이 보이지 않으므로 뺀다.
 */

const ROOT = process.cwd()
const APP = join(ROOT, 'app')
const rel = (f: string) => relative(ROOT, f).replace(/\\/g, '/')

function pages(dir: string): string[] {
  let out: string[] = []
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) out = out.concat(pages(p))
    else if (name === 'page.tsx' || name === 'page.ts') out.push(p)
  }
  return out
}

/** 주석을 걷어낸다 — 주석 처리한 선언을 선언으로 세지 않게 */
function code(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')
}

const DECLARES = /export\s+(?:const\s+metadata\b|(?:async\s+)?function\s+generateMetadata\b)/
const REEXPORT = /export\s*\{\s*default\s*(?:,\s*(metadata|generateMetadata)\s*)?\}\s*from\s*['"]@\/([^'"]+)['"]/

function moduleFile(spec: string): string {
  for (const ext of ['.tsx', '.ts']) {
    const f = join(ROOT, spec + ext)
    if (existsSync(f)) return f
  }
  throw new Error(`@/${spec} 를 찾지 못했다`)
}

/** 다른 주소로 보내기만 하는 페이지 — `redirect(` 가 있고 JSX 가 없다 */
const redirectOnly = (src: string) => /\bredirect\(/.test(src) && !/<[A-Za-z>]/.test(src)

describe('모든 화면에 브라우저 탭 제목이 있다(13-404 · 리뷰 R-357)', () => {
  const all = pages(APP)

  it('화면을 찾았다', () => {
    expect(all.length).toBeGreaterThan(50)
  })

  for (const page of all) {
    const src = code(readFileSync(page, 'utf8'))
    if (redirectOnly(src)) continue
    it(`${rel(page)} — metadata 또는 generateMetadata`, () => {
      const re = REEXPORT.exec(src)
      if (!re) {
        expect(DECLARES.test(src), `${rel(page)} 에 탭 제목이 없다 — export const metadata = { title: … } 를 둔다`).toBe(true)
        return
      }
      expect(re[1], `${rel(page)} 가 탭 제목을 재수출하지 않는다 — export { default, metadata } from …`).toBeDefined()
      const target = code(readFileSync(moduleFile(re[2]!), 'utf8'))
      const name = re[1] === 'metadata' ? /export\s+const\s+metadata\b/ : /export\s+(?:async\s+)?function\s+generateMetadata\b/
      expect(name.test(target), `@/${re[2]} 가 ${re[1]} 를 내보내지 않는다`).toBe(true)
    })
  }

  it('루트 레이아웃이 "화면 이름 · K-ITAM" 형식을 만든다', () => {
    expect(readFileSync(join(APP, 'layout.tsx'), 'utf8')).toMatch(/template:\s*'%s · K-ITAM'/)
  })
})
