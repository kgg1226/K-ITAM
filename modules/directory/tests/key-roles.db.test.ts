// DB 를 쓰는 테스트다. npm run test:db 로 돌린다. 주요 직무자 필터 · 연 1회 재검토 · 명단(03-flows 6 · 26, 13-301 · 리뷰 R-255)
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb as clean } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { NotFound } from '@/core/domain/errors'
import { kstToday } from '@/core/domain/day'
import { DEFAULT_ON, type FeatureId } from '@/core/domain/features'
import { createPeriodicCheck, listPeriodicChecks } from '@/core/app/record/periodic-check'
import { changePersonStatus, countKeyRolePeople, createJobRole, createPerson, getKeyRoleListFile, listJobRoles, listPeople } from '../service'
import { OLD_ADMIN, asCtx, asSuper } from '@/tests/ctx'

const on = (c: Ctx): Ctx => ({ ...c, features: new Set<FeatureId>([...(c.features ?? DEFAULT_ON), 'key-roles']) })
const off = (c: Ctx): Ctx => ({ ...c, features: new Set<FeatureId>(DEFAULT_ON) })
const su: Ctx = on(asSuper('u-super'))
const admin: Ctx = on(asCtx('u-admin', OLD_ADMIN))

beforeEach(clean)
afterAll(async () => {
  await clean()
  await prisma.$disconnect()
})

/** 1등급 직무 둘(하나는 사람 없음) · 2등급 · 3등급 하나씩, 사람 넷(1등급 재직 · 1등급 퇴사 · 2등급 · 3등급) */
async function seed() {
  await createJobRole(su, { name: '서버 운영', cia: { c: 3, i: 3, a: 2 } })
  await createJobRole(su, { name: '보안 담당', cia: { c: 3, i: 3, a: 3 } })
  await createJobRole(su, { name: '회계', cia: { c: 2, i: 2, a: 1 } })
  await createJobRole(su, { name: '안내', cia: { c: 1, i: 1, a: 1 } })
  const roles = new Map((await listJobRoles(su)).map((r) => [r.name, r.id]))
  const a = await createPerson(su, { email: 'haneul.kim@example.com', name: '김하늘', orgId: null, jobRoleId: roles.get('서버 운영')!, title: '선임' })
  const b = await createPerson(su, { email: 'seojun.lee@example.com', name: '이서준', orgId: null, jobRoleId: roles.get('서버 운영')! })
  const c = await createPerson(su, { email: 'jiwoo.park@example.com', name: '박지우', orgId: null, jobRoleId: roles.get('회계')! })
  const d = await createPerson(su, { email: 'minseo.choi@example.com', name: '최민서', orgId: null, jobRoleId: roles.get('안내')! })
  await changePersonStatus(su, { id: b.id, version: 0, status: 'LEFT', retainUntil: '2099-01-01' })
  return { a, b, c, d }
}

describe('임직원 목록 보안 등급 필터', () => {
  it('1 · 2 · 3 등급으로 거르고, 기능이 꺼졌거나 직무 칸이 숨겨지면 무시한다', async () => {
    const { a, b, c, d } = await seed()
    const ids = async (ctx: Ctx, grade: 1 | 2 | 3) => (await listPeople(ctx, { grade })).map((p) => p.id).sort()
    expect(await ids(su, 1)).toEqual([a.id, b.id].sort())
    expect(await ids(su, 2)).toEqual([c.id])
    expect(await ids(su, 3)).toEqual([d.id])
    // 재직 + 1등급 — 점검 줄의 링크가 여는 목록
    expect((await listPeople(su, { grade: 1, current: true })).map((p) => p.id)).toEqual([a.id])
    expect((await listPeople(su, { grade: 1 })).find((p) => p.id === a.id)?.jobGrade).toBe(1)
    // 기능이 꺼지면 필터를 무시한다(전원)
    expect(await listPeople(off(su), { grade: 1 })).toHaveLength(4)
  })

  it('보안 필터와 함께 걸어도 둘 다 지킨다', async () => {
    const { a } = await seed()
    const rows = await listPeople(admin, { grade: 1, security: 'pledge' })
    // 서약 없음 + 1등급 + 퇴사 제외 → 김하늘 한 명
    expect(rows.map((p) => p.id)).toEqual([a.id])
  })
})

describe('정기 점검 "주요 직무자 재검토"', () => {
  it('기능이 켜져야 줄이 생기고, 주요 직무자가 없으면 대상 없음이다', async () => {
    const now = new Date()
    expect((await listPeriodicChecks(off(su), now)).rows.some((r) => r.task === 'KEY_ROLE_REVIEW')).toBe(false)
    const none = await listPeriodicChecks(su, now)
    expect(none.rows.some((r) => r.task === 'KEY_ROLE_REVIEW')).toBe(false)
    expect(await countKeyRolePeople()).toBe(0)
    await seed()
    expect(await countKeyRolePeople()).toBe(1)
    const row = (await listPeriodicChecks(su, now)).rows.find((r) => r.task === 'KEY_ROLE_REVIEW')
    expect(row).toMatchObject({ cycle: 'YEARLY', done: null })
  })

  it('완료 기록에 주요 직무자 수 · 직무 수(사람 없는 1등급 직무 포함)가 남는다', async () => {
    await seed()
    const now = new Date()
    const row = (await listPeriodicChecks(su, now)).rows.find((r) => r.task === 'KEY_ROLE_REVIEW')!
    await createPeriodicCheck(su, { task: 'KEY_ROLE_REVIEW', period: row.period, result: 'OK', memo: '' }, now)
    const saved = await prisma.periodicCheck.findFirstOrThrow({ where: { task: 'KEY_ROLE_REVIEW' } })
    expect(saved.counts).toEqual({ people: 1, roles: 2 })
  })
})

describe('주요 직무자 명단 CSV', () => {
  it('지금의 주요 직무자만 · 이메일 없음 · 내려받을 때마다 개인정보 접속기록 한 줄', async () => {
    await seed()
    const f = await getKeyRoleListFile(su)
    expect(f.filename).toBe(`주요 직무자 명단_${kstToday()}.csv`)
    const lines = f.body.replace(/^\uFEFF/, '').trim().split(/\r?\n/)
    expect(lines[0]).toBe('"이름","조직","직책","직무","보안 등급","상태"')
    expect(lines.slice(1)).toEqual(['"김하늘","","선임","서버 운영","1등급","재직"'])
    expect(f.body).not.toContain('@example.com')
    const log = await prisma.piAccessLog.findMany({ where: { userId: su.userId } })
    expect(log.map((l) => [l.kind, l.scope])).toEqual([['PEOPLE_LIST', '주요 직무자 명단 다운로드']])
  })

  it('최고 관리자가 아니거나 기능이 꺼지면 없는 것과 같다', async () => {
    await seed()
    await expect(getKeyRoleListFile(admin)).rejects.toThrow(NotFound)
    await expect(getKeyRoleListFile(off(su))).rejects.toThrow(NotFound)
    expect(await prisma.piAccessLog.count()).toBe(0)
  })
})
