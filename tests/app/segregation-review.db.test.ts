// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
// 직무 분리 보완 검토 줄(03-flows 26 "직무 분리 보완 검토 줄", 03-decisions 13-318 · 리뷰 R-270 — ISMS-P 2.2.2)
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { createPeriodicCheck, listPeriodicChecks } from '@/core/app/record/periodic-check'
import { countChanges, listChanges } from '@/core/app/record/change-log'
import { countPermissionChanges, listPermissionChanges } from '@/core/app/access/admin'
import { DEFAULT_ON, type FeatureId } from '@/core/domain/features'
import { Invalid } from '@/core/domain/errors'
import type { Ctx } from '@/core/domain/auth/ctx'
import { asSuper } from '@/tests/ctx'
import { cleanDb } from '../db/clean'

const ON = new Set<FeatureId>([...DEFAULT_ON, 'segregation-review'])
const OFF = new Set<FeatureId>(DEFAULT_ON)
// 한국 2026-12-24 — 하반기(끝 12/31). 상반기는 아래에서 마친 것으로 둔다
const NOW = new Date('2026-12-24T09:00:00+09:00')
const IN = new Date('2026-09-15T10:00:00+09:00')
const BEFORE = new Date('2026-06-30T23:00:00+09:00') // 상반기 — 세지 않는다

const featuresOn = (ids: readonly string[]) =>
  prisma.appSetting.upsert({ where: { id: 1 }, create: { id: 1, featuresOn: [...ids] }, update: { featuresOn: [...ids] } })

let me: Ctx
let ids: { p1: string; p2: string; p3: string; left: string }

// cleanDb 는 계정을 지우지 않는다 — 이 시험이 만든 계정만 지운다(다른 시험의 최고 관리자도 세므로 비운 뒤 센다)
const dropUsers = () => prisma.user.deleteMany({ where: { id: { in: ['u-seg1', 'u-seg2'] } } })

beforeEach(async () => {
  await cleanDb()
  await dropUsers()
  await featuresOn([...ON])
  const org = await prisma.org.create({ data: { name: '정보보호팀' } })
  const p1 = await prisma.person.create({ data: { name: '가상 관리자', email: 'seg-admin@example.com', orgId: org.id } })
  const p2 = await prisma.person.create({ data: { name: '나검토', email: 'seg-review@example.com', status: 'ON_LEAVE' } })
  const p3 = await prisma.person.create({ data: { name: '다요청', email: 'seg-req@example.com' } })
  const left = await prisma.person.create({ data: { name: '라퇴사', email: 'seg-left@example.com', status: 'LEFT' } })
  ids = { p1: p1.id, p2: p2.id, p3: p3.id, left: left.id }
  await prisma.user.create({ data: { id: 'u-seg1', name: '가상 관리자', email: 'seg-admin@example.com', role: 'SUPERADMIN', personId: p1.id } })
  me = { ...asSuper('u-seg1', p1.id), features: ON }
  await prisma.periodicCheck.create({ data: { task: 'SEGREGATION_REVIEW', period: '2026-H1', result: 'OK', checkedBy: 'u-seg1', reviewerId: p2.id, checkedAt: BEFORE } })
})
afterAll(async () => {
  await cleanDb()
  await dropUsers()
  await prisma.$disconnect()
})

/** 하반기 동작 — 폐기 2 · 권한 변경 1(+ 시스템 1, 상반기 1) · 퇴사 1 · 파기 1 · 가져오기 취소 0 · 자기 요청 처리 1(+ 남의 요청 1) */
async function seed(actor = 'u-seg1') {
  const cls = await prisma.classification.create({ data: { level: 1, name: '노트북', code: 'NB' } })
  const a = await prisma.asset.create({ data: { assetNo: 'NB-0001', name: '가상 노트북', classId: cls.id } })
  await prisma.assetEvent.createMany({ data: [
    { assetId: a.id, type: 'DISPOSE', actorId: actor, occurredAt: IN },
    { assetId: a.id, type: 'DISPOSE', actorId: actor, occurredAt: IN },
    { assetId: a.id, type: 'DISPOSE', actorId: actor, occurredAt: BEFORE },
    { assetId: a.id, type: 'UPDATE', actorId: actor, occurredAt: IN },
  ] })
  await prisma.permissionChange.createMany({ data: [
    { kind: 'ROLE', after: {}, reason: '시험', changedBy: actor, at: IN },
    { kind: 'ROLE', after: {}, reason: '시험', changedBy: null, source: 'SYSTEM', at: IN },
    { kind: 'ROLE', after: {}, reason: '시험', changedBy: actor, at: BEFORE },
  ] })
  await prisma.changeLog.createMany({ data: [
    { entity: 'person', entityId: ids.left, type: 'PERSON_LEFT', action: 'UPDATE', actorId: actor, at: IN },
    { entity: 'person', entityId: ids.left, type: 'PERSON_DISPOSE', action: 'DELETE', actorId: actor, at: IN },
    { entity: 'person', entityId: ids.left, type: 'PERSON_UPDATE', action: 'UPDATE', actorId: actor, at: IN },
  ] })
  const sw = await prisma.software.create({ data: { name: '가상 메신저', type: 'SAAS' } })
  await prisma.accountRequest.createMany({ data: [
    { softwareId: sw.id, personId: ids.p1, kind: 'ASSIGN', requestedBy: actor, status: 'DONE', handledBy: actor, handledAt: IN },
    { softwareId: sw.id, personId: ids.p3, kind: 'ASSIGN', requestedBy: actor, status: 'DONE', handledBy: actor, handledAt: IN },
    { softwareId: sw.id, personId: ids.p1, kind: 'ASSIGN', requestedBy: actor, status: 'CANCELLED', handledBy: actor, handledAt: IN },
  ] })
}

const rowOf = async (c: Ctx = me) => (await listPeriodicChecks(c, NOW)).rows.find((r) => r.task === 'SEGREGATION_REVIEW')
const save = (input: { reviewerId?: string }, c: Ctx = me) =>
  createPeriodicCheck(c, { task: 'SEGREGATION_REVIEW', period: '2026-H2', result: 'OK', memo: '', ...input }, NOW)

describe('직무 분리 보완 검토 줄(13-318 · 리뷰 R-270)', () => {
  it('하반기 줄 — 종류마다 그 반기의 건수, 0건 종류도 남고 시스템 · 다른 반기 · 다른 종류는 세지 않는다', async () => {
    await seed()
    const r = await rowOf()
    expect(r?.period).toBe('2026-H2')
    expect(r?.cycle).toBe('HALF')
    const s = r!.segregation!
    // 최고 관리자 수는 지금 계정 기준 — 공용 시험 DB 에는 다른 시험의 최고 관리자도 있다
    const n = await prisma.user.count({ where: { role: 'SUPERADMIN' } })
    expect(s.counts.superadmins).toBe(n)
    expect(s.line).toBe(`최고 관리자 ${n}명 · 2026년 하반기`)
    expect(s.counts.kinds).toEqual({ DISPOSE: 2, PERMISSION: 1, LEFT: 1, PURGE: 1, IMPORT_REVERT: 0, SELF_REQUEST: 1 })
    expect(s.counts.byActor.every((a) => a.actor === 'u-seg1')).toBe(true)
    expect(s.actors['u-seg1']).toBe('가상 관리자')
  })

  it('검토자 선택 칸 — 재직 · 휴직만 "이름 · 소속" 순, 본인은 me 로 가린다. 다른 최고 관리자 중 선택할 사람이 없으면 미리 선택 없음', async () => {
    const s = (await rowOf())!.segregation!
    expect(s.reviewers.map((p) => p.name)).toEqual(['가상 관리자', '나검토', '다요청'])
    expect(s.reviewers[0]!.org).toBe('정보보호팀')
    expect(s.me).toBe(ids.p1)
    expect(s.reviewer).toBeNull()
  })

  it('최고 관리자가 둘 이상이면 다른 최고 관리자를 미리 선택', async () => {
    await prisma.user.create({ data: { id: 'u-seg2', name: '나검토', email: 'seg-review@example.com', role: 'SUPERADMIN', personId: ids.p2 } })
    const s = (await rowOf())!.segregation!
    expect(s.counts.superadmins).toBeGreaterThanOrEqual(2)
    expect(s.reviewer).toBe(ids.p2)
  })

  it('완료 — 건수 · 검토자를 남기고 변경 이력에 검토자 이름', async () => {
    await seed()
    await save({ reviewerId: ids.p2 })
    const row = await prisma.periodicCheck.findUniqueOrThrow({ where: { task_period: { task: 'SEGREGATION_REVIEW', period: '2026-H2' } } })
    expect(row.reviewerId).toBe(ids.p2)
    expect((row.counts as { kinds: Record<string, number> }).kinds.SELF_REQUEST).toBe(1)
    const log = await prisma.changeLog.findFirstOrThrow({ where: { type: 'PERIODIC_CHECK' }, orderBy: { at: 'desc' } })
    expect((log.after as { reviewer: string }).reviewer).toBe('나검토')
    // 완료 줄에는 표 · 선택 칸이 없다
    expect((await rowOf())?.segregation ?? null).toBeNull()
  })

  it('검토자 없음 · 본인 · 퇴사자 · 없는 사람은 막는다', async () => {
    await expect(save({})).rejects.toBeInstanceOf(Invalid)
    await expect(save({ reviewerId: ids.p1 })).rejects.toBeInstanceOf(Invalid)
    await expect(save({ reviewerId: ids.left })).rejects.toBeInstanceOf(Invalid)
    await expect(save({ reviewerId: '00000000-0000-4000-8000-000000000000' })).rejects.toBeInstanceOf(Invalid)
    expect(await prisma.periodicCheck.count({ where: { period: '2026-H2' } })).toBe(0)
  })

  it('다른 업무에 검토자를 보내면 막는다', async () => {
    await expect(createPeriodicCheck(me, { task: 'ACCOUNT_REVIEW', period: '2026-H2', result: 'OK', memo: '', reviewerId: ids.p2 }, NOW)).rejects.toBeInstanceOf(Invalid)
  })

  it('기능이 꺼져 있으면 줄이 없다', async () => {
    await featuresOn([...OFF])
    expect(await rowOf({ ...me, features: OFF })).toBeUndefined()
  })

  it('"보기 →" 주소 조건(13-356) — 변경 이력 작업 조건 · 권한 변경 기록 기간, 완료 창 건수와 같다', async () => {
    await seed()
    // 자기 요청 처리 — 승인은 after.requestId, 거절은 요청 자체에 남는다. 남의 요청 처리 기록은 빠진다
    const reqs = await prisma.accountRequest.findMany({ orderBy: { personId: 'asc' } })
    const mine = reqs.find((r) => r.personId === ids.p1 && r.status === 'DONE')!
    const other = reqs.find((r) => r.personId === ids.p3)!
    await prisma.changeLog.createMany({ data: [
      { entity: 'software_account', entityId: '00000000-0000-4000-8000-000000000001', type: 'ACCOUNT_ASSIGN', action: 'CREATE', after: { requestId: mine.id }, actorId: 'u-seg1', at: IN },
      { entity: 'software_account', entityId: '00000000-0000-4000-8000-000000000002', type: 'ACCOUNT_ASSIGN', action: 'CREATE', after: { requestId: other.id }, actorId: 'u-seg1', at: IN },
    ] })
    const h2 = { from: '2026-07-01', to: '2026-12-31' }
    const kinds = (await rowOf())!.segregation!.counts.kinds
    expect(await countChanges(me, { entity: ['person'], ...h2, work: 'LEFT' })).toBe(kinds.LEFT)
    expect((await listChanges(me, { entity: ['person'], ...h2, work: 'LEFT' })).map((r) => r.type)).toEqual(['PERSON_LEFT'])
    expect(await countChanges(me, { entity: ['person'], ...h2, work: 'PURGE' })).toBe(kinds.PURGE)
    expect(await countChanges(me, { entity: ['import_batch'], ...h2, work: 'IMPORT_REVERT' })).toBe(0)
    const self = await listChanges(me, { ...h2, work: 'SELF_REQUEST' })
    expect(self.map((r) => r.type)).toEqual(['ACCOUNT_ASSIGN'])
    // 작업 조건이 없으면 같은 대상 종류 · 기간의 모든 기록(조건 해제)
    expect(await countChanges(me, { entity: ['person'], ...h2 })).toBe(3)
    // 권한 변경 기록 — 그 기간 · 사람이 바꾼 것만
    expect(await countPermissionChanges(me, { ...h2, userOnly: true })).toBe(kinds.PERMISSION)
    expect(await listPermissionChanges(me, { ...h2, userOnly: true })).toHaveLength(1)
    expect(await listPermissionChanges(me)).toHaveLength(3)
  })
})
