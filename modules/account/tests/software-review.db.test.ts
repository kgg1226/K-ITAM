// DB 를 쓰는 테스트다. npm run test:db 로 돌린다. 도입 보안 검토(03-flows 35, 03-decisions 13-285 · 리뷰 R-239)
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb as clean } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { Forbidden, Invalid, NotFound } from '@/core/domain/errors'
import { kstToday, shiftDays } from '@/core/domain/day'
import { fileStore } from '@/core/infra/file-store'
import { createPeriodicCheck, listPeriodicChecks } from '@/core/app/record/periodic-check'
import { deleteSoftware, getSoftware, getSoftwareReviewFile, listSoftware, recordSoftwareReview } from '../service'
import { OLD_ADMIN, asCtx, asSuper, asUser } from '@/tests/ctx'

const su: Ctx = asSuper('u-super')
const admin: Ctx = asCtx('u-admin', OLD_ADMIN)
const user: Ctx = asUser('u-user')
const today = kstToday()
const pdf = new TextEncoder().encode('%PDF-1.4 검토서')

beforeEach(clean)
afterAll(async () => {
  await clean()
  await prisma.$disconnect()
})

async function seed() {
  const mgr = await prisma.person.create({ data: { email: 'minji.oh@example.com', name: '오민지' } })
  const mk = (name: string, managerId: string | null = null) => prisma.software.create({ data: { name, type: 'SAAS', managerId } })
  return { mgr, pixel: await mk('Pixelwave', mgr.id), talk: await mk('Talkbase'), docu: await mk('Docuworks') }
}

describe('도입 보안 검토', () => {
  it('다시 검토하면 새 줄 — 상세는 가장 늦은 줄, 지난 줄은 남고 변경 이력에 한 줄씩', async () => {
    const { pixel } = await seed()
    expect((await getSoftware(user, pixel.id)).review).toBeNull()
    await recordSoftwareReview(admin, { softwareId: pixel.id, reviewedOn: shiftDays(today, -400), result: 'CONDITIONAL' })
    const { id } = await recordSoftwareReview(admin, {
      softwareId: pixel.id, reviewedOn: shiftDays(today, -10), result: 'APPROVED', file: { name: 'C:\\docs\\검토서.pdf', bytes: pdf },
    })
    // 같은 소프트웨어를 누구나 본다 — 조건 내용 · 기록한 사람은 싣지 않는다
    expect((await getSoftware(user, pixel.id)).review).toEqual({ id, day: shiftDays(today, -10), result: 'APPROVED', hasFile: true })
    expect(await prisma.softwareReview.count({ where: { softwareId: pixel.id } })).toBe(2)
    const logs = await prisma.changeLog.findMany({ where: { type: 'SW_REVIEW' }, orderBy: { at: 'asc' } })
    expect(logs.map((l) => [l.entity, l.entityId, l.action])).toEqual([['software', pixel.id, 'CREATE'], ['software', pixel.id, 'CREATE']])
    expect(logs[1]!.after).toEqual({ reviewedOn: shiftDays(today, -10), result: 'APPROVED', filename: '검토서.pdf' })
  })

  it('다운로드 — 누구나 받되 주소의 소프트웨어 것이 아니면 없는 것과 같다', async () => {
    const { pixel, talk } = await seed()
    const { id } = await recordSoftwareReview(admin, { softwareId: pixel.id, reviewedOn: today, result: 'APPROVED', file: { name: 'r.pdf', bytes: pdf } })
    const f = await getSoftwareReviewFile(user, pixel.id, id)
    expect([f.filename, new TextDecoder().decode(f.bytes)]).toEqual(['r.pdf', '%PDF-1.4 검토서'])
    await expect(getSoftwareReviewFile(user, talk.id, id)).rejects.toThrow(NotFound)
    // 문서 없는 줄
    const bare = await recordSoftwareReview(admin, { softwareId: pixel.id, reviewedOn: today, result: 'ON_HOLD' })
    await expect(getSoftwareReviewFile(user, pixel.id, bare.id)).rejects.toThrow(NotFound)
  })

  it('기록 권한 — software 수정 또는 그 소프트웨어의 관리 책임자, 그 밖은 막는다', async () => {
    const { mgr, pixel, talk } = await seed()
    const manager = asUser('u-mgr', mgr.id)
    await expect(recordSoftwareReview(user, { softwareId: pixel.id, reviewedOn: today, result: 'APPROVED' })).rejects.toThrow(Forbidden)
    await expect(recordSoftwareReview(manager, { softwareId: talk.id, reviewedOn: today, result: 'APPROVED' })).rejects.toThrow(Forbidden)
    await recordSoftwareReview(manager, { softwareId: pixel.id, reviewedOn: today, result: 'APPROVED' })
    const log = await prisma.changeLog.findFirstOrThrow({ where: { type: 'SW_REVIEW' } })
    expect(log.after).toMatchObject({ byManager: true })
    expect(await prisma.softwareReview.count()).toBe(1)
  })

  it('입력 검사 — 미래 날짜 · 형식 · 빈 파일 · 10MB, 실패하면 줄 · 파일이 남지 않는다', async () => {
    const { pixel } = await seed()
    const rec = (reviewedOn: string, file?: { name: string; bytes: Uint8Array }) =>
      recordSoftwareReview(admin, { softwareId: pixel.id, reviewedOn, result: 'APPROVED', file })
    await expect(rec(shiftDays(today, 1))).rejects.toThrow(Invalid)
    await expect(rec('2026-02-30')).rejects.toThrow(Invalid)
    await expect(rec(today, { name: 'x.pdf', bytes: new Uint8Array() })).rejects.toThrow(Invalid)
    await expect(rec(today, { name: 'x.pdf', bytes: new Uint8Array(10 * 1024 * 1024 + 1) })).rejects.toThrow(Invalid)
    await expect(recordSoftwareReview(admin, { softwareId: crypto.randomUUID(), reviewedOn: today, result: 'APPROVED' })).rejects.toThrow(NotFound)
    expect(await prisma.softwareReview.count()).toBe(0)
  })

  it('목록 "보안 검토" — 검토 없음 · 가장 늦은 결론이 조건부 · 보류', async () => {
    const { pixel, talk, docu } = await seed()
    await recordSoftwareReview(admin, { softwareId: pixel.id, reviewedOn: shiftDays(today, -30), result: 'CONDITIONAL' })
    await recordSoftwareReview(admin, { softwareId: pixel.id, reviewedOn: shiftDays(today, -5), result: 'APPROVED' })
    await recordSoftwareReview(admin, { softwareId: talk.id, reviewedOn: shiftDays(today, -5), result: 'APPROVED' })
    // 같은 날이면 늦게 기록한 줄
    await recordSoftwareReview(admin, { softwareId: talk.id, reviewedOn: shiftDays(today, -5), result: 'CONDITIONAL' })
    const names = async (review: 'none' | 'conditional' | 'hold') => (await listSoftware(user, { review })).map((s) => s.name)
    expect(await names('none')).toEqual([docu.name])
    expect(await names('conditional')).toEqual([talk.name])
    expect(await names('hold')).toEqual([])
    expect((await listSoftware(user, {})).length).toBe(3)
  })

  it('정기 점검 "도입 소프트웨어 재검토" — software 수정이 완료하고 건수 셋이 함께 남는다', async () => {
    const { pixel, talk } = await seed()
    await recordSoftwareReview(admin, { softwareId: pixel.id, reviewedOn: today, result: 'APPROVED' })
    await recordSoftwareReview(admin, { softwareId: talk.id, reviewedOn: today, result: 'CONDITIONAL' })
    const row = async (c: Ctx) => (await listPeriodicChecks(c)).rows.find((r) => r.task === 'SOFTWARE_REVIEW')
    expect(await row(admin)).toMatchObject({ cycle: 'YEARLY' })
    const y = today.slice(0, 4)
    const target = (await row(admin))!.period
    expect([y, String(Number(y) - 1)]).toContain(target)
    await createPeriodicCheck(admin, { task: 'SOFTWARE_REVIEW', period: target, result: 'OK', memo: '' })
    const check = await prisma.periodicCheck.findFirstOrThrow({ where: { task: 'SOFTWARE_REVIEW' } })
    expect(check.counts).toEqual({ software: 3, noReview: 1, conditional: 1 })
    await expect(listPeriodicChecks(user)).rejects.toThrow(NotFound)
    expect((await listPeriodicChecks(su)).rows.some((r) => r.task === 'SOFTWARE_REVIEW')).toBe(true)
  })

  it('소프트웨어를 지우면 검토 줄과 문서를 함께 지운다', async () => {
    const { docu } = await seed()
    const { id } = await recordSoftwareReview(admin, { softwareId: docu.id, reviewedOn: today, result: 'ON_HOLD', file: { name: 'r.pdf', bytes: pdf } })
    await deleteSoftware(admin, docu.id)
    expect(await prisma.softwareReview.count()).toBe(0)
    expect(await fileStore().get(`software-reviews/${id}`)).toBeNull()
  })
})
