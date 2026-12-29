import { describe, expect, it } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, utimesSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'

/**
 * 배포 파일의 규칙(step-9 "새 규칙과 그 가드"). 사람이 고치다 한 줄 빠뜨리면 운영에서야 드러나는 것들이다.
 *
 * - 운영 Compose 는 nginx 만 호스트 포트를 연다 — Docker 가 연 포트는 호스트 방화벽을 우회한다(08-cloud).
 * - 운영 Compose 의 모든 서비스에 로그 크기 상한이 있다 — 없으면 컨테이너 로그가 디스크를 채운다(05-operations "로그 보관", review R-210).
 * - nginx 설정에 05-operations "nginx 설정에서 중요한 줄" 세 줄이 그대로 있다 — 절대 규칙 8 의 전제다.
 * - 80번을 듣지 않는다(step-9 Q1).
 * - 워크플로가 앱 비밀을 쓰지 않는다 — 비밀은 EC2 의 .env 에만 있다.
 * - 헬스체크 경로가 공개 경로에 있다 — 배포가 로그인 없이 부른다.
 * - deploy/ 아래 스크립트 · 설정이 지운 사내 CA 루트 인증서를 가리키지 않는다 — 헬스 확인은 서버 OS 의 기본 신뢰 저장소로 한다(13-335, review R-283).
 * - 운영 이미지에 테스트 도구와 그 아래 주인 없는 패키지가 들지 않고, Next 의 네이티브 바이너리는 남는다(review R-15).
 * - 운영 이미지에 제3자 라이선스 고지 파일이 들고, 운영에서 쓰지 않는 elkjs 는 지운다(13-295 · 리뷰 R-249).
 * - 배포가 끝나면 지난 이미지를 지운다. 남길 것은 상태 파일의 두 벌로 정하고, 판정할 수 없으면 지우지 않는다(review R-16).
 * - 문서만 바뀐 푸시는 배포하지 않는다. 판정할 수 없으면 배포한다(review R-17). 판정의 동작은 tests/app/release-gate.test.ts 가 본다.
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

/**
 * 서비스마다 로그 크기 상한(`logging: *logging`)을 가졌는지, 그리고 그 앵커가 상한을 실제로 거는지.
 * 앵커 값이 바뀌면 05-operations "로그 보관" 표도 함께 고친다.
 */
function serviceLogging(yml: string): { perService: Map<string, boolean>; anchor: { driver?: string; size?: string; files?: string } } {
  const perService = new Map<string, boolean>()
  let inServices = false
  let current: string | null = null
  for (const raw of yml.split('\n')) {
    const line = raw.replace(/#.*$/, '').replace(/\s+$/, '')
    if (!line) continue
    if (/^\S/.test(line)) { inServices = line === 'services:'; current = null; continue }
    if (!inServices) continue
    const svc = /^ {2}([\w-]+):$/.exec(line)
    if (svc) { current = svc[1]!; perService.set(current, false); continue }
    if (current && /^ {4}logging: \*logging$/.test(line)) perService.set(current, true)
  }
  const start = yml.indexOf('x-logging: &logging')
  const block = start < 0 ? '' : yml.slice(start, yml.indexOf('\n\n', start) < 0 ? undefined : yml.indexOf('\n\n', start))
  const pick = (re: RegExp) => re.exec(block)?.[1]
  return {
    perService,
    anchor: { driver: pick(/driver:\s*(\S+)/), size: pick(/max-size:\s*"?([^"\s]+)"?/), files: pick(/max-file:\s*"?([^"\s]+)"?/) },
  }
}

describe('운영 Compose — 로그 크기 상한(review R-210)', () => {
  const yml = read('deploy/compose.yml')

  it('앵커가 json-file 에 크기 · 개수 상한을 건다 — 10m × 5(05-operations "로그 보관")', () => {
    expect(serviceLogging(yml).anchor).toEqual({ driver: 'json-file', size: '10m', files: '5' })
  })

  it('모든 서비스에 상한이 있다 — 새 서비스를 더할 때 빠뜨리지 않게', () => {
    const { perService } = serviceLogging(yml)
    expect(perService.size, '서비스를 하나도 읽지 못했다').toBeGreaterThan(0)
    const missing = [...perService].filter(([, has]) => !has).map(([s]) => s)
    expect(missing, '`logging: *logging` 이 없는 서비스 — 적는다').toEqual([])
  })

  it('한 서비스에서 상한을 지우면 이 검사가 잡는다', () => {
    const broken = yml.replace(/(\n {2}nginx:\n(?: {4}.*\n)*?) {4}logging: \*logging\n/, '$1')
    expect(broken).not.toEqual(yml)
    const missing = [...serviceLogging(broken).perService].filter(([, has]) => !has).map(([s]) => s)
    expect(missing).toEqual(['nginx'])
  })

  it('앵커에서 상한을 지우면 이 검사가 잡는다', () => {
    const broken = yml.replace(/\n {4}max-size:.*/, '')
    expect(serviceLogging(broken).anchor.size).toBeUndefined()
  })
})

describe('운영 Compose', () => {
  const yml = read('deploy/compose.yml')
  const ports = servicePorts(yml)

  it('서비스를 읽었다 — 여섯(nginx·acme·app-blue·app-green·postgres·backup)', () => {
    expect([...ports.keys()].sort()).toEqual(['acme', 'app-blue', 'app-green', 'backup', 'nginx', 'postgres'])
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

  it('HSTS 1년 — includeSubDomains · preload 없음, location 에 add_header 가 없어 상속이 끊기지 않는다(13-269)', () => {
    expect(code.filter((l) => /Strict-Transport-Security/i.test(l))).toEqual(['add_header Strict-Transport-Security "max-age=31536000" always;'])
    const locations = conf.split(/\n\s*location\b/).slice(1).map((b) => b.slice(0, b.indexOf('\n    }')))
    expect(locations.length).toBeGreaterThan(0)
    expect(locations.filter((b) => /^\s*add_header\b/m.test(b.replace(/#.*$/gm, '')))).toEqual([])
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

  /** 비밀이 아닌 저장소 변수만 쓴다. 늘리려면 이유를 적는다. */
  const SECRETS_OK: Record<string, string> = {
    // 앱 비밀이 아니다 — 공개 저장소에 적을 수 없는 사람 이름 검사 목록. names.yml 만 읽는다(03-decisions 13-297 · 리뷰 R-250)
    BLOCKED_NAMES: 'names.yml',
  }

  it('앱 비밀을 쓰지 않는다 — secrets.* 는 허용 목록에 있는 것만', () => {
    const used = files.flatMap((f) =>
      [...readFileSync(join(dir, f), 'utf8').matchAll(/secrets\.([A-Za-z_][\w]*)/g)].map((m) => `${f}: ${m[1]}`))
    const bad = used.filter((u) => { const [f, n] = u.split(': '); return SECRETS_OK[n!] !== f })
    expect(bad, '비밀은 EC2 의 .env 에만 둔다(05-operations "환경과 비밀"). 배포는 OIDC 로 역할을 받는다').toEqual([])
  })

  /**
   * 같은 액션은 모든 워크플로에서 같은 주 판을 쓴다(R-335). 판 올림 PR 이 한 파일만 올리면 다른 파일에
   * 지원이 끝난 판(예: Node 20 용 v4)이 남는다.
   */
  it('같은 액션의 주 판이 파일마다 같다', () => {
    const seen = new Map<string, Set<string>>()
    for (const f of files) {
      const text = readFileSync(join(dir, f), 'utf8').split('\n').map((l) => l.replace(/(^|\s)#.*$/, '')).join('\n')
      for (const m of text.matchAll(/\buses:\s*([\w.-]+\/[\w.-]+)@v?(\d+)/g)) {
        const key = m[1]!
        if (!seen.has(key)) seen.set(key, new Set())
        seen.get(key)!.add(`${f}@v${m[2]}`)
      }
    }
    expect(seen.size, '액션을 읽지 못했다').toBeGreaterThan(0)
    const mixed = [...seen].filter(([, v]) => new Set([...v].map((x) => x.split('@')[1])).size > 1)
      .map(([k, v]) => `${k}: ${[...v].sort().join(' · ')}`)
    expect(mixed, '주 판이 다른 액션').toEqual([])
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

  it('제3자 라이선스 고지 — prune 앞에서 목록을 만들고, 정리가 끝난 뒤 elkjs 를 지우고 고지 스크립트가 지운 것을 뺀다(13-295 · 리뷰 R-249)', () => {
    // npm sbom 은 잠금 파일에 있는데 폴더가 없는 패키지가 있으면 멈춘다 — prune 뒤에는 dev 의존성이 모두 그렇다.
    // elkjs(EPL-2.0)는 Prisma Studio 만 쓴다. @prisma/studio-core 는 Prisma CLI 가 시작할 때 불러와 남긴다.
    const pruneLine = lines[pruneAt]!
    expect(pruneLine.search(/npm sbom --omit=dev --sbom-format spdx\b/), 'npm sbom 이 prune 과 같은 RUN 에서 prune 앞에 있어야 한다')
      .toBeGreaterThan(-1)
    expect(pruneLine.search(/npm sbom/)).toBeLessThan(pruneLine.search(/npm prune/))
    const elkAt = inBuild(/^RUN\b.*\brm -rf node_modules\/elkjs(\s|$)/)
    const noticesAt = inBuild(/^RUN\b.*scripts\/third-party-notices\.ts\b/)
    expect(elkAt, 'elkjs 를 지우는 줄이 정리 검사 뒤 빌드 단계에 없다').toBeGreaterThan(swcAt)
    expect(noticesAt, '고지 스크립트가 elkjs 를 지운 같은 RUN 에서 그 뒤에 돌아야 한다').toBe(elkAt)
    expect(lines[elkAt]!.search(/rm -rf node_modules\/elkjs/)).toBeLessThan(lines[elkAt]!.search(/third-party-notices/))
    expect(removed.filter((t) => /node_modules\/@prisma\b/.test(t)), '@prisma 아래는 지우지 않는다').toEqual([])
  })

  it('지운 뒤 빌드를 멈추는 검사 둘이 있다 — 주인 없는 것 0건(다른 출력으로 다시 셈), Next 의 musl 바이너리', () => {
    expect(recountAt, 'JSON problems 로 다시 세어 실패시키는 줄이 지운 뒤에 없다').toBeGreaterThan(extraneousAt)
    expect(swcAt, '@next/swc-linux-*-musl 이 없으면 실패시키는 줄이 지운 뒤에 없다').toBeGreaterThan(extraneousAt)
  })
})

describe('공개 버전 — .github/scripts/publish-release.sh (05-operations "버전 내기와 업데이트 확인", 13-315 · 리뷰 R-267)', () => {
  /**
   * 가짜 gh · docker 로 스크립트를 실제로 돌린다. 가짜는 받은 인자를 기록 파일에 적고, `gh api …/git/ref/tags/…` 는
   * TAG_EXISTS=1 이면 성공(태그 있음)한다. 토큰은 인자에 실리지 않고 표준 입력으로만 가야 한다.
   */
  const SHA = '9f3c2e1aa0b1c2d3e4f5061728394a5b6c7d8e9f'
  const run = (o: { version?: string; notes?: string | null; tagExists?: boolean; sha?: string } = {}) => {
    const dir = mkdtempSync(join(tmpdir(), 'publish-'))
    const bin = mkdtempSync(join(tmpdir(), 'publish-bin-'))
    const logf = join(dir, 'calls.log')
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'x', version: o.version ?? '0.2.0' }))
    if (o.notes !== null) {
      mkdirSync(join(dir, 'docs/releases'), { recursive: true })
      writeFileSync(join(dir, `docs/releases/v${o.version ?? '0.2.0'}.md`), o.notes ?? '<!-- k-itam:security -->\n# v0.2.0 업데이트 내역\n')
    }
    writeFileSync(join(bin, 'gh'), `#!/bin/sh\necho "gh $*" >> ${logf}\ncase "$*" in *git/ref/tags/*) [ "$TAG_EXISTS" = 1 ] && exit 0; exit 1 ;; esac\nexit 0\n`, { mode: 0o755 })
    writeFileSync(join(bin, 'docker'), `#!/bin/sh\necho "docker $*" >> ${logf}\ncase "$1" in login) echo "stdin $(cat)" >> ${logf} ;; esac\nexit 0\n`, { mode: 0o755 })
    const r = spawnSync('bash', [join(ROOT, '.github/scripts/publish-release.sh')], {
      cwd: dir, encoding: 'utf8',
      env: { PATH: `${bin}:${process.env.PATH}`, GITHUB_REPOSITORY: 'Example-Org/K-ITAM', GITHUB_SHA: o.sha ?? SHA, GITHUB_ACTOR: 'ci-bot', GH_TOKEN: 'tok-example', TAG_EXISTS: o.tagExists ? '1' : '0' } as unknown as NodeJS.ProcessEnv,
    })
    const calls = existsSync(logf) ? readFileSync(logf, 'utf8').trim().split('\n') : []
    return { status: r.status, out: r.stdout + r.stderr, calls }
  }

  it('태그가 없으면 이미지(커밋 라벨) → 올리기 → 릴리스 순서, 이미지 이름은 소문자 · 버전 태그', () => {
    const r = run()
    expect(r.status, r.out).toBe(0)
    const build = r.calls.findIndex((c) => c.startsWith('docker build'))
    const push = r.calls.findIndex((c) => c === 'docker push ghcr.io/example-org/k-itam:v0.2.0')
    const rel = r.calls.findIndex((c) => c.startsWith('gh api -X POST repos/Example-Org/K-ITAM/releases'))
    expect(build).toBeGreaterThan(-1)
    expect(r.calls[build]).toContain(`--label org.opencontainers.image.revision=${SHA}`)
    expect(r.calls[build]).toContain('-t ghcr.io/example-org/k-itam:v0.2.0')
    expect(push).toBeGreaterThan(build)
    expect(rel).toBeGreaterThan(push)
    expect(r.calls[rel]).toContain('tag_name=v0.2.0')
    expect(r.calls[rel]).toContain(`target_commitish=${SHA}`)
    expect(r.calls[rel]).toContain('body=@docs/releases/v0.2.0.md')
  })

  it('토큰은 명령 인자에 싣지 않는다 — docker login 은 표준 입력으로', () => {
    const r = run()
    expect(r.calls.filter((c) => !c.startsWith('stdin')).some((c) => c.includes('tok-example'))).toBe(false)
    expect(r.calls).toContain('stdin tok-example')
    expect(r.calls.find((c) => c.startsWith('docker login'))).toBe('docker login ghcr.io -u ci-bot --password-stdin')
  })

  it('이미 낸 버전이면 아무것도 하지 않는다 — 버전을 올리지 않은 병합', () => {
    const r = run({ tagExists: true })
    expect(r.status).toBe(0)
    expect(r.calls.filter((c) => c.startsWith('docker') || c.includes('-X POST'))).toEqual([])
  })

  it('업데이트 내역 파일이 없으면 실패해 알린다 — 이미지 · 릴리스를 만들지 않는다', () => {
    const r = run({ notes: null })
    expect(r.status).toBe(1)
    expect(r.out).toContain('docs/releases/v0.2.0.md')
    expect(r.calls.filter((c) => c.startsWith('docker') || c.includes('-X POST'))).toEqual([])
  })

  it('버전 · 커밋 꼴이 아니면 멈춘다', () => {
    expect(run({ version: '0.2.0-beta' }).status).toBe(1)
    expect(run({ version: '0.2' }).status).toBe(1)
    expect(run({ sha: 'x;rm' }).status).toBe(1)
  })

  it('CI publish 작업 — main 푸시 · PUBLISH_RELEASE 일 때만, 쓰기 권한은 이 작업에만, 토큰은 github.token', () => {
    const yml = read('.github/workflows/ci.yml')
    const at = yml.indexOf('\n  publish:\n')
    expect(at).toBeGreaterThan(-1)
    const end = yml.indexOf('\n  gate:\n', at)
    const job = yml.slice(at, end)
    expect(job, '단위 · 화면 테스트가 통과하기 전에 공개한다').toMatch(/needs: \[test, e2e\]\n/)
    expect(job).toContain("if: github.event_name == 'push' && github.ref == 'refs/heads/main' && vars.PUBLISH_RELEASE == 'true'")
    expect(job).toMatch(/contents: write/)
    expect(job).toMatch(/packages: write/)
    expect(job).toContain('GH_TOKEN: ${{ github.token }}')
    expect(job).toContain('run: bash .github/scripts/publish-release.sh')
    // 다른 작업 · 파일 머리의 권한은 읽기 그대로
    const rest = yml.slice(0, at) + yml.slice(end)
    expect(rest).not.toMatch(/contents: write|packages: write/)
  })
})

describe('워크플로 — 문서만 바뀐 푸시는 배포하지 않는다', () => {
  /**
   * 05-operations "배포" 의 분기다(review R-17). 리뷰 문서와 결정 기록은 main 에 자주 올라온다. 그때마다 배포하면
   * 동작이 같은 이미지가 저장소의 세 자리를 채워 되돌릴 이미지가 밀려난다.
   * 여기서는 그 분기가 ci.yml 에 **제자리에 붙어 있는지**를 본다. 분기를 지우면 조용히 예전처럼 매번 배포한다.
   * 판정이 맞는지(문서의 범위·푸시 전체·판정할 수 없으면 배포)는 스크립트를 실제로 돌리는 tests/app/release-gate.test.ts 가 본다.
   */
  const yml = read('.github/workflows/ci.yml')
  const all = yml.split('\n').map((l) => l.replace(/(^|\s)#.*$/, '').replace(/\s+$/, ''))
  /** jobs 아래 한 작업의 줄들. YAML 라이브러리 없이 들여쓰기로 읽는다. */
  const job = (name: string): string[] => {
    const at = all.findIndex((l) => l === `  ${name}:`)
    if (at < 0) return []
    const next = all.findIndex((l, i) => i > at && /^ {2}[\w-]+:$/.test(l))
    return all.slice(at + 1, next < 0 ? undefined : next).filter(Boolean)
  }
  /** `if:` 값. 여러 줄(`>-`)이면 이어 붙인다. */
  const cond = (lines: string[]): string => {
    const at = lines.findIndex((l) => /^ {4}if:/.test(l))
    if (at < 0) return ''
    const rest = lines.slice(at + 1)
    const stop = rest.findIndex((l) => /^ {4}\S/.test(l))
    return [lines[at]!.replace(/^ {4}if:\s*(>-)?/, ''), ...rest.slice(0, stop < 0 ? undefined : stop)].join(' ').replace(/\s+/g, ' ').trim()
  }
  const gate = job('gate')
  const release = job('release')
  const script = read('.github/scripts/release-gate.sh').split('\n').map((l) => l.replace(/(^|\s)#.*$/, '').trimEnd()).filter(Boolean)

  it('작업 넷을 읽었다 — test · e2e · gate · release', () => {
    expect(job('test').length, 'test 작업을 읽지 못했다').toBeGreaterThan(0)
    expect(job('e2e').length, 'e2e 작업이 없다 — 화면 테스트를 아무도 돌리지 않게 된다(13-379)').toBeGreaterThan(0)
    expect(gate.length, 'gate 작업이 없다 — 문서만 변경된 푸시도 배포하게 된다').toBeGreaterThan(0)
    expect(release.length, 'release 작업을 읽지 못했다').toBeGreaterThan(0)
  })

  it('gate 는 푸시 전체를 판정 스크립트에 넘긴다 — 푸시 전 머리·푸시 후 머리, 이력을 다 받아 와서', () => {
    const text = gate.join('\n')
    expect(text, '이력을 다 받아 오지 않으면 푸시 전 머리가 없어 늘 "판정할 수 없다" 가 된다').toMatch(/fetch-depth:\s*0\b/)
    expect(text).toMatch(/BEFORE:\s*\$\{\{\s*github\.event\.before\s*\}\}/)
    expect(text).toMatch(/AFTER:\s*\$\{\{\s*github\.sha\s*\}\}/)
    expect(text).toMatch(/run:\s*bash \.github\/scripts\/release-gate\.sh "\$BEFORE" "\$AFTER"/)
    expect(text).toMatch(/deploy:\s*\$\{\{\s*steps\.decide\.outputs\.deploy\s*\}\}/)
  })

  it('release 는 gate 의 답을 조건으로 건다 — "문서만" 일 때만 건너뛴다', () => {
    expect(release.find((l) => /^ {4}needs:/.test(l)) ?? '', 'release 가 gate 를 기다리지 않는다').toMatch(/\bgate\b/)
    const c = cond(release)
    expect(c, "조건에 gate 의 답이 없다 — 문서만 변경된 푸시도 배포한다").toContain("needs.gate.outputs.deploy != 'false'")
    expect(c, "'true' 일 때만 배포하게 걸면, gate 가 답을 내지 못했을 때 배포를 건너뛴다(판정할 수 없으면 배포한다)").not.toMatch(/needs\.gate\.outputs\.deploy\s*==/)
    expect(c, 'gate 가 실패해도 배포하려면 success() 에 기대지 않아야 한다').toContain('!cancelled()')
    expect(c, '테스트가 실패하면 배포하지 않는다').toContain("needs.test.result == 'success'")
    expect(c, '화면 테스트가 실패하면 배포하지 않는다(13-379)').toContain("needs.e2e.result == 'success'")
    expect(c).toContain("github.ref == 'refs/heads/main'")
  })

  it('테스트·빌드는 문서만 바뀐 푸시에서도 돈다 — 워크플로를 경로로 거르지 않는다', () => {
    expect(all.filter((l) => /^\s*paths(-ignore)?:/.test(l))).toEqual([])
    expect(cond(job('test')), 'test 작업에 조건이 붙었다').toBe('')
    expect(cond(job('e2e')), 'e2e 작업에 조건이 붙었다').toBe('')
  })

  it('화면 테스트는 전체를 빠짐없이 돌리고, 실패를 숨기지 않는다(13-379)', () => {
    const e2e = job('e2e')
    const shards = /shard: \[([\d, ]+)\]/.exec(e2e.join('\n'))?.[1]?.split(',').map((n) => Number(n.trim())) ?? []
    expect(shards.length, '나눈 수를 읽지 못했다').toBeGreaterThan(0)
    expect(shards).toEqual(shards.map((_, i) => i + 1))
    const runs = e2e.filter((l) => /playwright test\b/.test(l)).map((l) => l.trim())
    expect(runs, '나눈 수와 --shard 의 분모가 다르면 돌지 않는 테스트가 생긴다').toEqual([`run: npx playwright test --shard=\${{ matrix.shard }}/${shards.length}`])
    expect(e2e.filter((l) => /continue-on-error|--retries/.test(l))).toEqual([])
    const config = read('playwright.config.ts')
    expect(config, 'test.only 가 남으면 나머지를 돌리지 않고 통과한다').toContain('forbidOnly: !!process.env.CI')
    expect(config, '자동으로 다시 돌리면 가끔 실패하는 테스트가 숨는다').not.toMatch(/\bretries:/)
  })

  it('판정 스크립트 — "배포하지 않는다" 는 한 곳에서만 나오고, 이름 바꾸기를 따라가지 않는다', () => {
    expect(script.filter((l) => /\bdecide false\b/.test(l)).length, '"배포하지 않는다" 가 나오는 곳').toBe(1)
    expect(script.some((l) => /git diff\b.*--no-renames\b.*--name-only\b.*"\$before" "\$after"/.test(l)), '푸시 전·후 머리를 --no-renames 로 비교하지 않는다').toBe(true)
    expect(script.some((l) => /^\s*docs\/\* \| \*\.md\) ;;$/.test(l)), '문서의 범위(docs/** 와 *.md)가 바뀌었다 — 05-operations "배포" 를 먼저 고친다').toBe(true)
    expect(script.filter((l) => /^\s*exit\s+[1-9]/.test(l)), '실패로 끝나면 gate 가 답을 내지 못한다').toEqual([])
  })

  /**
   * 새 액션(외부 의존)을 더하지 않는다. 더하려면 06-tech-choices 를 먼저 거친다.
   * 판(`@v4`)은 보지 않고 이름만 본다 — 판 올림은 주 1회 판 올림 PR 이 맡는다(05-operations "라이브러리 · 이미지 판 올림", 13-288).
   */
  const ACTIONS_OK = ['actions/checkout', 'actions/setup-node', 'aws-actions/configure-aws-credentials', 'aws-actions/amazon-ecr-login']

  it('쓰는 액션은 넷뿐이다', () => {
    const used = [...new Set(all.flatMap((l) => [.../\buses:\s*(\S+)/.exec(l)?.slice(1) ?? []]))].sort()
    expect(used.filter((u) => !/@\S+$/.test(u)), '판 없이 쓴 액션').toEqual([])
    expect(used.filter((u) => !ACTIONS_OK.includes(u.split('@')[0])), '새 액션 — 06-tech-choices 를 먼저 고친다').toEqual([])
    expect(used.length).toBeGreaterThan(0)
  })
})

describe('배포 스크립트 — 지난 이미지 정리', () => {
  /**
   * 배포마다 서버에 app 층이 936MB 씩 쌓인다. 배포가 끝나면 요청을 받는 벌의 이미지와 멈춰 둔 벌의 이미지,
   * 둘만 남기고 지운다(review R-16, 05-operations "배포").
   * 잘못 지우면 되돌릴 이미지가 사라지므로, 지키는 것은 넷이다 — 남길 것은 상태 파일로 정한다 · 둘 가운데 하나라도
   * 읽지 못하면 지우지 않는다(07-pitfalls 56) · 통째로 지우는 명령을 쓰지 않는다 · 정리가 실패해도 배포는 성공이다.
   */
  const SCRIPTS = ['deploy/deploy.sh', 'deploy/restore.sh', '.github/workflows/ci.yml']
  const code = (p: string) => read(p).split('\n').map((l) => l.replace(/(^|\s)#.*$/, '').trimEnd())
  const lines = code('deploy/deploy.sh')
  const start = lines.findIndex((l) => /^prune_old_images\(\)\s*\{/.test(l))
  const end = lines.findIndex((l, i) => i > start && l === '}')
  const body = start > -1 && end > start ? lines.slice(start + 1, end) : []
  const emptyCheckAt = body.findIndex((l) => /^\s*if \[ -z "\$blue" \] \|\| \[ -z "\$green" \]; then$/.test(l))
  const removeAt = body.findIndex((l) => /\bdocker image rm\b/.test(l))
  const calls = lines.map((l, i) => ({ l, i })).filter(({ l }) => /^prune_old_images\b(?!\()/.test(l))
  const doneAt = lines.findIndex((l) => /^setstate ACTIVE "\$NEXT"$/.test(l))

  it('정리 함수를 읽었다', () => {
    expect(start, 'deploy.sh 에서 prune_old_images() 를 찾지 못했다').toBeGreaterThan(-1)
    expect(body.length, 'prune_old_images() 의 몸통을 읽지 못했다').toBeGreaterThan(0)
  })

  it('남길 것을 상태 파일에 적힌 두 벌의 이미지로 정한다', () => {
    const joined = body.join('\n')
    expect(joined).toMatch(/blue=\$\(envval BLUE_IMAGE "\$STATE"\)/)
    expect(joined).toMatch(/green=\$\(envval GREEN_IMAGE "\$STATE"\)/)
    expect(joined, '지우기에서 두 벌의 이미지를 빼는 줄이 없다').toMatch(/case "\$img" in "\$blue"\|"\$green"/)
  })

  it('둘 가운데 하나라도 비어 있으면 지우지 않고 경보를 낸다 — 지우는 줄보다 앞에서', () => {
    expect(emptyCheckAt, '두 값이 비었는지 보는 줄이 없다').toBeGreaterThan(-1)
    expect(removeAt, '지우는 줄(docker image rm)이 없다').toBeGreaterThan(emptyCheckAt)
    const guard = body.slice(emptyCheckAt + 1, body.findIndex((l, i) => i > emptyCheckAt && /^\s*fi$/.test(l)))
    expect(guard.some((l) => /^\s*alert\b/.test(l)), '비어 있을 때 경보를 내지 않는다').toBe(true)
    expect(guard.some((l) => /^\s*return 0$/.test(l)), '비어 있을 때 지우기 전에 돌아가지 않는다').toBe(true)
  })

  it('통째로 지우는 명령을 쓰지 않는다 · 강제로 지우지 않는다', () => {
    const bad = SCRIPTS.flatMap((p) => code(p)
      .filter((l) => /\bdocker\s+(image|system|builder|container|volume)\s+prune\b|\bdocker\s+rmi\b|\bimage\s+rm\s+(-f|--force)\b/.test(l))
      .map((l) => `${p}: ${l.trim()}`))
    expect(bad, '이름을 대지 않고 지우면 backup·nginx·postgres 이미지와 되돌릴 이미지까지 지운다').toEqual([])
  })

  it('배포가 끝난 뒤에 한 번만 부르고, 정리가 실패해도 배포를 실패로 만들지 않는다', () => {
    expect(doneAt, '배포가 끝났다고 적는 줄(setstate ACTIVE)을 찾지 못했다').toBeGreaterThan(-1)
    expect(calls.length, 'prune_old_images 를 부르는 곳').toBe(1)
    expect(calls[0]!.i, '배포가 끝나기 전에 지우면 실패한 배포가 되돌릴 이미지를 지운다').toBeGreaterThan(doneAt)
    expect(calls[0]!.l, '`|| alert …` 가 없으면 정리 실패가 배포 실패가 된다').toMatch(/^prune_old_images \|\| alert /)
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

describe('사내 CA 흔적 — 공인 인증서로 바뀐 뒤(2026-12-16 13-243, 13-335 · review R-283)', () => {
  /** deploy/ 아래 파일 전부(README 제외). 서버에는 사내 CA 루트 인증서가 없으므로 스크립트 · 설정이 그것을 가리키면 배포가 운영에서야 멈춘다. */
  function deployFiles(dir = 'deploy'): string[] {
    const out: string[] = []
    for (const e of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
      const p = `${dir}/${e.name}`
      if (e.isDirectory()) out.push(...deployFiles(p))
      else if (e.isFile() && e.name !== 'README.md') out.push(p)
    }
    return out
  }
  const LEFTOVER = /root\.crt|deploy\/ca\b/

  it('deploy/ 아래 파일을 읽었다 — 배포 스크립트와 nginx 설정이 들어 있다', () => {
    const files = deployFiles()
    expect(files).toContain('deploy/deploy.sh')
    expect(files).toContain('deploy/nginx/templates/default.conf.template')
  })

  it('README 를 뺀 deploy/ 파일이 root.crt · deploy/ca 를 가리키지 않는다', () => {
    const hits = deployFiles().filter((f) => LEFTOVER.test(read(f))).sort()
    expect(hits, `사내 CA 흔적이 남은 파일: ${hits.join(', ')} — 공인 인증서는 서버 OS 의 기본 신뢰 저장소로 검증한다(13-335)`).toEqual([])
  })

  it('예전 헬스 확인 줄을 되살리면 이 검사가 잡는다', () => {
    expect(LEFTOVER.test('curl --cacert certs/root.crt https://example.com/api/health')).toBe(true)
    expect(LEFTOVER.test('cp -r deploy/ca /srv/ledger/')).toBe(true)
    expect(LEFTOVER.test('curl --resolve "$host:443:127.0.0.1" https://example.com/api/health')).toBe(false)
  })

  it('헬스 확인이 nginx 를 거쳐 이 서버 자신으로 이름을 풀고 프록시를 거치지 않는다 — --resolve · --noproxy 는 그대로', () => {
    const sh = read('deploy/deploy.sh')
    const body = sh.slice(sh.indexOf('via_nginx_ok() {'), sh.indexOf('prune_old_images() {'))
    expect(body, 'via_nginx_ok 를 찾지 못했다').toContain('/api/health')
    expect(body).toContain('--resolve "$host:443:127.0.0.1"')
    expect(body).toContain("--noproxy '*'")
    expect(body).not.toMatch(/--cacert|--insecure|(^|\s)-k(\s|$)/m)
  })
})

/**
 * 백업 위치는 바꿔 끼운다(03-decisions ⑫, 05-operations "백업", review R-31). 창구는 `deploy/backup/env.sh` 의 함수 넷
 * (`store_put` · `store_get` · `store_list` · `store_prune`)이고, 스크립트는 그것만 부른다 — `aws s3` 를 직접 부르면 S3 가 아닌 곳에
 * 설치했을 때 그 스크립트만 깨진다. 모르는 `BACKUP_TARGET` 은 시작할 때 멈춘다(조용히 백업을 건너뛰지 않는다).
 */
describe('백업 위치 창구 — BACKUP_TARGET(s3 · local)', () => {
  const ENV = 'deploy/backup/env.sh'
  const scripts = [
    ...readdirSync(join(ROOT, 'deploy/backup')).filter((f) => f.endsWith('.sh')).map((f) => `deploy/backup/${f}`),
    'deploy/deploy.sh', 'deploy/restore.sh',
  ]
  // env.sh 를 실제 셸로 읽어 본다 — alert 가 부르는 /backup/alert.sh 는 없으므로 경보는 조용히 실패한다(`|| true`)
  const run = (env: Record<string, string>, after = 'echo ok') => {
    const out = spawnSync('sh', ['-c', `. ./${ENV} && ${after}`], {
      cwd: ROOT, encoding: 'utf8',
      // 바깥 환경을 물려받지 않는다 — 돌리는 사람의 AWS_* · BACKUP_* 가 테스트에 섞이지 않게
      env: { PATH: process.env.PATH ?? '/usr/bin:/bin', POSTGRES_USER: 'u', POSTGRES_DB: 'd', PGPASSWORD: 'p', ...env } as unknown as NodeJS.ProcessEnv,
    })
    return { status: out.status, stdout: String(out.stdout), stderr: String(out.stderr) }
  }

  it('가드가 빈 것을 보고 있지 않다', () => {
    expect(scripts.length).toBeGreaterThanOrEqual(6)
    expect(read(ENV)).toMatch(/aws .*s3/)
  })

  it('aws s3 는 env.sh 밖에서 부르지 않는다 — 스크립트는 store_* 만', () => {
    const bad = scripts.filter((f) => f !== ENV).flatMap((f) =>
      read(f).split('\n').map((l, i) => [l, i] as const)
        .filter(([l]) => !l.trim().startsWith('#') && /\baws\b[^\n]*\bs3\b|(^|[\s;(])s3 (cp|ls|rm)\b/.test(l))
        .map(([l, i]) => `${f}:${i + 1}  ${l.trim()}`))
    expect(bad, 'deploy/backup/env.sh 의 store_put · store_get · store_list · store_prune 를 부른다').toEqual([])
  })

  it('BACKUP_TARGET 이 s3 · local 밖이면 멈추고 이유를 말한다', () => {
    const r = run({ BACKUP_TARGET: 'ftp' })
    expect(r.status).not.toBe(0)
    expect(r.stdout).not.toContain('ok')
    expect(r.stderr).toContain('BACKUP_TARGET 은 s3 또는 local')
  })

  it('s3 는 주소 · 리전이, local 은 폴더가 없으면 멈춘다', () => {
    expect(run({ BACKUP_TARGET: 's3' }).status).not.toBe(0)
    expect(run({ BACKUP_TARGET: 'local' }).status).not.toBe(0)
    expect(run({ BACKUP_TARGET: 's3', BACKUP_S3_URI: 's3://b/l', BACKUP_S3_REGION: 'r' }).stdout.trim()).toBe('ok')
    // 값이 없으면 지금과 같은 s3 — 이미 S3 로 돌던 서버는 아무것도 바꾸지 않아도 된다
    expect(run({ BACKUP_S3_URI: 's3://b/l', BACKUP_S3_REGION: 'r' }, 'echo $BACKUP_TARGET').stdout.trim()).toBe('s3')
  })

  it('backup 서비스가 S3 자격 증명 둘을 .env 에서 받는다 — AWS 가 아닌 서버의 S3 호환 저장소(03-decisions ⑫ 12-2, 리뷰 43)', () => {
    const yml = read('deploy/compose.yml')
    const block = /\n {2}backup:\n([\s\S]*?)(?=\n {2}[\w-]+:\n|\nvolumes:)/.exec(yml)?.[1] ?? ''
    expect(block, 'compose.yml 에서 backup 서비스를 읽지 못했다').toContain('BACKUP_TARGET')
    for (const k of ['AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY']) {
      // 값은 .env 에서만 — 기본값 자리에 글자를 적지 않는다(비밀을 저장소에 두지 않는다)
      expect(block, `backup 이 ${k} 를 받지 않는다`).toContain(`${k}: \${${k}:-}`)
      expect(read('deploy/env.example')).toMatch(new RegExp(`^${k}=$`, 'm'))
    }
  })

  it('빈 자격 증명은 지워 인스턴스 역할로 넘기고, 한쪽만 있으면 멈춘다', () => {
    const s3 = { BACKUP_TARGET: 's3', BACKUP_S3_URI: 's3://b/l', BACKUP_S3_REGION: 'r' }
    const seen = 'env | grep -c "^AWS_ACCESS_KEY_ID=\\|^AWS_SECRET_ACCESS_KEY=" || true'
    expect(run({ ...s3, AWS_ACCESS_KEY_ID: '', AWS_SECRET_ACCESS_KEY: '' }, seen).stdout.trim()).toBe('0')
    expect(run({ ...s3, AWS_ACCESS_KEY_ID: 'k', AWS_SECRET_ACCESS_KEY: 's' }, seen).stdout.trim()).toBe('2')
    const partial = run({ ...s3, AWS_ACCESS_KEY_ID: 'k', AWS_SECRET_ACCESS_KEY: '' })
    expect(partial.status).not.toBe(0)
    expect(partial.stderr).toContain('둘 다 적거나 둘 다 비운다')
  })

  it('local — 보내기 · 목록 · 받기 · 지우기가 같은 자리를 쓴다', () => {
    const dir = mkdtempSync(join(tmpdir(), 'backup-local-'))
    const env = { BACKUP_TARGET: 'local', BACKUP_LOCAL_DIR: dir }
    writeFileSync(join(dir, 'in.dump'), 'abc')
    expect(run(env, `store_put ${dir}/in.dump daily/ledger-daily-20261125T190000Z.dump && printf xyzw | store_put - daily/ledger-daily-20261126T190000Z.dump`).status).toBe(0)
    expect(run(env, 'store_list daily').stdout.trim().split('\n')).toEqual([
      '3 ledger-daily-20261125T190000Z.dump', '4 ledger-daily-20261126T190000Z.dump',
    ])
    expect(run(env, 'store_get daily/ledger-daily-20261126T190000Z.dump -').stdout).toBe('xyzw')
    // 31일 전 파일만 지운다
    const old = new Date(Date.now() - 31 * 86_400_000)
    utimesSync(join(dir, 'daily/ledger-daily-20261125T190000Z.dump'), old, old)
    expect(run(env, 'store_prune daily 30 && store_list daily').stdout.trim()).toBe('4 ledger-daily-20261126T190000Z.dump')
    // local 인데 S3 주소를 받으면 거절한다
    expect(run(env, 'store_get s3://b/x -').status).not.toBe(0)
  })
})

describe('공인 인증서 — 이름 하나 · DNS 업체는 설정값(13-243 · 13-244, 리뷰 R-178)', () => {
  const yml = read('deploy/compose.yml')
  const conf = read('deploy/nginx/templates/default.conf.template')
  const script = 'deploy/acme/renew.sh'
  const acme = yml.slice(yml.indexOf('\n  acme:'), yml.indexOf('\n  app-blue:'))
  /** renew.sh 의 값 검사만 돌린다. 바깥 환경은 넘기지 않는다 — 넘긴 값만 본다 */
  const check = (env: Record<string, string>) =>
    spawnSync('sh', [join(ROOT, script), 'check'], { env: { PATH: process.env.PATH ?? '', ...env } as unknown as NodeJS.ProcessEnv, encoding: 'utf8' })
  const OK = { LEDGER_HOST: 'asset.example.com', ACME_DNS_PROVIDER: 'cloudflare', CF_DNS_API_TOKEN: 'x' }

  it('acme 블록을 읽었다', () => {
    expect(acme).toContain('image: goacme/lego:v')
  })

  it('이름은 LEDGER_HOST 하나 — 로그인 주소 · nginx server_name · 인증서 이름이 모두 이 값', () => {
    expect(yml).toContain('BETTER_AUTH_URL: https://${LEDGER_HOST}')
    expect(conf).toMatch(/server_name \$\{LEDGER_HOST\};/)
    expect(read(script)).toMatch(/--domains "\$LEDGER_HOST"/)
    // 템플릿 기능과 같은 치환 — 이름을 바꾸면 server_name 이 함께 바뀐다
    const out = (h: string) => /server_name ([^;]+);/.exec(conf.replaceAll('${LEDGER_HOST}', h))?.[1]
    expect(out('asset.example.com')).toBe('asset.example.com')
    expect(out('itam.example.org')).toBe('itam.example.org')
  })

  it('다른 이름(SNI) · IP 로 온 손잡기는 거절한다 — 기본 서버가 ssl_reject_handshake', () => {
    expect(conf).toMatch(/listen 443 ssl default_server;\s*ssl_reject_handshake on;/)
  })

  it('acme 는 포트를 열지 않고 Docker 소켓을 붙이지 않는다', () => {
    expect(acme).not.toMatch(/^\s{4}ports:/m)
    expect(acme).not.toContain('docker.sock')
  })

  it('저장소에 실제 이름을 적지 않는다 — .env 예시는 asset.example.com, 업체 · 키는 빈 값', () => {
    const env = read('deploy/env.example')
    expect(env).toMatch(/^LEDGER_HOST=asset\.example\.com$/m)
    for (const k of ['ACME_DNS_PROVIDER', 'ACME_EMAIL', 'CF_DNS_API_TOKEN', 'AWS_HOSTED_ZONE_ID']) expect(env).toMatch(new RegExp(`^${k}=$`, 'm'))
  })

  it('지원 업체 목록이 06-tech-choices "인증서 발급 도구" 표와 같다', () => {
    const inScript = /^PROVIDERS="([^"]+)"/m.exec(read(script))?.[1]?.split(' ') ?? []
    const doc = read('docs/design/06-tech-choices.md')
    const sec = doc.slice(doc.indexOf('### 인증서 발급 도구'))
    const table = [...sec.slice(0, sec.indexOf('\n## ')).matchAll(/^\| `([a-z0-9]+)` \|/gm)].map((m) => m[1])
    expect(inScript.length).toBeGreaterThan(0)
    expect(table.sort()).toEqual([...inScript].sort())
  })

  it('값이 맞으면 통과한다', () => {
    const r = check(OK)
    expect(r.status, r.stdout + r.stderr).toBe(0)
  })

  it('업체가 비었거나 목록 밖이면 시작 전에 이유를 말하고 멈춘다', () => {
    const empty = check({ ...OK, ACME_DNS_PROVIDER: '' })
    expect(empty.status).toBe(2)
    expect(empty.stdout).toContain('ACME_DNS_PROVIDER 가 비어 있다')
    const other = check({ ...OK, ACME_DNS_PROVIDER: 'nodns' })
    expect(other.status).toBe(2)
    expect(other.stdout).toContain('지원하지 않는 DNS 업체다')
  })

  it('이름이 비었거나 공인 도메인이 아니면 멈춘다', () => {
    for (const h of ['', 'asset', 'asset.internal', 'Asset.Example.com', 'a..example.com']) {
      const r = check({ ...OK, LEDGER_HOST: h })
      expect(r.status, h).toBe(2)
    }
  })

  it('업체 키가 비면 변수 이름만 말하고 멈춘다 — 값은 출력하지 않는다', () => {
    const cf = check({ ...OK, CF_DNS_API_TOKEN: '' })
    expect(cf.status).toBe(2)
    expect(cf.stdout).toContain('CF_DNS_API_TOKEN')
    const r53 = check({ LEDGER_HOST: 'asset.example.com', ACME_DNS_PROVIDER: 'route53', AWS_HOSTED_ZONE_ID: '' })
    expect(r53.status).toBe(2)
    const half = check({ LEDGER_HOST: 'asset.example.com', ACME_DNS_PROVIDER: 'route53', AWS_HOSTED_ZONE_ID: 'Z0', AWS_ACCESS_KEY_ID: 'only-one' })
    expect(half.status).toBe(2)
    expect(half.stdout).not.toContain('only-one')
    const role = check({ LEDGER_HOST: 'asset.example.com', ACME_DNS_PROVIDER: 'route53', AWS_HOSTED_ZONE_ID: 'Z0' })
    expect(role.status, role.stdout).toBe(0)
    const secret = check({ ...OK, CF_DNS_API_TOKEN: 'tok-secret-value' })
    expect(secret.stdout + secret.stderr).not.toContain('tok-secret-value')
  })

  it('새 인증서는 바뀐 때만, 이름 바꾸기로 놓는다 — 키는 600', () => {
    const dir = mkdtempSync(join(tmpdir(), 'acme-'))
    const data = join(dir, 'data'); const certs = join(dir, 'certs')
    for (const d of [data, certs]) spawnSync('mkdir', ['-p', d])
    writeFileSync(join(data, 'a.crt'), 'CERT-1'); writeFileSync(join(data, 'a.key'), 'KEY-1')
    // 가짜 lego — 받은 인자를 적고 hook 을 부른다(실제 발급은 EC2 확인 step-9-ec2 6-3)
    const fake = join(dir, 'lego')
    writeFileSync(fake, `#!/bin/sh\necho "$@" > ${dir}/args\nLEGO_HOOK_CERT_PATH=${data}/a.crt LEGO_HOOK_CERT_KEY_PATH=${data}/a.key sh ${join(ROOT, script)} hook\n`, { mode: 0o755 })
    const env = { PATH: process.env.PATH ?? '', ...OK, CERT_DIR: certs, LEGO_DATA: data, LEGO_BIN: fake } as unknown as NodeJS.ProcessEnv
    const r = spawnSync('sh', [join(ROOT, script), 'once'], { env, encoding: 'utf8' })
    expect(r.status, r.stdout + r.stderr).toBe(0)
    expect(readFileSync(join(certs, 'server.crt'), 'utf8')).toBe('CERT-1')
    expect(readFileSync(join(certs, 'server.key'), 'utf8')).toBe('KEY-1')
    expect(spawnSync('stat', ['-c', '%a', join(certs, 'server.key')], { encoding: 'utf8' }).stdout.trim()).toBe('600')
    const args = readFileSync(join(dir, 'args'), 'utf8')
    expect(args).toContain('--dns cloudflare')
    expect(args).toContain('--domains asset.example.com')
    expect(args).not.toContain('--http')
    // 같은 인증서면 다시 놓지 않는다(바뀐 시각이 그대로 — nginx 가 다시 읽지 않는다)
    utimesSync(join(certs, 'server.crt'), 1, 1)
    spawnSync('sh', [join(ROOT, script), 'once'], { env, encoding: 'utf8' })
    expect(existsSync(join(certs, 'server.crt'))).toBe(true)
    expect(Number(spawnSync('stat', ['-c', '%Y', join(certs, 'server.crt')], { encoding: 'utf8' }).stdout.trim())).toBe(1)
  })
})

/**
 * 서버 시계 점검(05-operations "시각과 날짜", review R-211). 호스트에서 `chronyc -n tracking` 을 읽는다 — 테스트는 흉내 낸 출력을 넣는다.
 * 이 작업 환경에는 chrony 가 없으므로 출력 모양은 chrony 의 `tracking` 보고 형식을 옮겨 적은 것이다.
 */
describe('서버 시계 점검 — ops/time-check.sh', () => {
  const SCRIPT = 'deploy/ops/time-check.sh'
  const TRACKING = [
    'Reference ID    : A9FEA97B (169.254.169.123)',
    'Stratum         : 4',
    'Ref time (UTC)  : Fri Dec 18 21:00:01 2026',
    'System time     : 0.000012345 seconds fast of NTP time',
    'Last offset     : +0.000003210 seconds',
    'Frequency       : 12.345 ppm slow',
    'Leap status     : Normal',
  ].join('\n')
  const UNSYNC = [
    'Reference ID    : 00000000 ()',
    'Stratum         : 0',
    'System time     : 0.000000000 seconds fast of NTP time',
    'Leap status     : Not synchronised',
  ].join('\n')
  const DRIFT = TRACKING.replace(/^System time.*$/m, 'System time     : 2.503211000 seconds slow of NTP time')

  const run = (tracking: string | null, extra: Record<string, string> = {}) => {
    const dir = mkdtempSync(join(tmpdir(), 'time-check-'))
    const file = join(dir, 'tracking.txt')
    if (tracking !== null) writeFileSync(file, `${tracking}\n`)
    const out = spawnSync('sh', [SCRIPT], {
      cwd: ROOT, encoding: 'utf8',
      // 바깥 환경을 물려받지 않는다 — 돌리는 사람의 SLACK_WEBHOOK_URL 로 경보가 나가지 않게(alert.sh 는 표준 오류에만 남기고 실패한다)
      env: { PATH: '/usr/bin:/bin', ...(tracking === null ? {} : { CHRONYC: `cat ${file}` }), ...extra } as unknown as NodeJS.ProcessEnv,
    })
    return { status: out.status, stdout: String(out.stdout), stderr: String(out.stderr) }
  }

  it('정상 — 경보 없이 오차를 한 줄로 남긴다', () => {
    const r = run(TRACKING)
    expect(r.status).toBe(0)
    expect(r.stdout.trim()).toBe('점검 — 서버 시계 동기화 정상, 오차 0.000012345초')
    expect(r.stderr).not.toContain('[경보]')
  })

  it('동기화가 끊기면 경보 — 기준 서버 주소 · 호스트 이름을 글에 넣지 않는다', () => {
    const r = run(UNSYNC)
    expect(r.status).toBe(1)
    expect(r.stderr).toContain('[경보] 서버 시계 동기화가 끊겼다(Leap status: Not synchronised)')
    expect(r.stderr).not.toMatch(/169\.254|ip-\d/)
  })

  it('오차가 기준(1초)을 넘으면 경보 — 느린 쪽도 크기로 센다', () => {
    const r = run(DRIFT)
    expect(r.status).toBe(1)
    expect(r.stderr).toContain('[경보] 서버 시계 오차 2.503211000초 — 기준 1초를 넘었다')
    expect(run(DRIFT, { TIME_WARN_SECONDS: '5' }).status).toBe(0)
  })

  it('chronyd 에 닿지 못하면 경보, chronyc 가 없는 곳(로컬 · CI)은 "확인 불가" 한 줄', () => {
    const down = spawnSync('sh', [SCRIPT], { cwd: ROOT, encoding: 'utf8', env: { PATH: '/usr/bin:/bin', CHRONYC: 'false' } as unknown as NodeJS.ProcessEnv })
    expect(down.status).toBe(1)
    expect(String(down.stderr)).toContain('chronyd 에 닿지 못했다')
    // 이 테스트가 도는 곳에 chronyc 가 깔려 있으면 이 줄은 뜻이 없다 — 그때는 건너뛴다
    if (spawnSync('sh', ['-c', 'command -v chronyc'], { env: { PATH: '/usr/bin:/bin' } as unknown as NodeJS.ProcessEnv }).status === 0) return
    const none = run(null)
    expect(none.status).toBe(0)
    expect(none.stdout.trim()).toBe('점검 — 서버 시계: 확인 불가(chronyc 없음)')
  })

  it('타이머는 매일 05:40 KST, 서비스는 배포 폴더의 스크립트를 부른다', () => {
    expect(read('deploy/ops/time-check.timer')).toMatch(/^OnCalendar=\*-\*-\* 05:40:00 Asia\/Seoul$/m)
    expect(read('deploy/ops/time-check.service')).toMatch(/^ExecStart=\/bin\/sh \/srv\/ledger\/ops\/time-check\.sh$/m)
  })
})

/**
 * 서버 OS 새 판 확인 · 적용(05-operations "서버 OS 업데이트", 03-decisions 13-312 · review R-264). 이 작업 환경에는 Amazon Linux 2023 · dnf 가
 * 없으므로 명령 자리를 바꿔 끼운다 — 새 판 목록은 AWS 문서(managing-repos-os-updates)의 `dnf check-release-update` 출력 모양을 옮겨 적었다.
 * 메신저는 가짜 curl(받은 글을 파일에 적고 성공/실패)로 받는다 — 돌리는 사람의 웹훅으로 나가지 않는다.
 */
describe('서버 OS 새 판 확인 · 적용 — ops/os-check.sh · ops/os-update.sh', () => {
  const RELEASES = (...vs: string[]) => [
    'WARNING:',
    '  A newer release of "Amazon Linux" is available.',
    '',
    '  Available Versions:',
    '',
    ...vs.flatMap((v) => [
      `  Version ${v}:`,
      `    Run the following command to update to ${v}:`,
      '',
      `      dnf upgrade --releasever=${v}`,
      '',
      '    Release notes:',
      '     https://docs.aws.amazon.com/linux/al2023/release-notes/relnotes.html',
    ]),
  ].join('\n')

  /** 가짜 명령 폴더 — curl 은 받은 --data 를 sent 에 적는다(CURL_FAIL=1 이면 실패) */
  const sandbox = () => {
    const dir = mkdtempSync(join(tmpdir(), 'os-check-'))
    const bin = join(dir, 'bin')
    spawnSync('mkdir', ['-p', bin])
    writeFileSync(join(bin, 'curl'), `#!/bin/sh\n[ "\${CURL_FAIL:-}" = 1 ] && exit 7\nwhile [ $# -gt 0 ]; do [ "$1" = --data ] && printf '%s\\n' "$2" >> ${dir}/sent; shift; done\nexit 0\n`, { mode: 0o755 })
    return { dir, bin, sent: () => (existsSync(join(dir, 'sent')) ? readFileSync(join(dir, 'sent'), 'utf8') : '') }
  }

  const check = (box: ReturnType<typeof sandbox>, releases: string, sec: Record<string, string> = {}, extra: Record<string, string> = {}) => {
    writeFileSync(join(box.dir, 'releases.txt'), releases)
    // 보안 건수 — 인자 <판> <all|critical> 로 부른다
    writeFileSync(join(box.dir, 'sec'), `#!/bin/sh\ncase "$2" in all) echo "${sec.all ?? ''}" ;; critical) echo "${sec.critical ?? ''}" ;; esac\n`, { mode: 0o755 })
    const out = spawnSync('sh', ['deploy/ops/os-check.sh'], {
      cwd: ROOT, encoding: 'utf8',
      env: {
        PATH: `${box.bin}:/usr/bin:/bin`, MESSENGER_WEBHOOK_URL: 'https://hooks.example.com/x', ALERT_LOG: join(box.dir, 'alerts.log'),
        OS_RELEASE_CHECK: `cat ${join(box.dir, 'releases.txt')}`, OS_SECURITY_COUNT: join(box.dir, 'sec'),
        OS_CHECK_STATE: join(box.dir, 'state', 'os-check.last'), ...extra,
      } as unknown as NodeJS.ProcessEnv,
    })
    return { status: out.status, stdout: String(out.stdout), stderr: String(out.stderr) }
  }

  it('새 판이면 메신저 한 줄(가장 새 판 · 보안 건수), 같은 판은 다음 날 다시 알리지 않는다', () => {
    const box = sandbox()
    const r = check(box, RELEASES('2023.9.20261101', '2023.9.20261201'), { all: '2', critical: '0' })
    expect(r.status, r.stderr).toBe(0)
    expect(box.sent()).toContain('서버 OS 새 버전 · 2023.9.20261201 · 보안 2건 · 다음 정기 점검 때 적용')
    expect(box.sent()).not.toContain('긴급')
    expect(readFileSync(join(box.dir, 'state', 'os-check.last'), 'utf8').trim()).toBe('2023.9.20261201')
    // 알림이라 장애 기록(경보 기록)에 남지 않는다
    expect(existsSync(join(box.dir, 'alerts.log'))).toBe(false)
    const again = check(box, RELEASES('2023.9.20261101', '2023.9.20261201'), { all: '2', critical: '0' })
    expect(again.status).toBe(0)
    expect(again.stdout).toContain('이미 알림')
    expect(box.sent().split('\n').filter(Boolean)).toHaveLength(1)
  })

  it('위험도 Critical 이 있으면 끝에 "긴급 n", 보안 건수를 읽지 못하면 건수 없이 보낸다', () => {
    const urgent = sandbox()
    check(urgent, RELEASES('2023.10.20270105'), { all: '5', critical: '1' })
    expect(urgent.sent()).toContain('서버 OS 새 버전 · 2023.10.20270105 · 보안 5건 · 다음 정기 점검 때 적용 · 긴급 1')
    const none = sandbox()
    check(none, RELEASES('2023.10.20270105'))
    expect(none.sent()).toContain('서버 OS 새 버전 · 2023.10.20270105 · 다음 정기 점검 때 적용"')
  })

  it('새 판이 없으면 알리지 않고, 보내지 못하면 판을 적지 않아 다음 날 다시 보낸다', () => {
    const box = sandbox()
    const latest = check(box, '')
    expect(latest.status).toBe(0)
    expect(latest.stdout.trim()).toBe('점검 — 서버 OS 최신 버전')
    expect(box.sent()).toBe('')
    const down = check(box, RELEASES('2023.9.20261201'), {}, { CURL_FAIL: '1' })
    expect(down.status).toBe(1)
    expect(existsSync(join(box.dir, 'state', 'os-check.last'))).toBe(false)
  })

  it('글에 호스트 이름 · 내부 주소를 넣지 않는다(머리는 ALERT_HOST)', () => {
    const box = sandbox()
    check(box, RELEASES('2023.9.20261201'), { all: '1' })
    expect(box.sent()).toContain('[K-ITAM · ledger-host]')
    expect(box.sent()).not.toMatch(/ip-\d|\b10\.\d+\.\d+\.\d+/)
  })

  it('dnf 가 없는 곳(다른 OS · 로컬 · CI)은 "확인 불가" 한 줄', () => {
    if (spawnSync('sh', ['-c', 'command -v dnf'], { env: { PATH: '/usr/bin:/bin' } as unknown as NodeJS.ProcessEnv }).status === 0) return
    const out = spawnSync('sh', ['deploy/ops/os-check.sh'], { cwd: ROOT, encoding: 'utf8', env: { PATH: '/usr/bin:/bin' } as unknown as NodeJS.ProcessEnv })
    expect(out.status).toBe(0)
    expect(String(out.stdout).trim()).toBe('점검 — 서버 OS 새 버전: 확인 불가(dnf 없음)')
  })

  it('타이머는 매일 05:50 KST(시계 점검 뒤), 서비스는 배포 폴더의 스크립트를 부른다', () => {
    expect(read('deploy/ops/os-check.timer')).toMatch(/^OnCalendar=\*-\*-\* 05:50:00 Asia\/Seoul$/m)
    expect(read('deploy/ops/os-check.timer')).toMatch(/^Persistent=true$/m)
    expect(read('deploy/ops/os-check.service')).toMatch(/^ExecStart=\/bin\/sh \/srv\/ledger\/ops\/os-check\.sh$/m)
  })

  /** 적용 — 지금 판은 파일, 올림 명령은 그 파일을 바꾸고, 기록 명령은 받은 인자를 적는다 */
  const update = (args: string[], o: { upgradeFails?: boolean; recordFails?: boolean; reboot?: boolean } = {}) => {
    const dir = mkdtempSync(join(tmpdir(), 'os-update-'))
    writeFileSync(join(dir, 'ver'), '2023.9.20260901\n')
    writeFileSync(join(dir, 'up'), o.upgradeFails ? '#!/bin/sh\nexit 1\n' : `#!/bin/sh\necho "$1" > ${dir}/ver\n`, { mode: 0o755 })
    writeFileSync(join(dir, 'rec'), o.recordFails ? '#!/bin/sh\nexit 1\n' : `#!/bin/sh\necho "$@" >> ${dir}/recorded\n`, { mode: 0o755 })
    writeFileSync(join(dir, 'reboot'), `#!/bin/sh\nexit ${o.reboot ? 1 : 0}\n`, { mode: 0o755 })
    const out = spawnSync('sh', ['deploy/ops/os-update.sh', ...args], {
      cwd: ROOT, encoding: 'utf8',
      env: {
        PATH: '/usr/bin:/bin', OS_VERSION_CMD: `cat ${join(dir, 'ver')}`, OS_UPGRADE_CMD: join(dir, 'up'),
        OS_RECORD_CMD: join(dir, 'rec'), OS_REBOOT_CHECK: join(dir, 'reboot'), OS_RELEASE_CHECK: 'echo "  Version 2023.9.20261201:"',
      } as unknown as NodeJS.ProcessEnv,
    })
    const recorded = existsSync(join(dir, 'recorded')) ? readFileSync(join(dir, 'recorded'), 'utf8').trim() : ''
    return { status: out.status, stdout: String(out.stdout), stderr: String(out.stderr), recorded }
  }

  it('판을 붙이면 올리고 "이전 판 → 새 판 · 성공" 을 남긴다. 재부팅은 하지 않고 알리기만', () => {
    const r = update(['2023.9.20261201'], { reboot: true })
    expect(r.status, r.stderr).toBe(0)
    expect(r.recorded).toBe('--result OK --from 2023.9.20260901 --to 2023.9.20261201')
    expect(r.stdout).toContain('적용 기록을 남겼다 — 2023.9.20260901 → 2023.9.20261201 · 성공')
    expect(r.stdout).toContain('재부팅이 필요합니다')
    expect(update(['2023.9.20261201']).stdout).not.toContain('재부팅')
  })

  it('이미 최신이어도 같은 판으로 "성공" 을 남긴다 — 그 달 확인 기록', () => {
    const r = update(['2023.9.20260901'])
    expect(r.status).toBe(0)
    expect(r.recorded).toBe('--result OK --from 2023.9.20260901 --to 2023.9.20260901')
  })

  it('올림이 실패하면 적용하려던 판으로 "실패" 를 남기고 1, 기록을 남기지 못하면 3', () => {
    const failed = update(['2023.9.20261201'], { upgradeFails: true })
    expect(failed.status).toBe(1)
    expect(failed.recorded).toBe('--result FAIL --from 2023.9.20260901 --to 2023.9.20261201')
    const unrecorded = update(['2023.9.20261201'], { recordFails: true })
    expect(unrecorded.status).toBe(3)
    expect(unrecorded.stderr).toContain('적용 기록을 남기지 못했다')
  })

  it('판이 없으면 새 판 목록만 보이고 아무것도 바꾸지 않는다. 판 꼴이 아니면 2', () => {
    const list = update([])
    expect(list.status).toBe(0)
    expect(list.stdout).toContain('지금 버전: 2023.9.20260901')
    expect(list.stdout).toContain('Version 2023.9.20261201')
    expect(list.recorded).toBe('')
    for (const bad of ['2023;id', '$(id)', '../x', ''.padEnd(65, '1')]) {
      const r = update([bad])
      expect(r.status, bad).toBe(2)
      expect(r.recorded).toBe('')
    }
  })

  it('판 꼴은 서버 명령(core/domain/os-update.ts)과 같다', () => {
    expect(read('deploy/ops/os-update.sh')).toContain("'^[0-9A-Za-z][0-9A-Za-z._-]{0,63}$'")
    expect(read('core/domain/os-update.ts')).toContain('/^[0-9A-Za-z][0-9A-Za-z._-]{0,63}$/')
  })
})

/**
 * 운영 첫날 확인(step-9-ec2 6단계, review R-220). 명령 자리에 가짜 실행 파일을 둔 PATH 로 돌린다 — 이 작업 환경에는 EC2 · Compose 배포가 없다.
 * PATH 에는 가짜 명령 폴더와 스크립트가 쓰는 기본 도구(sed · awk · grep …)만 둔다. 가짜가 없는 명령은 "없음" 으로 보여 확인 불가 갈래가 돈다.
 * 가짜 .env 에는 비밀 모양 값을 넣고, 표에 그 값이 하나도 새지 않는지 본다.
 */
describe('운영 첫날 확인 — ops/first-day-check.sh', () => {
  const SCRIPT = join(ROOT, 'deploy/ops/first-day-check.sh')
  const SECRETS = {
    POSTGRES_PASSWORD: 'pw-owner-Zq81xk',
    DB_APP_PASSWORD: 'pw-app-Lm42vd',
    DB_BACKUP_PASSWORD: 'pw-backup-Tr77ac',
    BETTER_AUTH_SECRET: 'auth-secret-9f8e7d6c5b4a',
    SLACK_WEBHOOK_URL: 'https://hooks.slack.com/services/T0000/B0000/abcdefXYZ',
    CF_DNS_API_TOKEN: 'cf-token-q1w2e3r4',
  }
  const ENV = [
    'LEDGER_HOST=asset.example.com',
    'POSTGRES_USER=ledger', 'POSTGRES_DB=ledger', 'DB_APP_USER=ledger_app', 'DB_BACKUP_USER=ledger_backup',
    ...Object.entries(SECRETS).map(([k, v]) => `${k}=${v}`),
    'BACKUP_S3_URI=s3://ledger-backup-bucket-example/ledger',
  ].join('\n')
  // 가짜 명령 — FAKE=pass 면 기준을 채우는 출력, fail 이면 어긋나는 출력. 비밀 모양 값을 표준 오류 · 메타데이터 토큰 자리에 일부러 섞는다
  const FAKES: Record<string, string> = {
    curl: `case "$*" in
  *-I*) [ "$FAKE" = pass ] && printf 'HTTP/2 200\\r\\nstrict-transport-security: max-age=31536000\\r\\nserver: nginx\\r\\n' || printf 'HTTP/2 200\\r\\nserver: nginx\\r\\n'; exit 0 ;;
  *127.0.0.1/*) echo "curl: (35) handshake failure asset.example.com 10.0.1.23" >&2; [ "$FAKE" = pass ] && exit 35 || exit 0 ;;
  *) printf '%s' 200; exit 0 ;;
esac`,
    openssl: `case "$1" in
  s_client) echo "CONNECTED 10.0.1.23 asset.example.com" ;;
  x509) printf 'issuer=C = US, O = Example CA, CN = R11\\nnotAfter=Mar 19 03:00:00 2027 GMT\\n' ;;
esac`,
    docker: `case "$*" in
  *backup.sh*) echo "백업 — daily ledger-20261219.dump 123456 bytes → s3://ledger-backup-bucket-example/ledger"; [ "$FAKE" = pass ] ;;
  *verify.sh*) echo "postgresql://ledger:pw-owner-Zq81xk@postgres:5432/ledger" >&2; [ "$FAKE" = pass ] ;;
  *node\\ -e*) echo "AQAEAFAKEMETADATATOKEN" >&2; echo 200 ;;
  *psql*) [ "$FAKE" = pass ] && echo "ok ok" || echo "bad ok" ;;
  "stats --no-stream"*) printf '512.5MiB / 1.9GiB\\n1.2GiB / 1.9GiB\\n800KiB / 1.9GiB\\n' ;;
  "image ls"*) echo "111122223333.dkr.ecr.ap-northeast-2.amazonaws.com/ledger:aaa"; echo "111122223333.dkr.ecr.ap-northeast-2.amazonaws.com/ledger:bbb"
    [ "$FAKE" = pass ] || echo "111122223333.dkr.ecr.ap-northeast-2.amazonaws.com/ledger:ccc"; echo "111122223333.dkr.ecr.ap-northeast-2.amazonaws.com/ledger:<none>" ;;
esac`,
    free: `printf '              total        used        free      shared  buff/cache   available\\nMem:           1910         900         300           1         700         950\\n'
[ "$FAKE" = pass ] && echo "Swap:             0           0           0" || echo "Swap:          1023          64         959"`,
    dmesg: `[ "$FAKE" = pass ] && echo "[  1.0] eth0: link up" || echo "[ 99.0] Out of memory: Killed process 1234 (node)"`,
    df: `printf 'Filesystem Size Used Avail Use%% Mounted on\\n/dev/nvme0n1p1 30G 9.1G 21G 31%% /\\n'`,
    chronyc: `echo "Reference ID    : A9FEA97B (169.254.169.123)"
echo "System time     : 0.000012345 seconds fast of NTP time"
[ "$FAKE" = pass ] && echo "Leap status     : Normal" || echo "Leap status     : Not synchronised"`,
    systemctl: `case "$1" in list-timers) echo "Sat 2026-12-20 05:40:00 KST 17h left - - time-check.timer time-check.service" ;; esac; exit 0`,
    journalctl: `echo "점검 — 서버 시계 동기화 정상, 오차 0.000012345초"`,
  }
  const TOOLS = ['sed', 'awk', 'grep', 'tail', 'head', 'tr', 'paste', 'cat', 'wc']

  const setup = (fakes: string[]) => {
    const dir = mkdtempSync(join(tmpdir(), 'first-day-'))
    const bin = join(dir, 'bin')
    const site = join(dir, 'srv')
    for (const d of [bin, join(site, 'run')]) spawnSync('mkdir', ['-p', d])
    for (const t of TOOLS) {
      const at = spawnSync('sh', ['-c', `command -v ${t}`], { encoding: 'utf8', env: { PATH: '/usr/bin:/bin' } as unknown as NodeJS.ProcessEnv }).stdout.trim()
      spawnSync('ln', ['-s', at, join(bin, t)])
    }
    for (const name of fakes) {
      writeFileSync(join(bin, name), `#!/bin/sh\n${FAKES[name]}\n`)
      spawnSync('chmod', ['+x', join(bin, name)])
    }
    writeFileSync(join(site, '.env'), `${ENV}\n`)
    writeFileSync(join(site, 'run/images.env'), 'BLUE_IMAGE=111122223333.dkr.ecr.ap-northeast-2.amazonaws.com/ledger:aaa\nGREEN_IMAGE=111122223333.dkr.ecr.ap-northeast-2.amazonaws.com/ledger:bbb\nACTIVE=green\n')
    return { bin, site }
  }
  const run = (fake: 'pass' | 'fail', fakes = Object.keys(FAKES)) => {
    const { bin, site } = setup(fakes)
    const out = spawnSync('/bin/sh', [SCRIPT], {
      encoding: 'utf8',
      env: { PATH: bin, LEDGER_DIR: site, FAKE: fake } as unknown as NodeJS.ProcessEnv,
    })
    const rows = new Map(String(out.stdout).split('\n').filter((l) => /^6-\d+ \| /.test(l)).map((l) => {
      const [n, verdict, why] = l.split(' | ')
      return [n!, { verdict: verdict!, why: why! }] as const
    }))
    return { status: out.status, stdout: String(out.stdout), stderr: String(out.stderr), rows }
  }
  const LINES = ['6-3', '6-4', '6-5', '6-7', '6-13', '6-15', '6-16', '6-17']
  const leaks = (text: string) => [
    ...Object.values(SECRETS).filter((v) => text.includes(v)),
    ...['asset.example.com', '10.0.1.23', '169.254', 'postgresql://', 'hooks.slack', 's3://', 'AQAEA', 'dkr.ecr'].filter((v) => text.includes(v)),
  ]

  it('기준을 채우면 여덟 줄 모두 통과, 종료 코드 0 — 표에 비밀 · 주소 · 이름 원문이 없다', () => {
    const r = run('pass')
    expect(r.status, r.stdout + r.stderr).toBe(0)
    expect([...r.rows.keys()]).toEqual(LINES)
    for (const n of LINES) expect(r.rows.get(n)?.verdict, `${n}: ${r.rows.get(n)?.why}`).toBe('통과')
    expect(r.rows.get('6-3')?.why).toBe('운영 이름 응답 200 · IP 로는 거절됨 · 발급자 Example CA/R11 · 만료 Mar 19 03:00:00 2027 GMT')
    expect(r.rows.get('6-4')?.why).toBe('덤프 성공 · 검증 성공 · 덤프 크기 123456 bytes')
    expect(r.rows.get('6-5')?.why).toBe('응답 코드 200')
    expect(r.rows.get('6-7')?.why).toBe('컨테이너 메모리 합 1742MiB · 전체 1910MiB · 남은 950MiB · 스왑 사용 0MiB · 죽인 기록 0건 · 디스크 31%')
    expect(r.rows.get('6-13')?.why).toBe('app 이미지 2개')
    expect(r.rows.get('6-17')?.why).toBe('Strict-Transport-Security: max-age=31536000')
    expect(leaks(r.stdout + r.stderr)).toEqual([])
  })

  it('어긋나면 그 줄이 실패, 나머지 줄도 끝까지 돌고 종료 코드는 0 이 아니다 — 실패 글에도 비밀이 없다', () => {
    const r = run('fail')
    expect(r.status).toBe(1)
    expect([...r.rows.keys()]).toEqual(LINES)
    for (const n of ['6-3', '6-4', '6-7', '6-13', '6-15', '6-16', '6-17']) expect(r.rows.get(n)?.verdict, n).toBe('실패')
    expect(r.rows.get('6-3')?.why).toContain('IP 로는 열림')
    expect(r.rows.get('6-7')?.why).toContain('스왑 사용 64MiB · 죽인 기록 1건')
    expect(r.rows.get('6-13')?.why).toBe('app 이미지 3개 — 둘을 넘는다')
    expect(r.rows.get('6-16')?.why).toBe('앱 역할 권한 bad · 백업 역할 읽기 ok')
    expect(r.stdout).toContain('실패 7줄')
    expect(leaks(r.stdout + r.stderr)).toEqual([])
  })

  it('명령이 없는 곳은 확인 불가 — 실패로 세지 않고 나머지 줄은 돈다', () => {
    const r = run('pass', ['curl', 'openssl'])
    expect(r.status, r.stdout + r.stderr).toBe(0)
    expect([...r.rows.keys()]).toEqual(LINES)
    expect(r.rows.get('6-3')?.verdict).toBe('통과')
    expect(r.rows.get('6-17')?.verdict).toBe('통과')
    for (const n of ['6-4', '6-5', '6-7', '6-13', '6-15', '6-16']) expect(r.rows.get(n)?.verdict, n).toBe('확인 불가')
    expect(leaks(r.stdout + r.stderr)).toEqual([])
  })
})

/**
 * 경보 기록 · 용량 기록(05-operations "장애 기록", 03-decisions 13-273, review R-223). 가짜 curl · psql 을 둔 PATH 로 돌린다.
 * 기록 파일에 웹훅 주소 · 비밀 모양 값 · 내부 IP 가 남지 않는지 본다.
 */
describe('경보 기록 · 용량 기록 — ops/alert.sh · backup/check.sh', () => {
  const WEBHOOK = 'https://hooks.slack.com/services/T0000/B0000/abcdefXYZ'
  const fakeBin = (files: Record<string, string>) => {
    const bin = mkdtempSync(join(tmpdir(), 'r223-bin-'))
    for (const [name, body] of Object.entries(files)) writeFileSync(join(bin, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 })
    return bin
  }
  const alert = (msg: string, env: Record<string, string>) => {
    const dir = mkdtempSync(join(tmpdir(), 'r223-log-'))
    const log = join(dir, 'ops', 'alerts.log')
    const out = spawnSync('sh', [join(ROOT, 'deploy/ops/alert.sh'), msg], {
      cwd: dir, encoding: 'utf8',
      env: { PATH: `${env.BIN ?? ''}:/usr/bin:/bin`, ALERT_LOG: log, ...env } as unknown as NodeJS.ProcessEnv,
    })
    return { status: out.status, stderr: String(out.stderr), log: existsSync(log) ? readFileSync(log, 'utf8') : '' }
  }
  const LINE = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ \| [^|]+ \| (보냄|보내지 못함|웹훅 없음) \| .+$/

  it('웹훅이 없어도 · 보내지 못해도 · 보내도 한 줄씩 남는다', () => {
    const none = alert('디스크 85% — 정리한다', {})
    expect(none.status).toBe(1)
    expect(none.log.trim()).toMatch(LINE)
    expect(none.log).toContain('| 웹훅 없음 | 디스크 85% — 정리한다')

    const fail = alert('백업 실패', { SLACK_WEBHOOK_URL: WEBHOOK, BIN: fakeBin({ curl: `echo "curl: (6) ${WEBHOOK}" >&2; exit 6` }) })
    expect(fail.status).toBe(1)
    expect(fail.log).toContain('| 보내지 못함 | 백업 실패')

    const ok = alert('배포 복귀', { SLACK_WEBHOOK_URL: WEBHOOK, ALERT_HOST: 'ledger-host', BIN: fakeBin({ curl: 'exit 0' }) })
    expect(ok.status).toBe(0)
    expect(ok.log.trim()).toMatch(LINE)
    expect(ok.log).toContain('| ledger-host | 보냄 | 배포 복귀')
  })

  it('메신저를 선택한다(13-281 · 리뷰 R-234) — MESSENGER_WEBHOOK_URL 이 먼저, Teams 는 적응형 카드, 모르는 메신저는 보내지 않는다', () => {
    const sent = (env: Record<string, string>) => {
      const out = join(mkdtempSync(join(tmpdir(), 'r234-sent-')), 'args')
      const r = alert('백업 실패', { BIN: fakeBin({ curl: `for a in "$@"; do printf '%s\\n' "$a"; done > "${out}"; exit 0` }), ALERT_HOST: 'ledger-host', ...env })
      const args = existsSync(out) ? readFileSync(out, 'utf8').split('\n') : []
      return { r, data: args[args.indexOf('--data') + 1] ?? '', url: args.find((x) => x.startsWith('https://')) ?? '' }
    }
    const teams = 'https://prod-00.example-region.logic.azure.com:443/workflows/0000example/triggers/manual/paths/invoke?sig=secretEXAMPLE'
    const t = sent({ MESSENGER: 'teams', MESSENGER_WEBHOOK_URL: teams, SLACK_WEBHOOK_URL: WEBHOOK })
    expect(t.r.status).toBe(0)
    expect(t.url).toBe(teams)
    const card = JSON.parse(t.data) as { type: string; attachments: { contentType: string; content: { body: { text: string }[] } }[] }
    expect(card.type).toBe('message')
    expect(card.attachments[0]!.contentType).toBe('application/vnd.microsoft.card.adaptive')
    expect(card.attachments[0]!.content.body[0]!.text).toBe('[K-ITAM · ledger-host] 백업 실패')

    const g = sent({ MESSENGER: 'google-chat', MESSENGER_WEBHOOK_URL: 'https://chat.googleapis.com/v1/spaces/AAAAexample/messages?key=k&token=t' })
    expect(JSON.parse(g.data)).toEqual({ text: '[K-ITAM · ledger-host] 백업 실패' })

    // 예전 설치 — MESSENGER 없이 SLACK_WEBHOOK_URL 만 있으면 Slack
    const old = sent({ SLACK_WEBHOOK_URL: WEBHOOK })
    expect(old.url).toBe(WEBHOOK)
    expect(JSON.parse(old.data)).toEqual({ text: '[K-ITAM · ledger-host] 백업 실패' })

    const bad = sent({ MESSENGER: 'mail', MESSENGER_WEBHOOK_URL: teams })
    expect(bad.r.status).toBe(1)
    expect(bad.data).toBe('')
    expect(bad.r.stderr).toContain('MESSENGER 값이')
    expect(bad.r.stderr).not.toContain('secretEXAMPLE')
  })

  it('기록에 웹훅 주소 · 내부 IP 가 남지 않고, 호스트는 ALERT_HOST 만 쓴다', () => {
    const r = alert('복구 실패 10.0.1.23 에서', { SLACK_WEBHOOK_URL: WEBHOOK, BIN: fakeBin({ curl: `echo "${WEBHOOK}" >&2; exit 22` }) })
    expect(r.log).not.toContain('hooks.slack.com')
    expect(r.log).not.toMatch(/10\.0\.1\.23|ip-\d/)
    expect(r.log).toContain('복구 실패 [IP] 에서')
    expect(r.log.split(' | ')[1]).toBe('-')
    expect(r.stderr).not.toContain('hooks.slack.com')
  })

  it('Slack 으로 보내는 글에도 IPv4 · 내부 IP 꼴 호스트 이름이 없다 — 기록 줄과 같은 가림(13-277 · review R-227)', () => {
    // 가짜 curl 이 받은 인자를 파일로 남긴다 — 회사 밖으로 나가는 본문(--data)을 그대로 본다
    const sent = (env: Record<string, string>, msg: string) => {
      const out = join(mkdtempSync(join(tmpdir(), 'r227-sent-')), 'args')
      const bin = fakeBin({
        curl: `for a in "$@"; do printf '%s\\n' "$a"; done > "${out}"; exit 0`,
        ...(env.HOSTNAME_OUT ? { hostname: `echo ${env.HOSTNAME_OUT}` } : {}),
      })
      const r = alert(msg, { SLACK_WEBHOOK_URL: WEBHOOK, BIN: bin, ...(env.ALERT_HOST ? { ALERT_HOST: env.ALERT_HOST } : {}) })
      const args = existsSync(out) ? readFileSync(out, 'utf8').split('\n') : []
      const data = args[args.indexOf('--data') + 1] ?? ''
      return { r, data }
    }

    // ① 글에 IPv4 가 든 경보
    const a = sent({ ALERT_HOST: 'ledger-host' }, '복구 실패 10.0.1.23 에서 · 대상 172.31.5.9')
    expect(a.r.status).toBe(0)
    expect(a.data).toMatch(/^\{"text":".+"\}$/)
    expect(a.data).toContain('[K-ITAM · ledger-host] 복구 실패 [IP] 에서 · 대상 [IP]')
    expect(a.data).not.toMatch(/\d{1,3}(\.\d{1,3}){3}/)

    // ② ALERT_HOST 없이 EC2 기본 이름(내부 IP 꼴)인 호스트
    const b = sent({ HOSTNAME_OUT: 'ip-10-0-1-23.ap-northeast-2.compute.internal' }, '디스크 85% — 정리한다')
    expect(b.r.status).toBe(0)
    expect(b.data).not.toMatch(/ip-\d|10[.-]0[.-]1[.-]23/)
    expect(b.data).toContain('[K-ITAM · [IP].ap-northeast-2.compute.internal] 디스크 85% — 정리한다')
    expect(b.data).not.toContain('hooks.slack.com')

    // 기록 줄도 그대로 가린다
    expect(a.r.log).toContain('복구 실패 [IP] 에서 · 대상 [IP]')
  })

  it('ALERT_LOG 가 없고 배포 폴더에 run/ 이 없으면(저장소) 파일을 만들지 않는다', () => {
    const out = spawnSync('sh', [join(ROOT, 'deploy/ops/alert.sh'), '테스트'], {
      cwd: ROOT, encoding: 'utf8', env: { PATH: '/usr/bin:/bin' } as unknown as NodeJS.ProcessEnv,
    })
    expect(out.status).toBe(1)
    expect(existsSync(join(ROOT, 'deploy/run'))).toBe(false)
  })

  it('backup 컨테이너는 호스트와 같은 run/ops 에 남긴다 — compose 의 ALERT_LOG · CAPACITY_LOG · 마운트', () => {
    const yml = read('deploy/compose.yml')
    expect(yml).toMatch(/^\s+ALERT_LOG: \/ops-log\/alerts\.log$/m)
    expect(yml).toMatch(/^\s+CAPACITY_LOG: \/ops-log\/capacity\.log$/m)
    expect(yml).toMatch(/^\s+- \.\/run\/ops:\/ops-log$/m)
    expect(read('deploy/deploy.sh')).toMatch(/mkdir -p [^\n]*run\/ops/)
  })

  it('용량 한 줄 — 날짜 | 디스크 % | DB 크기 | 마지막 백업 크기, 읽지 못한 칸은 ?, 비밀 · 주소가 없다', () => {
    const run = (bin: Record<string, string>, withDump: boolean) => {
      const dir = mkdtempSync(join(tmpdir(), 'r223-cap-'))
      const backups = join(dir, 'backups')
      if (withDump) {
        spawnSync('mkdir', ['-p', join(backups, 'daily')])
        writeFileSync(join(backups, 'daily', 'ledger-daily-20261218T190000Z.dump'), 'x'.repeat(100))
        writeFileSync(join(backups, 'daily', 'ledger-daily-20261219T190000Z.dump'), 'x'.repeat(4321))
      }
      const log = join(dir, 'ops', 'capacity.log')
      const out = spawnSync('sh', [join(ROOT, 'deploy/backup/check.sh')], {
        cwd: ROOT, encoding: 'utf8',
        env: {
          PATH: `${fakeBin(bin)}:/usr/bin:/bin`, BACKUP_HOME: join(ROOT, 'deploy/backup'),
          POSTGRES_USER: 'ledger', POSTGRES_DB: 'ledger', PGPASSWORD: 'pw-owner-Zq81xk',
          BACKUP_TARGET: 'local', BACKUP_LOCAL_DIR: backups, CAPACITY_LOG: log, CERT_FILE: join(dir, 'none.crt'),
        } as unknown as NodeJS.ProcessEnv,
      })
      return { status: out.status, log: existsSync(log) ? readFileSync(log, 'utf8') : '' }
    }
    const ok = run({ psql: 'echo " 52428800"' }, true)
    const cells = ok.log.trim().split(' | ')
    expect(cells).toHaveLength(4)
    expect(cells[0]).toMatch(/^\d{4}-\d\d-\d\d$/)
    expect(cells[1]).toMatch(/^\d{1,3}$/)
    expect(cells[2]).toBe('52428800')
    expect(cells[3]).toBe('4321')
    expect(ok.log).not.toMatch(/pw-owner|postgres:\/\/|10\.0\./)

    const blank = run({ psql: 'echo "psql: error: connection to postgresql://ledger:pw-owner-Zq81xk@10.0.1.23 failed" >&2; exit 2' }, false)
    const b = blank.log.trim().split(' | ')
    expect(b).toHaveLength(4)
    expect(b[2]).toBe('?')
    expect(b[3]).toBe('?')
    expect(blank.log).not.toMatch(/pw-owner|postgres:\/\/|10\.0\./)
  })
})

describe('배포 스크립트 — 서버에 남는 덤프 보관 기간(13-276 · review R-226)', () => {
  /**
   * 서버의 run/dumps 에는 배포 전 덤프(predeploy-*)와 복구 직전 덤프(before-restore-*, restore.sh live)가 쌓인다.
   * 둘 다 운영 DB 전체 사본이므로 같은 기간(DUMP_KEEP_DAYS)이 지나면 지운다 — 하나만 지우면 다른 하나가 서버에 무기한 남는다.
   */
  const lines = read('deploy/deploy.sh').split('\n').map((l) => l.replace(/(^|\s)#.*$/, '').trim())
  const keepRule = (prefix: string) =>
    lines.some((l) => l === `find run/dumps -name '${prefix}-*' -mtime +"$DUMP_KEEP_DAYS" -delete`)

  it('보관 기간 값이 있다', () => {
    expect(lines.some((l) => /^DUMP_KEEP_DAYS=\$\{DUMP_KEEP_DAYS:-\d+\}$/.test(l))).toBe(true)
  })
  it('배포 전 덤프를 보관 기간이 지나면 지운다', () => {
    expect(keepRule('predeploy')).toBe(true)
  })
  it('복구 직전 덤프도 같은 보관 기간으로 지운다', () => {
    expect(keepRule('before-restore')).toBe(true)
  })
  it('restore.sh 가 만드는 복구 직전 덤프 이름이 위 규칙과 맞는다', () => {
    expect(read('deploy/restore.sh')).toMatch(/run\/dumps\/before-restore-\$stamp\.dump/)
  })
})

/**
 * 감시 신호(03-decisions 13-287 · 리뷰 R-241, 05-operations "감시 신호가 끊겼을 때"). 가짜 curl 을 둔 PATH 로 돌린다.
 * 주소가 없으면 아무것도 하지 않고, 가동 신호는 /api/health 가 ok 일 때만, 백업 신호는 백업이 성공한 뒤에만 보낸다.
 * 어느 경우든 0 으로 끝나고(백업 · 앱에 영향 없음) 주소를 출력하지 않는다.
 */
describe('감시 신호 — ops/heartbeat.sh · backup/backup.sh', () => {
  const UP = 'https://hc.example.com/ping/up-secretEXAMPLE'
  const BK = 'https://hc.example.com/ping/backup-secretEXAMPLE'
  const fakeBin = (files: Record<string, string>) => {
    const bin = mkdtempSync(join(tmpdir(), 'r241-bin-'))
    for (const [name, body] of Object.entries(files)) writeFileSync(join(bin, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 })
    return bin
  }
  /** 가짜 curl — 부른 인자를 한 번에 한 줄로 적는다. health 가 들어간 호출은 HEALTH 로, 그 밖은 SEND 로 끝난다. */
  const beat = (kind: string, env: Record<string, string>, health = 0, send = 0) => {
    const dir = mkdtempSync(join(tmpdir(), 'r241-'))
    const calls = join(dir, 'calls')
    const bin = fakeBin({
      curl: `printf '%s\\n' "$*" >> "${calls}"; case "$*" in *api/health*) exit ${health} ;; *) echo "curl: (7) $*" >&2; exit ${send} ;; esac`,
    })
    const out = spawnSync('sh', [join(ROOT, 'deploy/ops/heartbeat.sh'), kind], {
      cwd: dir, encoding: 'utf8',
      // 바깥 환경을 물려받지 않는다 — 돌리는 사람의 HEARTBEAT_URL 로 신호가 나가지 않게
      env: { PATH: `${bin}:/usr/bin:/bin`, ...env } as unknown as NodeJS.ProcessEnv,
    })
    const list = existsSync(calls) ? readFileSync(calls, 'utf8').trim().split('\n') : []
    return { status: out.status, out: String(out.stdout) + String(out.stderr), calls: list }
  }

  it('주소가 없으면 아무것도 보내지 않고 조용히 끝난다', () => {
    for (const kind of ['up', 'backup']) {
      const r = beat(kind, { LEDGER_HOST: 'itam.example.com' })
      expect(r.status).toBe(0)
      expect(r.calls).toEqual([])
      expect(r.out).toBe('')
    }
  })

  it('가동 신호 — nginx 를 거친 /api/health 가 ok 일 때만, 이름 · 인증서는 접속 주소로 확인한다', () => {
    const ok = beat('up', { HEARTBEAT_URL: UP, LEDGER_HOST: 'itam.example.com' })
    expect(ok.status).toBe(0)
    expect(ok.calls).toHaveLength(2)
    expect(ok.calls[0]).toContain('--connect-to itam.example.com:443:nginx:443 https://itam.example.com/api/health')
    expect(ok.calls[0]).not.toMatch(/(^| )-k( |$)|--insecure/)
    expect(ok.calls[1]).toContain(UP)
    expect(ok.calls.join('\n')).toContain('--max-time 5')

    const down = beat('up', { HEARTBEAT_URL: UP, LEDGER_HOST: 'itam.example.com' }, 22)
    expect(down.status).toBe(0)
    expect(down.calls).toHaveLength(1)
    expect(down.out).toContain('가동 신호를 보내지 않았다')
    expect(down.out).not.toContain('secretEXAMPLE')

    const noHost = beat('up', { HEARTBEAT_URL: UP })
    expect(noHost.status).toBe(0)
    expect(noHost.calls).toEqual([])
  })

  it('보내지 못해도 0 으로 끝나고 주소를 출력하지 않는다 · https:// 만 받는다', () => {
    const fail = beat('backup', { BACKUP_HEARTBEAT_URL: BK }, 0, 7)
    expect(fail.status).toBe(0)
    expect(fail.calls).toHaveLength(1)
    expect(fail.out).toContain('보내지 못했다(backup)')
    expect(fail.out).not.toContain('secretEXAMPLE')

    const plain = beat('backup', { BACKUP_HEARTBEAT_URL: 'http://hc.example.com/ping/x' })
    expect(plain.status).toBe(0)
    expect(plain.calls).toEqual([])
    expect(plain.out).toContain('https:// 로 시작해야 한다')
    expect(plain.out).not.toContain('hc.example.com')
  })

  it('백업 신호는 덤프가 백업 위치에 올라간 뒤에만 — pg_dump · 올리기가 실패하면 보내지 않는다', () => {
    const run = (env: Record<string, string>) => {
      const dir = mkdtempSync(join(tmpdir(), 'r241-bk-'))
      const marks = join(dir, 'beats')
      // backup.sh 를 그대로 쓰되 /backup/ 자리를 테스트 폴더로 바꾼다. env.sh · heartbeat.sh 는 가짜
      writeFileSync(join(dir, 'backup.sh'), read('deploy/backup/backup.sh').replaceAll('/backup/', `${dir}/`))
      writeFileSync(join(dir, 'env.sh'), [
        'alert() { :; }', 'BACKUP_TARGET=local',
        'store_put() { [ -z "${PUT_FAIL:-}" ]; }', 'store_prune() { :; }',
      ].join('\n'))
      writeFileSync(join(dir, 'heartbeat.sh'), `echo "$1" >> "${marks}"`)
      const bin = fakeBin({ pg_dump: '[ -z "${DUMP_FAIL:-}" ] || exit 1; while [ $# -gt 0 ]; do [ "$1" = -f ] && echo x > "$2"; shift; done; exit 0' })
      const out = spawnSync('sh', [join(dir, 'backup.sh'), 'daily'], {
        cwd: dir, encoding: 'utf8',
        env: { PATH: `${bin}:/usr/bin:/bin`, POSTGRES_USER: 'u', POSTGRES_DB: 'd', ...env } as unknown as NodeJS.ProcessEnv,
      })
      return { status: out.status, beats: existsSync(marks) ? readFileSync(marks, 'utf8').trim() : '' }
    }
    expect(run({})).toEqual({ status: 0, beats: 'backup' })
    expect(run({ DUMP_FAIL: '1' })).toEqual({ status: 1, beats: '' })
    expect(run({ PUT_FAIL: '1' })).toEqual({ status: 1, beats: '' })
  })

  it('backup 컨테이너가 스크립트와 주소를 받는다 — Dockerfile · compose · crontab · env.example', () => {
    expect(read('deploy/backup/Dockerfile')).toMatch(/^COPY ops\/heartbeat\.sh \/backup\/heartbeat\.sh$/m)
    const yml = read('deploy/compose.yml')
    expect(yml).toMatch(/^\s+HEARTBEAT_URL: \$\{HEARTBEAT_URL:-\}$/m)
    expect(yml).toMatch(/^\s+BACKUP_HEARTBEAT_URL: \$\{BACKUP_HEARTBEAT_URL:-\}$/m)
    expect(read('deploy/backup/crontab')).toMatch(/^\*\/5 \* \* \* \*\s+\/backup\/heartbeat\.sh up\b/m)
    for (const k of ['HEARTBEAT_URL', 'BACKUP_HEARTBEAT_URL']) expect(read('deploy/env.example')).toMatch(new RegExp(`^${k}=$`, 'm'))
  })
})

/**
 * 운영 배포 기록 · 성공 알림(05-operations "배포 기록과 성공 알림", 03-decisions 13-304 · 리뷰 R-258).
 * 배포의 실패 길 넷이 모두 단계를 붙여 기록하고, 성공은 요청을 넘긴 뒤 기록 · 알림하며, 둘 다 배포 결과를 바꾸지 않는다.
 * 커밋 · PR 값은 꼴이 맞을 때만 넘긴다 — 커밋 제목(사람이 쓴 글)은 셸 명령에 끼우지 않는다.
 */
describe('배포 기록 · 성공 알림 — deploy.sh · ci.yml · ops/alert.sh', () => {
  const lines = read('deploy/deploy.sh').split('\n').map((l) => l.replace(/(^|\s)#.*$/, '').trim())
  const at = (re: RegExp) => lines.findIndex((l) => re.test(l))

  it('실패 길은 모두 fail <단계> 로 끝난다 — 경보만 내고 끝나는 실패가 없다', () => {
    expect(lines.filter((l) => /^alert "배포 실패/.test(l)), '기록 없이 경보만 내는 실패').toEqual([])
    const stages = lines.map((l) => /^(?:db_roles \|\| )?fail (\w+) /.exec(l)?.[1]).filter(Boolean)
    expect(stages).toEqual(['ROLES', 'MIGRATE', 'ROLES', 'HEALTH', 'NGINX'])
    // 이전 판으로 복귀는 요청을 넘겼다가 되돌린 NGINX 에서만, 이전 벌이 있을 때만
    expect(lines.find((l) => l.startsWith('fail NGINX '))).toMatch(/"\$\(\[ "\$ACTIVE" != none \] && echo yes\)"$/)
    expect(lines.filter((l) => /^fail (ROLES|MIGRATE|HEALTH) /.test(l)).every((l) => !l.includes('echo yes'))).toBe(true)
  })

  it('성공 기록 · 알림은 요청을 넘긴 뒤, 지난 이미지 정리 앞 — 실패해도 경보만', () => {
    const done = at(/^setstate ACTIVE "\$NEXT"$/)
    const rec = at(/^record_deploy OK "app-\$NEXT" \|\| alert /)
    const note = at(/^notice "배포 완료 · /)
    const prune = at(/^prune_old_images \|\| alert /)
    expect(done).toBeGreaterThan(-1)
    expect(rec).toBeGreaterThan(done)
    expect(note).toBeGreaterThan(rec)
    expect(prune).toBeGreaterThan(note)
    expect(lines.find((l) => l.startsWith('notice() {'))).toContain('|| true')
  })

  /** deploy.sh 머리의 커밋 · PR 읽기를 그대로 떼어 bash 로 돌린다 */
  const parse = (image: string, pr: string, label = '') => {
    const from = at(/^COMMIT=\$\{IMAGE##\*:\}$/)
    const to = at(/^case "\$PR" in /)
    const snippet = lines.slice(from, to + 1).join('\n')
    // 가짜 docker — 이미지 라벨(공개 버전 이미지의 커밋)을 돌려준다. 라벨이 없으면 실패
    const bin = mkdtempSync(join(tmpdir(), 'deploy-label-'))
    writeFileSync(join(bin, 'docker'), label ? `#!/bin/sh\nprintf '%s\\n' '${label}'\n` : '#!/bin/sh\nexit 1\n', { mode: 0o755 })
    const r = spawnSync('bash', ['-euc', `IMAGE="$1"; set -- "$1" "$2"\n${snippet}\nprintf '%s|%s' "$COMMIT" "$PR"`, 'x', image, pr],
      { encoding: 'utf8', env: { ...process.env, PATH: `${bin}:${process.env.PATH}` } })
    return r.stdout
  }
  it('커밋은 이미지 태그가 16진수 7 ~ 40자일 때만, PR 은 0 으로 시작하지 않는 숫자만', () => {
    const sha = '9f3c2e1aa0b1c2d3e4f5061728394a5b6c7d8e9f'
    expect(parse(`123456789012.dkr.ecr.ap-northeast-2.amazonaws.com/ledger:${sha}`, '131')).toBe(`${sha}|131`)
    expect(parse('registry.example.com/ledger:latest', '')).toBe('|')
    expect(parse('registry.example.com/ledger:abc', '7')).toBe('|7')
    expect(parse(`registry.example.com/ledger:${sha}0`, '')).toBe('|')
    expect(parse(`registry.example.com/ledger:${sha}`, '12;rm')).toBe(`${sha}|`)
    expect(parse(`registry.example.com/ledger:${sha}`, '012')).toBe(`${sha}|`)
  })

  it('공개 버전 이미지(태그 v0.2.0)는 이미지 라벨의 커밋을 읽는다 — 꼴이 아니면 비운다(13-315 · 리뷰 R-267)', () => {
    const sha = '9f3c2e1aa0b1c2d3e4f5061728394a5b6c7d8e9f'
    expect(parse('ghcr.io/example/k-itam:v0.2.0', '', sha)).toBe(`${sha}|`)
    expect(parse('ghcr.io/example/k-itam:v0.2.0', '')).toBe('|')
    expect(parse('ghcr.io/example/k-itam:v0.2.0', '', '$(id)')).toBe('|')
    // 태그가 커밋이면 라벨을 보지 않는다
    expect(parse(`registry.example.com/ledger:${sha}`, '', 'a'.repeat(40))).toBe(`${sha}|`)
  })

  it('CI 는 병합 커밋 제목에서 PR 번호의 숫자만 꺼낸다 — 제목은 환경변수로 받는다', () => {
    const ci = read('.github/workflows/ci.yml')
    expect(ci).toMatch(/^\s+HEAD_SUBJECT: \$\{\{ github\.event\.head_commit\.message \}\}$/m)
    expect(ci).toMatch(/"bash \/srv\/ledger\/deploy\.sh \$IMAGE \$PR"/)
    expect(ci).not.toMatch(/run: [^\n]*\$\{\{ github\.event\.head_commit/)
    const line = ci.split('\n').map((l) => l.trim()).find((l) => l.startsWith('PR=$(printf'))!
    const pr = (subject: string) => spawnSync('bash', ['-c', `${line}\nprintf '%s' "$PR"`], {
      encoding: 'utf8', env: { PATH: '/usr/bin:/bin', HEAD_SUBJECT: subject } as unknown as NodeJS.ProcessEnv,
    }).stdout
    expect(pr('Merge pull request #131 from kgg1226/claude/r258-deploy-log\n\n본문')).toBe('131')
    expect(pr('문서: 고침')).toBe('')
    expect(pr('Merge pull request #0 from x')).toBe('')
    expect(pr('x\nMerge pull request #5 from y')).toBe('')
    expect(pr('Merge pull request #12$(id) from y')).toBe('')
  })

  it('성공 알림(--notice)은 같은 메신저로 보내되 경보 기록에는 남기지 않는다', () => {
    const dir = mkdtempSync(join(tmpdir(), 'r258-'))
    const bin = mkdtempSync(join(tmpdir(), 'r258-bin-'))
    const sent = join(dir, 'sent')
    writeFileSync(join(bin, 'curl'), `#!/bin/sh\nfor a in "$@"; do printf '%s\\n' "$a"; done > "${sent}"; exit 0\n`, { mode: 0o755 })
    const log = join(dir, 'ops', 'alerts.log')
    const run = (...args: string[]) => spawnSync('sh', [join(ROOT, 'deploy/ops/alert.sh'), ...args], {
      cwd: dir, encoding: 'utf8',
      env: { PATH: `${bin}:/usr/bin:/bin`, ALERT_LOG: log, ALERT_HOST: 'ledger-host', SLACK_WEBHOOK_URL: 'https://hooks.slack.com/services/T0/B0/x' } as unknown as NodeJS.ProcessEnv,
    })
    const ok = run('--notice', '배포 완료 · PR #131 · 9f3c2e1 · 2026/12/19 21:05')
    expect(ok.status).toBe(0)
    expect(ok.stderr).toContain('[알림] 배포 완료')
    expect(readFileSync(sent, 'utf8')).toContain('{"text":"[K-ITAM · ledger-host] 배포 완료 · PR #131 · 9f3c2e1 · 2026/12/19 21:05"}')
    expect(existsSync(log)).toBe(false)
    // 경보는 그대로 남는다
    expect(run('배포 실패 — 테스트').status).toBe(0)
    expect(readFileSync(log, 'utf8')).toContain('| 보냄 | 배포 실패 — 테스트')
  })
})
