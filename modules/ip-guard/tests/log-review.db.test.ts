// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
// 로그 점검 기록(03-flows 25 · 03-decisions 13-241 · 리뷰 R-177 — ISMS-P 2.9.5).
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb } from '@/tests/db/clean'
import { Conflict, Invalid, NotFound } from '@/core/domain/errors'
import { asSuper, asUser } from '@/tests/ctx'
import { createLogReview, getLogReview } from '../service'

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
    expect(r.month).toBe('2025-12')
    expect(r.review).toMatchObject({ result: 'OK', reviewedAt: '2026-01-05' })
    const logs = await prisma.changeLog.findMany({ where: { type: 'LOG_REVIEW' } })
    expect(logs).toHaveLength(1)
    expect(logs[0]).toMatchObject({ entity: 'log_review', action: 'CREATE' })
    expect(logs[0].after).toEqual({ month: '2025-12', result: 'OK', memo: null })
  })

  it('같은 달 두 번째 저장은 거절하고 처음 기록 · 이력 한 줄이 그대로다', async () => {
    await createLogReview(sup, { result: 'ISSUE', memo: '새벽 실패 묶음 확인' }, now)
    await expect(createLogReview(sup, { result: 'OK', memo: '' }, now)).rejects.toBeInstanceOf(Conflict)
    expect((await getLogReview(sup, now)).review?.result).toBe('ISSUE')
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
