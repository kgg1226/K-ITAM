import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { readDoc } from './doc-text'

/**
 * 라이브러리 취약점 자동 알림 · 버전 업데이트 PR · CI 치명 검사(03-decisions 13-288, review R-242 · ISMS-P 2.10.8).
 *
 * - `.github/dependabot.yml` 이 있고, npm · 컨테이너 이미지(docker · docker-compose) · CI 작업(github-actions)을 모두 주 1회 본다.
 *   하나가 빠지면 그 생태계의 판 올림 PR 이 조용히 끊긴다.
 * - 컨테이너 이미지 줄은 앱 Dockerfile 과 백업 Dockerfile 두 곳, compose 줄은 deploy/compose.yml 이 있는 폴더를 본다.
 * - CI test 작업이 운영 의존의 치명 취약점에서 실패한다 — `npm audit --omit=dev --audit-level=critical` 단계가 `|| true` 같은
 *   무시 없이 있다. 경고 단계는 실패하지 않는다.
 * - 05-operations 패치 절 · 증적 대응표 2.10.8 줄이 이 설정을 가리킨다.
 *
 * **판정하지 못한 입력은 위반이다**(07-pitfalls 56) — 파일을 못 찾거나 블록을 읽지 못하면 빨갛다.
 */

const ROOT = process.cwd()
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8')
const CONFIG = '.github/dependabot.yml'

/** 주석을 뺀 줄 — "- package-ecosystem:" 으로 블록을 나눈다. */
function blocks(text: string): Map<string, string> {
  const lines = text.split('\n').map((l) => l.replace(/(^|\s)#.*$/, '').trimEnd())
  const out = new Map<string, string>()
  let name: string | null = null
  let body: string[] = []
  const flush = () => {
    if (name) out.set(name, body.join('\n'))
  }
  for (const l of lines) {
    const m = /^\s*-\s*package-ecosystem:\s*"?([\w-]+)"?\s*$/.exec(l)
    if (m) {
      flush()
      name = m[1]
      body = []
    } else if (name) body.push(l)
  }
  flush()
  return out
}

describe('버전 업데이트 설정 — .github/dependabot.yml(13-288 ①)', () => {
  it('설정 파일이 있다', () => {
    expect(existsSync(join(ROOT, CONFIG)), `${CONFIG} 가 없다`).toBe(true)
  })

  const text = existsSync(join(ROOT, CONFIG)) ? read(CONFIG) : ''
  const found = blocks(text)

  it('설정 형식 판이 2 다', () => {
    expect(text).toMatch(/^version:\s*2\s*$/m)
  })

  it('네 생태계를 모두 본다 — npm · docker · docker-compose · github-actions', () => {
    expect([...found.keys()].sort()).toEqual(['docker', 'docker-compose', 'github-actions', 'npm'])
  })

  it.each(['npm', 'docker', 'docker-compose', 'github-actions'])('%s 는 주 1회(월요일, 한국 시간)', (eco) => {
    const body = found.get(eco) ?? ''
    expect(body, `${eco} 블록을 읽지 못했다`).not.toBe('')
    expect(body).toMatch(/^\s*interval:\s*weekly\s*$/m)
    expect(body).toMatch(/^\s*day:\s*monday\s*$/m)
    expect(body).toMatch(/^\s*timezone:\s*Asia\/Seoul\s*$/m)
  })

  it('컨테이너 이미지는 앱 · 백업 Dockerfile 두 곳, compose 는 deploy 폴더를 본다', () => {
    expect(found.get('docker') ?? '').toMatch(/^\s*directories:\s*\[\s*\/\s*,\s*\/deploy\/backup\s*\]\s*$/m)
    expect(existsSync(join(ROOT, 'Dockerfile'))).toBe(true)
    expect(existsSync(join(ROOT, 'deploy/backup/Dockerfile'))).toBe(true)
    expect(found.get('docker-compose') ?? '').toMatch(/^\s*directory:\s*\/deploy\s*$/m)
    expect(existsSync(join(ROOT, 'deploy/compose.yml'))).toBe(true)
  })
})

describe('스택 주 판 제외 — PostgreSQL · TypeScript · Prisma(13-392)', () => {
  const found = blocks(existsSync(join(ROOT, CONFIG)) ? read(CONFIG) : '')
  const majorIgnored = (eco: string, dep: string) =>
    new RegExp(`-\\s*dependency-name:\\s*"?${dep}"?\\s*\\n\\s*update-types:\\s*\\[\\s*version-update:semver-major\\s*\\]`).test(found.get(eco) ?? '')

  it.each([['docker', 'postgres'], ['docker-compose', 'postgres'], ['npm', 'typescript'], ['npm', 'prisma'], ['npm', '@prisma/client'], ['npm', '@prisma/adapter-pg']])('%s 의 %s 주 판만 제외한다', (eco, dep) => {
    expect(majorIgnored(eco, dep), `${eco} 블록에 ${dep} 주 판 제외가 없다`).toBe(true)
  })

  it('제외는 주 판뿐이다 — 부 · 수 판 제외가 없다', () => {
    for (const body of found.values()) expect(body).not.toMatch(/version-update:semver-(minor|patch)/)
  })
})

describe('CI 치명 검사 — ci.yml test 작업(13-288 ②)', () => {
  const lines = read('.github/workflows/ci.yml').split('\n')
  const runs = lines.map((l) => /^\s*(?:-\s*)?run:\s*(.+)$/.exec(l)?.[1]?.trim() ?? '').filter(Boolean)

  it('운영 의존의 치명 취약점에서 실패한다 — 무시 없이', () => {
    const gate = runs.filter((r) => /\bnpm audit\b/.test(r) && /--omit=dev/.test(r) && /--audit-level=critical/.test(r))
    expect(gate, '운영 치명 검사 단계가 없다').toHaveLength(1)
    expect(gate[0]).not.toMatch(/\|\||;|continue-on-error/)
  })

  it('치명 검사는 의존 설치 바로 뒤, 층 규칙 앞에 있다', () => {
    const at = (re: RegExp) => lines.findIndex((l) => re.test(l))
    const ci = at(/^\s*-\s*run:\s*npm ci\s*$/)
    const gate = at(/npm audit --omit=dev --audit-level=critical/)
    const arch = at(/npm run test:arch/)
    expect(ci).toBeGreaterThan(-1)
    expect(gate).toBeGreaterThan(ci)
    expect(arch).toBeGreaterThan(gate)
  })

  it('경고 단계는 실패하지 않는다', () => {
    const warn = runs.filter((r) => /\bnpm audit\b/.test(r) && !/--omit=dev/.test(r))
    expect(warn).toHaveLength(1)
    expect(warn[0]).toMatch(/\|\|\s*echo "::warning::/)
  })
})

describe('문서 — 05-operations · 증적 대응표', () => {
  it('05-operations 에 판 올림 절이 있고 설정 파일 · CI 기준을 적는다', () => {
    const ops = readDoc('docs/design/05-operations.md')
    const at = ops.indexOf('## 라이브러리 · 이미지 판 올림')
    expect(at, '05-operations "라이브러리 · 이미지 판 올림" 절이 없다').toBeGreaterThan(-1)
    const sec = ops.slice(at, ops.indexOf('\n## ', at + 1))
    expect(sec).toContain('.github/dependabot.yml')
    expect(sec).toContain('--omit=dev --audit-level=critical')
  })

  it('증적 대응표 2.10.8 에 K-ITAM 라이브러리 · 이미지 줄이 있다', () => {
    const map = read('docs/implementation/isms-evidence-map.md')
    expect(map).toMatch(/^\| 2\.10\.8 패치관리 — K-ITAM 라이브러리 · 이미지 \|.*dependabot\.yml/m)
  })
})
