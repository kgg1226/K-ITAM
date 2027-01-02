// 로그인 계정 목록 · 최고 관리자 이관 · 해제 · 계정 삭제(03-flows 4 · 22). DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb } from '@/tests/db/clean'
import { giveGroup } from '@/tests/db/perm'
import { ASSET_MANAGER, asCtx, asSuper } from '@/tests/ctx'
import { verifyPassword } from '@/lib/password'
import { Conflict, Invalid, NotFound } from '@/core/domain/errors'
import { invalidateGuard } from '@/core/app/access/guard'
import { disposedEmail, isLoginLocked, lockLoginOfPerson, unlockLoginOfPerson } from '@/core/app/account/lock'
import { getUserPermissions, grantAccount, listGrantPick, saveGroup, saveUserPermissions } from '@/core/app/access/admin'
import { deleteAccount } from '@/core/app/access/delete-account'
import { listLedgerUsersForExport } from '@/core/app/access/ledger-users'
import { listLoginAccounts } from '@/core/app/access/login-accounts'
import { listTransferPick, releaseSuperadmin, transferSuperadmin } from '@/core/app/access/superadmin'

const company = vi.hoisted(() => ({ on: false }))
vi.mock('@/core/app/access/company', async (orig) => ({ ...(await orig<object>()), isCompanyLoginOn: () => company.on }))

const tag = `su-${Date.now().toString(36)}`
const id = (n: string) => `${tag}-${n}`
const mail = (n: string) => `${id(n)}@example.com`
const ME = id('me')
const TO = id('to')
const me = asSuper(ME)
const HOME = '203.0.113.7'
const AWAY = '198.51.100.9'

/** 로그인 계정 하나 — `person` 이면 같은 이메일의 임직원을 만들어 연결한다 */
async function account(n: string, o: { role?: 'USER' | 'SUPERADMIN'; person?: 'ACTIVE' | 'ON_LEAVE' | 'LEFT'; signedIn?: string | false } = {}) {
  const p = o.person ? await prisma.person.create({ data: { name: `이름 ${n}`, email: mail(n), status: o.person } }) : null
  await prisma.user.create({ data: { id: id(n), name: p?.name ?? 'admin', email: mail(n), role: o.role ?? 'USER', personId: p?.id ?? null } })
  if (o.signedIn !== false) await prisma.loginLog.create({ data: { userId: id(n), ip: o.signedIn ?? HOME, result: 'SUCCESS' } })
  return p
}
const session = (n: string) =>
  prisma.session.create({ data: { id: id(`s-${n}`), token: id(`t-${n}`), userId: id(n), expiresAt: new Date(Date.now() + 3_600_000) } })
const roleOf = async (userId: string) => (await prisma.user.findUniqueOrThrow({ where: { id: userId } })).role
const changes = () => prisma.permissionChange.findMany({ orderBy: { at: 'asc' }, select: { kind: true, targetUserId: true, reason: true, changedBy: true, before: true, after: true } })

async function dropMine() {
  const mine = { startsWith: tag }
  await prisma.loginLock.deleteMany({ where: { userId: mine } })
  await prisma.session.deleteMany({ where: { userId: mine } })
  await prisma.account.deleteMany({ where: { userId: mine } })
  await prisma.user.deleteMany({ where: { id: mine } })
}

beforeEach(async () => {
  company.on = false
  await cleanDb()
  await dropMine()
  invalidateGuard()
  // 다른 테스트 파일이 남긴 최고 관리자가 판정에 들지 않게 막아 둔다
  const others = await prisma.user.findMany({ where: { role: 'SUPERADMIN', NOT: { id: { startsWith: tag } } }, select: { id: true } })
  for (const o of others) await prisma.loginLock.upsert({ where: { userId: o.id }, create: { userId: o.id, reason: 'DEFAULT_ACCOUNT' }, update: {} })
})
afterAll(async () => {
  await cleanDb()
  await dropMine()
  await prisma.$disconnect()
})

describe('로그인 계정 목록(03-flows 22)', () => {
  const mine = async () => (await listLoginAccounts(me)).rows.filter((r) => r.userId.startsWith(tag))

  it('권한이 없는 계정도 나온다 — 본인 · 최고 관리자 · 차단되지 않은 계정 순, 차단의 까닭과 첫 로그인 전을 가른다', async () => {
    await account('me', { role: 'SUPERADMIN', person: 'ACTIVE' })
    await account('second', { role: 'SUPERADMIN' })
    await account('plain', { person: 'ACTIVE', signedIn: false })
    await account('left', { person: 'LEFT' })
    await account('base', { role: 'SUPERADMIN' })
    await prisma.loginLock.createMany({ data: [{ userId: id('left'), reason: 'PERSON_LEFT' }, { userId: id('base'), reason: 'DEFAULT_ACCOUNT' }] })
    const gid = await giveGroup([ME], ASSET_MANAGER)

    const rows = await mine()
    expect(rows.map((r) => r.userId)).toEqual([ME, id('second'), id('base'), id('plain'), id('left')])
    const by = new Map(rows.map((r) => [r.userId, r]))
    expect(by.get(ME)).toMatchObject({ me: true, superadmin: true, tags: ['자산 담당자'], groupIds: [gid], lock: null })
    expect(by.get(id('second'))).toMatchObject({ me: false, superadmin: true, tags: [] })
    expect(by.get(id('plain'))).toMatchObject({ superadmin: false, tags: [], lastLoginAt: null, lock: null })
    expect(by.get(id('left'))).toMatchObject({ lock: 'LEFT' })
    expect(by.get(id('base'))).toMatchObject({ lock: 'OTHER' })
  })

  it('파기로 가린 계정은 뺀다 — 차단이 풀린 채 남은 계정은 보인다', async () => {
    await account('me', { role: 'SUPERADMIN' })
    for (const n of ['gone', 'odd']) {
      await account(n)
      await prisma.user.update({ where: { id: id(n) }, data: { email: disposedEmail(id(n)) } })
    }
    await prisma.loginLock.create({ data: { userId: id('gone'), reason: 'PERSON_LEFT' } })
    expect((await mine()).map((r) => r.userId)).toEqual([ME, id('odd')])
  })
})

describe('새 최고 관리자 후보', () => {
  it('임직원과 연결되고 차단되지 않은 일반 계정만 — 로그인한 적이 없으면 선택할 수 없다. id 는 계정의 id', async () => {
    await account('me', { role: 'SUPERADMIN' })
    await account('to', { person: 'ACTIVE' })
    await account('new', { person: 'ON_LEAVE', signedIn: false })
    await account('alone')
    await account('left', { person: 'LEFT' })
    await account('locked', { person: 'ACTIVE' })
    await prisma.loginLock.create({ data: { userId: id('locked'), reason: 'DEFAULT_ACCOUNT' } })
    const r = await listTransferPick(me, tag)
    expect(r.rows.map((x) => [x.id, x.blocked, x.status])).toEqual([[id('new'), true, 'ON_LEAVE'], [TO, false, 'ACTIVE']])
    expect(r.rows[1]!.orgName).toBe(mail('to'))
    expect((await listTransferPick(me, '이름 to')).rows.map((x) => x.id)).toEqual([TO])
  })

  it('최고 관리자만 — 목록 · 후보 · 이관 · 해제 모두 없는 것과 같다(404)', async () => {
    const other = asCtx(id('x'), { ...ASSET_MANAGER, access_security: 2 })
    await expect(listLoginAccounts(other)).rejects.toThrow(NotFound)
    await expect(listTransferPick(other, null)).rejects.toThrow(NotFound)
    await expect(transferSuperadmin(other, { toUserId: TO, mine: { kind: 'KEEP' }, reason: '이관' })).rejects.toThrow(NotFound)
    await expect(releaseSuperadmin(other, { userId: TO, reason: '해제' })).rejects.toThrow(NotFound)
  })
})

describe('최고 관리자 이관(03-flows 4 · 22)', () => {
  it('한 번에 — 새 최고 관리자 지정, 나는 선택한 그룹 하나만, 두 계정의 세션을 끊고 기록이 같은 사유로 남는다', async () => {
    await account('me', { role: 'SUPERADMIN', person: 'ACTIVE' })
    await account('to', { person: 'ACTIVE' })
    await giveGroup([ME], { ...ASSET_MANAGER, cost: 3 }, '예전 그룹')
    await prisma.userPermGrant.create({ data: { userId: ME, area: 'notify', level: 2, grantedBy: ME } })
    const gid = await giveGroup([], ASSET_MANAGER, '자산 담당자')
    await session('me'); await session('to')

    const out = await transferSuperadmin(me, { toUserId: TO, mine: { kind: 'GROUP', groupId: gid }, reason: ' 담당자 변경 ' })
    expect(out).toEqual({ signedOut: true, tempPassword: null })
    expect([await roleOf(TO), await roleOf(ME)]).toEqual(['SUPERADMIN', 'USER'])
    expect(await prisma.session.count({ where: { userId: { in: [ME, TO] } } })).toBe(0)
    expect(await prisma.userPermGroup.findMany({ where: { userId: ME }, select: { groupId: true } })).toEqual([{ groupId: gid }])
    expect(await prisma.userPermGrant.count({ where: { userId: ME } })).toBe(0)
    expect(await prisma.loginLock.count({ where: { userId: ME } })).toBe(0)

    const log = await changes()
    expect(log.map((c) => [c.kind, c.targetUserId])).toEqual([['SUPERADMIN', TO], ['SUPERADMIN', ME], ['GROUP_MEMBER', ME], ['USER_GRANT', ME]])
    expect(log.every((c) => c.reason === '담당자 변경' && c.changedBy === ME)).toBe(true)
  })

  it('"권한 없음" 은 남아 있던 그룹까지 빼고, "최고 관리자 유지" 는 내 계정을 건드리지 않는다', async () => {
    await account('me', { role: 'SUPERADMIN', person: 'ACTIVE' })
    await account('to', { person: 'ACTIVE' })
    await account('third', { person: 'ACTIVE' })
    await giveGroup([ME], ASSET_MANAGER)
    await session('me')
    expect(await transferSuperadmin(me, { toUserId: TO, mine: { kind: 'KEEP' }, reason: '한 명 추가' })).toEqual({ signedOut: false, tempPassword: null })
    expect([await roleOf(TO), await roleOf(ME)]).toEqual(['SUPERADMIN', 'SUPERADMIN'])
    expect(await prisma.session.count({ where: { userId: ME } })).toBe(1)

    await transferSuperadmin(me, { toUserId: id('third'), mine: { kind: 'NONE' }, reason: '업무 종료' })
    expect(await roleOf(ME)).toBe('USER')
    expect(await prisma.userPermGroup.count({ where: { userId: ME } })).toBe(0)
  })

  it('최고 관리자는 여러 명을 둘 수 있다 — 연결되지 않은 최고 관리자도 새로 지정한 뒤 그대로 로그인한다(13-458)', async () => {
    await account('me', { role: 'SUPERADMIN' })
    await account('second', { role: 'SUPERADMIN' })
    await account('to', { person: 'ACTIVE' })
    await session('me'); await session('second')
    expect(await transferSuperadmin(me, { toUserId: TO, mine: { kind: 'KEEP' }, reason: '한 명 추가' })).toEqual({ signedOut: false, tempPassword: null })
    expect([await roleOf(TO), await roleOf(ME), await roleOf(id('second'))]).toEqual(['SUPERADMIN', 'SUPERADMIN', 'SUPERADMIN'])
    expect(await prisma.loginLock.count({ where: { userId: { startsWith: tag } } })).toBe(0)
    expect(await prisma.session.count({ where: { userId: { in: [ME, id('second')] } } })).toBe(2)
  })

  it('연결되지 않은 내 계정도 이관한 뒤 권한을 선택한다 — 차단되지 않는다', async () => {
    await account('me', { role: 'SUPERADMIN' })
    await account('to', { person: 'ACTIVE' })
    const gid = await giveGroup([], ASSET_MANAGER)
    expect(await transferSuperadmin(me, { toUserId: TO, mine: { kind: 'GROUP', groupId: gid }, reason: '담당자 변경' })).toMatchObject({ signedOut: true })
    expect(await roleOf(ME)).toBe('USER')
    expect(await prisma.userPermGroup.count({ where: { userId: ME, groupId: gid } })).toBe(1)
    expect(await prisma.loginLock.count({ where: { userId: ME } })).toBe(0)
  })

  it('이관할 수 없는 대상 — 본인 · 이미 최고 관리자 · 로그인한 적 없음 · 연결되지 않음 · 차단됨. 아무것도 바뀌지 않는다', async () => {
    await account('me', { role: 'SUPERADMIN', person: 'ACTIVE' })
    await account('second', { role: 'SUPERADMIN', person: 'ACTIVE' })
    await account('new', { person: 'ACTIVE', signedIn: false })
    await account('alone')
    await account('locked', { person: 'ACTIVE' })
    await prisma.loginLock.create({ data: { userId: id('locked'), reason: 'PERSON_LEFT' } })
    const go = (n: string) => transferSuperadmin(me, { toUserId: id(n), mine: { kind: 'NONE' }, reason: '이관' })
    await expect(go('me')).rejects.toThrow(Invalid)
    await expect(go('second')).rejects.toThrow(/이미 최고 관리자/)
    await expect(go('new')).rejects.toThrow(/로그인한 적이 없는/)
    await expect(go('alone')).rejects.toThrow(/임직원과 연결된 계정만/)
    await expect(go('locked')).rejects.toThrow(/로그인이 차단된 계정/)
    await expect(go('none')).rejects.toThrow(NotFound)
    // 연결된 임직원이 퇴사했으면(차단 줄이 없어도) 지정할 수 없다
    await account('gone', { person: 'LEFT' })
    await expect(go('gone')).rejects.toThrow(/재직 · 휴직 중인 임직원/)
    await expect(transferSuperadmin(me, { toUserId: id('alone'), mine: { kind: 'NONE' }, reason: ' ' })).rejects.toThrow(/변경 사유/)
    expect(await changes()).toEqual([])
    expect(await roleOf(ME)).toBe('SUPERADMIN')
  })

  it('없는 그룹을 고르면 지정까지 모두 취소된다 — 한 트랜잭션', async () => {
    await account('me', { role: 'SUPERADMIN', person: 'ACTIVE' })
    await account('to', { person: 'ACTIVE' })
    await expect(transferSuperadmin(me, { toUserId: TO, mine: { kind: 'GROUP', groupId: crypto.randomUUID() }, reason: '이관' })).rejects.toThrow(Invalid)
    expect([await roleOf(TO), await roleOf(ME)]).toEqual(['USER', 'SUPERADMIN'])
    expect(await changes()).toEqual([])
  })

  it('화면을 연 뒤 해제된 사람의 요청은 거부한다 — 두 명이 동시에 이관해도 지정은 한 번', async () => {
    await account('me', { role: 'SUPERADMIN', person: 'ACTIVE' })
    await account('second', { role: 'SUPERADMIN', person: 'ACTIVE' })
    await account('to', { person: 'ACTIVE' })
    const go = (n: string) => transferSuperadmin(asSuper(id(n)), { toUserId: TO, mine: { kind: 'NONE' }, reason: '이관' })
    const both = await Promise.allSettled([go('me'), go('second')])
    expect(both.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    const loser = both[0]!.status === 'rejected' ? 'me' : 'second'
    expect(await roleOf(id(loser))).toBe('SUPERADMIN')
    const winner = loser === 'me' ? 'second' : 'me'
    await expect(go(winner)).rejects.toThrow(NotFound)
  })

  it('IP 제한이 켜져 있고 새 최고 관리자의 최근 로그인 IP 가 목록 밖이면 이관하지 않는다 — 내가 남으면 지정할 수 있다', async () => {
    await account('me', { role: 'SUPERADMIN', person: 'ACTIVE' })
    await account('to', { person: 'ACTIVE', signedIn: AWAY })
    await prisma.ipAllowlist.create({ data: { cidr: `${HOME}/32`, createdBy: ME } })
    await prisma.ipSetting.upsert({
      where: { id: 1 }, create: { id: 1, enabled: true, confirmedAt: new Date() }, update: { enabled: true, confirmedAt: new Date() },
    })
    invalidateGuard()
    await expect(transferSuperadmin(me, { toUserId: TO, mine: { kind: 'NONE' }, reason: '이관' })).rejects.toThrow(/허용 목록 밖/)
    await transferSuperadmin(me, { toUserId: TO, mine: { kind: 'KEEP' }, reason: '한 명 추가' })
    expect(await roleOf(TO)).toBe('SUPERADMIN')
  })

  it('회사 계정으로만 로그인하던 사람에게는 임시 비밀번호를 함께 만든다 — 최고 관리자는 비밀번호로 로그인한다(03-flows 32)', async () => {
    company.on = true
    await account('me', { role: 'SUPERADMIN', person: 'ACTIVE' })
    await account('to', { person: 'ACTIVE' })
    const out = await transferSuperadmin(me, { toUserId: TO, mine: { kind: 'NONE' }, reason: '이관' })
    const acc = await prisma.account.findFirstOrThrow({ where: { userId: TO, providerId: 'credential' } })
    expect(await verifyPassword({ hash: acc.password!, password: out.tempPassword! })).toBe(true)
    expect((await prisma.user.findUniqueOrThrow({ where: { id: TO } })).mustChangePassword).toBe(true)
    // 원문은 어디에도 남지 않는다
    const kept = JSON.stringify([await changes(), await prisma.changeLog.findMany()])
    expect(kept).not.toContain(out.tempPassword!)
  })
})

describe('최고 관리자 해제', () => {
  it('다른 최고 관리자만 — 권한 그룹은 그대로 남고 세션이 끊긴다. 본인은 이관으로만', async () => {
    await account('me', { role: 'SUPERADMIN' })
    await account('second', { role: 'SUPERADMIN' })
    const gid = await giveGroup([id('second')], ASSET_MANAGER)
    await session('second')
    await expect(releaseSuperadmin(me, { userId: ME, reason: '해제' })).rejects.toThrow(/\[이관\]/)
    await releaseSuperadmin(me, { userId: id('second'), reason: '중복 계정 정리' })
    expect(await roleOf(id('second'))).toBe('USER')
    expect(await prisma.session.count({ where: { userId: id('second') } })).toBe(0)
    expect(await prisma.userPermGroup.findMany({ where: { userId: id('second') }, select: { groupId: true } })).toEqual([{ groupId: gid }])
    expect(await changes()).toMatchObject([{ kind: 'SUPERADMIN', targetUserId: id('second'), reason: '중복 계정 정리' }])
    await expect(releaseSuperadmin(me, { userId: id('second'), reason: '다시' })).rejects.toThrow(Conflict)
  })

  it('두 최고 관리자가 동시에 서로를 해제해도 한 명은 남는다', async () => {
    await account('me', { role: 'SUPERADMIN' })
    await account('second', { role: 'SUPERADMIN' })
    const done = await Promise.allSettled([
      releaseSuperadmin(me, { userId: id('second'), reason: '정리' }), releaseSuperadmin(asSuper(id('second')), { userId: ME, reason: '정리' }),
    ])
    expect(done.filter((d) => d.status === 'fulfilled')).toHaveLength(1)
    expect(await prisma.user.count({ where: { role: 'SUPERADMIN', id: { startsWith: tag } } })).toBe(1)
  })
})

describe('계정 삭제(03-flows 22 "계정 삭제", 13-459)', () => {
  const remove = (n: string, reason = '중복 계정 정리') => deleteAccount(me, { userId: id(n), reason })
  const listed = async () => (await listLoginAccounts(me)).rows.map((r) => r.userId).filter((x) => x.startsWith(tag))

  it('권한 · 로그인 수단 · 세션을 모두 없애고 목록과 내보내기에서 뺀다 — 행과 이력은 남는다', async () => {
    await account('me', { role: 'SUPERADMIN', person: 'ACTIVE' })
    await account('to', { role: 'SUPERADMIN', person: 'ACTIVE' })
    await giveGroup([TO], ASSET_MANAGER)
    await prisma.userPermGrant.create({ data: { userId: TO, area: 'notify', level: 2, grantedBy: ME } })
    await prisma.ipRestrictedUser.create({ data: { userId: TO, addedBy: ME } })
    await prisma.notificationReceiver.create({ data: { kind: 'PERSON_RETENTION', userId: TO, assignedBy: ME } })
    await prisma.account.create({ data: { id: id('acc'), accountId: TO, providerId: 'credential', userId: TO, password: 'x' } })
    await session('to')

    await remove('to', ' 업무 종료 ')
    expect(await roleOf(TO)).toBe('USER')
    const left = await Promise.all([
      prisma.userPermGroup.count({ where: { userId: TO } }), prisma.userPermGrant.count({ where: { userId: TO } }),
      prisma.ipRestrictedUser.count({ where: { userId: TO } }), prisma.notificationReceiver.count({ where: { userId: TO } }),
      prisma.account.count({ where: { userId: TO } }), prisma.session.count({ where: { userId: TO } }),
    ])
    expect(left).toEqual([0, 0, 0, 0, 0, 0])
    expect(await isLoginLocked(TO)).toBe(true)
    expect(await listed()).toEqual([ME])
    expect((await listLedgerUsersForExport(me, 1000)).map((r) => r.email)).not.toContain(mail('to'))
    await expect(getUserPermissions(me, TO)).rejects.toThrow(NotFound)
    await expect(saveUserPermissions(me, { userId: TO, groupIds: [], levels: { asset: 1 }, ipRestricted: false, superadmin: false, reason: '다시' })).rejects.toThrow(NotFound)
    await expect(remove('to')).rejects.toThrow(NotFound)
    // 삭제하기 전에 열어 둔 권한 그룹 화면을 저장해도 다시 들어가지 않는다
    await expect(saveGroup(me, { id: null, name: `${tag} 옛 화면`, levels: { asset: 1 }, memberIds: [TO], reason: '저장' })).rejects.toThrow(/없는 계정/)

    const log = await changes()
    expect(log.map((c) => c.kind)).toEqual(['SUPERADMIN', 'GROUP_MEMBER', 'USER_GRANT', 'IP_RESTRICT', 'ACCOUNT_DELETE'])
    expect(log.every((c) => c.reason === '업무 종료' && c.changedBy === ME && c.targetUserId === TO)).toBe(true)
    expect(await prisma.changeLog.findFirstOrThrow({ where: { type: 'USER_DELETE' } })).toMatchObject({ entityId: TO, action: 'DELETE', label: '계정 삭제(이름 to)' })
    expect(await prisma.loginLog.count({ where: { userId: TO, result: 'ENDED' } })).toBe(1)
  })

  it('차단된 계정과 권한 없는 계정도 삭제한다 — 권한이 없어도 사유가 한 줄 남는다', async () => {
    await account('me', { role: 'SUPERADMIN' })
    await account('base')
    await account('plain')
    await prisma.loginLock.create({ data: { userId: id('base'), reason: 'DEFAULT_ACCOUNT' } })
    await remove('base'); await remove('plain')
    expect(await listed()).toEqual([ME])
    expect((await changes()).map((c) => [c.kind, c.targetUserId])).toEqual([['ACCOUNT_DELETE', id('base')], ['ACCOUNT_DELETE', id('plain')]])
  })

  it('본인 · 사유 없음 · 없는 계정 · 최고 관리자가 아닌 사람은 거부한다. 동시에 서로를 삭제해도 한 명은 남는다', async () => {
    await account('me', { role: 'SUPERADMIN' })
    await account('second', { role: 'SUPERADMIN' })
    await expect(remove('me')).rejects.toThrow(Invalid)
    await expect(remove('second', ' ')).rejects.toThrow(/변경 사유/)
    await expect(remove('none')).rejects.toThrow(NotFound)
    await expect(deleteAccount(asCtx(id('x'), { ...ASSET_MANAGER, access_security: 2 }), { userId: ME, reason: '삭제' })).rejects.toThrow(NotFound)
    const both = await Promise.allSettled([remove('second'), deleteAccount(asSuper(id('second')), { userId: ME, reason: '삭제' })])
    expect(both.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    expect(await prisma.user.count({ where: { role: 'SUPERADMIN', id: { startsWith: tag } } })).toBe(1)
  })

  it('삭제한 임직원은 [계정 생성]으로 다시 만든다 — 같은 계정에 새 임시 비밀번호, 예전 권한은 돌아오지 않는다', async () => {
    await account('me', { role: 'SUPERADMIN' })
    const p = await account('to', { person: 'ACTIVE' })
    await giveGroup([TO], ASSET_MANAGER)
    expect((await listGrantPick(me, mail('to'))).rows).toMatchObject([{ id: p!.id, blocked: true }])
    await remove('to')
    expect((await listGrantPick(me, mail('to'))).rows).toMatchObject([{ id: p!.id, blocked: false }])

    const out = await grantAccount(me, { personId: p!.id })
    expect(out.userId).toBe(TO)
    const acc = await prisma.account.findFirstOrThrow({ where: { userId: TO, providerId: 'credential' } })
    expect(await verifyPassword({ hash: acc.password!, password: out.tempPassword! })).toBe(true)
    expect(await isLoginLocked(TO)).toBe(false)
    expect((await listLoginAccounts(me)).rows.find((r) => r.userId === TO)).toMatchObject({ mustChangePassword: true, tags: [], lock: null })
    expect(await prisma.changeLog.count({ where: { type: 'USER_CREATE', entityId: TO } })).toBe(1)
  })

  it('퇴사 처리 · 퇴사 되돌리기는 삭제한 계정을 살리지 않는다', async () => {
    await account('me', { role: 'SUPERADMIN' })
    const p = await account('to', { person: 'ACTIVE' })
    await remove('to')
    await prisma.$transaction(async (tx) => {
      expect(await lockLoginOfPerson(tx, me, { id: p!.id, email: mail('to') })).toEqual({ lockedUserId: null })
      expect(await unlockLoginOfPerson(tx, me, { email: mail('to') })).toEqual({ unlockedUserId: null })
    })
    expect(await prisma.loginLock.findUniqueOrThrow({ where: { userId: TO } })).toMatchObject({ reason: 'ACCOUNT_DELETED' })
  })
})
