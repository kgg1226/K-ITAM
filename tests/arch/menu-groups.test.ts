import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { NAV_GROUPS, allNavs, navGroupOf, navMatches, navSections, tabsOf } from '@/core/slots'
import { asCtx, asSuper, asUser } from '@/tests/ctx'
import { screenSources, type Source } from './source-text'

/**
 * 묶음 메뉴(03-decisions 13-73, 리뷰 R-50) — 사이드바 13줄을 여덟 줄로 줄이고, 조직 · 분류 · 기록은 번호대 하나를
 * **사이드바 한 줄 + 탭 줄**로 그린다(rulebook 04-ui "묶음 메뉴"). 번호대와 묶음 메뉴 이름이 04-ui 표와 같은지는
 * `layer.test.ts` 가 본다. 여기서는 —
 *
 * - 사이드바가 최고 관리자에게도 아홉 줄 이하다(13-253 으로 네트워크 구성도 한 줄을 더함, 리뷰 R-191).
 * - 탭은 기존 화면 주소로 가는 링크이고, 권한이 없는 탭은 없다. 사이드바 줄은 볼 수 있는 첫 탭으로 간다.
 * - **탭 줄은 core 가 만든다** — 화면은 `tabsOf` 가 준 목록만 `Tabs` 에 넘긴다. 모듈이 다른 모듈의 주소를 손으로 적어 탭 줄을
 *   만들면 모듈끼리 서로를 아는 것과 같다(절대 규칙 3 · 4).
 */

const ROOT = join(__dirname, '..', '..')
const SIDEBAR_MAX = 9

const labels = (xs: readonly { label: string }[]) => xs.map((x) => x.label)
const hrefs = (xs: readonly { href: string }[]) => xs.map((x) => x.href)
const side = (ctx: Parameters<typeof navSections>[0]) => navSections(ctx).flatMap((s) => s.items)

describe('사이드바 아홉 줄 · 묶음 메뉴의 탭(리뷰 R-50)', () => {
  it(`최고 관리자에게도 사이드바는 ${SIDEBAR_MAX}줄 이하이고, 13-73 · 13-253 의 아홉 줄과 같다`, () => {
    const items = side(asSuper('arch-test'))
    expect(items.length).toBeLessThanOrEqual(SIDEBAR_MAX)
    expect(labels(items)).toEqual(['대시보드', '자산', '네트워크 구성도', '소프트웨어', '계정', '비용·계약', '조직', '분류', '기록'])
    // 머리는 "자산 관리" 하나 — 조직 설정 · 기록 머리는 없앴다
    expect(navSections(asSuper('arch-test')).map((s) => s.label)).toEqual([null, '자산 관리', null])
  })

  it('묶음 메뉴의 탭 — 어느 탭에서 불러도 같은 줄, 주소는 지금 화면 그대로', () => {
    const ctx = asSuper('arch-test')
    const want: Record<string, string[]> = {
      '/people': ['임직원', '조직도', '직무 및 보안 등급'],
      '/settings/classification': ['분류', '설치 위치'],
      '/settings/changes': ['변경 이력', '로그인 이력', '개인정보 접속기록', '접속 위치', '권한 변경 기록', '내보내기', '정기 점검'],
    }
    for (const [head, names] of Object.entries(want)) {
      const tabs = tabsOf(ctx, head)
      expect(labels(tabs), head).toEqual(names)
      for (const t of tabs) expect(labels(tabsOf(ctx, t.href)), `${t.href} 에서 부른 탭`).toEqual(names)
    }
    expect(hrefs(tabsOf(ctx, '/exports'))).toEqual(['/settings/changes', '/settings/login-log', '/settings/pi-access', '/settings/access-location', '/admin/log', '/exports', '/settings/checks'])
    expect(hrefs(tabsOf(ctx, '/settings/org'))).toEqual(['/people', '/settings/org', '/settings/job-roles'])
  })

  it('사이드바 줄은 볼 수 있는 첫 탭으로 가고, 볼 수 있는 탭이 없으면 줄도 없다', () => {
    const recordOf = (ctx: Parameters<typeof navSections>[0]) => side(ctx).find((i) => i.label === '기록')
    expect(recordOf(asSuper('arch-test'))?.href).toBe('/settings/changes')
    // 변경 이력을 못 보면 다음 탭으로
    expect(recordOf(asCtx('u', { login_log: 1, export: 1 }))?.href).toBe('/settings/login-log')
    // 하나만 남으면 그 화면만 — 탭 줄은 `Tabs` 가 둘 미만이면 그리지 않는다
    const one = asCtx('u', { export: 1 })
    expect(recordOf(one)?.href).toBe('/exports')
    // export 조회만 있으면 내보내기와 정기 점검(월간 내보내기 확인 줄, 13-249 ⑦)
    expect(hrefs(tabsOf(one, '/exports'))).toEqual(['/exports', '/settings/checks'])
    // 기록을 하나도 못 보면 사이드바 줄이 없다
    expect(recordOf(asUser('u'))).toBeUndefined()
    expect(tabsOf(asUser('u'), '/exports')).toEqual([])
  })

  it('지금 위치 — 사이드바는 묶음 줄을, 상단 경로는 "묶음 메뉴 › 탭" 을 보인다', () => {
    const at = (ctx: Parameters<typeof navMatches>[0], href: string) => navMatches(ctx).find((m) => m.href === href)
    const sup = asSuper('arch-test')
    expect(at(sup, '/settings/org')).toEqual({ href: '/settings/org', root: '/people', trail: ['조직', '조직도'] })
    expect(at(sup, '/settings/locations')).toEqual({ href: '/settings/locations', root: '/settings/classification', trail: ['분류', '설치 위치'] })
    // 접속 위치의 [설정] 이 여는 화면 — 탭은 아니고 경로의 끝 이름만 다르다
    expect(at(sup, '/admin/access-location')).toEqual({ href: '/admin/access-location', root: '/settings/changes', trail: ['기록', '접속 위치 설정'] })
    // 사이드바 줄의 주소(볼 수 있는 첫 탭)와 root 가 같아야 표시가 맞는다 — 권한마다 달라진다
    const one = asCtx('u', { export: 1 })
    expect(at(one, '/exports')).toEqual({ href: '/exports', root: '/exports', trail: ['기록', '내보내기'] })
    for (const ctx of [sup, one, asCtx('u', { login_log: 1, export: 1 })]) {
      const sideHrefs = new Set(hrefs(side(ctx)))
      for (const m of navMatches(ctx).filter((x) => navGroupOf(allNavs().find((n) => n.href === x.href)?.order ?? -1))) {
        expect(sideHrefs.has(m.root), `${m.href} 의 root ${m.root} 가 사이드바에 없다`).toBe(true)
      }
    }
  })

  it('보안 사고 신고 화면은 상단 경로 끝이 화면 제목 — 보안 사고 목록을 못 보는 사람도 같다(R-215)', () => {
    for (const ctx of [asSuper('arch-test'), asUser('arch-test')]) {
      const m = navMatches(ctx).find((x) => x.href === '/incidents/report')
      expect(m?.root).toBe('/assets')
      expect(m?.trail?.at(-1)).toBe('보안 사고 신고')
      expect(m?.trail?.slice(0, -1)).toEqual(navMatches(asSuper('arch-test')).find((x) => x.href === '/incidents')?.trail?.slice(0, -1))
    }
  })

  it('묶음 메뉴의 번호대 메뉴는 group 탭이 아니고, 그 안에 다시 group 탭을 두지 않는다(탭 줄 두 겹)', () => {
    const all = allNavs()
    const bad = [
      ...all.filter((n) => n.group && navGroupOf(n.order)).map((n) => `${n.label}(${n.order}) 는 묶음 메뉴 번호대인데 group '${n.group}' 탭이다`),
      ...all.filter((n) => n.group && navGroupOf(all.find((h) => h.href === n.group)?.order ?? -1))
        .map((n) => `${n.label} 이 묶음 메뉴의 화면 '${n.group}' 에 group 탭으로 붙었다`),
    ]
    expect(bad).toEqual([])
    expect(NAV_GROUPS.length).toBe(3)
  })
})

/** 화면의 주소 → 그 화면을 그리는 파일(app 의 재수출을 따라간다) */
function pageFileOf(href: string): string | null {
  const route = join(ROOT, 'app', '[locale]', ...href.split('/').filter(Boolean), 'page.tsx')
  if (!existsSync(route)) return null
  const text = readFileSync(route, 'utf8')
  const m = /export\s*\{\s*default(?:\s*,\s*(?:metadata|generateMetadata))?\s*\}\s*from\s*'@\/([^']+)'/.exec(text)
  return m ? join(ROOT, `${m[1]}.tsx`) : route
}

/** `<Tabs items={…}` 의 목록이 `tabsOf` 에서 오지 않은 곳 */
function handMadeTabs(sources: Source[]): string[] {
  const out: string[] = []
  for (const s of sources) {
    for (const m of s.text.matchAll(/<Tabs\b[^>]*?\bitems=\{\s*([^}]*)\}/g)) {
      const expr = m[1]!.trim()
      const name = /^([A-Za-z_$][\w$]*)$/.exec(expr)?.[1]
      const fromCore = /^tabsOf\(/.test(expr) || (name !== undefined && new RegExp(`\\b(?:const|let)\\s+${name}\\s*=\\s*tabsOf\\(`).test(s.text))
      if (!fromCore) out.push(`${s.file}:${s.text.slice(0, m.index).split('\n').length} — items={${expr}}`)
    }
  }
  return out
}

describe('탭 줄은 core 가 만든다 — 화면은 tabsOf 의 목록만 그린다(리뷰 R-50)', () => {
  const sources = screenSources()
  const outsideCore = sources.filter((s) => !s.file.startsWith('core/'))

  it('가드가 빈 것을 보고 있지 않다', () => {
    expect(outsideCore.length, '읽은 파일이 너무 적다').toBeGreaterThan(100)
    expect(outsideCore.filter((s) => /<Tabs\b/.test(s.text)).length, '`<Tabs` 를 쓰는 화면을 못 찾았다').toBeGreaterThanOrEqual(15)
  })

  it('core 밖의 `<Tabs items>` 는 모두 tabsOf 에서 온다', () => {
    expect(handMadeTabs(outsideCore)).toEqual([])
  })

  it('탭 줄의 모양(`nav.tabs`)은 core/ui/tabs.tsx 하나가 그린다', () => {
    const bad = sources
      .filter((s) => s.file !== 'core/ui/tabs.tsx')
      .filter((s) => /className=(?:"tabs"|\{?['"`]tabs['"`])/.test(s.text))
      .map((s) => s.file)
    expect(bad).toEqual([])
  })

  it('묶음 메뉴의 화면은 모두 자기 주소로 탭 줄을 부른다', () => {
    const members = allNavs().filter((n) => !n.group && navGroupOf(n.order))
    expect(members.length).toBe(12)
    const bad: string[] = []
    for (const n of members) {
      const file = pageFileOf(n.href)
      if (!file || !existsSync(file)) { bad.push(`${n.href}: 화면 파일을 못 찾았다`); continue }
      const text = readFileSync(file, 'utf8')
      if (!text.includes(`tabsOf(ctx, '${n.href}')`) || !text.includes(`current="${n.href}"`)) bad.push(`${n.href}: 탭 줄이 없다(${file.slice(ROOT.length + 1)})`)
    }
    expect(bad).toEqual([])
  })

  it('검사가 일한다 — 손으로 만든 탭 목록을 잡는다', () => {
    const sample: Source[] = [{
      file: 'sample.tsx',
      text: [
        "const tabs = tabsOf(ctx, '/people')",
        '<Tabs items={tabs} current="/people" locale={locale} />',
        "<Tabs items={tabsOf(ctx, '/exports')} current=\"/exports\" locale={locale} />",
        "<Tabs items={[{ href: '/exports', label: '내보내기' }]} current=\"/exports\" locale={locale} />",
        '<Tabs items={mine} current="/x" locale={locale} />',
      ].join('\n'),
    }]
    expect(handMadeTabs(sample)).toEqual(["sample.tsx:4 — items={[{ href: '/exports', label: '내보내기'}", 'sample.tsx:5 — items={mine}'])
  })
})
