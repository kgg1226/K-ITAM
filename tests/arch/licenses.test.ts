import { describe, expect, it } from 'vitest'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { keepPresent, licenseFiles, licensesText, type Sbom } from '@/scripts/third-party-notices'

/**
 * 운영 의존성의 라이선스가 허용 목록 안인지 본다(06-tech-choices "제3자 라이선스", 03-decisions 13-295 · 리뷰 R-249).
 *
 * 허용 목록은 06-tech-choices 의 표를 읽는다 — 표에 줄을 더하는 것은 13-295 줄을 수정한 뒤에만 한다.
 * 대상은 `package-lock.json` 의 운영 의존성(`dev` 표시가 없는 것)이다. Dockerfile 이 빌드 단계에서 지우는 패키지
 * (`rm -rf node_modules/<이름>`)는 이미지에 들지 않으므로 뺀다 — 지우는 줄을 없애면 그 패키지가 다시 검사된다.
 */

const ROOT = process.cwd()
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8')

/** 06-tech-choices "제3자 라이선스" 절의 `| 라이선스 | 비고 |` 표 첫 칸 */
function allowList(doc: string): Set<string> {
  const at = doc.indexOf('## 제3자 라이선스')
  const end = doc.indexOf('\n## ', at + 1)
  const section = doc.slice(at, end < 0 ? undefined : end)
  const table = section.slice(section.indexOf('| 라이선스 | 비고 |'))
  const rows = table.split('\n').slice(2).filter((l) => l.startsWith('|'))
  return new Set(rows.map((l) => l.split('|')[1]!.trim()).filter(Boolean))
}

/**
 * SPDX 식(AND · OR · 괄호, 대소문자 무시)을 허용 목록으로 판정한다. `WITH` 예외 문구가 붙으면 목록 밖으로 본다 —
 * 예외가 필요하면 표에 그 꼴 그대로 더한다.
 */
function licenseAllowed(expr: string, allowed: Set<string>): boolean {
  const tokens = expr.replace(/[()]/g, (m) => ` ${m} `).split(/\s+/).filter(Boolean)
  let i = 0
  const orExpr = (): boolean => {
    let v = andExpr()
    while (tokens[i]?.toUpperCase() === 'OR') { i++; const r = andExpr(); v = v || r }
    return v
  }
  const andExpr = (): boolean => {
    let v = atom()
    while (tokens[i]?.toUpperCase() === 'AND') { i++; const r = atom(); v = v && r }
    return v
  }
  const atom = (): boolean => {
    const t = tokens[i++]
    if (t === '(') { const v = orExpr(); if (tokens[i++] !== ')') return false; return v }
    if (!t || t === ')' || tokens[i]?.toUpperCase() === 'WITH') return false
    return allowed.has(t)
  }
  const v = orExpr()
  return v && i === tokens.length
}

type LockEntry = { dev?: boolean; license?: string; licenses?: unknown }

/** Dockerfile 빌드 단계에서 `rm -rf node_modules/…` 로 지우는 패키지 이름(glob 이 없는 것만) */
function removedInImage(dockerfile: string): Set<string> {
  const lines = dockerfile.replace(/\\\n/g, ' ').split('\n').map((l) => l.replace(/#.*$/, '').trim()).filter(Boolean)
  const runtimeAt = lines.findIndex((l, i) => i > 0 && /^FROM\b/.test(l))
  const names = lines.slice(0, runtimeAt).flatMap((l) => [...l.matchAll(/(?:^|\s)node_modules\/((?:@[\w.-]+\/)?[\w.-]+)(?=\s|$)/g)].map((m) => m[1]!))
  return new Set(names)
}

function prodLicenses(lock: { packages: Record<string, LockEntry> }, removed: Set<string>) {
  return Object.entries(lock.packages)
    .filter(([k, v]) => k !== '' && !v.dev)
    .map(([k, v]) => ({ path: k, name: k.replace(/^.*node_modules\//, ''), license: typeof v.license === 'string' ? v.license : '' }))
    .filter((p) => !removed.has(p.name) || p.path !== `node_modules/${p.name}`)
}

describe('제3자 라이선스 허용 목록 (06-tech-choices, 13-295)', () => {
  const allowed = allowList(read('docs/design/06-tech-choices.md'))
  const removed = removedInImage(read('Dockerfile'))
  const lock = JSON.parse(read('package-lock.json')) as { packages: Record<string, LockEntry> }

  it('허용 목록 표를 읽었다 — 13-295 ② 의 열한 개', () => {
    expect([...allowed].sort()).toEqual(['0BSD', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause', 'CC-BY-4.0', 'ISC',
      'LGPL-3.0-or-later', 'MIT', 'MPL-2.0', 'OFL-1.1', 'Unlicense'])
  })

  it('K-ITAM 자신의 라이선스 칸이 MIT 다 — SBOM 도구가 읽는다', () => {
    expect(JSON.parse(read('package.json')).license).toBe('MIT')
  })

  it('잠금 파일의 운영 의존성 라이선스가 모두 허용 목록 안이다(이미지에서 지우는 패키지 제외)', () => {
    const bad = prodLicenses(lock, removed).filter((p) => !licenseAllowed(p.license, allowed)).map((p) => `${p.path}: ${p.license || '(없음)'}`)
    expect(bad, '목록 밖 라이선스 — 13-295 줄을 먼저 수정하거나 의존성을 빼라').toEqual([])
  })

  it('목록 밖 라이선스를 가진 가짜 항목을 넣으면 잡힌다', () => {
    const fake = { packages: { ...lock.packages,
      'node_modules/fake-gpl': { license: 'GPL-3.0-only' },
      'node_modules/fake-none': {},
      'node_modules/fake-with': { license: 'Apache-2.0 WITH LLVM-exception' } } }
    const bad = prodLicenses(fake, removed).filter((p) => !licenseAllowed(p.license, allowed)).map((p) => p.name)
    expect(bad).toEqual(['fake-gpl', 'fake-none', 'fake-with'])
  })

  it('SPDX 식을 AND · OR · 괄호로 판정한다', () => {
    const a = new Set(['MIT', 'ISC', 'Apache-2.0'])
    expect(licenseAllowed('MIT', a)).toBe(true)
    expect(licenseAllowed('MIT and ISC', a)).toBe(true)
    expect(licenseAllowed('MIT AND GPL-3.0-only', a)).toBe(false)
    expect(licenseAllowed('(GPL-2.0-only OR MIT)', a)).toBe(true)
    expect(licenseAllowed('(MIT OR ISC) AND EPL-2.0', a)).toBe(false)
    expect(licenseAllowed('', a)).toBe(false)
  })

  it('elkjs(EPL-2.0)는 이미지에서 지우는 줄이 있어서만 빠진다 — 줄이 없으면 잡힌다', () => {
    expect(removed.has('elkjs')).toBe(true)
    const bad = prodLicenses(lock, new Set()).filter((p) => !licenseAllowed(p.license, allowed)).map((p) => p.name)
    expect(bad).toEqual(['elkjs'])
  })
})

describe('고지 파일 만들기 (scripts/third-party-notices.ts)', () => {
  const root = mkdtempSync(join(tmpdir(), 'tpn-'))
  mkdirSync(join(root, 'node_modules/a'), { recursive: true })
  mkdirSync(join(root, 'node_modules/b'), { recursive: true })
  writeFileSync(join(root, 'node_modules/a/LICENSE'), 'MIT License\nCopyright (c) Example\n')
  writeFileSync(join(root, 'node_modules/a/NOTICE.md'), 'Example notice\n')
  writeFileSync(join(root, 'node_modules/a/license-checker.js'), '')
  const sbom: Sbom = {
    documentDescribes: ['SPDXRef-Package-root'],
    packages: [
      { name: 'k-itam', SPDXID: 'SPDXRef-Package-root', packageFileName: '', licenseDeclared: 'MIT' },
      { name: 'a', SPDXID: 'SPDXRef-a', versionInfo: '1.0.0', packageFileName: 'node_modules/a', licenseDeclared: 'MIT', homepage: 'NOASSERTION', downloadLocation: 'pkg-a.tgz' },
      { name: 'b', SPDXID: 'SPDXRef-b', versionInfo: '2.0.0', packageFileName: 'node_modules/b', licenseDeclared: 'ISC' },
      { name: 'gone', SPDXID: 'SPDXRef-gone', versionInfo: '3.0.0', packageFileName: 'node_modules/gone', licenseDeclared: 'EPL-2.0' },
    ],
    relationships: [
      { spdxElementId: 'SPDXRef-Package-root', relatedSpdxElement: 'SPDXRef-a' },
      { spdxElementId: 'SPDXRef-a', relatedSpdxElement: 'SPDXRef-gone' },
    ],
  }

  it('이미지에서 지운(폴더가 없는) 패키지와 그 관계를 목록에서 뺀다 — 뿌리는 남긴다', () => {
    const { sbom: kept, dropped } = keepPresent(sbom, root)
    expect(dropped).toEqual(['SPDXRef-gone'])
    expect(kept.packages.map((p) => p.name)).toEqual(['k-itam', 'a', 'b'])
    expect(kept.relationships).toHaveLength(1)
  })

  it('라이선스 문구 파일만 읽고, 없으면 이름 · 원본 주소로 적는다', () => {
    expect(licenseFiles(join(root, 'node_modules/a'))).toEqual(['LICENSE', 'NOTICE.md'])
    const text = licensesText(keepPresent(sbom, root).sbom, root)
    expect(text).toContain('패키지 2개')
    expect(text).toContain('a 1.0.0\n라이선스: MIT\n원본: pkg-a.tgz')
    expect(text).toContain('Copyright (c) Example')
    expect(text).toContain('Example notice')
    expect(text).toContain('b 2.0.0\n라이선스: ISC\n원본: NOASSERTION\n(패키지 폴더에 라이선스 파일이 없어')
    expect(text).not.toContain('gone')
  })
})
