// 리뷰 R-397(03-decisions 13-438) — 임직원의 이름 변경과 파기를 로그인 계정에 반영한다(docs/flows/directory 18).
// 이름 변경의 두 경로(수정 화면 · CSV 가져오기), 계정 연결이 personId 인 경우와 이메일인 경우, 명단에 없는 계정의 이름 유지,
// 파기 뒤 모든 텍스트 칸에 이전 이름 · 이메일 · 공급자의 고유 번호가 없는지(변경 이력과 "남는 자리" 제외).
// 회사 계정 첫 로그인의 이름 · 사진과 파기 뒤 다시 입사는 company-login.db.test.ts. DB 를 쓰는 테스트다. 이름 · 이메일은 지어낸 값만.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { Prisma } from '@prisma/client'
import { prisma } from '@/core/infra/db'
import { cleanDb as clean } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { toCsv } from '@/core/domain/csv/write'
import {
  applyPeopleImport, changePersonStatus, createJobRole, createOrg, createPerson, disposePerson, getPeopleImportPreview, updatePerson,
} from '@/modules/directory/service'
import { runSeatSyncCleanup } from '@/modules/account/service'
import { asSuper } from '@/tests/ctx'

const tag = `ln-${Date.now().toString(36)}`
const mail = (n: string) => `${tag}-${n}@example.com`
const OP = `${tag}-op`
const op: Ctx = asSuper(OP)

const version = async (id: string) => (await prisma.person.findUniqueOrThrow({ where: { id } })).version
const nameOf = async (userId: string) => (await prisma.user.findUniqueOrThrow({ where: { id: userId } })).name
const login = (id: string, email: string, name: string, personId: string | null = null, role = 'USER') =>
  prisma.user.create({ data: { id, name, email, role, personId } })

async function dropUsers() {
  const ids = (await prisma.user.findMany({ where: { id: { startsWith: tag } }, select: { id: true } })).map((u) => u.id)
  await prisma.loginLock.deleteMany({ where: { userId: { in: ids } } })
  await prisma.session.deleteMany({ where: { userId: { in: ids } } })
  await prisma.account.deleteMany({ where: { userId: { in: ids } } })
  await prisma.user.deleteMany({ where: { id: { in: ids } } })
}

beforeEach(async () => {
  await clean()
  await dropUsers()
  await login(OP, mail('op'), '운영자', null, 'SUPERADMIN')
})
afterAll(async () => {
  await clean()
  await dropUsers()
  await prisma.$disconnect()
})

describe('이름을 변경할 때 로그인 계정에도 반영한다', () => {
  it('수정 화면 — personId 로 연결된 계정(이메일이 달라도)과 이메일로만 연결된 계정', async () => {
    const a = await createPerson(op, { email: mail('a'), name: '김하늘', orgId: null, jobRoleId: null })
    const b = await createPerson(op, { email: mail('b'), name: '이바다', orgId: null, jobRoleId: null })
    await login(`${tag}-ua`, mail('a-old'), '김하늘', a.id)
    await login(`${tag}-ub`, mail('B'), '이바다')
    await updatePerson(op, { id: a.id, version: await version(a.id), name: '김하람' })
    await updatePerson(op, { id: b.id, version: await version(b.id), name: '이가람' })
    expect(await nameOf(`${tag}-ua`)).toBe('김하람')
    expect(await nameOf(`${tag}-ub`)).toBe('이가람')
    // 변경 이력은 PERSON_UPDATE 한 줄뿐이다
    expect(await prisma.changeLog.count({ where: { entityId: { in: [`${tag}-ua`, `${tag}-ub`] } } })).toBe(0)
  })

  it('CSV 가져오기도 같다', async () => {
    const org = await createOrg(op, { parentId: null, name: '본사' })
    await createJobRole(op, { name: '개발자', cia: { c: 2, i: 2, a: 1 } })
    const role = await prisma.jobRole.findFirstOrThrow({ where: { name: '개발자' } })
    const c = await createPerson(op, { email: mail('c'), name: '박구름', orgId: org.id, jobRoleId: role.id })
    await login(`${tag}-uc`, mail('c'), '박구름', c.id)
    const bytes = new TextEncoder().encode(toCsv(['이름', '이메일', '조직', '직책', '직무'], [['박노을', mail('c'), '본사', '', '개발자']]))
    const preview = await getPeopleImportPreview(op, bytes)
    const done = await applyPeopleImport(op, { bytes, fingerprint: preview.fingerprint })
    expect(done.applied).toBe(true)
    expect(await nameOf(`${tag}-uc`)).toBe('박노을')
  })

  it('명단과 연결되지 않은 계정(명단에 없는 최고 관리자)의 이름은 그대로다', async () => {
    const d = await createPerson(op, { email: mail('d'), name: '최별', orgId: null, jobRoleId: null })
    // 다른 사람과 연결된 계정은 이메일이 같아도 바꾸지 않는다
    const e = await createPerson(op, { email: mail('e'), name: '정해', orgId: null, jobRoleId: null })
    await login(`${tag}-ud`, mail('d'), '정해 계정', e.id)
    await updatePerson(op, { id: d.id, version: await version(d.id), name: '최은별' })
    expect(await nameOf(OP)).toBe('운영자')
    expect(await nameOf(`${tag}-ud`)).toBe('정해 계정')
  })
})

/** DB 의 모든 텍스트 · json 칸에서 찾는다. 변경 이력 · 로그인 이력 아이디 · 소프트웨어 계정 식별자는 "남는 자리"(directory 18)라 뺀다 */
async function leftovers(words: string[]): Promise<string[]> {
  const SKIP = new Set(['change_log', '_prisma_migrations'])
  const SKIP_COL = new Set(['login_log.attemptedId', 'software_account.login_id', 'software_account.loginId'])
  const cols = await prisma.$queryRaw<{ t: string; c: string }[]>`select table_name as t, column_name as c from information_schema.columns
     where table_schema = 'public' and data_type in ('text', 'character varying', 'json', 'jsonb', 'ARRAY')`
  const out: string[] = []
  for (const { t, c } of cols) {
    if (SKIP.has(t) || SKIP_COL.has(`${t}.${c}`)) continue
    for (const w of words) {
      // 표 · 칸 이름은 information_schema 에서 읽은 값이라 따옴표로만 감싼다
      const [{ n }] = await prisma.$queryRaw<{ n: bigint }[]>(
        Prisma.sql`select count(*) as n from ${Prisma.raw(`"${t}"`)} where strpos(${Prisma.raw(`"${c}"`)}::text, ${w}) > 0`,
      )
      if (n > 0n) out.push(`${t}.${c} ← ${w}`)
    }
  }
  return out
}

describe('파기하면 계정 · 연결에 이전 값이 남지 않는다', () => {
  it('이름 · 이메일 · 사진 · 공급자의 고유 번호 · 업무 도구 이메일 연결', async () => {
    const p = await createPerson(op, { email: mail('gone'), name: '한빛나', orgId: null, jobRoleId: null })
    const sub = `${tag}-provider-sub-77`
    await prisma.user.create({ data: { id: `${tag}-ug`, name: '한빛나', email: mail('gone'), role: 'USER', personId: p.id, image: 'https://pics.example.com/g.jpg' } })
    await prisma.account.create({ data: { id: `${tag}-ug-co`, accountId: sub, providerId: 'company', userId: `${tag}-ug` } })
    await prisma.seatSyncEmailLink.create({ data: { email: mail('gone-alias'), personId: p.id, linkedBy: OP, linkedAt: new Date() } })

    await changePersonStatus(op, { id: p.id, version: await version(p.id), status: 'LEFT' })
    await prisma.person.update({ where: { id: p.id }, data: { retainUntil: new Date('2020-01-01') } })
    await disposePerson(op, { id: p.id, version: await version(p.id) })
    await runSeatSyncCleanup()

    expect(await prisma.seatSyncEmailLink.count({ where: { personId: p.id } })).toBe(0)
    expect(await leftovers(['한빛나', `${tag}-gone`, sub, 'pics.example.com'])).toEqual([])
  })
})
