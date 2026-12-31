// 묶음 F — 퇴사자의 로그인 계정 막기(F-1), 파기(5-3 (가)), 변경 이력 3년 정리(5-4), 비밀번호 비상 명령(R-22).
// 03-flows 18 · 19. DB 를 쓰는 테스트다.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { dayToDate, kstToday } from '@/core/domain/day'
import { cleanDb as clean } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { Conflict, Forbidden, Invalid } from '@/core/domain/errors'
import {
  changePersonStatus, createPerson, disposePerson, listPeople, revertPersonLeft, runPersonRetentionReminder,
} from '@/modules/directory/service'
import { onSignIn } from '@/core/app/access/sign-in'
import { resetPasswordFromShell } from '@/core/app/access/recover'
import { purgeChangeLog } from '@/core/app/record/change-log'
import { hashPassword, verifyPassword } from '@/lib/password'
import { OLD_ADMIN, asCtx, asSuper } from '@/tests/ctx'

// 이 파일이 만드는 로그인 계정. user 는 cleanDb 가 지우지 않으므로 끝에서 직접 지운다.
const tag = `disp-${Date.now().toString(36)}`
const uid = (n: string) => `${tag}-${n}`
const OP = uid('op') // 퇴사 처리하는 시스템 운영자
const op: Ctx = asSuper(OP)
const admin: Ctx = asCtx(uid('ad'), OLD_ADMIN)

async function login(id: string, email: string, role = 'ADMIN', password?: string) {
  await prisma.user.upsert({
    where: { id },
    create: { id, name: `계정 ${id}`, email, role },
    update: { email, role, name: `계정 ${id}`, mustChangePassword: false },
  })
  await prisma.session.createMany({
    data: [1, 2].map((n) => ({
      id: `${id}-s${n}`, token: `${id}-t${n}`, userId: id, expiresAt: new Date(Date.now() + 86_400_000),
    })),
    skipDuplicates: true,
  })
  if (password) {
    await prisma.account.upsert({
      where: { id: `${id}-cred` },
      create: { id: `${id}-cred`, accountId: id, providerId: 'credential', userId: id, password: await hashPassword(password) },
      update: { password: await hashPassword(password) },
    })
  }
}

let seq = 0
async function person(name: string, email: string) {
  seq += 1
  return createPerson(op, { email, name, orgId: null, jobRoleId: null })
}
const version = async (id: string) => (await prisma.person.findUniqueOrThrow({ where: { id } })).version
/**
 * 퇴사 처리. 퇴사 처리는 내일보다 이른 파기 예정일을 받지 않으므로(03-decisions 13-172 ②, R-79) 지난 날을 주면 기본값으로 퇴사한 뒤
 * 그 날로 당긴다 — 보유기간이 흘러 지난 것과 같다.
 */
async function leave(id: string, retainUntil = '2020-01-01', ctx = op) {
  if (retainUntil > kstToday()) {
    await changePersonStatus(ctx, { id, version: await version(id), status: 'LEFT', retainUntil })
    return
  }
  await changePersonStatus(ctx, { id, version: await version(id), status: 'LEFT' })
  await prisma.person.update({ where: { id }, data: { retainUntil: dayToDate(retainUntil) } })
}

beforeEach(async () => {
  await clean()
  await prisma.session.deleteMany({ where: { userId: { startsWith: tag } } })
  await prisma.account.deleteMany({ where: { userId: { startsWith: tag } } })
  await prisma.user.deleteMany({ where: { id: { startsWith: tag } } })
  await login(OP, `${tag}-op@example.com`, 'SUPERADMIN')
})
afterAll(async () => {
  await clean()
  await prisma.session.deleteMany({ where: { userId: { startsWith: tag } } })
  await prisma.account.deleteMany({ where: { userId: { startsWith: tag } } })
  await prisma.user.deleteMany({ where: { id: { startsWith: tag } } })
  await prisma.$disconnect()
})

describe('퇴사 처리 때 같은 이메일의 로그인 계정을 막는다(F-1)', () => {
  it('막음 한 줄 · 세션 모두 끊김 · 이력 LOGIN_LOCK — 대상 글은 그 사람 이름, 이메일 · id 조각은 이력에 없다', async () => {
    const p = await person('홍길동', `${tag}-hong@example.com`)
    await login(uid('hong'), `${tag}-HONG@example.com`) // 대소문자가 달라도 같은 계정이다
    await leave(p.id)

    const lock = await prisma.loginLock.findUniqueOrThrow({ where: { userId: uid('hong') } })
    expect([lock.personId, lock.reason, lock.lockedBy]).toEqual([p.id, 'PERSON_LEFT', OP])
    expect(await prisma.session.count({ where: { userId: uid('hong') } })).toBe(0)
    const log = await prisma.changeLog.findFirstOrThrow({ where: { type: 'LOGIN_LOCK' } })
    expect(log.entityId).toBe(uid('hong'))
    // 로그인 계정은 그 사람 이름으로 적는다(03-decisions 13-159 ④)
    expect(log.label).toBe('로그인 차단 — 퇴사 처리(홍길동)')
    expect(JSON.stringify(log).toLowerCase()).not.toContain(`${tag}-hong@`)
  })

  it('막힌 계정은 비밀번호가 맞아도 로그인이 거부된다 — 이력에 BLOCKED · ACCOUNT_LOCKED', async () => {
    const p = await person('홍길동', `${tag}-hong@example.com`)
    await login(uid('hong'), `${tag}-hong@example.com`)
    await leave(p.id)
    const v = await onSignIn({
      ip: '203.0.113.9', userAgent: 'test', email: null,
      ok: true, userId: uid('hong'), role: 'ADMIN', sessionToken: 'x', deviceToken: null,
    })
    expect(v).toEqual({ deny: true, code: 'ACCOUNT_LOCKED' })
    // 퇴사로 막을 때 끝낸 세션 둘은 ENDED · ACCOUNT_LOCKED 줄로 남는다(13-348) — 로그인 시도 줄만 본다
    expect(await prisma.loginLog.count({ where: { userId: uid('hong'), result: 'ENDED', failReason: 'ACCOUNT_LOCKED' } })).toBe(2)
    const row = await prisma.loginLog.findFirstOrThrow({ where: { userId: uid('hong'), result: { not: 'ENDED' } } })
    expect([row.result, row.failReason]).toEqual(['BLOCKED', 'ACCOUNT_LOCKED'])
  })

  it('실제 로그인 요청도 403 "로그인할 수 없습니다." 로 거절되고, 방금 만든 세션이 남지 않는다', async () => {
    const p = await person('홍길순', `${tag}-soon@example.com`)
    await login(uid('soon'), `${tag}-soon@example.com`, 'ADMIN', 'right-password-123456')
    await leave(p.id)
    // 운영 인스턴스(lib/auth)의 로그인 뒤 훅까지 거친다 — 막혔다는 말은 밝히지 않는다(03-flows 18).
    const { auth } = await import('@/lib/auth')
    const err = await auth.api
      .signInEmail({ body: { email: `${tag}-soon@example.com`, password: 'right-password-123456' } })
      .then(() => null, (e: unknown) => e as { statusCode?: number; body?: { code?: string; message?: string } })
    expect(err?.statusCode).toBe(403)
    expect([err?.body?.code, err?.body?.message]).toEqual(['ACCOUNT_LOCKED', '로그인할 수 없습니다.'])
    expect(await prisma.session.count({ where: { userId: uid('soon') } })).toBe(0)
    // 퇴사로 막을 때 끝낸 세션 둘은 ENDED · ACCOUNT_LOCKED 줄로 남는다(13-348) — 로그인 시도 줄만 본다
    expect(await prisma.loginLog.count({ where: { userId: uid('soon'), result: 'ENDED', failReason: 'ACCOUNT_LOCKED' } })).toBe(2)
    const row = await prisma.loginLog.findFirstOrThrow({ where: { userId: uid('soon'), result: { not: 'ENDED' } } })
    expect([row.result, row.failReason]).toEqual(['BLOCKED', 'ACCOUNT_LOCKED'])
  })

  it('같은 이메일의 로그인 계정이 없으면 사람 상태만 바뀐다', async () => {
    const p = await person('무계정', `${tag}-none@example.com`)
    await leave(p.id)
    expect((await prisma.person.findUniqueOrThrow({ where: { id: p.id } })).status).toBe('LEFT')
    expect(await prisma.loginLock.count()).toBe(0)
  })

  it('자기 계정은 막지 않는다 — 퇴사 처리 전체가 되돌아간다', async () => {
    // 막히지 않은 다른 시스템 운영자를 둔다 — "마지막 운영자" 가드가 대신 막지 않게, 자기 계정 가드만 본다.
    await login(uid('op3'), `${tag}-op3@example.com`, 'SUPERADMIN')
    const p = await person('운영자 본인', `${tag}-op@example.com`)
    await expect(leave(p.id)).rejects.toThrow(Conflict)
    expect((await prisma.person.findUniqueOrThrow({ where: { id: p.id } })).status).toBe('ACTIVE')
    expect(await prisma.loginLock.count()).toBe(0)
  })

  it('막히지 않은 마지막 시스템 운영자 계정은 막지 않는다', async () => {
    const p = await person('다른 운영자', `${tag}-op2@example.com`)
    await login(uid('op2'), `${tag}-op2@example.com`, 'SUPERADMIN')
    // 다른 테스트가 남긴 시스템 운영자까지 모두 막아, op2 와 OP 만 남게 한다. 그다음 OP 도 막는다.
    const others = await prisma.user.findMany({ where: { role: 'SUPERADMIN', id: { not: uid('op2') } }, select: { id: true } })
    await prisma.loginLock.createMany({ data: others.map((u) => ({ userId: u.id, reason: 'TEST' })) })
    await expect(leave(p.id)).rejects.toThrow(Conflict)
    expect(await prisma.loginLock.count({ where: { userId: uid('op2') } })).toBe(0)
    expect((await prisma.person.findUniqueOrThrow({ where: { id: p.id } })).status).toBe('ACTIVE')
  })
})

describe('퇴사 취소 — 파기 전에만, 시스템 운영자만(R-23)', () => {
  const revert = async (id: string, reason = '퇴사 처리를 잘못 눌렀다', ctx = op) =>
    revertPersonLeft(ctx, { id, version: await version(id), reason })

  it('재직 · 보유기한 비움 · 막음 지움 · 이력 PERSON_STATUS(사유) 와 LOGIN_UNLOCK — 세션은 되살리지 않고, 다시 로그인된다', async () => {
    const p = await person('나복귀', `${tag}-back@example.com`)
    await login(uid('back'), `${tag}-back@example.com`, 'ADMIN', 'back-password-123456')
    await leave(p.id, '2999-01-01')
    expect(await prisma.loginLock.count({ where: { userId: uid('back') } })).toBe(1)
    expect(await prisma.session.count({ where: { userId: uid('back') } })).toBe(0)

    await revert(p.id, '  다시 입사했다  ')

    const row = await prisma.person.findUniqueOrThrow({ where: { id: p.id } })
    expect([row.status, row.retainUntil, row.name]).toEqual(['ACTIVE', null, '나복귀'])
    expect(await prisma.loginLock.count({ where: { userId: uid('back') } })).toBe(0)
    // 끊었던 세션은 되살리지 않는다
    expect(await prisma.session.count({ where: { userId: uid('back') } })).toBe(0)

    const st = await prisma.changeLog.findMany({ where: { entityId: p.id, type: 'PERSON_STATUS' } })
    expect(st).toHaveLength(1)
    expect(st[0]!.label).toBe('나복귀 → 재직 (퇴사 취소)')
    expect((st[0]!.after as { reason?: string; status?: string })).toMatchObject({ reason: '다시 입사했다', status: 'ACTIVE' })
    const un = await prisma.changeLog.findMany({ where: { type: 'LOGIN_UNLOCK' } })
    expect(un.map((l) => [l.entityId, l.actorId])).toEqual([[uid('back'), OP]])
    expect(JSON.stringify(un[0]).toLowerCase()).not.toContain(`${tag}-back@`)
    expect(un[0]!.label).toBe('로그인 차단 해제 — 퇴사 취소(나복귀)')

    // 실제 로그인 요청(lib/auth)으로 들어간다
    const { auth } = await import('@/lib/auth')
    const res = await auth.api.signInEmail({ body: { email: `${tag}-back@example.com`, password: 'back-password-123456' } })
    expect(res.user.id).toBe(uid('back'))
    const log = await prisma.loginLog.findFirstOrThrow({ where: { userId: uid('back'), result: { not: 'ENDED' } } })
    expect(log.result).toBe('SUCCESS')
    // 되돌렸으므로 보유기간 경과 알림이 세지 않는다
    expect((await runPersonRetentionReminder()).overdue).toBe(0)
  })

  it('보유기간이 지났어도 파기 전이면 되돌린다', async () => {
    const p = await person('늦은 복귀', `${tag}-late@example.com`)
    await leave(p.id, '2020-01-01')
    await revert(p.id)
    expect((await prisma.person.findUniqueOrThrow({ where: { id: p.id } })).status).toBe('ACTIVE')
  })

  it('파기한 사람은 되돌리지 못한다 — 아무것도 바뀌지 않는다', async () => {
    const p = await person('김파기', `${tag}-kim@example.com`)
    await login(uid('kim'), `${tag}-kim@example.com`)
    await leave(p.id, '2020-01-01')
    await disposePerson(op, { id: p.id, version: await version(p.id) })
    await expect(revert(p.id)).rejects.toThrow(Conflict)
    const row = await prisma.person.findUniqueOrThrow({ where: { id: p.id } })
    expect([row.status, row.name]).toEqual(['LEFT', '파기됨'])
    expect(await prisma.loginLock.count({ where: { userId: uid('kim') } })).toBe(1)
    expect(await prisma.changeLog.count({ where: { type: { in: ['PERSON_STATUS', 'LOGIN_UNLOCK'] } } })).toBe(0)
  })

  it('시스템 운영자가 아니면 거절한다 — 막음도 그대로다', async () => {
    const p = await person('나복귀', `${tag}-back@example.com`)
    await login(uid('back'), `${tag}-back@example.com`)
    await leave(p.id)
    await expect(revert(p.id, '사유', admin)).rejects.toThrow(Forbidden)
    expect((await prisma.person.findUniqueOrThrow({ where: { id: p.id } })).status).toBe('LEFT')
    expect(await prisma.loginLock.count({ where: { userId: uid('back') } })).toBe(1)
  })

  it('사유가 비었거나, 퇴사한 사람이 아니면 거절한다', async () => {
    const p = await person('나복귀', `${tag}-back@example.com`)
    await leave(p.id)
    await expect(revert(p.id, '   ')).rejects.toThrow(Invalid)
    await expect(revert(p.id, 'x'.repeat(201))).rejects.toThrow(Invalid)
    expect((await prisma.person.findUniqueOrThrow({ where: { id: p.id } })).status).toBe('LEFT')
    const active = await person('재직자', `${tag}-act@example.com`)
    await expect(revert(active.id)).rejects.toThrow(Conflict)
  })

  it('같은 이메일의 로그인 계정이 없어도 사람만 되돌린다', async () => {
    const p = await person('계정 없음', `${tag}-none@example.com`)
    await leave(p.id)
    await revert(p.id)
    expect((await prisma.person.findUniqueOrThrow({ where: { id: p.id } })).status).toBe('ACTIVE')
    expect(await prisma.changeLog.count({ where: { type: 'LOGIN_UNLOCK' } })).toBe(0)
  })
})

describe('파기 — 보유기간이 지난 퇴사자의 이름 · 이메일을 가린다(5-3 (가))', () => {
  it('사람 행 · 그 로그인 계정을 가리고, person_disposal 한 줄, 이력에는 이름 · 이메일이 없다', async () => {
    const p = await person('김파기', `${tag}-kim@example.com`)
    await login(uid('kim'), `${tag}-kim@example.com`)
    await leave(p.id, '2020-01-01')
    await prisma.session.createMany({ data: [{ id: `${uid('kim')}-s9`, token: 't9', userId: uid('kim'), expiresAt: new Date(Date.now() + 1e7) }] })
    await disposePerson(op, { id: p.id, version: await version(p.id) })

    const row = await prisma.person.findUniqueOrThrow({ where: { id: p.id } })
    expect([row.name, row.email, row.status]).toEqual(['파기됨', `disposed-${p.id}@disposed.invalid`, 'LEFT'])
    const u = await prisma.user.findUniqueOrThrow({ where: { id: uid('kim') } })
    expect([u.name, u.email]).toEqual(['파기됨', `disposed-${uid('kim')}@disposed.invalid`])
    expect(await prisma.session.count({ where: { userId: uid('kim') } })).toBe(0)
    expect(await prisma.loginLock.count({ where: { userId: uid('kim') } })).toBe(1)

    const d = await prisma.personDisposal.findFirstOrThrow({ where: { personId: p.id } })
    expect([d.method, d.disposedBy, d.retainedUntil.toISOString().slice(0, 10)]).toEqual(['MASK', OP, '2020-01-01'])
    const logs = await prisma.changeLog.findMany({ where: { type: { in: ['PERSON_DISPOSE', 'LOGIN_MASK'] } } })
    expect(logs.map((l) => l.type).sort()).toEqual(['LOGIN_MASK', 'PERSON_DISPOSE'])
    for (const l of logs) {
      expect(JSON.stringify(l)).not.toContain('김파기')
      expect(JSON.stringify(l).toLowerCase()).not.toContain(`${tag}-kim@`)
    }
  })

  it('보유기간 경과 알림이 파기한 사람을 더는 세지 않는다', async () => {
    const p = await person('김파기', `${tag}-kim@example.com`)
    await leave(p.id, '2020-01-01')
    expect((await runPersonRetentionReminder()).overdue).toBe(1)
    await disposePerson(op, { id: p.id, version: await version(p.id) })
    expect((await runPersonRetentionReminder()).overdue).toBe(0)
  })

  it('파기할 사람이 0명이 되는 파기가 같은 트랜잭션에서 보유기간 경과 알림을 처리 완료로 — 한 명 남으면 그대로(03-decisions 13-28)', async () => {
    const a = await person('파기 하나', `${tag}-r1@example.com`)
    const b = await person('파기 둘', `${tag}-r2@example.com`)
    await leave(a.id, '2020-01-01')
    await leave(b.id, '2020-01-01')
    expect((await runPersonRetentionReminder()).notified).toBe(true)
    const notice = () => prisma.notificationLog.findFirstOrThrow({ where: { kind: 'PERSON_RETENTION' } })
    // 누르면 퇴사자 목록으로, 인원수만 적는다
    expect((await notice()).href).toBe('/people?status=LEFT')
    await disposePerson(op, { id: a.id, version: await version(a.id) })
    expect((await notice()).resolvedAt).toBeNull()
    await disposePerson(op, { id: b.id, version: await version(b.id) })
    expect((await notice()).resolvedAt).not.toBeNull()
  })

  it('목록은 파기할 수 있는 줄과 파기한 줄을 알려 준다', async () => {
    const past = await person('지난 사람', `${tag}-past@example.com`)
    const future = await person('남은 사람', `${tag}-future@example.com`)
    await leave(past.id, '2020-01-01')
    await leave(future.id, '2999-01-01')
    const before = await listPeople(op, { status: 'LEFT' })
    expect(before.find((x) => x.id === past.id)).toMatchObject({ disposable: true, disposed: false })
    expect(before.find((x) => x.id === future.id)).toMatchObject({ disposable: false, disposed: false })
    await disposePerson(op, { id: past.id, version: await version(past.id) })
    const after = await listPeople(op, { status: 'LEFT' })
    expect(after.find((x) => x.id === past.id)).toMatchObject({ disposable: false, disposed: true, name: '파기됨' })
  })

  it('퇴사하지 않았거나 보유기간이 남았거나 이미 파기했으면 막는다', async () => {
    const active = await person('재직자', `${tag}-act@example.com`)
    await expect(disposePerson(op, { id: active.id, version: await version(active.id) })).rejects.toThrow(Conflict)
    const keep = await person('보유 중', `${tag}-keep@example.com`)
    await leave(keep.id, '2999-01-01')
    await expect(disposePerson(op, { id: keep.id, version: await version(keep.id) })).rejects.toThrow(Conflict)
    // 문구의 보유기간은 화면 꼴(03-decisions 13-48)
    await expect(disposePerson(op, { id: keep.id, version: await version(keep.id) })).rejects.toThrow('보유기간(2999/01/01)이 지나야 파기할 수 있습니다.')
    const done = await person('끝남', `${tag}-done@example.com`)
    await leave(done.id, '2020-01-01')
    await disposePerson(op, { id: done.id, version: await version(done.id) })
    await expect(disposePerson(op, { id: done.id, version: await version(done.id) })).rejects.toThrow(Conflict)
    expect(await prisma.personDisposal.count()).toBe(1)
  })

  it('시스템 운영자만 파기한다', async () => {
    const p = await person('김파기', `${tag}-kim@example.com`)
    await leave(p.id, '2020-01-01')
    await expect(disposePerson(admin, { id: p.id, version: await version(p.id) })).rejects.toThrow(Forbidden)
  })
})

describe('변경 이력 3년 정리 — 정리 기록(*_PURGE)은 남긴다(5-4 (다))', () => {
  // 한국 2026-11-19 02:00. 기준은 3년 전 같은 날의 한국 00:00 = 2023-11-18T15:00:00Z.
  const now = new Date('2026-11-18T17:00:00Z')
  const cutoff = new Date('2023-11-18T15:00:00Z')
  const row = (type: string, at: Date, label: string) =>
    prisma.changeLog.create({ data: { entity: 'x', entityId: '1', type, label, action: 'UPDATE', at, source: 'ui' } })

  it('3년이 지난 줄만 지우고 *_PURGE 는 남기며, 지운 사실을 CHANGE_LOG_PURGE 로 남긴다', async () => {
    await row('PERSON_LEFT', new Date(cutoff.getTime() - 1), '홍길동 → LEFT')
    await row('NOTIFICATION_PURGE', new Date(cutoff.getTime() - 1), '알림 기록 3건 삭제')
    await row('PERSON_UPDATE', cutoff, '경계')
    expect(await purgeChangeLog(now)).toEqual({ deleted: 1, before: '2023-11-19' })
    const left = (await prisma.changeLog.findMany({ orderBy: { at: 'asc' } })).map((r) => r.type)
    expect(left).toEqual(['NOTIFICATION_PURGE', 'PERSON_UPDATE', 'CHANGE_LOG_PURGE'])
    const purge = await prisma.changeLog.findFirstOrThrow({ where: { type: 'CHANGE_LOG_PURGE' } })
    expect([purge.actorId, purge.source, purge.before]).toEqual([null, 'system', { count: 1, before: '2023-11-19' }])
    expect(JSON.stringify(purge)).not.toContain('홍길동')
  })

  it('이어서 두 번 돌려도 같다 — 두 번째는 지울 것도 남길 것도 없다', async () => {
    await row('PERSON_LEFT', new Date(cutoff.getTime() - 1), 'a')
    await purgeChangeLog(now)
    const after1 = await prisma.changeLog.count()
    expect((await purgeChangeLog(now)).deleted).toBe(0)
    expect(await prisma.changeLog.count()).toBe(after1)
  })
})

describe('비밀번호 비상 명령 — 서버에서 임시 비밀번호(R-22)', () => {
  const credHash = async (id: string) => (await prisma.account.findUniqueOrThrow({ where: { id: `${id}-cred` } })).password!

  it('옛 비밀번호는 안 되고 새 것은 되며, 변경이 강제되고, 세션이 없고, 이력이 한 줄이다', async () => {
    await login(uid('boss'), `${tag}-boss@example.com`, 'SUPERADMIN', 'old-password-123456')
    const r = await resetPasswordFromShell(`${tag}-BOSS@example.com`)
    if (r.result !== 'RESET') throw new Error(`바꾸지 못했다: ${r.result}`)
    expect(r.password.length).toBeGreaterThanOrEqual(12)
    const hash = await credHash(uid('boss'))
    expect(await verifyPassword({ hash, password: 'old-password-123456' })).toBe(false)
    expect(await verifyPassword({ hash, password: r.password })).toBe(true)
    expect((await prisma.user.findUniqueOrThrow({ where: { id: uid('boss') } })).mustChangePassword).toBe(true)
    expect(await prisma.session.count({ where: { userId: uid('boss') } })).toBe(0)

    // 실제 로그인 함수(운영 인스턴스 lib/auth)로도 본다 — 옛 것은 거절, 새 것은 들어가고 변경 강제가 실려 온다.
    const { auth } = await import('@/lib/auth')
    const email = `${tag}-boss@example.com`
    const old = await auth.api.signInEmail({ body: { email, password: 'old-password-123456' } }).then(() => 'in', () => 'refused')
    expect(old).toBe('refused')
    const fresh = await auth.api.signInEmail({ body: { email, password: r.password } })
    expect((fresh.user as { mustChangePassword?: boolean }).mustChangePassword).toBe(true)
    await prisma.session.deleteMany({ where: { userId: uid('boss') } })
    const logs = await prisma.changeLog.findMany({ where: { type: 'PASSWORD_RESET' } })
    expect(logs).toHaveLength(1)
    expect([logs[0]!.actorId, logs[0]!.source, logs[0]!.entityId]).toEqual([null, 'system', uid('boss')])
    // 사람과 이어지지 않은 계정은 로그인 아이디로 적는다(03-decisions 13-159 ④) — id 조각은 없다
    expect(logs[0]!.label).toBe(`임시 비밀번호 발급 — 서버 명령(${tag}-boss@example.com)`)
    // 비밀번호 · 해시는 이력에 없다
    const text = JSON.stringify(logs[0])
    for (const secret of [r.password, hash]) expect(text).not.toContain(secret)
  })

  it('없는 계정 · 막힌 계정 · 비밀번호 없는 계정은 아무것도 바꾸지 않는다', async () => {
    expect(await resetPasswordFromShell(`${tag}-ghost@example.com`)).toEqual({ result: 'NO_USER' })
    await login(uid('sso'), `${tag}-sso@example.com`)
    expect(await resetPasswordFromShell(`${tag}-sso@example.com`)).toEqual({ result: 'NO_PASSWORD' })
    await login(uid('gone'), `${tag}-gone@example.com`, 'ADMIN', 'gone-password-123456')
    await prisma.loginLock.create({ data: { userId: uid('gone'), reason: 'PERSON_LEFT' } })
    const before = await credHash(uid('gone'))
    expect(await resetPasswordFromShell(`${tag}-gone@example.com`)).toEqual({ result: 'LOCKED' })
    expect(await credHash(uid('gone'))).toBe(before)
    expect(await prisma.changeLog.count({ where: { type: 'PASSWORD_RESET' } })).toBe(0)
  })
})
