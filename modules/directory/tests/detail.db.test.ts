// 직무 지정 시각 · CIA 점수 기준 문구 · 임직원 상세 머리(단계 U-8, 03-decisions 7-7 · 7-9, 05-questions U8-4). DB 를 쓰는 테스트다.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb as clean } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { Forbidden, Invalid, NotFound } from '@/core/domain/errors'
import {
  createPerson, getCiaCriteria, getGradeImpact, getPendingRegrade, getPersonDetail, listJobRoleOptions, listJobRoles, updateCiaCriteria,
  updatePerson,
} from '../service'
import { listJobAssignedSince, listPersonJobLabels } from '../reads'
import { CRITERIA_MAX, DEFAULT_CRITERIA } from '../rules'
import { ASSET_MANAGER, OLD_ADMIN, asCtx, asUser, withVisibility } from '@/tests/ctx'

const admin: Ctx = asCtx('u-admin', OLD_ADMIN)

beforeEach(clean)
afterAll(async () => { await clean(); await prisma.$disconnect() })

const row = (id: string) => prisma.person.findUniqueOrThrow({ where: { id } })

describe('직무를 정한 시각 jobAssignedAt(02-data-model, 03-flows 21)', () => {
  it('등록 · 직무 변경과 같은 트랜잭션에서 적고, 다른 칸만 고치면 그대로, 직무를 비우면 함께 비운다', async () => {
    const a = await prisma.jobRole.create({ data: { name: '디자이너' } })
    const b = await prisma.jobRole.create({ data: { name: '개발자' } })
    const none = await createPerson(admin, { email: 'none@u8.test', name: '무직무', orgId: null, jobRoleId: null })
    expect((await row(none.id)).jobAssignedAt).toBeNull()

    const p = await createPerson(admin, { email: 'kim@u8.test', name: '김지원', orgId: null, jobRoleId: a.id })
    const first = (await row(p.id)).jobAssignedAt!
    expect(first).toBeInstanceOf(Date)

    await updatePerson(admin, { id: p.id, version: (await row(p.id)).version, name: '김지원2' })
    expect((await row(p.id)).jobAssignedAt).toEqual(first)

    await updatePerson(admin, { id: p.id, version: (await row(p.id)).version, jobRoleId: b.id })
    const second = (await row(p.id)).jobAssignedAt!
    expect(second.getTime()).toBeGreaterThanOrEqual(first.getTime())

    // 직무 기본 요청의 대상 창구는 재직 · 직무 있음 · since 이후만 돌려준다
    expect((await listJobAssignedSince(admin, new Date(second.getTime() - 1000))).map((x) => x.personId)).toEqual([p.id])

    await updatePerson(admin, { id: p.id, version: (await row(p.id)).version, jobRoleId: null })
    expect((await row(p.id)).jobAssignedAt).toBeNull()
  })

  it('직무 이름 · 직무 지정일은 person.job 이 보일 때만 — 본인은 늘 보인다', async () => {
    const a = await prisma.jobRole.create({ data: { name: '디자이너' } })
    const p = await createPerson(admin, { email: 'lee@u8.test', name: '이서연', orgId: null, jobRoleId: a.id })
    expect((await listPersonJobLabels(admin, [p.id])).get(p.id)!.jobRoleName).toBe('디자이너')
    expect((await listPersonJobLabels(asUser('u-user'), [p.id])).has(p.id)).toBe(false)
    expect((await listPersonJobLabels(asUser('u-lee', p.id), [p.id])).has(p.id)).toBe(true)
  })
})

describe('CIA 점수 기준 문구(03-decisions 7-7)', () => {
  it('비어 있으면 기본 문구 · 고치기는 job_grade 수정 · 120자 넘으면 막는다', async () => {
    expect(await getCiaCriteria(admin)).toEqual({ criteria: DEFAULT_CRITERIA, custom: false })
    const edited = { ...DEFAULT_CRITERIA, a: { ...DEFAULT_CRITERIA.a, '3': '결제가 멈춤' } }
    await expect(updateCiaCriteria(asUser('u-user'), edited)).rejects.toBeInstanceOf(Forbidden)
    await expect(updateCiaCriteria(admin, { ...edited, c: { ...edited.c, meaning: 'ㄱ'.repeat(CRITERIA_MAX + 1) } }))
      .rejects.toBeInstanceOf(Invalid)
  })

  it('저장하면 SETTING_UPDATE 에 전후가 남고, 기본 문구로 되돌리면 저장값을 비운다 — 직무의 점수는 그대로다', async () => {
    const role = await prisma.jobRole.create({ data: { name: '경영지원', ciaC: 3, ciaI: 2, ciaA: 1 } })
    const edited = { ...DEFAULT_CRITERIA, a: { ...DEFAULT_CRITERIA.a, '3': '결제가 멈춤' } }
    expect(await updateCiaCriteria(admin, edited)).toEqual({ changed: true })
    expect(await updateCiaCriteria(admin, edited)).toEqual({ changed: false })
    const got = await getCiaCriteria(admin)
    expect(got.custom).toBe(true)
    expect(got.criteria.a['3']).toBe('결제가 멈춤')
    const log = await prisma.changeLog.findFirstOrThrow({ where: { type: 'SETTING_UPDATE', entityId: 'ciaCriteria' } })
    expect(log.before).toEqual({ ciaCriteria: null })

    expect(await updateCiaCriteria(admin, DEFAULT_CRITERIA)).toEqual({ changed: true })
    expect((await prisma.appSetting.findUniqueOrThrow({ where: { id: 1 } })).ciaCriteria).toBeNull()
    expect(await prisma.changeLog.count({ where: { type: 'SETTING_UPDATE', entityId: 'ciaCriteria' } })).toBe(2)
    const r = await prisma.jobRole.findUniqueOrThrow({ where: { id: role.id } })
    expect([r.ciaC, r.ciaI, r.ciaA]).toEqual([3, 2, 1])
  })
})

describe('임직원 상세 머리(05-questions U8-4 (가))', () => {
  it('누구나 열고, 이메일 · 직무는 공개 범위를 따른다 — 본인은 늘 보이고, 없는 사람은 404', async () => {
    const a = await prisma.jobRole.create({ data: { name: '디자이너', ciaC: 2, ciaI: 2, ciaA: 2 } })
    const p = await createPerson(admin, { email: 'park@u8.test', name: '박민수', orgId: null, jobRoleId: a.id })
    const full = await getPersonDetail(admin, p.id)
    expect(full).toMatchObject({ name: '박민수', status: 'ACTIVE', email: 'park@u8.test', job: { name: '디자이너', grade: 2 } })
    const other = await getPersonDetail(asUser('u-user'), p.id)
    expect('email' in other).toBe(false)
    expect('job' in other).toBe(false)
    expect(Object.keys(await getPersonDetail(asUser('u-park', p.id), p.id))).toEqual(expect.arrayContaining(['email', 'job']))
    const opened = withVisibility(asUser('u-user'), { 'person.job': { general: true, manager: false } })
    expect((await getPersonDetail(opened, p.id)).job).toMatchObject({ name: '디자이너' })
    await expect(getPersonDetail(admin, '00000000-0000-0000-0000-000000000000')).rejects.toBeInstanceOf(NotFound)
  })
})

describe('직무 및 보안 등급은 job_grade 조회부터(03-decisions 13-171 ①, 리뷰 R-75)', () => {
  it('권한 없는 일반 사용자 — 직무 목록 · 한 직무의 영향 · 남은 갱신 · 기준 문구 모두 없는 것과 같다(NotFound)', async () => {
    const role = await prisma.jobRole.create({ data: { name: '개발자', ciaC: 3, ciaI: 2, ciaA: 2 } })
    const user = asUser('u-user')
    await expect(listJobRoles(user)).rejects.toBeInstanceOf(NotFound)
    await expect(getGradeImpact(user, role.id)).rejects.toBeInstanceOf(NotFound)
    await expect(getPendingRegrade(user, role.id)).rejects.toBeInstanceOf(NotFound)
    await expect(getCiaCriteria(user)).rejects.toBeInstanceOf(NotFound)
    // 임직원 · 조직 조회만 가진 사람도 같다 — 직무 화면은 `directory` 가 아니라 `job_grade` 를 본다
    const dir = asCtx('u-dir', { directory: 3 })
    await expect(listJobRoles(dir)).rejects.toBeInstanceOf(NotFound)
    await expect(getCiaCriteria(dir)).rejects.toBeInstanceOf(NotFound)
  })

  it('자산 담당자 기본값(job_grade 삭제) · 조회만 준 사람은 그대로 읽는다', async () => {
    const role = await prisma.jobRole.create({ data: { name: '개발자', ciaC: 3, ciaI: 2, ciaA: 2 } })
    for (const ctx of [asCtx('u-mgr', ASSET_MANAGER), asCtx('u-read', { job_grade: 1 })]) {
      const got = (await listJobRoles(ctx)).find((r) => r.id === role.id)!
      expect(got.cia).toEqual({ c: 3, i: 2, a: 2 })
      expect((await getGradeImpact(ctx, role.id)).affected).toBe(0)
      expect((await getPendingRegrade(ctx, role.id)).jobRoleId).toBe(role.id)
      expect((await getCiaCriteria(ctx)).custom).toBe(false)
    }
  })

  it('직무 이름만 내는 목록은 그 자리 권한 그대로 — 일반 사용자도 읽고, 등급 · 점수 · 인원은 싣지 않는다', async () => {
    const b = await prisma.jobRole.create({ data: { name: '디자이너', order: 2 } })
    const a = await prisma.jobRole.create({ data: { name: '개발자', order: 1, ciaC: 3 } })
    const got = await listJobRoleOptions(asUser('u-user'))
    expect(got).toEqual([{ id: a.id, name: '개발자' }, { id: b.id, name: '디자이너' }])
  })
})
