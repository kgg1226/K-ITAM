import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

/**
 * 연결 이동 주소는 `core/ui/links.ts` 한 곳에서 만든다(rulebook 04-ui "연결 이동", step-U U-12k 완료 조건 3).
 *
 * 화면 파일이 `/people/${id}` 같은 주소를 손으로 만들면 주소 모양이 화면마다 갈라지고, 걸러진 목록의 조건 이름이 바뀔 때
 * 한 곳만 고쳐서는 끝나지 않는다. 화면 파일(`modules/<모듈>/pages` · `core/ui` · `app/[locale]`)의 소스에서(주석 줄 빼고)
 * 아래 모양을 찾는다. `/api/…` 는 화면 주소가 아니라 뺀다. 서버가 알림 · 검색 결과에 싣는 주소(service · slot)는
 * 화면 파일이 아니라 이 가드 밖이다.
 *
 * | 모양 | 예 |
 * |---|---|
 * | 상세 주소에 id 를 끼움 | `` `/${locale}/people/${p.id}` `` · `` `/${locale}/assets/${id}/edit` `` |
 * | 걸러진 목록 · 등록의 질의 | `` `/${locale}/assets?orgId=${id}` `` · `` `/${locale}/contracts/new?software=${id}` `` |
 * | 골라진 화면의 질의 | `` `/${locale}/settings/org?org=${id}` `` |
 * | 상대 경로 상세 | `` `people/${p.id}` `` |
 */
const ROOT = process.cwd()
const SCREEN_DIRS = ['modules', 'core/ui', 'app/[locale]']
const ALLOW = new Set(['core/ui/links.ts'])

function walk(dir: string): string[] {
  if (!existsSync(dir)) return []
  let out: string[] = []
  for (const name of readdirSync(dir)) {
    if (name.startsWith('.') || name === 'node_modules') continue
    const p = join(dir, name)
    if (statSync(p).isDirectory()) out = out.concat(walk(p))
    else if (/\.(ts|tsx)$/.test(name) && !/\.(test|spec)\.tsx?$/.test(name) && !name.endsWith('.d.ts')) out.push(p)
  }
  return out
}
const rel = (f: string) => relative(ROOT, f).replace(/\\/g, '/')
/** 화면 파일 — 모듈은 pages 아래만 */
const isScreen = (r: string) => (r.startsWith('modules/') ? /^modules\/[^/]+\/pages\//.test(r) : true)

const ENTITY = '(?:people|assets|software|contracts|accounts)'
const SHAPES: { name: string; re: RegExp }[] = [
  // `/api/…` 아래의 같은 이름(`/api/directory/people`)은 화면 주소가 아니다 — 앞에 `/api/` 가 오면 잡지 않는다
  { name: '상세 주소에 id 를 끼움', re: new RegExp(`(?<!/api(?:/[\\w-]+)*)/${ENTITY}/\\$\\{`) },
  { name: '목록 · 등록의 질의', re: new RegExp(`(?<!/api(?:/[\\w-]+)*)/${ENTITY}(?:/new)?\\?`) },
  { name: '골라진 화면의 질의', re: /\/settings\/(?:org|job-roles|classification)\?/ },
  { name: '상대 경로 상세', re: new RegExp(`[\`'"]${ENTITY}/\\$\\{`) },
]
const hit = (line: string) => SHAPES.filter((s) => s.re.test(line)).map((s) => s.name)

describe('화면 파일은 연결 이동 주소를 손으로 만들지 않는다 — core/ui/links.ts 하나', () => {
  const files = SCREEN_DIRS.flatMap((d) => walk(join(ROOT, d))).filter((f) => isScreen(rel(f)))

  it('가드가 빈 것을 보고 있지 않다', () => {
    expect(files.length, '검사할 화면 파일을 못 찾았다').toBeGreaterThan(50)
    expect(files.map(rel)).toContain('core/ui/links.ts')
    expect(files.map(rel)).toContain('modules/directory/pages/person-detail.tsx')
    // 잡을 모양 — 이번에 옮긴 꼴들
    for (const bad of [
      '<Link href={`/${locale}/people/${p.id}`}>',
      'router.push(`/${locale}/assets/${id}`)',
      'href={`/${locale}/assets/${a.id}/edit`}',
      'assetsHref={`/${locale}/assets?orgId=${picked.node.id}`}',
      'href={`/${locale}/assets?warranty=month`}',
      'href={`/${locale}/contracts/new?software=${id}`}',
      'href={`/${locale}/settings/org?org=${p.orgId}`}',
      'const jobLink = `/${locale}/settings/job-roles?role=${d.job.id}#job-defaults`',
      '<Link href={`people/${p.id}`}>',
    ]) expect(hit(bad), bad).not.toEqual([])
    // 잡지 않을 모양 — api 주소 · 질의 없는 목록 · 주소가 아닌 글자
    for (const ok of [
      "fetch(`/api/directory/people/${id}`, { method: 'PATCH' })",
      "await fetch('/api/cost/payments?contractId=' + id)",
      "fetch(`/api/account/accounts/${id}/shared`)",
      'href={`/${locale}/assets`}',
      'const base = `/${locale}/settings/org`',
      "personHref(locale, p.id)",
      '`${n}명 · 자산 ${m}대`',
    ]) expect(hit(ok), ok).toEqual([])
  })

  it('화면 파일에 손으로 만든 주소가 없다', () => {
    const bad: string[] = []
    for (const f of files) {
      if (ALLOW.has(rel(f))) continue
      readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
        const t = line.trim()
        if (t.startsWith('*') || t.startsWith('//') || t.startsWith('/*')) return
        const names = hit(line)
        if (names.length > 0) bad.push(`${rel(f)}:${i + 1}  [${names.join(', ')}]  ${t}`)
      })
    }
    expect(bad, '주소는 core/ui/links.ts 의 함수로 만든다(rulebook 04-ui "연결 이동")').toEqual([])
  })
})
