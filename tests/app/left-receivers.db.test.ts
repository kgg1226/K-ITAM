// 퇴사 · 파기로 로그인이 차단된 계정은 알림의 수신 계정과 권한 그룹의 인원에서 제외한다 — docs/flows/core-login.md 22 "차단된 계정",
// docs/flows/core-notify.md "누가 받나", docs/flows/directory.md 18, 03-decisions 13-467 · 리뷰 R-433.
// 저장해도 화면에 없는 차단 계정의 소속 · 지정은 유지되고 퇴사를 취소하면 그대로 쓴다. 파기하면 권한을 회수한다.
// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb } from '@/tests/db/clean'
import { NO_PERMS, type Perms } from '@/core/domain/auth/ctx'
import { Invalid } from '@/core/domain/errors'
import { asSuper } from '@/tests/ctx'
import { giveGroup } from '@/tests/db/perm'
import { notify } from '@/core/app/notify/index'
import { listReceiverRows, setReceivers } from '@/core/app/notify/inbox'
import { deleteGroup, getGroup, listGroups, previewGroupChange, saveGroup } from '@/core/app/access/admin'
import { superadminsIn } from '@/core/app/record/segregation'
import { changePersonStatus, createPerson, disposePerson, revertPersonLeft } from '@/modules/directory/service'
import { dayToDate } from '@/core/domain/day'

// user 는 cleanDb 가 지우지 않으므로(시드 계정을 남긴다) 끝에서 직접 지운다.
const tag = `r433-${Date.now().toString(36)}`
const SU = `${tag}-su`
const SU2 = `${tag}-su2`
const A = `${tag}-a`
const B = `${tag}-b`
const su = asSuper(SU)
const perms = (p: Partial<Perms>): Perms => ({ ...NO_PERMS, ...p })
const mail = (id: string) => `${id}@example.com`

async function users() {
  for (const [id, role] of [[SU, 'SUPERADMIN'], [SU2, 'SUPERADMIN'], [A, 'USER'], [B, 'USER']] as const) {
    await prisma.user.upsert({ where: { id }, create: { id, name: id, email: mail(id), role }, update: { role, name: id, email: mail(id) } })
  }
}
const personOf = async (id: string) => createPerson(su, { email: mail(id), name: `예시 ${id.slice(-3)}`, orgId: null, jobRoleId: null })
const version = async (id: string) => (await prisma.person.findUniqueOrThrow({ where: { id } })).version
const leave = async (pid: string) => changePersonStatus(su, { id: pid, version: await version(pid), status: 'LEFT' })
const revert = async (pid: string) => revertPersonLeft(su, { id: pid, version: await version(pid), reason: '재입사' })
const clear = async () => {
  await cleanDb()
  await prisma.session.deleteMany({ where: { userId: { startsWith: tag } } })
  await prisma.user.deleteMany({ where: { id: { startsWith: tag } } })
}

beforeEach(async () => { await clear(); await users() })
afterAll(async () => { await clear(); await prisma.$disconnect() })

/** 만료 알림 한 건을 만들고 받은 계정과 대신 받은 이유를 돌려준다 */
async function sendExpiry() {
  const id = (await notify({ kind: 'EXPIRY_DAILY', title: '만료 알림', body: '계약 갱신 1', href: null, dedupeKey: `${tag}-${Math.random()}` }))!
  const inbox = (await prisma.notificationInbox.findMany({ where: { notificationId: id }, select: { userId: true } })).map((r) => r.userId).sort()
  return { inbox, fallback: (await prisma.notificationLog.findUniqueOrThrow({ where: { id } })).fallback }
}
const liveSupers = async () => {
  const locked = (await prisma.loginLock.findMany({ select: { userId: true, reason: true } })).map((l) => l.userId)
  return (await prisma.user.findMany({ where: { role: 'SUPERADMIN', id: { notIn: locked } }, select: { id: true } })).map((u) => u.id).sort()
}

describe('알림의 수신 계정(13-467)', () => {
  it('수신 계정이 모두 퇴사하면 최고 관리자가 NO_RECEIVER 로 받는다 — 차단된 계정의 알림함에는 들어가지 않는다', async () => {
    await giveGroup([A], perms({ cost: 1 }), '비용 조회')
    await setReceivers(su, { kind: 'EXPIRY_DAILY', userIds: [A] })
    await leave((await personOf(A)).id)
    const r = await sendExpiry()
    expect(r.inbox).not.toContain(A)
    expect(r.inbox).toEqual(await liveSupers())
    expect(r.fallback).toBe('NO_RECEIVER')
  })

  it('일부만 퇴사하면 남은 계정만 받는다', async () => {
    await giveGroup([A, B], perms({ cost: 1 }), '비용 조회')
    await setReceivers(su, { kind: 'EXPIRY_DAILY', userIds: [A, B] })
    await leave((await personOf(A)).id)
    expect(await sendExpiry()).toEqual({ inbox: [B], fallback: 'NONE' })
  })

  it('차단된 최고 관리자는 대신 받지 않는다 · 직무 분리 검토의 최고 관리자 수에서도 빠진다', async () => {
    await leave((await personOf(SU2)).id)
    const r = await sendExpiry()
    expect(r.inbox).toContain(SU)
    expect(r.inbox).not.toContain(SU2)
    expect((await superadminsIn(prisma)).map((u) => u.id)).not.toContain(SU2)
  })

  it('저장해도 화면에 없는 차단 계정의 지정은 남고, 퇴사를 취소하면 다시 받는다 · 차단 계정을 새로 지정하면 거절한다', async () => {
    await giveGroup([A, B], perms({ cost: 1 }), '비용 조회')
    await setReceivers(su, { kind: 'EXPIRY_DAILY', userIds: [A, B] })
    const pa = await personOf(A)
    await leave(pa.id)
    const row = (await listReceiverRows(su)).find((r) => r.kind === 'EXPIRY_DAILY')!
    expect(row.receiverIds).toEqual([B])
    expect(row.candidates.map((c) => c.userId)).not.toContain(A)
    await setReceivers(su, { kind: 'EXPIRY_DAILY', userIds: row.receiverIds })
    expect((await prisma.notificationReceiver.findMany({ where: { kind: 'EXPIRY_DAILY' } })).map((r) => r.userId).sort()).toEqual([A, B].sort())
    await expect(setReceivers(su, { kind: 'PERSON_RETENTION', userIds: [A] })).rejects.toThrow(Invalid)
    await revert(pa.id)
    expect((await sendExpiry()).inbox).toEqual([A, B].sort())
  })
})

describe('권한 그룹의 인원(13-467)', () => {
  it('차단된 계정은 인원 수 · 소속 · 저장 전 확인에서 빠지고, 저장해도 소속이 유지되어 퇴사를 취소하면 그대로다', async () => {
    const { id } = await saveGroup(su, { id: null, name: '예시 감사 대응', levels: { asset: 1 }, memberIds: [A, B], reason: '신설' })
    const pa = await personOf(A)
    await leave(pa.id)
    expect((await listGroups(su)).find((g) => g.id === id)!.members).toBe(1)
    const g = await getGroup(su, id)
    expect(g.members.map((m) => m.userId)).toEqual([B])
    expect((await previewGroupChange(su, { id, levels: { asset: 2 }, memberIds: [B] })).map((x) => x.userId)).toEqual([B])
    await saveGroup(su, { id, version: g.version, name: '예시 감사 대응', levels: { asset: 2 }, memberIds: [B], reason: '단계 변경' })
    expect((await prisma.userPermGroup.findMany({ where: { groupId: id } })).map((m) => m.userId).sort()).toEqual([A, B].sort())
    await expect(saveGroup(su, { id: null, name: '예시 새 그룹', levels: { asset: 1 }, memberIds: [A], reason: '신설' })).rejects.toThrow(Invalid)
    await revert(pa.id)
    expect((await getGroup(su, id)).members.map((m) => m.userId).sort()).toEqual([A, B].sort())
  })

  it('퇴사자만 남은 그룹은 삭제할 수 있고, 그 소속은 변경 전 값에 남는다', async () => {
    const { id } = await saveGroup(su, { id: null, name: '예시 퇴사자 그룹', levels: { asset: 1 }, memberIds: [A], reason: '신설' })
    await leave((await personOf(A)).id)
    await deleteGroup(su, { id, reason: '정리' })
    expect(await prisma.permGroup.count({ where: { id } })).toBe(0)
    const log = await prisma.permissionChange.findFirstOrThrow({ where: { targetGroupId: id, after: { equals: { deleted: true } } } })
    expect((log.before as { members: string[] }).members).toEqual([A])
  })

  it('재직자가 있으면 그룹 삭제를 거절하고 그 수만 센다', async () => {
    const { id } = await saveGroup(su, { id: null, name: '예시 섞인 그룹', levels: { asset: 1 }, memberIds: [A, B], reason: '신설' })
    await leave((await personOf(A)).id)
    await expect(deleteGroup(su, { id, reason: '정리' })).rejects.toThrow('소속 인원이 1명')
  })
})

describe('파기하면 권한을 회수한다(directory 18)', () => {
  it('권한 그룹 · 개별 권한 · IP 제한 대상 · 알림 수신 지정을 회수하고 permission_change 를 남긴다', async () => {
    await giveGroup([A], perms({ cost: 1 }), '비용 조회')
    await prisma.userPermGrant.create({ data: { userId: A, area: 'asset', level: 1, grantedBy: SU } })
    await prisma.ipRestrictedUser.create({ data: { userId: A, addedBy: SU } })
    await setReceivers(su, { kind: 'EXPIRY_DAILY', userIds: [A] })
    const pa = await personOf(A)
    await leave(pa.id)
    await prisma.person.update({ where: { id: pa.id }, data: { retainUntil: dayToDate('2020-01-01') } })
    await disposePerson(su, { id: pa.id, version: await version(pa.id) })
    expect(await prisma.userPermGroup.count({ where: { userId: A } })).toBe(0)
    expect(await prisma.userPermGrant.count({ where: { userId: A } })).toBe(0)
    expect(await prisma.ipRestrictedUser.count({ where: { userId: A } })).toBe(0)
    expect(await prisma.notificationReceiver.count({ where: { userId: A } })).toBe(0)
    const kinds = (await prisma.permissionChange.findMany({ where: { targetUserId: A }, select: { kind: true, reason: true } }))
    expect(kinds.map((k) => k.kind).sort()).toEqual(['GROUP_MEMBER', 'IP_RESTRICT', 'USER_GRANT'])
    expect(kinds.every((k) => k.reason === '임직원 파기')).toBe(true)
  })

  it('파기한 최고 관리자는 최고 관리자에서 해제된다', async () => {
    const p = await personOf(SU2)
    await leave(p.id)
    await prisma.person.update({ where: { id: p.id }, data: { retainUntil: dayToDate('2020-01-01') } })
    await disposePerson(su, { id: p.id, version: await version(p.id) })
    expect((await prisma.user.findUniqueOrThrow({ where: { id: SU2 } })).role).toBe('USER')
  })
})
