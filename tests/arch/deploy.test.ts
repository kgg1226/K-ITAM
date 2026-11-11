import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

/**
 * 배포 파일의 규칙(step-9 "새 규칙과 그 가드"). 사람이 고치다 한 줄 빠뜨리면 운영에서야 드러나는 것들이다.
 *
 * - 운영 Compose 는 nginx 만 호스트 포트를 연다 — Docker 가 연 포트는 호스트 방화벽을 우회한다(08-cloud).
 * - nginx 설정에 05-operations "nginx 설정에서 중요한 줄" 세 줄이 그대로 있다 — 절대 규칙 8 의 전제다.
 * - 80번을 듣지 않는다(step-9 Q1).
 * - 워크플로가 앱 비밀을 쓰지 않는다 — 비밀은 EC2 의 .env 에만 있다.
 * - 헬스체크 경로가 공개 경로에 있다 — 배포가 로그인 없이 부른다.
 * - 운영 이미지에 테스트 도구와 그 아래 주인 없는 패키지가 들지 않고, Next 의 네이티브 바이너리는 남는다(review R-15).
 *
 * **판정하지 못한 입력은 위반이다**(07-pitfalls 56) — 파일이 없거나 서비스를 하나도 못 읽으면 빨갛다.
 */

const ROOT = process.cwd()
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8')

/** Compose 의 services 아래 서비스마다 `ports:` 를 가졌는지. YAML 라이브러리 없이 들여쓰기로 읽는다. */
function servicePorts(yml: string): Map<string, boolean> {
  const out = new Map<string, boolean>()
  let inServices = false
  let current: string | null = null
  for (const raw of yml.split('\n')) {
    const line = raw.replace(/#.*$/, '').replace(/\s+$/, '')
    if (!line) continue
    if (/^\S/.test(line)) { inServices = line === 'services:'; current = null; continue }
    if (!inServices) continue
    const svc = /^ {2}([\w-]+):$/.exec(line)
    if (svc) { current = svc[1]!; out.set(current, false); continue }
    if (current && /^ {4}ports:/.test(line)) out.set(current, true)
  }
  return out
}

describe('운영 Compose', () => {
  const yml = read('deploy/compose.yml')
  const ports = servicePorts(yml)

  it('서비스를 읽었다 — 다섯(nginx·app-blue·app-green·postgres·backup)', () => {
    expect([...ports.keys()].sort()).toEqual(['app-blue', 'app-green', 'backup', 'nginx', 'postgres'])
  })

  it('호스트 포트는 nginx 만 연다', () => {
    const others = [...ports].filter(([s, has]) => has && s !== 'nginx').map(([s]) => s)
    expect(others, `nginx 밖에서 ports: 를 연 서비스 — 지운다. 컨테이너끼리는 네트워크로 닿는다(08-cloud)`).toEqual([])
  })

  it('nginx 가 여는 포트는 443 하나다 — 80 은 열지 않는다(step-9 Q1)', () => {
    const block = yml.slice(yml.indexOf('  nginx:'), yml.indexOf('\n  app-blue:'))
    const published = [...block.matchAll(/-\s*"?(\d+):(\d+)"?/g)].map((m) => `${m[1]}:${m[2]}`)
    expect(published).toEqual(['443:443'])
  })
})

describe('nginx 설정', () => {
  const conf = read('deploy/nginx/templates/default.conf.template')
  const code = conf.split('\n').map((l) => l.replace(/#.*$/, '').trim()).filter(Boolean)
  const has = (re: RegExp) => code.some((l) => re.test(l))

  it('05-operations 의 세 줄이 있다 — X-Real-IP 덮어쓰기, X-Forwarded-For 비우기, 11m', () => {
    expect(has(/^proxy_set_header\s+X-Real-IP\s+\$remote_addr;$/), 'X-Real-IP $remote_addr 덮어쓰기가 없다 — 절대 규칙 8').toBe(true)
    expect(has(/^proxy_set_header\s+X-Forwarded-For\s+"";$/), 'X-Forwarded-For 비우기가 없다').toBe(true)
    expect(has(/^client_max_body_size\s+11m;$/), 'client_max_body_size 11m 이 없다 — 첨부 10MB(03-flows 16)').toBe(true)
  })

  it('80 을 듣지 않는다', () => {
    expect(code.filter((l) => /^listen\b/.test(l) && !/\b443\b/.test(l))).toEqual([])
  })

  it('X-Real-IP 를 다른 값으로 다시 정하는 줄이 없다', () => {
    expect(code.filter((l) => /X-Real-IP/i.test(l) && !/\$remote_addr;$/.test(l))).toEqual([])
  })
})

describe('워크플로', () => {
  const dir = join(ROOT, '.github/workflows')
  const files = existsSync(dir) ? readdirSync(dir).filter((f) => /\.ya?ml$/.test(f)) : []

  it('워크플로 파일을 읽었다', () => {
    expect(files.length).toBeGreaterThan(0)
  })

  /** 비밀이 아닌 저장소 변수만 쓴다. 늘리려면 이유를 적는다 — 지금은 없다. */
  const SECRETS_OK: Record<string, string> = {}

  it('앱 비밀을 쓰지 않는다 — secrets.* 는 허용 목록에 있는 것만', () => {
    const used = files.flatMap((f) =>
      [...readFileSync(join(dir, f), 'utf8').matchAll(/secrets\.([A-Za-z_][\w]*)/g)].map((m) => `${f}: ${m[1]}`))
    const bad = used.filter((u) => !(u.split(': ')[1]! in SECRETS_OK))
    expect(bad, '비밀은 EC2 의 .env 에만 둔다(05-operations "환경과 비밀"). 배포는 OIDC 로 역할을 받는다').toEqual([])
  })
})

describe('운영 이미지', () => {
  /**
   * `npm prune --omit=dev` 는 운영 의존성의 선택적 peer 를 지우지 못한다 — vitest(better-auth),
   * @playwright/test(next). 운영 이미지의 모든 패키지는 취약점 관리 대상이라 지운다(review R-15).
   * `tsx` 는 지우면 안 된다 — 복구 명령 둘이 그것으로 돈다.
   * 지우는 줄은 **빌드 단계**에 있어야 한다. 실행 단계에서 지우면 앞선 COPY 층에 파일이 그대로 남고,
   * 이미지 검사기는 모든 층을 읽는다.
   *
   * 다섯 아래에만 있던 하위(vite·rolldown·chai 등)는 `npm ls` 가 EXTRANEOUS(주인 없음)로 표시하는 것을
   * 골라 지운다 — 이름 목록이 낡지 않는다(review R-15 결정 다). `--omit=optional` 은 Next 의 네이티브
   * 바이너리까지 지워 Next 가 실행 중에 레지스트리에서 내려받게 하므로 금지다(07-pitfalls 65).
   * 이 글자 검사만으로는 지은 이미지의 내용을 알 수 없다. 그래서 Dockerfile 이 지은 뒤 스스로 세어 보고
   * 빌드를 멈추게 하고, 여기서는 그 검사 줄이 제자리에 있는지를 본다.
   *
   * Next 의 네이티브 바이너리는 gnu·musl 둘 다 깔린다(잠금 파일에 libc 가 없다). alpine 에서 읽히는 것은 musl 이고
   * gnu 는 읽히지도 않아 지운다(review R-15 결정 나). **gnu 를 지우는 줄과 musl 이 있는지 보는 검사는 같은 전제
   * (기반 이미지가 alpine)에 서 있다.** 기반 이미지만 glibc 로 바꾸면 앱이 읽을 바이너리가 없어지는데, musl 검사는
   * 그것을 잡지 못한다 — glibc 이미지에도 npm 이 musl 을 깐다(node:26-slim 실측). 그래서 전제를 여기서 본다.
   */
  const TEST_TOOLS = ['node_modules/vitest', 'node_modules/@vitest', 'node_modules/@playwright',
    'node_modules/playwright', 'node_modules/playwright-core']
  const lines = read('Dockerfile').replace(/\\\n/g, ' ').split('\n').map((l) => l.replace(/#.*$/, '').trim()).filter(Boolean)
  const pruneAt = lines.findIndex((l) => /npm prune --omit=dev/.test(l))
  const runtimeAt = lines.findIndex((l, i) => i > 0 && /^FROM\b/.test(l))
  const inBuild = (re: RegExp) => lines.findIndex((l, i) => i > pruneAt && i < runtimeAt && re.test(l))
  const removed = lines
    .map((l, i) => ({ l, i }))
    .filter(({ l, i }) => i > pruneAt && i < runtimeAt && /^RUN\b.*\brm -rf\b/.test(l))
    .flatMap(({ l }) => l.split(/\s+/))
  const fiveAt = inBuild(/^RUN\b.*\brm -rf\b.*node_modules\/vitest\b/)
  const extraneousAt = inBuild(/^RUN\b.*\bnpm ls\b.*--parseable\b.*\bEXTRANEOUS\b.*\brm -rf\b/)
  const recountAt = inBuild(/^RUN\b.*\bnpm ls\b.*--json\b.*extraneous:.*process\.exit\(1\)/)
  const swcAt = inBuild(/node_modules\/@next\/swc-linux-\*-musl\b.*\bexit 1\b/)
  /** `@next` 아래에서 이름으로 지워도 되는 것은 이것 하나다 — alpine 에서 읽히지 않는 gnu 판. */
  const UNREAD_GNU = 'node_modules/@next/swc-linux-*-gnu'
  const gnuAt = inBuild(/^RUN\b.*\brm -rf\b.*node_modules\/@next\/swc-linux-\*-gnu(\s|$)/)
  const froms = lines.filter((l) => /^FROM\b/.test(l))

  it('prune 뒤, 실행 단계로 옮기기 전에 테스트 도구 다섯 경로를 지운다', () => {
    expect(pruneAt, 'npm prune --omit=dev 를 찾지 못했다').toBeGreaterThan(-1)
    expect(runtimeAt, '실행 단계(두 번째 FROM)를 찾지 못했다').toBeGreaterThan(pruneAt)
    expect(TEST_TOOLS.filter((t) => !removed.includes(t)), '운영 이미지에 남는 테스트 도구').toEqual([])
  })

  it('tsx 와 Next 의 musl 바이너리는 지우지 않는다 — 복구 명령과 앱이 그것으로 돈다', () => {
    const bad = removed.filter((t) => /node_modules\/(tsx|esbuild|@esbuild|@next)\b/.test(t) && t !== UNREAD_GNU)
    expect(bad, `@next 아래에서 이름으로 지워도 되는 것은 ${UNREAD_GNU} 하나다`).toEqual([])
  })

  it('읽히지 않는 gnu 바이너리를 빌드 단계에서, musl 검사보다 앞에서 지운다(review R-15 결정 나)', () => {
    expect(gnuAt, `${UNREAD_GNU} 를 지우는 줄이 빌드 단계(prune 뒤, 두 번째 FROM 앞)에 없다`).toBeGreaterThan(-1)
    expect(swcAt, 'musl 검사가 gnu 를 지운 뒤에 있어야 한다 — 검사는 마지막 모습을 본다').toBeGreaterThan(gnuAt)
  })

  it('기반 이미지가 둘 다 alpine 이다 — gnu 를 지우는 줄과 musl 검사가 서 있는 전제', () => {
    expect(froms.length, 'FROM 을 둘(빌드·실행) 읽지 못했다').toBe(2)
    expect(
      froms.filter((f) => !/^FROM\s+\S+-alpine[\d.]*(\s|$)/.test(f)),
      'alpine 이 아닌 기반 이미지 — glibc 로 바꾸려면 Dockerfile 의 gnu 삭제와 musl 검사를 함께 뒤집고 이 가드도 고친다',
    ).toEqual([])
  })

  it('--omit=optional 을 쓰지 않는다 — Next 의 네이티브 바이너리가 optional 이다(07-pitfalls 65)', () => {
    expect(lines.filter((l) => /--omit[= ]optional\b/.test(l))).toEqual([])
  })

  it('다섯을 지운 뒤 주인 없는(EXTRANEOUS) 것을 골라 지운다 — 이름 목록 없이(review R-15)', () => {
    expect(fiveAt, '다섯 경로를 지우는 줄을 찾지 못했다').toBeGreaterThan(-1)
    expect(extraneousAt, 'EXTRANEOUS 를 골라 지우는 줄이 다섯을 지운 뒤, 빌드 단계 안에 없다').toBeGreaterThan(fiveAt)
  })

  it('지운 뒤 빌드를 멈추는 검사 둘이 있다 — 주인 없는 것 0건(다른 출력으로 다시 셈), Next 의 musl 바이너리', () => {
    expect(recountAt, 'JSON problems 로 다시 세어 실패시키는 줄이 지운 뒤에 없다').toBeGreaterThan(extraneousAt)
    expect(swcAt, '@next/swc-linux-*-musl 이 없으면 실패시키는 줄이 지운 뒤에 없다').toBeGreaterThan(extraneousAt)
  })
})

describe('헬스체크', () => {
  it('/api/health 는 공개 경로다 — 배포가 로그인 없이 부른다', () => {
    const proxy = read('proxy.ts')
    const line = proxy.split('\n').find((l) => /^const PUBLIC\s*=/.test(l)) ?? ''
    expect(line).toContain('\\/api\\/health$')
  })

  it('본문은 정해진 한 마디다 — 버전·커밋·오류 문구를 내보내지 않는다', () => {
    const route = read('app/api/health/route.ts')
    const bodies = [...route.matchAll(/new Response\(\s*'([^']*)'/g)].map((m) => m[1])
    expect(bodies.sort()).toEqual(['down', 'ok'])
    expect(route).not.toMatch(/process\.env|version|commit|err\.message|String\(e\)/i)
  })
})
