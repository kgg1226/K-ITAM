// DB 접속 역할 셋(03-decisions 13-268, 리뷰 R-218) — 앱 역할은 기록 표를 고치거나 지우지 못하고, 정리 함수로만 지운다.
// 백업 역할은 읽기만 한다. 역할 · 권한 SQL 은 배포가 쓰는 `deploy/ops/db-roles.sh sql` 을 그대로 받아 소유 역할로 돌린다 —
// 운영과 같은 구성을 테스트 DB 에도 만든다(몇 번 돌려도 같다). 비밀번호는 이 테스트가 매번 새로 만든다(테스트 DB 전용, 어디에도 남기지 않는다).
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { randomBytes, randomUUID } from 'node:crypto'
import { PrismaClient } from '@prisma/client'
import { PrismaPg } from '@prisma/adapter-pg'
import { prisma } from '@/core/infra/db'

const APP = 'ledger_app'
const BAK = 'ledger_backup'
const pw = () => randomBytes(36).toString('base64').replace(/[^A-Za-z0-9]/g, '').slice(0, 40)
const ownerUrl = new URL(process.env.DATABASE_URL!)
const urlAs = (user: string, password: string) => {
  const u = new URL(ownerUrl.toString())
  u.username = user
  u.password = password
  return u.toString()
}
const clientAs = (user: string, password: string) => new PrismaClient({ adapter: new PrismaPg({ connectionString: urlAs(user, password) }) })

/** db-roles.sh 가 내보낸 SQL 을 문장으로 나눈다 — `$$` 블록 안의 `;` 는 가르지 않는다. */
function statements(sql: string): string[] {
  const out: string[] = []
  let cur: string[] = []
  let inBlock = false
  for (const line of sql.split('\n')) {
    if (line.trim() === '' || (!inBlock && cur.length === 0 && line.trim().startsWith('--'))) continue
    cur.push(line)
    if ((line.match(/\$\$/g) ?? []).length % 2 === 1) inBlock = !inBlock
    if (!inBlock && line.trimEnd().endsWith(';')) { out.push(cur.join('\n')); cur = [] }
  }
  return out
}

/** Postgres 오류 코드 — 권한 없음은 42501 */
async function codeOf(p: Promise<unknown>): Promise<string> {
  try {
    await p
    return 'ok'
  } catch (e) {
    const m = /Code: `(\w+)`/.exec(String((e as Error).message))
    return m?.[1] ?? String((e as { code?: string }).code ?? e)
  }
}

let app: PrismaClient
let bak: PrismaClient
const OLD = new Date('1941-03-01T00:00:00Z') // 다른 테스트의 줄은 모두 이보다 늦다 — 정리 함수가 이 테스트의 줄만 지운다
const CUT = '1950-01-01T00:00:00Z'
// 정리 함수가 지키는 표별 보관 기간(년) — 함수를 마지막으로 바꾼 마이그레이션(20261223001500_pi_access_log, 리뷰 R-243)에서 읽는다
const KEEP_YEARS = (() => {
  const sql = readFileSync('prisma/migrations/20261223001500_pi_access_log/migration.sql', 'utf8')
  const years = (t: string) => {
    const m = sql.match(new RegExp(`WHEN '${t}' THEN INTERVAL '(\\d+) years?'`))
    return Number(m?.[1])
  }
  return {
    asset_event: years('asset_event'), change_log: years('change_log'), login_log: years('login_log'), deploy_record: years('deploy_record'),
    pi_access_log: years('pi_access_log'),
  }
})()
const tag = `roles-${Date.now().toString(36)}`

beforeAll(async () => {
  const appPw = pw()
  const bakPw = pw()
  const r = spawnSync('sh', ['deploy/ops/db-roles.sh', 'sql'], {
    encoding: 'utf8',
    env: {
      PATH: process.env.PATH ?? '/usr/bin:/bin', POSTGRES_DB: ownerUrl.pathname.slice(1), POSTGRES_USER: decodeURIComponent(ownerUrl.username),
      DB_APP_USER: APP, DB_APP_PASSWORD: appPw, DB_BACKUP_USER: BAK, DB_BACKUP_PASSWORD: bakPw,
    } as unknown as NodeJS.ProcessEnv,
  })
  expect(r.status, r.stderr).toBe(0)
  const list = statements(r.stdout)
  expect(list.length).toBeGreaterThan(10)
  for (const s of list) await prisma.$executeRawUnsafe(s)
  app = clientAs(APP, appPw)
  bak = clientAs(BAK, bakPw)
})

afterAll(async () => {
  await prisma.changeLog.deleteMany({ where: { entity: tag } })
  await app?.$disconnect()
  await bak?.$disconnect()
})

describe('앱 역할 — 기록 표는 INSERT · SELECT 만(13-268)', () => {
  it('일반 역할이다 — superuser · 역할 만들기 · DB 만들기가 없다', async () => {
    const [row] = await prisma.$queryRaw<{ rolsuper: boolean; rolcreaterole: boolean; rolcreatedb: boolean }[]>`
      SELECT rolsuper, rolcreaterole, rolcreatedb FROM pg_roles WHERE rolname = ${APP}`
    expect(row).toEqual({ rolsuper: false, rolcreaterole: false, rolcreatedb: false })
  })

  it('세 기록 표의 UPDATE · DELETE · TRUNCATE 가 거절된다', async () => {
    expect(await codeOf(app.$executeRaw`UPDATE change_log SET label = label WHERE false`)).toBe('42501')
    expect(await codeOf(app.$executeRaw`DELETE FROM change_log WHERE false`)).toBe('42501')
    expect(await codeOf(app.$executeRaw`UPDATE asset_event SET note = note WHERE false`)).toBe('42501')
    expect(await codeOf(app.$executeRaw`DELETE FROM asset_event WHERE false`)).toBe('42501')
    expect(await codeOf(app.$executeRaw`UPDATE login_log SET ip = ip WHERE false`)).toBe('42501')
    expect(await codeOf(app.$executeRaw`DELETE FROM login_log WHERE false`)).toBe('42501')
    expect(await codeOf(app.$executeRaw`TRUNCATE change_log`)).toBe('42501')
    // 운영 배포 기록도 기록 표다(13-304 · 리뷰 R-258)
    expect(await codeOf(app.$executeRaw`UPDATE deploy_record SET pr = pr WHERE false`)).toBe('42501')
    expect(await codeOf(app.$executeRaw`DELETE FROM deploy_record WHERE false`)).toBe('42501')
    expect(await codeOf(app.$executeRaw`TRUNCATE deploy_record`)).toBe('42501')
    // 서버 OS 적용 기록도 기록 표다(13-312 · 리뷰 R-264)
    expect(await codeOf(app.$executeRaw`UPDATE os_update_record SET result = result WHERE false`)).toBe('42501')
    expect(await codeOf(app.$executeRaw`DELETE FROM os_update_record WHERE false`)).toBe('42501')
    // 개인정보 접속기록도 기록 표다(13-289 · 리뷰 R-243)
    expect(await codeOf(app.$executeRaw`UPDATE pi_access_log SET scope = scope WHERE false`)).toBe('42501')
    expect(await codeOf(app.$executeRaw`DELETE FROM pi_access_log WHERE false`)).toBe('42501')
    expect(await codeOf(app.$executeRaw`TRUNCATE pi_access_log`)).toBe('42501')
  })

  it('기록 표에 쓰고 읽는 일, 일반 표 고치기는 된다', async () => {
    const id = randomUUID()
    expect(await app.$executeRaw`INSERT INTO change_log (id, entity, entity_id, type, action) VALUES (${id}::uuid, ${tag}, 'x', 'ROLE_TEST', 'CREATE')`).toBe(1)
    expect(await app.changeLog.count({ where: { id } })).toBe(1)
    expect(await codeOf(app.$executeRaw`UPDATE app_setting SET id = id WHERE false`)).toBe('ok')
  })

  it('마이그레이션 기록은 건드리지 못한다', async () => {
    expect(await codeOf(app.$queryRaw`SELECT 1 FROM _prisma_migrations LIMIT 1`)).toBe('42501')
  })
})

describe('정리 함수 ledger_purge_log — 앱 역할이 지우는 유일한 길', () => {
  it('기준보다 이른 줄만 지우고, 정리 기록(*_PURGE)은 남긴다', async () => {
    await prisma.changeLog.createMany({
      data: [
        { entity: tag, entityId: 'old', type: 'ROLE_OLD', action: 'CREATE', at: OLD },
        { entity: tag, entityId: 'purge', type: 'CHANGE_LOG_PURGE', action: 'DELETE', at: OLD },
        { entity: tag, entityId: 'new', type: 'ROLE_NEW', action: 'CREATE', at: new Date() },
      ],
    })
    const [r] = await app.$queryRaw<{ n: bigint }[]>`
      SELECT ledger_purge_log('change_log', (${CUT}::timestamptz AT TIME ZONE 'UTC')::timestamp(3)) AS n`
    expect(Number(r!.n)).toBe(1)
    const left = (await prisma.changeLog.findMany({ where: { entity: tag }, select: { entityId: true } })).map((x) => x.entityId).sort()
    expect(left).toContain('purge')
    expect(left).toContain('new')
    expect(left).not.toContain('old')
  })

  it('허용 목록 밖의 표 이름은 거절된다', async () => {
    expect(await codeOf(app.$queryRaw`SELECT ledger_purge_log('person', (${CUT}::timestamptz AT TIME ZONE 'UTC')::timestamp(3))`)).toBe('42501')
    expect(await codeOf(app.$queryRaw`SELECT ledger_purge_log('change_log; DROP TABLE person', (${CUT}::timestamptz AT TIME ZONE 'UTC')::timestamp(3))`)).toBe('42501')
  })

  it('보관 기간 안의 기록은 지우지 못한다 — 앱 역할이 새어도(22023)', async () => {
    const day = 86_400_000
    for (const [table, years] of Object.entries(KEEP_YEARS)) {
      const inside = new Date(Date.now() - years * 365 * day + 3 * day).toISOString()
      expect(await codeOf(app.$queryRaw`SELECT ledger_purge_log(${table}, (${inside}::timestamptz AT TIME ZONE 'UTC')::timestamp(3))`)).toBe('22023')
      expect(await codeOf(app.$queryRaw`SELECT ledger_purge_log(${table}, (now() AT TIME ZONE 'UTC')::timestamp(3))`)).toBe('22023')
    }
  })

  it('함수의 보관 기간이 정리 작업의 앱 상수와 같다', () => {
    const constant = (file: string, name: string) => Number(readFileSync(file, 'utf8').match(new RegExp(`const ${name} = (\\d+)`))?.[1])
    expect({
      asset_event: constant('modules/lifecycle/service.ts', 'EVENT_RETAIN_YEARS'),
      change_log: constant('core/app/record/change-log.ts', 'CHANGE_LOG_RETAIN_YEARS'),
      login_log: constant('modules/ip-guard/service.ts', 'LOGIN_LOG_RETAIN_YEARS'),
      // 배포 기록은 변경 이력 정리 작업이 같은 기준으로 함께 지운다(13-304 ②)
      deploy_record: constant('core/app/record/change-log.ts', 'CHANGE_LOG_RETAIN_YEARS'),
      pi_access_log: constant('core/app/record/pi-access.ts', 'PI_ACCESS_RETAIN_YEARS'),
    }).toEqual(KEEP_YEARS)
  })

  it('PUBLIC 은 함수를 부를 수 없다 — 백업 역할도 거절된다', async () => {
    expect(await codeOf(bak.$queryRaw`SELECT ledger_purge_log('change_log', (${CUT}::timestamptz AT TIME ZONE 'UTC')::timestamp(3))`)).toBe('42501')
  })
})

describe('백업 역할 — 읽기만', () => {
  it('모든 표를 읽고, 쓰기는 거절된다', async () => {
    expect(await codeOf(bak.$queryRaw`SELECT count(*) FROM change_log`)).toBe('ok')
    expect(await codeOf(bak.$queryRaw`SELECT count(*) FROM person`)).toBe('ok')
    expect(await codeOf(bak.$executeRaw`INSERT INTO change_log (id, entity, entity_id, type, action) VALUES (${randomUUID()}::uuid, ${tag}, 'b', 'ROLE_TEST', 'CREATE')`)).toBe('42501')
    expect(await codeOf(bak.$executeRaw`UPDATE person SET name = name WHERE false`)).toBe('42501')
    expect(await codeOf(bak.$executeRaw`DELETE FROM app_setting WHERE false`)).toBe('42501')
  })
})
