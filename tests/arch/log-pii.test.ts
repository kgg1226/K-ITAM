import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * 서버 로그의 개인정보와 배포 파일의 값 일치(03-decisions 13-406 · 리뷰 R-359, 절대 규칙 9).
 *
 * - postgres 는 `log_error_verbosity=terse` 로 돈다 — DETAIL(중복 키 값 · 위반한 행 전체)을 남기지 않는다.
 * - nginx 접근 로그 형식은 05-operations "nginx 설정에서 중요한 줄" 과 같고, 쿼리 문자열 · 참조 주소 변수가 없다.
 * - postgres 이미지 버전이 다섯 곳에서 같다. restore.sh 는 compose.yml 에서 읽는다.
 * - 기록 테이블 목록이 db-roles.sh · restore.sh · first-day-check.sh 세 곳에서 같다.
 * - CI 의 화면 테스트는 시드와 앱을 앱 역할로 실행한다.
 */
const ROOT = join(__dirname, '..', '..')
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8')

/** compose 파일에서 한 서비스 블록(들여쓰기 두 칸의 이름부터 다음 서비스 앞까지) */
function serviceBlock(yml: string, name: string): string {
  const lines = yml.split('\n')
  const start = lines.findIndex((l) => l === `  ${name}:`)
  if (start < 0) return ''
  const rest = lines.slice(start + 1)
  const end = rest.findIndex((l) => /^ {2}\S/.test(l) || /^\S/.test(l))
  return rest.slice(0, end < 0 ? undefined : end).join('\n')
}

describe('postgres 오류 로그 — DETAIL 을 남기지 않는다', () => {
  it('운영 compose 의 postgres 가 log_error_verbosity=terse 로 실행된다', () => {
    const block = serviceBlock(read('deploy/compose.yml'), 'postgres')
    expect(block).toMatch(/command:\s*\["postgres",\s*"-c",\s*"log_error_verbosity=terse"\]/)
  })
})

describe('nginx 접근 로그 — 쿼리 문자열과 참조 주소가 없다', () => {
  const conf = read('deploy/nginx/templates/default.conf.template')
  const doc = read('docs/design/05-operations.md')
  const fmt = (s: string) => s.match(/^log_format ledger '([^']*)';/m)?.[1] ?? null

  it('형식이 05-operations 와 같고, server 블록에서 그 형식을 쓴다', () => {
    expect(fmt(conf)).not.toBeNull()
    expect(fmt(conf)).toBe(fmt(doc))
    expect(conf).toMatch(/^\s+access_log \/var\/log\/nginx\/access\.log ledger;/m)
  })

  it('형식에 $request · $request_uri · $args · $http_referer 가 없다($request_method · $request_time 은 허용)', () => {
    const vars = [...fmt(conf)!.matchAll(/\$([a-z_]+)/g)].map((m) => m[1])
    for (const banned of ['request', 'request_uri', 'args', 'query_string', 'http_referer']) expect(vars).not.toContain(banned)
    expect(vars).toContain('request_method')
    expect(vars).toContain('uri')
  })
})

describe('postgres 이미지 버전 — 다섯 곳이 같다', () => {
  const versions = () => {
    const out: Record<string, string[]> = {}
    const grab = (file: string, re: RegExp) => { out[file] = [...read(file).matchAll(re)].map((m) => m[1]!) }
    grab('deploy/compose.yml', /image:\s*postgres:(\S+)/g)
    grab('deploy/backup/Dockerfile', /^FROM\s+postgres:(\S+)/gm)
    grab('.github/workflows/ci.yml', /image:\s*postgres:(\S+)/g)
    grab('docker-compose.yml', /image:\s*postgres:(\S+)/g)
    return out
  }

  it('compose · backup · CI 두 곳 · 개발용 compose 의 버전이 하나다', () => {
    const v = versions()
    expect(v['deploy/compose.yml']).toHaveLength(1)
    expect(v['deploy/backup/Dockerfile']).toHaveLength(1)
    expect(v['.github/workflows/ci.yml']).toHaveLength(2)
    expect(v['docker-compose.yml']).toHaveLength(1)
    expect(new Set(Object.values(v).flat()).size).toBe(1)
  })

  it('restore.sh 는 버전을 적지 않고 compose.yml 에서 읽으며, 읽지 못하면 중단한다', () => {
    const sh = read('deploy/restore.sh')
    expect(sh).not.toMatch(/postgres:\d/)
    expect(sh).toMatch(/PG_IMAGE=\$\(awk .*compose\.yml\)/)
    expect(sh).toMatch(/postgres:\*\) ;;\s*\*\) echo "[^"]+" >&2; exit 2 ;;/)
  })
})

describe('기록 테이블 목록 — db-roles.sh · restore.sh · first-day-check.sh 가 같다', () => {
  const list = (file: string) => {
    const m = read(file).match(/ARRAY ?\[('[a-z_]+'(?:, '[a-z_]+')*)\]/)
    return m ? m[1]!.split(', ').map((s) => s.replace(/'/g, '')) : null
  }

  it('세 파일의 목록이 같다(여섯 테이블)', () => {
    const roles = list('deploy/ops/db-roles.sh')
    expect(roles).toHaveLength(6)
    expect(list('deploy/restore.sh')).toEqual(roles)
    expect(list('deploy/ops/first-day-check.sh')).toEqual(roles)
  })
})

describe('CI 화면 테스트 — 시드와 앱을 앱 역할로', () => {
  const ci = read('.github/workflows/ci.yml')
  const e2e = ci.slice(ci.indexOf('\n  e2e:'), ci.indexOf('\n  publish:'))

  it('마이그레이션 뒤 db-roles.sh sql 을 실행하고, 시드 · 앱은 APP_DATABASE_URL 로 접속한다', () => {
    const migrate = e2e.indexOf('npx prisma migrate deploy')
    const roles = e2e.indexOf('sh deploy/ops/db-roles.sh sql')
    expect(migrate).toBeGreaterThan(0)
    expect(roles).toBeGreaterThan(migrate)
    expect(e2e).toMatch(/DATABASE_URL="\$APP_DATABASE_URL" npm run db:seed/)
    expect(e2e).toMatch(/DATABASE_URL="\$APP_DATABASE_URL" npm run start/)
  })

  it('앱 역할 비밀번호는 실행할 때 난수로 만든다', () => {
    expect(e2e).toMatch(/app_pw="\$\(openssl rand -hex 24\)"/)
    expect(e2e).toMatch(/APP_DATABASE_URL=postgresql:\/\/ledger_app:\$app_pw@/)
  })
})
