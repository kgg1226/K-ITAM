// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
// 로그 점검 기록(03-flows 25 · 03-decisions 13-241 · 리뷰 R-177 — ISMS-P 2.9.5).
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb } from '@/tests/db/clean'
import { Conflict, Invalid, NotFound } from '@/core/domain/errors'
import { asSuper, asUser } from '@/tests/ctx'
import { createLogReview, getLogReview } from '../service'
import { listPeriodicChecks } from '@/core/app/record/periodic-check'

const sup = asSuper('u-super')
// 한국 2026-01-05 10:00 — 대상은 지난해 12월분
const now = new Date('2026-01-05T01:00:00Z')

beforeEach(cleanDb)
afterAll(async () => { await cleanDb(); await prisma.$disconnect() })

describe('로그 점검 기록 — 지난달분 하나, 고치지 않는다', () => {
  it('저장 전에는 기록 없음, 저장하면 결과 · 점검일이 보이고 change_log 에 LOG_REVIEW 한 줄', async () => {
    expect(await getLogReview(sup, now)).toEqual({ month: '2025-12', review: null })
    await createLogReview(sup, { result: 'OK', memo: '' }, now)
    const r = await getLogReview(sup, now)
    expect(r!.month).toBe('2025-12')
    expect(r!.review).toMatchObject({ result: 'OK', reviewedAt: '2026-01-05' })
    const logs = await prisma.changeLog.findMany({ where: { type: 'LOG_REVIEW' } })
    expect(logs).toHaveLength(1)
    expect(logs[0]).toMatchObject({ entity: 'log_review', action: 'CREATE' })
    expect(logs[0].after).toEqual({ month: '2025-12', result: 'OK', memo: null })
  })

  it('같은 달 두 번째 저장은 거절하고 처음 기록 · 이력 한 줄이 그대로다', async () => {
    await createLogReview(sup, { result: 'ISSUE', memo: '새벽 실패 묶음 확인' }, now)
    await expect(createLogReview(sup, { result: 'OK', memo: '' }, now)).rejects.toBeInstanceOf(Conflict)
    expect((await getLogReview(sup, now))!.review?.result).toBe('ISSUE')
    expect(await prisma.changeLog.count({ where: { type: 'LOG_REVIEW' } })).toBe(1)
  })

  it('이상 있음은 메모가 있어야 하고, 메모는 500자까지다', async () => {
    await expect(createLogReview(sup, { result: 'ISSUE', memo: '   ' }, now)).rejects.toBeInstanceOf(Invalid)
    await expect(createLogReview(sup, { result: 'OK', memo: 'ㄱ'.repeat(501) }, now)).rejects.toBeInstanceOf(Invalid)
    expect(await prisma.logReview.count()).toBe(0)
  })

  it('로그인 이력 권한이 없으면 읽기 · 저장 모두 없는 것과 같다(404)', async () => {
    const u = asUser('u-user')
    await expect(getLogReview(u, now)).rejects.toBeInstanceOf(NotFound)
    await expect(createLogReview(u, { result: 'OK', memo: '' }, now)).rejects.toBeInstanceOf(NotFound)
    expect(await prisma.logReview.count()).toBe(0)
  })
})

describe('설치한 날부터(03-flows 25 "설치한 날" · 13-395 ⑥ · 리뷰 R-346)', () => {
  /** 로그인 계정 전체의 생성일을 그 시각으로 — 가장 먼저 생성된 계정의 생성일이 설치한 날이다. 다음 정리가 기준 계정을 되돌린다 */
  const installAt = (at: string) => prisma.user.updateMany({ data: { createdAt: new Date(at) } })
  /** 정기 점검 화면의 로그 점검 줄 — 줄이 있으면 그 달, "대상 없음" 안이면 null */
  const checkMonth = async (at: Date) => {
    const { rows, noTarget } = await listPeriodicChecks(sup, at)
    const r = rows.find((x) => x.task === 'LOG_REVIEW')
    if (r) return r.period
    expect(noTarget.find((x) => x.task === 'LOG_REVIEW')).toBeDefined()
    return null
  }

  it('설치 당일 — 한 줄이 없고, 저장은 거절되며 log_review · change_log 에 행이 남지 않는다', async () => {
    const day = new Date('2026-12-30T03:00:00Z')
    await installAt('2026-12-30T01:00:00Z')
    expect(await getLogReview(sup, day)).toBeNull()
    await expect(createLogReview(sup, { result: 'OK', memo: '' }, day)).rejects.toThrow(Conflict)
    await expect(createLogReview(sup, { result: 'OK', memo: '' }, day)).rejects.toThrow('이미 점검 기록이 있습니다')
    expect(await prisma.logReview.count()).toBe(0)
    expect(await prisma.changeLog.count({ where: { type: 'LOG_REVIEW' } })).toBe(0)
    expect(await checkMonth(day)).toBeNull()
  })

  it('월초 설치(12월 15일) — 1월 1일에 "12월분", 정기 점검 화면과 같은 달이고 저장된다', async () => {
    await installAt('2026-12-15T01:00:00Z')
    const jan1 = new Date('2026-12-31T15:30:00Z') // 한국 2027-01-01 00:30
    expect(await getLogReview(sup, new Date('2026-12-31T03:00:00Z'))).toBeNull()
    expect(await getLogReview(sup, jan1)).toEqual({ month: '2026-12', review: null })
    expect(await checkMonth(jan1)).toBe('2026-12')
    await createLogReview(sup, { result: 'OK', memo: '' }, jan1)
    expect((await getLogReview(sup, jan1))!.review).toMatchObject({ result: 'OK', reviewedAt: '2027-01-01' })
  })

  it('월말 설치(12월 30일) — 1월에는 줄이 없고 2월 1일에 "1월분", 정기 점검 화면과 같다', async () => {
    await installAt('2026-12-30T01:00:00Z')
    const jan15 = new Date('2027-01-15T03:00:00Z')
    expect(await getLogReview(sup, jan15)).toBeNull()
    expect(await checkMonth(jan15)).toBeNull()
    await expect(createLogReview(sup, { result: 'OK', memo: '' }, jan15)).rejects.toThrow(Conflict)
    const feb1 = new Date('2027-01-31T15:30:00Z') // 한국 2027-02-01 00:30
    expect(await getLogReview(sup, feb1)).toEqual({ month: '2027-01', review: null })
    expect(await checkMonth(feb1)).toBe('2027-01')
  })

  it('2년 전 설치 — 변경 전과 같이 지난달분', async () => {
    await installAt('2024-01-05T01:00:00Z')
    expect(await getLogReview(sup, now)).toEqual({ month: '2025-12', review: null })
    expect(await checkMonth(now)).toBe('2025-12')
    await createLogReview(sup, { result: 'OK', memo: '' }, now)
    expect(await prisma.logReview.count()).toBe(1)
  })
})
