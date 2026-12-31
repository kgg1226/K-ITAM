// 권한 그룹 · 사용자별 권한 · 권한 부여 · 최고 관리자 지정 · IP 제한 대상(단계 U-3, 03-flows 22 · 2, 07-permissions).
// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb } from '@/tests/db/clean'
import { verifyPassword } from '@/lib/password'
import { NO_PERMS, type Ctx } from '@/core/domain/auth/ctx'
import { Conflict, Invalid, NotFound } from '@/core/domain/errors'
import { ctxOfUser, isIpRestrictedUser, permsOf } from '@/core/app/access/perms'
import { invalidateGuard } from '@/core/app/access/guard'
import { onSignIn } from '@/core/app/access/sign-in'
import {
  deleteGroup, getGroup, getUserPermissions, grantAccount, listGroups,
  listPermissionChanges, previewGroupChange, reissuePassword, saveGroup, saveUserPermissions,
} from '@/core/app/access/admin'
import { ASSET_MANAGER, asCtx, asSuper } from '@/tests/ctx'
import { giveGroup } from '@/tests/db/perm'
import { listLedgerUsersForExport } from '@/core/app/access/ledger-users'
import { listLoginAccounts } from '@/core/app/access/login-accounts'

// 이 파일이 만드는 계정. user 는 cleanDb 가 지우지 않으므로(시드 계정을 남긴다) 끝에서 직접 지운다.
const tag = `perm-${Date.now().toString(36)}`
const id = (n: string) => `${tag}-${n}`
const SU = id('su')
const A = id('a')
const B = id('b')
const su: Ctx = asSuper(SU)

const HOME = '203.0.113.7'
const AWAY = '198.51.100.9'

async function user(userId: string, role: 'USER' | 'SUPERADMIN' = 'USER', personId: string | null = null) {
  await prisma.user.upsert({
    where: { id: userId },
    create: { id: userId, name: userId, email: `${userId}@example.com`, role, personId },
    update: { role, personId, mustChangePassword: false },
  })
}

async function person(email: string, status: 'ACTIVE' | 'ON_LEAVE' | 'LEFT' = 'ACTIVE') {
  return prisma.person.create({ data: { email, name: '가상 임직원', status }, select: { id: true } })
}

async function dropMine() {
  const mine = { startsWith: tag }
  await prisma.session.deleteMany({ where: { userId: mine } })
  await prisma.account.deleteMany({ where: { userId: mine } })
  await prisma.user.deleteMany({ where: { OR: [{ id: mine }, { email: { startsWith: tag } }] } })
}

beforeEach(async () => {
  await cleanDb()
  await dropMine()
  invalidateGuard()
  await user(SU, 'SUPERADMIN')
  await user(A)
  await user(B)
})
afterAll(async () => {
  await cleanDb()
  await dropMine()
  await prisma.$disconnect()
})

describe('실제 권한 — 더하기만 한다(07-permissions)', () => {
  it('그룹 둘의 권한은 항목마다 높은 쪽을 따른다', async () => {
    await giveGroup([A], { ...NO_PERMS, asset: 1, cost: 3 }, '그룹 하나')
    await giveGroup([A], { ...NO_PERMS, asset: 3, cost: 1, loss: 2 }, '그룹 둘')
    const c = (await permsOf(prisma, [A])).get(A)!
    expect(c.perms).toMatchObject({ asset: 3, cost: 3, loss: 2, software: 0 })
  })

  it('개별 추가는 그룹 위에 더해진다 — 그룹보다 낮게 고르면 저장하지 않는다(개인별로 낮출 수 없다)', async () => {
    const gid = await giveGroup([], ASSET_MANAGER)
    await saveUserPermissions(su, {
      userId: A, groupIds: [gid], levels: { cost: 2 }, ipRestricted: false, superadmin: false, reason: '비용 정산 지원',
    })
    expect((await permsOf(prisma, [A])).get(A)!.perms).toMatchObject({ ...ASSET_MANAGER, cost: 2 })
    expect(await prisma.userPermGrant.findMany({ where: { userId: A }, select: { area: true, level: true } }))
      .toEqual([{ area: 'cost', level: 2 }])

    await expect(saveUserPermissions(su, {
      userId: A, groupIds: [gid], levels: { asset: 1 }, ipRestricted: false, superadmin: false, reason: '낮추기',
    })).rejects.toThrow(/개인별로 낮출 수 없습니다/)
  })

  it('항목의 최고 단계를 넘는 값은 저장되지 않는다 — 로그인 이력에는 삭제가 없다', async () => {
    await expect(saveUserPermissions(su, {
      userId: A, groupIds: [], levels: { login_log: 3 }, ipRestricted: false, superadmin: false, reason: '테스트',
    })).rejects.toThrow(Invalid)
    await expect(saveGroup(su, { id: null, name: '넘침', levels: { change_log: 2 }, memberIds: [], reason: '테스트' }))
      .rejects.toThrow(Invalid)
    expect(await prisma.userPermGrant.count()).toBe(0)
    expect(await prisma.permGroup.count()).toBe(0)
  })

  it('사유는 필수다 — 비우면 아무것도 바뀌지 않는다', async () => {
    await expect(saveUserPermissions(su, {
      userId: A, groupIds: [], levels: { asset: 1 }, ipRestricted: false, superadmin: false, reason: '  ',
    })).rejects.toThrow(/변경 사유/)
    expect(await prisma.permissionChange.count()).toBe(0)
  })

  it('저장과 permission_change 가 한 트랜잭션이다 — 바뀐 종류마다 한 줄, 이름 · 이메일 없이', async () => {
    const gid = await giveGroup([], ASSET_MANAGER)
    await saveUserPermissions(su, {
      userId: A, groupIds: [gid], levels: { cost: 3 }, ipRestricted: false, superadmin: false, reason: '담당 지정',
    })
    const rows = await prisma.permissionChange.findMany({ orderBy: { kind: 'asc' } })
    expect(rows.map((r) => [r.kind, r.targetUserId, r.changedBy, r.source, r.reason])).toEqual([
      ['GROUP_MEMBER', A, SU, 'USER', '담당 지정'],
      ['USER_GRANT', A, SU, 'USER', '담당 지정'],
    ])
    expect(rows[0]!.after).toEqual({ groups: ['자산 담당자'] })
    expect(JSON.stringify(rows)).not.toContain('@example.com')
  })

  it('최고 관리자만 연다 — 그 밖에는 화면도 쓰기도 없는 것과 같다(404)', async () => {
    const all = asCtx(A, { ...ASSET_MANAGER, access_security: 2, notify: 2, login_log: 1 })
    await expect(listLoginAccounts(all)).rejects.toThrow(NotFound)
    await expect(saveUserPermissions(all, {
      userId: B, groupIds: [], levels: {}, ipRestricted: true, superadmin: false, reason: '대상 지정',
    })).rejects.toThrow(NotFound)
    await expect(listLedgerUsersForExport(all, 10)).rejects.toThrow(NotFound)
  })
})

describe('로그인 계정과 사람 잇기(03-flows 22, 05-questions U3-5)', () => {
  it('personId 가 비면 같은 이메일(대소문자 무시)의 재직 · 휴직자로 채운다 — 저장하지 않는다', async () => {
    const p = await person(`${A.toUpperCase()}@EXAMPLE.COM`, 'ON_LEAVE')
    const c = await ctxOfUser(prisma, { id: A, email: `${A}@example.com`, role: 'USER', personId: null })
    expect(c.personId).toBe(p.id)
    expect((await prisma.user.findUniqueOrThrow({ where: { id: A } })).personId).toBeNull()
  })

  it('퇴사자와는 잇지 않는다', async () => {
    await person(`${A}@example.com`, 'LEFT')
    expect((await ctxOfUser(prisma, { id: A, email: `${A}@example.com`, role: 'USER', personId: null })).personId).toBeNull()
  })
})

describe('권한 부여 — 로그인 계정 만들기와 임시 비밀번호(03-flows 22, 05-questions U3-3)', () => {
  it('계정이 없으면 임시 비밀번호로 만들고 사람과 잇는다 — 계정 · 비밀번호 · 이력이 한 트랜잭션', async () => {
    const p = await person(`${tag}-new@example.com`)
    const out = await grantAccount(su, { personId: p.id })
    expect(out.tempPassword).toMatch(/^.{12,}$/)
    const u = await prisma.user.findUniqueOrThrow({ where: { id: out.userId } })
    expect(u).toMatchObject({ personId: p.id, mustChangePassword: true, role: 'USER', email: `${tag}-new@example.com` })
    const acc = await prisma.account.findFirstOrThrow({ where: { userId: out.userId, providerId: 'credential' } })
    expect(await verifyPassword({ hash: acc.password!, password: out.tempPassword! })).toBe(true)
    const log = await prisma.changeLog.findFirstOrThrow({ where: { type: 'USER_CREATE' } })
    // 대상 글은 그 사람 이름이고 id 조각이 없다(03-decisions 13-159 ④). 이메일 · 비밀번호는 이력에 없다
    expect(log.label).toBe('계정 생성(가상 임직원)')
    expect(log.label).not.toContain(out.userId.slice(0, 8))
    expect(JSON.stringify(log)).not.toMatch(/@example\.com/)
    expect(JSON.stringify(log)).not.toContain(out.tempPassword!)
  })

  it('이미 계정이 있으면 만들지 않고 사람과 잇기만 한다', async () => {
    const p = await person(`${A}@example.com`)
    const out = await grantAccount(su, { personId: p.id })
    expect(out).toEqual({ userId: A, tempPassword: null, companyLogin: false })
    expect((await prisma.user.findUniqueOrThrow({ where: { id: A } })).personId).toBe(p.id)
  })

  it('같은 이메일의 계정이 다른 임직원에 이어져 있으면 옮기지 않는다(리뷰 408) — 이어진 사람이 지워졌으면 잇는다', async () => {
    const owner = await person(`${tag}-owner@example.com`)
    await user(id('moved'), 'USER', owner.id)
    // 계정 이메일과 같은 주소를 받은 다른 임직원
    await prisma.user.update({ where: { id: id('moved') }, data: { email: `${tag}-reused@example.com` } })
    const other = await person(`${tag}-reused@example.com`)
    await expect(grantAccount(su, { personId: other.id })).rejects.toThrow(Conflict)
    expect((await prisma.user.findUniqueOrThrow({ where: { id: id('moved') } })).personId).toBe(owner.id)
    await prisma.person.delete({ where: { id: owner.id } })
    expect((await grantAccount(su, { personId: other.id })).userId).toBe(id('moved'))
    expect((await prisma.user.findUniqueOrThrow({ where: { id: id('moved') } })).personId).toBe(other.id)
  })

  it('최고 관리자가 아니면 권한 부여를 못 한다(화면 · api 가 있다는 것도 드러내지 않음 — 404)', async () => {
    const p = await person(`${tag}-deny@example.com`)
    await expect(grantAccount(asCtx(id('dir'), { directory: 3, asset: 3 }), { personId: p.id })).rejects.toThrow(NotFound)
  })

  it('임시 비밀번호 다시 발급 — 세션을 끊고 다음 로그인 때 바꾸게 한다', async () => {
    await prisma.session.create({ data: { id: id('s1'), token: id('t1'), userId: A, expiresAt: new Date(Date.now() + 3_600_000) } })
    const { tempPassword } = await reissuePassword(su, { userId: A })
    expect(await prisma.session.count({ where: { userId: A } })).toBe(0)
    expect((await prisma.user.findUniqueOrThrow({ where: { id: A } })).mustChangePassword).toBe(true)
    const acc = await prisma.account.findFirstOrThrow({ where: { userId: A } })
    expect(await verifyPassword({ hash: acc.password!, password: tempPassword })).toBe(true)
    const re = await prisma.changeLog.findFirstOrThrow({ where: { type: 'USER_PASSWORD_REISSUE', entityId: A } })
    // 사람과 이어지지 않은 계정은 로그인 아이디(13-159 ④). 임시 비밀번호는 이력에 없다
    expect(re.label).toBe(`임시 비밀번호 다시 발급(${A}@example.com)`)
    expect(JSON.stringify(re)).not.toContain(tempPassword)
    await expect(reissuePassword(su, { userId: SU })).rejects.toThrow(Invalid)
  })
})

describe('최고 관리자 지정 · 해제(03-decisions 8-2)', () => {
  it('사람과 이어진 계정만 지정한다 — 지정하면 세션을 끊고 기본 계정의 로그인을 막는다', async () => {
    // 이 파일의 SU 를 설치 때의 기본 계정처럼 둔다(사람과 이어지지 않은 최고 관리자)
    await expect(saveUserPermissions(su, {
      userId: A, groupIds: [], levels: {}, ipRestricted: false, superadmin: true, reason: '운영 이관',
    })).rejects.toThrow(/임직원과 연결된 계정만/)

    const p = await person(`${A}@example.com`)
    await prisma.session.create({ data: { id: id('s2'), token: id('t2'), userId: A, expiresAt: new Date(Date.now() + 3_600_000) } })
    await saveUserPermissions(su, { userId: A, groupIds: [], levels: {}, ipRestricted: false, superadmin: true, reason: '운영 이관' })

    expect(await prisma.user.findUniqueOrThrow({ where: { id: A } })).toMatchObject({ role: 'SUPERADMIN', personId: p.id })
    expect(await prisma.session.count({ where: { userId: A } })).toBe(0)
    const pc = await prisma.permissionChange.findFirstOrThrow({ where: { kind: 'SUPERADMIN' } })
    expect(pc).toMatchObject({ targetUserId: A, changedBy: SU, reason: '운영 이관' })
    // 사람과 이어지지 않은 최고 관리자(기본 계정)는 로그인이 막힌다 — 시드 계정도 이 줄에 든다
    expect(await prisma.loginLock.findUnique({ where: { userId: SU } })).toMatchObject({ reason: 'DEFAULT_ACCOUNT' })
    expect(await prisma.loginLock.count({ where: { userId: A } })).toBe(0)
    // 사람과 이어지지 않은 계정의 대상 글은 로그인 아이디(03-decisions 13-159 ④) — id 조각이 없다
    const lockLog = await prisma.changeLog.findFirstOrThrow({ where: { type: 'LOGIN_LOCK', entityId: SU } })
    expect(lockLog.label).toBe(`로그인 차단 — 기본 계정(${SU}@example.com)`)
  })

  it('마지막 최고 관리자(기본 계정 제외)는 해제할 수 없다', async () => {
    await person(`${A}@example.com`)
    await saveUserPermissions(su, { userId: A, groupIds: [], levels: {}, ipRestricted: false, superadmin: true, reason: '운영 이관' })
    const a = asSuper(A)
    await expect(saveUserPermissions(a, {
      userId: A, groupIds: [], levels: {}, ipRestricted: false, superadmin: false, reason: '해제',
    })).rejects.toThrow(/마지막 최고 관리자/)
    expect((await prisma.user.findUniqueOrThrow({ where: { id: A } })).role).toBe('SUPERADMIN')
  })

  const unset = (ctx: Ctx, userId: string) => saveUserPermissions(ctx, {
    userId, groupIds: [], levels: {}, ipRestricted: false, superadmin: false, reason: '중복 계정 정리',
  })
  /** 다른 테스트 파일이 남긴 시드 계정이 셈에 들지 않게 이 파일 밖의 최고 관리자를 막아 둔다 */
  async function lockOthers() {
    const others = await prisma.user.findMany({ where: { role: 'SUPERADMIN', NOT: { id: { startsWith: tag } } }, select: { id: true } })
    for (const o of others) await prisma.loginLock.create({ data: { userId: o.id, reason: 'DEFAULT_ACCOUNT', lockedBy: SU } })
  }

  it('임직원과 연결되지 않은 최고 관리자 둘 — 하나는 해제되고 마지막 하나는 남는다(13-410 · 리뷰 R-363)', async () => {
    await lockOthers()
    await user(A, 'SUPERADMIN')
    await prisma.session.create({ data: { id: id('s3'), token: id('t3'), userId: A, expiresAt: new Date(Date.now() + 3_600_000) } })
    await unset(su, A)
    expect((await prisma.user.findUniqueOrThrow({ where: { id: A } })).role).toBe('USER')
    expect(await prisma.session.count({ where: { userId: A } })).toBe(0)
    expect(await prisma.permissionChange.findFirstOrThrow({ where: { kind: 'SUPERADMIN' } })).toMatchObject({ targetUserId: A, reason: '중복 계정 정리' })

    await expect(unset(su, SU)).rejects.toThrow(/마지막 최고 관리자/)
    expect((await prisma.user.findUniqueOrThrow({ where: { id: SU } })).role).toBe('SUPERADMIN')
  })

  it('로그인이 막힌 최고 관리자는 남은 사람으로 세지 않는다', async () => {
    await lockOthers()
    await user(A, 'SUPERADMIN')
    await prisma.loginLock.create({ data: { userId: A, reason: 'PERSON_LEFT', lockedBy: SU } })
    await expect(unset(su, SU)).rejects.toThrow(/마지막 최고 관리자/)
    // 막힌 계정 자신은 해제할 수 있다 — 남은 사람이 있다
    await unset(su, A)
    expect((await prisma.user.findUniqueOrThrow({ where: { id: A } })).role).toBe('USER')
  })

  it('두 최고 관리자가 동시에 서로를 해제해도 한 명은 남는다', async () => {
    await lockOthers()
    await user(A, 'SUPERADMIN')
    const done = await Promise.allSettled([unset(su, A), unset(asSuper(A), SU)])
    expect(done.filter((d) => d.status === 'fulfilled')).toHaveLength(1)
    expect(await prisma.user.count({ where: { role: 'SUPERADMIN', id: { startsWith: tag } } })).toBe(1)
  })
})

describe('IP 제한 대상(03-decisions 7-8, 03-flows 2)', () => {
  async function guardOn() {
    await prisma.ipAllowlist.create({ data: { cidr: `${HOME}/32`, createdBy: SU } })
    await prisma.ipSetting.upsert({
      where: { id: 1 }, create: { id: 1, enabled: true, confirmedAt: new Date() }, update: { enabled: true, confirmedAt: new Date() },
    })
    invalidateGuard()
  }
  const signIn = (userId: string, role: string, ip: string) =>
    onSignIn({ ip, userAgent: 'test', email: null, ok: true, userId, role, sessionToken: `${userId}-${ip}`, deviceToken: null })

  it('지정한 일반 사용자는 목록 밖에서 비밀번호가 맞아도 막히고 로그인 이력에 BLOCKED — 지정하지 않은 사람은 들어온다', async () => {
    await guardOn()
    await saveUserPermissions(su, { userId: A, groupIds: [], levels: {}, ipRestricted: true, superadmin: false, reason: '외부 접속 제한' })
    expect(await isIpRestrictedUser(prisma, A, 'USER')).toBe(true)

    expect(await signIn(A, 'USER', AWAY)).toEqual({ deny: true, code: 'IP_NOT_ALLOWED' })
    expect(await prisma.loginLog.findFirst({ where: { userId: A }, orderBy: { at: 'desc' } }))
      .toMatchObject({ result: 'BLOCKED', failReason: 'IP_NOT_ALLOWED' })
    expect((await signIn(A, 'USER', HOME)).deny).toBe(false)
    expect((await signIn(B, 'USER', AWAY)).deny).toBe(false)
    expect(await prisma.permissionChange.count({ where: { kind: 'IP_RESTRICT', targetUserId: A } })).toBe(1)
  })

  it('최고 관리자는 명단과 관계없이 걸린다', async () => {
    await guardOn()
    expect(await prisma.ipRestrictedUser.count({ where: { userId: SU } })).toBe(0)
    expect(await signIn(SU, 'SUPERADMIN', AWAY)).toEqual({ deny: true, code: 'IP_NOT_ALLOWED' })
  })

  it('최근 로그인 IP 가 목록 밖인 사람을 넣을 때는 한 번 더 확인받는다', async () => {
    await guardOn()
    await prisma.loginLog.create({ data: { userId: B, ip: AWAY, result: 'SUCCESS' } })
    expect((await getUserPermissions(su, B)).ipWarning).toBe(true)
    await expect(saveUserPermissions(su, {
      userId: B, groupIds: [], levels: {}, ipRestricted: true, superadmin: false, reason: '제한',
    })).rejects.toThrow(Conflict)
    await saveUserPermissions(su, {
      userId: B, groupIds: [], levels: {}, ipRestricted: true, superadmin: false, reason: '제한', confirmIpOutside: true,
    })
    expect(await isIpRestrictedUser(prisma, B, 'USER')).toBe(true)
  })
})

describe('권한 그룹(screens.md "권한 그룹", 03-flows 22)', () => {
  it('저장 전 확인 — 소속 인원마다 전 → 후, 개별 권한이 덮은 사람은 "변경 없음"', async () => {
    const gid = await giveGroup([A, B], ASSET_MANAGER)
    await prisma.userPermGrant.create({ data: { userId: B, area: 'cost', level: 1, grantedBy: SU } })
    await prisma.permGroupGrant.update({ where: { groupId_area: { groupId: gid, area: 'cost' } }, data: { level: 1 } })
    await prisma.permGroupGrant.delete({ where: { groupId_area: { groupId: gid, area: 'cost' } } })

    const rows = await previewGroupChange(su, { id: gid, levels: { ...ASSET_MANAGER }, memberIds: [A, B] })
    const cost = rows.filter((r) => r.area === 'cost')
    expect(cost.find((r) => r.userId === A)).toMatchObject({ before: 0, after: 1 })
    expect(cost.find((r) => r.userId === B)).toMatchObject({ before: 1, after: 1, via: '개별 추가' })
  })

  it('구성을 바꾸면 GROUP_GRANT 한 줄에 실제 권한이 바뀐 사람을 함께 적는다', async () => {
    const { id: gid } = await saveGroup(su, { id: null, name: '비용 담당', levels: { cost: 1 }, memberIds: [A], reason: '신설' })
    const g = await getGroup(su, gid)
    await saveGroup(su, { id: gid, version: g.version, name: '비용 담당', levels: { cost: 3 }, memberIds: [A], reason: '정산 업무' })
    expect((await permsOf(prisma, [A])).get(A)!.perms.cost).toBe(3)
    const last = await prisma.permissionChange.findFirstOrThrow({ where: { kind: 'GROUP_GRANT', reason: '정산 업무' } })
    expect((last.after as { affected: unknown[] }).affected).toEqual([{ userId: A, area: 'cost', before: 1, after: 3 }])
    // 다른 사람이 먼저 고쳤으면 막는다
    await expect(saveGroup(su, { id: gid, version: g.version, name: '비용 담당', levels: { cost: 2 }, memberIds: [A], reason: '늦은 저장' }))
      .rejects.toThrow(Conflict)
  })

  it('소속 인원이 있는 그룹은 지울 수 없다', async () => {
    const { id: gid } = await saveGroup(su, { id: null, name: '감사 대응', levels: { change_log: 1 }, memberIds: [B], reason: '신설' })
    await expect(deleteGroup(su, { id: gid, reason: '정리' })).rejects.toThrow(/소속 인원/)
    await saveGroup(su, { id: gid, name: '감사 대응', levels: { change_log: 1 }, memberIds: [], reason: '인원 정리' })
    await deleteGroup(su, { id: gid, reason: '정리' })
    expect(await listGroups(su)).toEqual([])
  })

  it('최고 관리자는 그룹에 넣지 않는다', async () => {
    await expect(saveGroup(su, { id: null, name: 'x', levels: { asset: 1 }, memberIds: [SU], reason: '테스트' })).rejects.toThrow(Invalid)
  })
})

describe('권한 변경 기록과 실제 권한(07-permissions "ISMS-P 관점")', () => {
  it('기록은 최근 것부터, 시스템이 한 일은 "시스템" 으로', async () => {
    await prisma.permissionChange.create({
      data: { kind: 'GROUP_MEMBER', targetUserId: A, before: { role: 'ADMIN' }, after: { role: 'USER' }, reason: '역할을 권한 그룹으로 옮김', source: 'SYSTEM' },
    })
    const rows = await listPermissionChanges(su)
    expect(rows[0]).toMatchObject({ by: '시스템', kind: '그룹 소속', target: A, reason: '역할을 권한 그룹으로 옮김' })
    // 펼친 표는 저장 형식이 아니라 항목 · 변경 전 · 변경 후(13-413 ① · 리뷰 R-367). 표에 없는 값(옛 역할 ADMIN)은 그대로
    expect(rows[0]!.items.map((i) => [i.label, i.before, i.after])).toEqual([['사용자 종류', 'ADMIN', '일반 사용자']])
  })

  it('실제 권한 · 근거는 "K-ITAM 사용자 · 권한" 의 행이 반환한다 — 퇴사로 막힌 계정도 그대로(13-390 ③ · 리뷰 R-329)', async () => {
    await giveGroup([A], ASSET_MANAGER)
    await prisma.loginLock.create({ data: { userId: A, reason: 'PERSON_LEFT' } })
    const rows = await listLedgerUsersForExport(su, 1000)
    const a = rows.find((r) => r.email === `${A}@example.com`)!
    expect(a.locked).toBe(true)
    expect([a.perms.asset, a.perms.loss, a.perms.software, a.perms.cost, a.perms.export]).toEqual([3, 2, 3, 1, 2])
    expect(a.basis).toEqual([{ kind: 'group', name: '자산 담당자' }])
    const s = rows.find((r) => r.email === `${SU}@example.com`)!
    expect([s.superadmin, s.ipRestricted, s.basis]).toEqual([true, true, [{ kind: 'superadmin' }]])
  })
})
