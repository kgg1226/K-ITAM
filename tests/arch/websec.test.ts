import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

/**
 * 자동 웹 점검 · 제품 보안 점검 기록(03-decisions 13-308, review R-261).
 *
 * - CI 의 test 작업이 빌드 뒤 `.github/scripts/websec.sh` 를 부른다 — 빠지면 변경마다 도는 점검이 조용히 사라진다.
 * - 도구 이미지는 판과 digest 로 고정하고, 그 판이 06-tech-choices "개발 도구" 줄과 같다.
 * - 예외 목록의 모든 줄에 규칙 번호와 이유가 있다.
 * - 판정(websec-gate.mjs judge)은 높은 위험이 예외 밖에 있으면, 이유 없는 예외가 있으면, 점검한 사이트가 없으면 실패한다.
 * - 제품 보안 점검 기록 문서가 있고, 증적 대응표가 그 문서를 가리킨다.
 *
 * **판정하지 못한 입력은 위반이다**(07-pitfalls 56) — 파일을 못 찾으면 빨갛다.
 */

const ROOT = process.cwd()
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8')

type Judge = (report: unknown, exceptions: string) => { ok: boolean; lines: string[]; errors: string[] }
type ReadExceptions = (text: string) => { rows: { pluginid: string; url: string; reason: string }[]; bad: number[] }
const gate = (await import(pathToFileURL(join(ROOT, '.github/scripts/websec-gate.mjs')).href)) as {
  judge: Judge
  readExceptions: ReadExceptions
}

const HEAD = '# 주석\npluginid\turl\treason\tadded\n'
const site = (alerts: unknown[]) => ({ site: [{ '@name': 'http://localhost:3000', alerts }] })
const alert = (pluginid: string, riskcode: string, uris: string[]) => ({
  pluginid,
  riskcode,
  name: `규칙 ${pluginid}`,
  instances: uris.map((uri) => ({ uri })),
})

describe('자동 웹 점검 — CI · 도구 판 고정(13-308)', () => {
  const ci = read('.github/workflows/ci.yml')
  const script = read('.github/scripts/websec.sh')

  it('test 작업이 빌드 뒤에 websec.sh 를 부른다', () => {
    const build = ci.indexOf('run: npm run build')
    const scan = ci.indexOf('bash .github/scripts/websec.sh')
    expect(build, '빌드 단계가 없다').toBeGreaterThan(0)
    expect(scan, 'CI 에 자동 웹 점검이 없다').toBeGreaterThan(build)
    expect(ci.slice(0, ci.indexOf('\n  gate:')).includes('bash .github/scripts/websec.sh'), 'test 작업 밖에 있다').toBe(true)
  })

  it('도구 이미지는 판과 digest 로 고정하고, 06-tech-choices 와 판이 같다', () => {
    const m = /ZAP_IMAGE='zaproxy\/zap-stable:(\d+\.\d+\.\d+)@sha256:[0-9a-f]{64}'/.exec(script)
    expect(m, 'websec.sh 의 도구 이미지가 판 + digest 로 고정되지 않았다').not.toBeNull()
    expect(read('docs/design/06-tech-choices.md')).toContain(`\`zaproxy/zap-stable\` ${m![1]}`)
    expect(script.match(/docker run /g)?.length, '도구를 부르는 곳은 한 곳').toBe(1)
    expect(script, '공격 점검(zap-full-scan)으로 변경하지 않는다 — 수동 점검만').not.toMatch(/zap-full-scan|zap-api-scan/)
  })

  it('예외 목록의 모든 줄에 규칙 번호와 이유가 있다', () => {
    const { bad } = gate.readExceptions(read('.github/websec/exceptions.tsv'))
    expect(bad, '이유가 빈 예외 줄(번호)').toEqual([])
  })
})

describe('자동 웹 점검 — 판정(websec-gate judge)', () => {
  it('높은 위험이 없으면 통과하고 건수를 적는다', () => {
    const r = gate.judge(site([alert('10038', '2', ['http://localhost:3000/'])]), HEAD)
    expect(r.ok).toBe(true)
    expect(r.lines[0]).toContain('높음 0 · 중간 1')
  })

  it('높은 위험이 예외 밖에 있으면 실패한다', () => {
    const r = gate.judge(site([alert('40012', '3', ['http://localhost:3000/a'])]), HEAD)
    expect(r.ok).toBe(false)
    expect(r.errors.join('\n')).toContain('[40012]')
  })

  it('예외(규칙 번호 + 주소 정규식)로 덮인 주소만 통과시킨다', () => {
    const ex = `${HEAD}40012\t/a$\t오탐 — 테스트용 이유\t2026-12-22\n`
    expect(gate.judge(site([alert('40012', '3', ['http://localhost:3000/a'])]), ex).ok).toBe(true)
    expect(gate.judge(site([alert('40012', '3', ['http://localhost:3000/a', 'http://localhost:3000/b'])]), ex).ok).toBe(false)
  })

  it('주소 칸이 빈 예외는 그 규칙의 모든 주소를 덮는다', () => {
    const ex = `${HEAD}40012\t\t오탐 — 테스트용 이유\t2026-12-22\n`
    expect(gate.judge(site([alert('40012', '3', ['http://localhost:3000/a', 'http://localhost:3000/b'])]), ex).ok).toBe(true)
  })

  it('주소가 하나도 없는 높은 위험은 예외로 덮을 수 없다', () => {
    const ex = `${HEAD}40012\t\t오탐 — 테스트용 이유\t2026-12-22\n`
    expect(gate.judge(site([alert('40012', '3', [])]), ex).ok).toBe(false)
  })

  it('이유가 빈 예외 줄이 있으면 실패한다', () => {
    const r = gate.judge(site([]), `${HEAD}40012\t/a$\t\t2026-12-22\n`)
    expect(r.ok).toBe(false)
    expect(r.errors[0]).toContain('이유가 비었습니다')
  })

  it('점검한 사이트가 없으면 실패한다 — 서버가 뜨지 않은 점검은 통과가 아니다', () => {
    expect(gate.judge({ site: [] }, HEAD).ok).toBe(false)
    expect(gate.judge({}, HEAD).ok).toBe(false)
  })
})

describe('제품 보안 점검 기록(13-308)', () => {
  it('기록 문서에 주기 · 점검 기록 표 · 다음 예정이 있다', () => {
    const p = 'docs/implementation/security-check.md'
    expect(existsSync(join(ROOT, p)), p).toBe(true)
    const doc = read(p)
    expect(doc).toContain('운영 배포 전 1회 · 이후 매년 1회')
    expect(doc).toMatch(/\| 점검 \| 일자 \| 대상 버전\(커밋\) \| 지적 \| 조치 \| 보고서 요지 \|/)
    expect(doc).toContain('**다음 예정**')
  })

  it('증적 대응표가 기록 문서를 가리킨다', () => {
    expect(read('docs/implementation/isms-evidence-map.md')).toContain('docs/implementation/security-check.md')
  })
})
