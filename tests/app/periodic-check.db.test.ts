// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
// 정기 점검(03-flows 26 · 03-decisions 13-249 · 리뷰 R-188 — ISMS-P 2.9.3 · 2.10.2 · 2.5.5 · 2.1.3).
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb } from '@/tests/db/clean'
import { Conflict, Invalid, NotFound } from '@/core/domain/errors'
import { asCtx, asSuper, asUser } from '@/tests/ctx'
import { countOpenPeriodicChecks, createPeriodicCheck, listPeriodicChecks } from '@/core/app/record/periodic-check'
import { createLogReview } from '@/modules/ip-guard/service'
import { getMediaReviewCycle, updateMediaReviewCycle } from '@/core/app/settings/media-cycle'

const sup = asSuper('u-super')
// 한국 2026-12-17 10:00 — 매월은 11월분(기한 12/10 지남), 분기는 앞 분기 3분기가 기한 지남, 연 1회는 지난해 2025 가 기한 지남
const now = new Date('2026-12-17T01:00:00Z')

beforeEach(cleanDb)
afterAll(async () => { await cleanDb(); await prisma.$disconnect() })

const row = async (ctx = sup, task: string) => (await listPeriodicChecks(ctx, now)).rows.find((r) => r.task === task)!

describe('정기 점검 — 업무마다 오늘의 줄 하나, 고치지 않는다', () => {
  it('최고 관리자는 열 줄(구성도 현행화 R-191 · 보조저장매체 실태 점검 R-193 · 반출입 이력 점검 R-194) — 기록이 없으면 앞 기간이 기한 지남으로 남는다', async () => {
    const { rows } = await listPeriodicChecks(sup, now)
    expect(rows.map((r) => r.task)).toEqual([
      'LOG_REVIEW', 'MONTHLY_EXPORT', 'RESTORE_REHEARSAL', 'CLOUD_REVIEW', 'ASSET_AUDIT', 'PERMISSION_REVIEW', 'SECRET_ROTATION', 'NETWORK_MAP_REVIEW',
      'REMOVABLE_MEDIA_REVIEW', 'CARRY_REVIEW',
    ])
    // 설정 주기 기본 반기 — 앞 반기(상반기)가 미완료면 그 반기가 기한 지남
    expect(rows.find((r) => r.task === 'REMOVABLE_MEDIA_REVIEW')).toMatchObject({ cycle: 'HALF', period: '2026-H1', deadline: '2026-06-30', overdue: true })
    expect(rows.find((r) => r.task === 'MONTHLY_EXPORT')).toMatchObject({ period: '2026-11', periodLabel: '2026/11', overdue: true, done: null })
    expect(rows.find((r) => r.task === 'CLOUD_REVIEW')).toMatchObject({ period: '2026-Q3', deadline: '2026-09-30', overdue: true })
    expect(rows.find((r) => r.task === 'SECRET_ROTATION')).toMatchObject({ period: '2025', overdue: true })
    expect(await countOpenPeriodicChecks(sup, now)).toEqual({ open: 10, overdue: 10 })
  })

  it('완료 기록 — 그 기간이 완료로 보이고, 다음 기간으로 넘어가며, change_log 에 PERIODIC_CHECK 한 줄', async () => {
    await createPeriodicCheck(sup, { task: 'CLOUD_REVIEW', period: '2026-Q3', result: 'OK', memo: '' }, now)
    expect(await row(sup, 'CLOUD_REVIEW')).toMatchObject({ period: '2026-Q4', overdue: false, done: null })
    await createPeriodicCheck(sup, { task: 'CLOUD_REVIEW', period: '2026-Q4', result: 'ISSUE', memo: '보안 그룹 하나 정리' }, now)
    expect(await row(sup, 'CLOUD_REVIEW')).toMatchObject({ period: '2026-Q4', done: { day: '2026-12-17', result: 'ISSUE' } })
    const logs = await prisma.changeLog.findMany({ where: { type: 'PERIODIC_CHECK' }, orderBy: { at: 'asc' } })
    expect(logs).toHaveLength(2)
    expect(logs[1]).toMatchObject({ entity: 'periodic_check', action: 'CREATE', label: '클라우드 보안 설정 점검 · 2026 4분기' })
    expect(logs[1]!.after).toEqual({ task: 'CLOUD_REVIEW', period: '2026-Q4', result: 'ISSUE', memo: '보안 그룹 하나 정리' })
  })

  it('같은 업무 · 기간 두 번째 저장, 지금 대상이 아닌 기간은 거절하고 기록 · 이력이 늘지 않는다', async () => {
    await createPeriodicCheck(sup, { task: 'MONTHLY_EXPORT', period: '2026-11', result: 'OK', memo: '' }, now)
    await expect(createPeriodicCheck(sup, { task: 'MONTHLY_EXPORT', period: '2026-11', result: 'OK', memo: '' }, now)).rejects.toBeInstanceOf(Conflict)
    await expect(createPeriodicCheck(sup, { task: 'RESTORE_REHEARSAL', period: '2026-Q4', result: 'OK', memo: '' }, now)).rejects.toBeInstanceOf(Conflict)
    expect(await prisma.periodicCheck.count()).toBe(1)
    expect(await prisma.changeLog.count({ where: { type: 'PERIODIC_CHECK' } })).toBe(1)
  })

  it('이상 있음은 메모가 있어야 하고, 메모는 500자까지 — 로그 점검은 이 창구로 오지 않는다', async () => {
    await expect(createPeriodicCheck(sup, { task: 'ASSET_AUDIT', period: '2025', result: 'ISSUE', memo: ' ' }, now)).rejects.toBeInstanceOf(Invalid)
    await expect(createPeriodicCheck(sup, { task: 'ASSET_AUDIT', period: '2025', result: 'OK', memo: 'ㄱ'.repeat(501) }, now)).rejects.toBeInstanceOf(Invalid)
    await expect(createPeriodicCheck(sup, { task: 'LOG_REVIEW', period: '2026-11', result: 'OK', memo: '' }, now)).rejects.toBeInstanceOf(NotFound)
    expect(await prisma.periodicCheck.count()).toBe(0)
  })

  it('로그 점검 줄은 log_review 와 같은 기록 — 로그인 이력 화면에서 남겨도 완료로 보인다', async () => {
    await createLogReview(sup, { result: 'OK', memo: '' }, now)
    expect(await row(sup, 'LOG_REVIEW')).toMatchObject({ period: '2026-11', overdue: false, done: { day: '2026-12-17', result: 'OK' } })
    expect(await countOpenPeriodicChecks(sup, now)).toEqual({ open: 9, overdue: 9 })
  })

  it('권한 — 로그인 이력 조회는 로그 점검 줄만, export 조회는 월간 내보내기 확인만, 남의 줄은 저장도 거절(404)', async () => {
    const log = asCtx('u-log', { login_log: 1 })
    expect((await listPeriodicChecks(log, now)).rows.map((r) => r.task)).toEqual(['LOG_REVIEW'])
    const exp = asCtx('u-exp', { export: 1 })
    expect((await listPeriodicChecks(exp, now)).rows.map((r) => r.task)).toEqual(['MONTHLY_EXPORT'])
    await createPeriodicCheck(exp, { task: 'MONTHLY_EXPORT', period: '2026-11', result: 'OK', memo: '' }, now)
    await expect(createPeriodicCheck(exp, { task: 'SECRET_ROTATION', period: '2025', result: 'OK', memo: '' }, now)).rejects.toBeInstanceOf(NotFound)
    await expect(createPeriodicCheck(log, { task: 'MONTHLY_EXPORT', period: '2026-11', result: 'OK', memo: '' }, now)).rejects.toBeInstanceOf(NotFound)
    // 볼 줄이 없으면 탭이 없다
    await expect(listPeriodicChecks(asUser('u-none'), now)).rejects.toBeInstanceOf(NotFound)
    expect(await prisma.periodicCheck.count()).toBe(1)
  })

  it('보조저장매체 실태 점검 주기(R-193) — 최고 관리자가 바꾸면 SETTING_UPDATE 한 줄, 그 주기의 구획 · 기간으로 바뀐다', async () => {
    expect(await getMediaReviewCycle(sup)).toBe('HALF')
    expect(await updateMediaReviewCycle(sup, 'HALF')).toEqual({ changed: 0 })
    expect(await updateMediaReviewCycle(sup, 'QUARTER')).toEqual({ changed: 1 })
    expect(await row(sup, 'REMOVABLE_MEDIA_REVIEW')).toMatchObject({ cycle: 'QUARTERLY', period: '2026-Q3', overdue: true })
    await createPeriodicCheck(sup, { task: 'REMOVABLE_MEDIA_REVIEW', period: '2026-Q3', result: 'OK', memo: '' }, now)
    expect(await row(sup, 'REMOVABLE_MEDIA_REVIEW')).toMatchObject({ period: '2026-Q4', overdue: false, done: null })
    const log = await prisma.changeLog.findMany({ where: { type: 'SETTING_UPDATE', entityId: 'mediaReviewCycle' } })
    expect(log.map((l) => [l.before, l.after])).toEqual([[{ mediaReviewCycle: 'HALF' }, { mediaReviewCycle: 'QUARTER' }]])
    // 최고 관리자가 아니면 없는 화면처럼 404
    await expect(updateMediaReviewCycle(asUser('u-none'), 'YEAR')).rejects.toBeInstanceOf(NotFound)
  })
})
