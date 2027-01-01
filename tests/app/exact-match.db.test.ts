// 리뷰 R-396(03-decisions 13-437) — 이메일 · 이름의 `_` · `%` 가 다른 글자와 일치하지 않는다(rulebook 02-data "대소문자를 구분하지 않는 조회").
// Prisma 의 `equals` + `mode: 'insensitive'` 는 이스케이프 없는 ILIKE 였다. 재현: 프로젝트 파일 kitam-board-drafts/exact-match-0101/.
// DB 를 쓰는 테스트다. 사람 · 이메일은 example.com 지어낸 값만.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb as clean } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { changePersonStatus, createPerson } from '@/modules/directory/service'
import { findPersonByEmail } from '@/modules/directory/reads'
import { createInstallLocation, listAssets } from '@/modules/lifecycle/service'
import { listSoftware } from '@/modules/account/service'
import { grantAccount } from '@/core/app/access/admin'
import { checkCompanyAccount } from '@/core/app/access/company'
import { ctxOfUser } from '@/core/app/access/perms'
import { resetPasswordFromShell } from '@/core/app/access/recover'
import { hashPassword } from '@/lib/password'
import { OLD_ADMIN, asCtx, asSuper } from '@/tests/ctx'

const tag = `xm-${Date.now().toString(36)}`
const mail = (local: string) => `${tag}-${local}@example.com`
const OP = `${tag}-op`
const op: Ctx = asSuper(OP)
const admin: Ctx = asCtx(`${tag}-ad`, OLD_ADMIN)

const person = (name: string, local: string) => createPerson(op, { email: mail(local), name, orgId: null, jobRoleId: null })
const version = async (id: string) => (await prisma.person.findUniqueOrThrow({ where: { id } })).version
const leave = async (id: string) => changePersonStatus(op, { id, version: await version(id), status: 'LEFT' })
const lockOf = (userId: string) => prisma.loginLock.findUnique({ where: { userId } })
const userOf = (email: string) => prisma.user.findFirstOrThrow({ where: { email } })

async function dropUsers() {
  const ids = (await prisma.user.findMany({ where: { email: { startsWith: tag } }, select: { id: true } })).map((u) => u.id)
  ids.push(OP)
  await prisma.loginLock.deleteMany({ where: { userId: { in: ids } } })
  await prisma.session.deleteMany({ where: { userId: { in: ids } } })
  await prisma.account.deleteMany({ where: { userId: { in: ids } } })
  await prisma.user.deleteMany({ where: { id: { in: ids } } })
}

beforeEach(async () => {
  await clean()
  await dropUsers()
  await prisma.user.create({ data: { id: OP, name: '운영자', email: `${tag}op@example.com`, role: 'SUPERADMIN' } })
})
afterAll(async () => {
  await clean()
  await dropUsers()
  await prisma.$disconnect()
})

describe('퇴사 처리는 같은 이메일의 로그인 계정만 막는다', () => {
  it('계정이 없는 ha_rin 을 퇴사 처리해도 재직자 ha-rin 의 로그인은 막히지 않는다', async () => {
    const a = await person('윤하린', 'ha-rin')
    const b = await person('윤하림', 'ha_rin')
    const { userId } = await grantAccount(op, { personId: a.id })
    await leave(b.id)
    expect(await lockOf(userId)).toBeNull()
  })

  it('두 사람 모두 계정이 있고 ga_on 의 계정 행이 나중에 바뀌어도, ga_on 만 막힌다', async () => {
    const a = await person('한가온', 'ga-on')
    const b = await person('한가은', 'ga_on')
    const ua = await grantAccount(op, { personId: a.id })
    const ub = await grantAccount(op, { personId: b.id })
    await prisma.user.update({ where: { id: ub.userId }, data: { name: '한가은 계정' } })
    await leave(b.id)
    expect(await lockOf(ua.userId)).toBeNull()
    expect((await lockOf(ub.userId))?.personId).toBe(b.id)
  })

  it('대문자로 저장한 이메일은 지금처럼 일치한다', async () => {
    const a = await person('정도윤', 'Do.Yun')
    await prisma.user.create({ data: { id: `${tag}-up`, name: '정도윤', email: mail('do.yun'), role: 'USER' } })
    await leave(a.id)
    expect((await lockOf(`${tag}-up`))?.personId).toBe(a.id)
  })
})

describe('계정 생성 · 임직원 찾기', () => {
  it('do.yun 의 계정이 있어도 do_yun 의 계정을 만들 수 있다', async () => {
    const a = await person('정도윤', 'do.yun')
    const b = await person('정다운', 'do_yun')
    const ua = await grantAccount(op, { personId: a.id })
    const ub = await grantAccount(op, { personId: b.id })
    expect(ub.userId).not.toBe(ua.userId)
    expect((await prisma.user.findUniqueOrThrow({ where: { id: ub.userId } })).email).toBe(mail('do_yun'))
  })

  it('CSV 사용자 칸의 do_yun 은 do.yun 을 반환하지 않는다', async () => {
    const a = await person('정도윤', 'do.yun')
    expect(await findPersonByEmail(admin, mail('do_yun'))).toBeNull()
    expect((await findPersonByEmail(admin, mail('DO.YUN')))?.id).toBe(a.id)
  })
})

describe('설치 위치 이름 · 검색', () => {
  it('"A-1 구역" 이 있어도 "A_1 구역" 을 등록할 수 있고, 대소문자만 다른 이름은 거절한다', async () => {
    await createInstallLocation(admin, { name: `${tag} A-1 구역`, protectedZone: false })
    await expect(createInstallLocation(admin, { name: `${tag} A_1 구역`, protectedZone: false })).resolves.toHaveProperty('id')
    await expect(createInstallLocation(admin, { name: `${tag.toUpperCase()} A-1 구역`, protectedZone: false })).rejects.toThrow()
  })

  it('자산 · 소프트웨어 검색의 _ · % · \\ 는 글자 그대로 찾는다', async () => {
    for (const [no, name] of [['XM-1', `${tag} 노트북`], ['XM-2', `${tag} 50% 할인`], ['XM-3', `${tag} back\\slash`]] as const) {
      await prisma.asset.create({ data: { assetNo: `${tag}-${no}`, name } })
    }
    for (const name of [`${tag} Notepad`, `${tag} snake_case`]) await prisma.software.create({ data: { name, type: 'SAAS' } })
    const assets = async (q: string) => (await listAssets(admin, { q })).map((r) => r.name).sort()
    expect(await assets('%')).toEqual([`${tag} 50% 할인`])
    expect(await assets('_')).toEqual([])
    expect(await assets('\\')).toEqual([`${tag} back\\slash`])
    const sw = async (q: string) => (await listSoftware(admin, { q })).map((r) => r.name)
    expect(await sw('_')).toEqual([`${tag} snake_case`])
    expect(await sw('%')).toEqual([])
  })
})

describe('로그인 계정과 임직원의 연결', () => {
  it('회사 계정 로그인의 임직원 확인 — do_yun 은 재직자 do.yun 으로 통과하지 않는다', async () => {
    await person('정도윤', 'do.yun')
    expect(await checkCompanyAccount({ email: mail('do_yun'), emailVerified: true, ip: null, userAgent: null })).not.toBeNull()
    expect(await checkCompanyAccount({ email: mail('DO.YUN'), emailVerified: true, ip: null, userAgent: null })).toBeNull()
  })

  it('로그인 계정과 임직원의 자동 연결 — 이메일이 정확히 같은 사람만 잇는다', async () => {
    const a = await person('정도윤', 'do.yun')
    await prisma.user.create({ data: { id: `${tag}-u1`, name: 'x', email: mail('do_yun'), role: 'USER' } })
    await prisma.user.create({ data: { id: `${tag}-u2`, name: 'y', email: mail('Do.Yun'), role: 'USER' } })
    expect((await ctxOfUser(prisma, await userOf(mail('do_yun')))).personId).toBeNull()
    expect((await ctxOfUser(prisma, await userOf(mail('Do.Yun')))).personId).toBe(a.id)
  })

  it('서버 명령의 비밀번호 재설정 — do_yun 은 do.yun 의 계정을 재설정하지 않는다', async () => {
    await prisma.user.create({ data: { id: `${tag}-pw`, name: 'z', email: mail('do.yun'), role: 'SUPERADMIN' } })
    await prisma.account.create({
      data: { id: `${tag}-pw-cred`, accountId: `${tag}-pw`, providerId: 'credential', userId: `${tag}-pw`, password: await hashPassword('x') },
    })
    expect(await resetPasswordFromShell(mail('do_yun'))).toEqual({ result: 'NO_USER' })
    expect((await resetPasswordFromShell(mail('DO.YUN'))).result).not.toBe('NO_USER')
  })
})
