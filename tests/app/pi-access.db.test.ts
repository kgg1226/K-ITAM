// 개인정보 접속기록(03-flows 36, 03-decisions 13-289 · 리뷰 R-243) — DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
// 완료 조건: 열람 기록(목록 범위 · 상세 사람 하나 · 10분 안 다시 열기), 사유 없는 가림 끈 내보내기 거절, 같은 트랜잭션, 권한, 보관 기간 정리.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { Forbidden, Invalid } from '@/core/domain/errors'
import { createPerson } from '@/modules/directory/service'
import { createInstantExport } from '@/modules/evidence/service'
import { listPiAccess, purgePiAccess, recordPiView } from '@/core/app/record/pi-access'
import { PI_REOPEN_MS } from '@/core/domain/pi-access'
import { OLD_ADMIN, asCtx, asUser } from '@/tests/ctx'

const tag = `pia-${Date.now().toString(36)}`
/** 로그인 이력 조회가 있는 담당자 — 탭을 본다 */
const admin: Ctx = asCtx(`${tag}-ad`, { ...OLD_ADMIN, login_log: 1 })
/** 로그인 이력 조회가 없는 담당자 — 탭이 없다 */
const noLog: Ctx = asCtx(`${tag}-nl`, OLD_ADMIN)

beforeEach(async () => {
  await cleanDb()
  for (const [c, name] of [[admin, '가상 관리'], [noLog, '가상 담당']] as const) {
    await prisma.user.upsert({
      where: { id: c.userId }, create: { id: c.userId, name, email: `${c.userId}@example.com`, role: 'ADMIN' }, update: {},
    })
  }
})
afterAll(async () => {
  await cleanDb()
  await prisma.user.deleteMany({ where: { id: { startsWith: tag } } })
  await prisma.$disconnect()
})

const rows = () => prisma.piAccessLog.findMany({ orderBy: { at: 'asc' } })

describe('열람 기록(03-flows 36)', () => {
  it('상세는 사람 하나, 목록은 범위 글 — 범위가 없으면 "전체"', async () => {
    const p = await createPerson(admin, { email: `${tag}-p@example.com`, name: '윤가상', orgId: null, jobRoleId: null })
    await recordPiView(admin, { kind: 'PERSON_DETAIL', personId: p.id })
    await recordPiView(admin, { kind: 'PEOPLE_LIST', scope: '재직' })
    await recordPiView(admin, { kind: 'PEOPLE_LIST', scope: '' })
    const r = await rows()
    expect(r.map((x) => [x.kind, x.personId, x.scope, x.reason])).toEqual([
      ['PERSON_DETAIL', p.id, null, null],
      ['PEOPLE_LIST', null, '재직', null],
      ['PEOPLE_LIST', null, '전체', null],
    ])
    expect(r.every((x) => x.userId === admin.userId)).toBe(true)
  })

  it('같은 사람이 같은 대상을 10분 안에 다시 열면 새 줄이 없다 — 10분이 지나면 새 줄', async () => {
    const p = await createPerson(admin, { email: `${tag}-q@example.com`, name: '최가상', orgId: null, jobRoleId: null })
    const t0 = new Date()
    await recordPiView(admin, { kind: 'PERSON_DETAIL', personId: p.id }, t0)
    await recordPiView(admin, { kind: 'PERSON_DETAIL', personId: p.id }, new Date(t0.getTime() + 60_000))
    // 다른 사람이 같은 대상을 열면 따로 남는다
    await recordPiView(noLog, { kind: 'PERSON_DETAIL', personId: p.id }, new Date(t0.getTime() + 60_000))
    // 같은 사람의 다른 범위도 따로 남는다
    await recordPiView(admin, { kind: 'PEOPLE_LIST', scope: '재직' }, t0)
    await recordPiView(admin, { kind: 'PEOPLE_LIST', scope: '휴직' }, t0)
    expect(await prisma.piAccessLog.count()).toBe(4)
    await recordPiView(admin, { kind: 'PERSON_DETAIL', personId: p.id }, new Date(t0.getTime() + PI_REOPEN_MS + 1000))
    expect(await prisma.piAccessLog.count({ where: { kind: 'PERSON_DETAIL', userId: admin.userId } })).toBe(2)
  })

  it('기록에 실패해도 던지지 않는다 — 화면은 그린다', async () => {
    // personId 칸은 uuid — 틀린 값은 DB 가 거절하지만 recordPiView 는 삼킨다
    await expect(recordPiView(admin, { kind: 'PERSON_DETAIL', personId: 'not-a-uuid' })).resolves.toBeUndefined()
    expect(await prisma.piAccessLog.count()).toBe(0)
  })
})

describe('가림 끈 내보내기의 사유(13-289 ②)', () => {
  it('사유가 없으면 거절하고, 파일 · 생성 기록 · 접속기록 어느 것도 남지 않는다', async () => {
    await expect(createInstantExport(admin, { targets: ['accounts'], mask: false })).rejects.toThrow(Invalid)
    await expect(createInstantExport(admin, { targets: ['accounts'], mask: false, reason: 'NOPE' })).rejects.toThrow(Invalid)
    await expect(createInstantExport(admin, { targets: ['accounts'], mask: false, reason: 'OTHER', memo: '  ' })).rejects.toThrow(Invalid)
    expect(await prisma.changeLog.count({ where: { type: 'EXPORT_GENERATED' } })).toBe(0)
    expect(await prisma.piAccessLog.count()).toBe(0)
  })

  it('사유가 있으면 생성 기록과 같은 줄 id 로 남는다 — 기타는 메모까지', async () => {
    await createInstantExport(admin, { targets: ['accounts'], mask: false, reason: 'OTHER', memo: ' 외부 감사 요청 ' })
    const gen = await prisma.changeLog.findFirstOrThrow({ where: { type: 'EXPORT_GENERATED' }, select: { id: true } })
    const [r, ...rest] = await rows()
    expect(rest).toEqual([])
    expect([r!.kind, r!.reason, r!.memo, r!.changeLogId, r!.scope]).toEqual(['EXPORT', 'OTHER', '외부 감사 요청', gen.id, '소프트웨어 계정 목록'])
  })

  it('가림을 켠 내보내기는 사유를 받지 않고 접속기록에 남기지 않는다', async () => {
    await createInstantExport(admin, { targets: ['accounts'], mask: true })
    expect(await prisma.piAccessLog.count()).toBe(0)
  })

  it('DB 도 막는다 — 내보내기가 아닌 줄에 사유, 기타에 빈 메모(검사 제약)', async () => {
    await expect(prisma.piAccessLog.create({ data: { userId: admin.userId, kind: 'PEOPLE_LIST', reason: 'AUDIT' } })).rejects.toThrow()
    await expect(prisma.piAccessLog.create({ data: { userId: admin.userId, kind: 'EXPORT', reason: 'OTHER', memo: ' ' } })).rejects.toThrow()
    await expect(prisma.piAccessLog.create({ data: { userId: admin.userId, kind: 'EXPORT' } })).rejects.toThrow()
  })
})

describe('탭 — 목록과 권한(07-permissions)', () => {
  it('로그인 이력 조회가 없으면 Forbidden(화면은 404)', async () => {
    await expect(listPiAccess(noLog)).rejects.toThrow(Forbidden)
    await expect(listPiAccess(asUser(`${tag}-u`))).rejects.toThrow(Forbidden)
  })

  it('대상 칸 — 이름은 원장에서, 목록은 범위, 내보내기는 대상 글 · 마스킹 끔. 사유는 "기타 · 메모"', async () => {
    const p = await createPerson(admin, { email: `${tag}-r@example.com`, name: '한가상', orgId: null, jobRoleId: null })
    const t0 = new Date()
    await recordPiView(admin, { kind: 'PERSON_DETAIL', personId: p.id }, new Date(t0.getTime() - 3000))
    await recordPiView(noLog, { kind: 'PEOPLE_LIST', scope: '재직' }, new Date(t0.getTime() - 2000))
    await createInstantExport(admin, { targets: ['accounts'], mask: false, reason: 'OTHER', memo: '점검' }, new Date(t0.getTime() - 1000))
    const list = await listPiAccess(admin)
    expect(list.rows.map((r) => [r.actor, r.target, r.action, r.reason])).toEqual([
      ['가상 관리', '소프트웨어 계정 목록 · 마스킹 끔', 'EXPORT', '기타 · 점검'],
      ['가상 담당', '임직원 목록 · 재직', 'VIEW', null],
      ['가상 관리', '한가상 · 임직원 상세', 'VIEW', null],
    ])
    expect(list.actors.map((a) => a.name)).toEqual(['가상 관리', '가상 담당'])
    // 접속자 필터
    expect((await listPiAccess(admin, { actorId: noLog.userId })).rows.map((r) => r.target)).toEqual(['임직원 목록 · 재직'])
    // 기간 필터 — 지난 해에는 없다
    expect((await listPiAccess(admin, { from: '2001-01-01', to: '2001-12-31' })).rows).toEqual([])
  })
})

describe('보관 기간 정리(05-operations — 1년)', () => {
  it('1년이 지난 줄만 지우고 PI_ACCESS_PURGE 한 줄을 남긴다 — 다시 돌면 지울 것이 없다', async () => {
    await prisma.piAccessLog.createMany({
      data: [
        { userId: admin.userId, kind: 'PEOPLE_LIST', scope: '전체', at: new Date('2001-03-01T00:00:00Z') },
        { userId: admin.userId, kind: 'PEOPLE_LIST', scope: '재직', at: new Date() },
      ],
    })
    const r = await purgePiAccess()
    expect(r.deleted).toBe(1)
    expect((await rows()).map((x) => x.scope)).toEqual(['재직'])
    const log = await prisma.changeLog.findFirstOrThrow({ where: { type: 'PI_ACCESS_PURGE' } })
    expect(log.entity).toBe('pi_access_log')
    expect((await purgePiAccess()).deleted).toBe(0)
    expect(await prisma.changeLog.count({ where: { type: 'PI_ACCESS_PURGE' } })).toBe(1)
  })
})
