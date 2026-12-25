// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
// 사고 대응 모의훈련 — 훈련 신고 · 판정 · 연 1회 정기 점검 줄(03-flows 8 "훈련 신고의 자리와 규칙" · 26 "사고 대응 모의훈련 줄", 03-decisions 13-343 · 리뷰 R-289)
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { createPeriodicCheck, listPeriodicChecks } from '@/core/app/record/periodic-check'
import { DEFAULT_ON, type FeatureId } from '@/core/domain/features'
import { Conflict, Forbidden, Invalid, NotFound } from '@/core/domain/errors'
import type { Ctx } from '@/core/domain/auth/ctx'
import { listDrillAssets, listIncidents, listOpenDrills, recordDrillJudgment, reportDrill } from '@/modules/loss/service'
import { asCtx, asSuper, asUser } from '@/tests/ctx'
import { cleanDb } from '../db/clean'

const ON = new Set<FeatureId>([...DEFAULT_ON, 'incident-drill'])
const OFF = new Set<FeatureId>(DEFAULT_ON)
const featuresOn = (ids: readonly string[]) =>
  prisma.appSetting.upsert({ where: { id: 1 }, create: { id: 1, featuresOn: [...ids] }, update: { featuresOn: [...ids] } })

const judge: Ctx = { ...asCtx('u-judge', { asset: 1, loss: 2, directory: 1 }), features: ON }
const reader: Ctx = { ...asCtx('u-reader', { asset: 1, loss: 1, directory: 1 }), features: ON }

beforeEach(async () => {
  await cleanDb()
  await featuresOn([...ON])
})
afterAll(async () => {
  await cleanDb()
  await prisma.$disconnect()
})

/** 사람 하나 · 그 사람의 노트북 · 남의 노트북 · 폐기한 자산 */
async function seed() {
  const holder = await prisma.person.create({ data: { email: 'drill-holder@example.com', name: '한서윤', status: 'ACTIVE' } })
  const mine = await prisma.asset.create({ data: { assetNo: 'DR-0001', name: '노트북', opStatus: 'IN_USE', holderId: holder.id } })
  const other = await prisma.asset.create({ data: { assetNo: 'DR-0002', name: '모니터' } })
  const gone = await prisma.asset.create({ data: { assetNo: 'DR-0003', name: '폐기한 노트북', opStatus: 'DISPOSED' } })
  const user: Ctx = { ...asUser('u-holder', holder.id), features: ON }
  return { holder, mine, other, gone, user }
}

describe('훈련 신고', () => {
  it('자기 자산에서 연 신고의 "훈련" — 훈련 기록 · 변경 이력 한 줄, 자산 칸 · 자산 이력 · 알림 · 올해 건수 줄은 그대로', async () => {
    const s = await seed()
    await reportDrill(s.user, { assetId: s.mine.id, kind: 'MALWARE', reason: '악성코드 대응 훈련' })
    const d = await prisma.incidentDrill.findFirstOrThrow()
    expect([d.kind, d.assetId, d.reportNote, d.reportedBy, d.result]).toEqual(['MALWARE', s.mine.id, '악성코드 대응 훈련', 'u-holder', null])
    const a = await prisma.asset.findUniqueOrThrow({ where: { id: s.mine.id } })
    expect([a.incidentStatus, a.incidentKind, a.opStatus]).toEqual(['NONE', null, 'IN_USE'])
    expect(await prisma.assetEvent.count({ where: { assetId: s.mine.id } })).toBe(0)
    expect(await prisma.notificationLog.count()).toBe(0)
    const log = await prisma.changeLog.findFirstOrThrow({ where: { entity: 'incident_drill' } })
    expect([log.type, log.action, log.entityId, log.label]).toEqual(['INCIDENT_DRILL_REPORT', 'CREATE', d.id, '악성코드 · DR-0001'])
    const list = await listIncidents(judge)
    expect([list.awaiting, list.recent, list.year.counts]).toEqual([[], [], []])
  })

  it('자산 없이는 신고 목록을 보는 사람만 — 남의 자산 · 폐기한 자산은 404', async () => {
    const s = await seed()
    await expect(reportDrill(s.user, { reason: '자산 없는 훈련' })).rejects.toThrow(NotFound)
    await expect(reportDrill(s.user, { assetId: s.other.id, reason: '남의 자산' })).rejects.toThrow(NotFound)
    await expect(reportDrill(reader, { assetId: s.gone.id, reason: '폐기' })).rejects.toThrow(NotFound)
    await reportDrill(reader, { reason: '자산 없는 훈련', kind: 'LEAK' })
    await reportDrill(reader, { assetId: s.other.id, reason: '남의 자산도 목록을 보는 사람은 된다' })
    expect(await prisma.incidentDrill.count()).toBe(2)
    await expect(reportDrill(reader, { reason: '   ' })).rejects.toThrow(Invalid)
  })

  it('자산 후보 — 폐기 전 자산만, 검색어로 거른다', async () => {
    const s = await seed()
    const all = await listDrillAssets(reader, '')
    expect(all.map((r) => r.code)).toEqual(['DR-0001', 'DR-0002'])
    expect(all[0]).toEqual({ id: s.mine.id, name: '노트북', code: 'DR-0001', orgName: '한서윤', status: 'ACTIVE' })
    expect((await listDrillAssets(reader, '모니터')).map((r) => r.code)).toEqual(['DR-0002'])
    await expect(listDrillAssets(s.user, '')).rejects.toThrow(NotFound)
  })

  it('기능이 꺼지면 신고 · 후보 · 판정은 404, 판정 대기 표의 훈련 행은 없다', async () => {
    const s = await seed()
    await reportDrill(reader, { reason: '켜져 있을 때' })
    const id = (await prisma.incidentDrill.findFirstOrThrow()).id
    const off = (c: Ctx): Ctx => ({ ...c, features: OFF })
    await expect(reportDrill(off(s.user), { assetId: s.mine.id, reason: 'x' })).rejects.toThrow(NotFound)
    await expect(listDrillAssets(off(reader), '')).rejects.toThrow(NotFound)
    await expect(recordDrillJudgment(off(judge), { id, result: 'CONFIRMED', reason: 'x', version: 0, checksDone: 0 })).rejects.toThrow(NotFound)
    expect(await listOpenDrills(off(judge))).toEqual([])
    expect(await listOpenDrills(judge)).toHaveLength(1)
  })
})

describe('훈련 판정', () => {
  it('loss 수정이 판정 — 체크한 확인 항목 수와 항목 수를 남기고 판정 대기에서 빠진다. 다시 판정 · 낡은 판 · 항목보다 큰 수는 거절', async () => {
    const s = await seed()
    await reportDrill(s.user, { assetId: s.mine.id, reason: '분실 대응 훈련' })
    const [row] = await listOpenDrills(judge)
    expect(row).toMatchObject({ kind: 'LOSS', asset: { assetNo: 'DR-0001' }, checksTotal: 5, version: 0 })
    await expect(recordDrillJudgment(reader, { id: row!.id, result: 'CONFIRMED', reason: '확인', version: 0, checksDone: 3 })).rejects.toThrow(Forbidden)
    await expect(recordDrillJudgment(judge, { id: row!.id, result: 'CONFIRMED', reason: '확인', version: 0, checksDone: 6 })).rejects.toThrow(Invalid)
    await expect(recordDrillJudgment(judge, { id: row!.id, result: 'CONFIRMED', reason: '확인', version: 7, checksDone: 3 })).rejects.toThrow(Conflict)
    await recordDrillJudgment(judge, { id: row!.id, result: 'CONFIRMED', reason: '원격 잠금까지 확인', version: 0, checksDone: 3 })
    const d = await prisma.incidentDrill.findUniqueOrThrow({ where: { id: row!.id } })
    expect([d.result, d.judgeNote, d.judgedBy, d.checksDone, d.checksTotal, d.version]).toEqual(['CONFIRMED', '원격 잠금까지 확인', 'u-judge', 3, 5, 1])
    expect(d.judgedAt).not.toBeNull()
    expect(await listOpenDrills(judge)).toEqual([])
    await expect(recordDrillJudgment(judge, { id: row!.id, result: 'DISMISSED', reason: '다시', version: 1, checksDone: 0 })).rejects.toThrow(Conflict)
    const log = await prisma.changeLog.findFirstOrThrow({ where: { type: 'INCIDENT_DRILL_JUDGE' } })
    expect(log.after).toEqual({ result: 'CONFIRMED', judgeNote: '원격 잠금까지 확인', checksDone: 3, checksTotal: 5 })
    expect((await prisma.asset.findUniqueOrThrow({ where: { id: s.mine.id } })).incidentStatus).toBe('NONE')
  })
})

describe('연 1회 사고 대응 모의훈련 줄', () => {
  const su: Ctx = { ...asSuper('u-super'), features: ON }
  const rowOf = async (c: Ctx, now: Date) => (await listPeriodicChecks(c, now)).rows.find((r) => r.task === 'INCIDENT_DRILL_REVIEW')

  it('완료 창 표 — 그 해 신고된 훈련(신고 순), 판정한 것만 걸린 시간 합. 완료 기록에 같은 값. 기능이 꺼지면 줄이 없다', async () => {
    const now = new Date('2026-12-25T09:00:00+09:00')
    const period = (await rowOf(su, now))!.period
    const y = Number(period)
    const at = (md: string) => new Date(`${y}-${md}+09:00`)
    await prisma.incidentDrill.createMany({
      data: [
        { kind: 'LEAK', reportNote: '유출 훈련', reportedBy: 'u-super', reportedAt: at('05-02T09:00:00'), result: 'DISMISSED', judgedBy: 'u-super', judgedAt: at('05-02T12:20:00'), checksDone: 3, checksTotal: 3 },
        { kind: 'LOSS', reportNote: '분실 훈련', reportedBy: 'u-super', reportedAt: at('03-01T10:00:00'), result: 'CONFIRMED', judgedBy: 'u-super', judgedAt: at('03-01T10:45:30'), checksDone: 2, checksTotal: 5 },
        { kind: 'MALWARE', reportNote: '판정 전', reportedBy: 'u-super', reportedAt: at('11-01T10:00:00') },
        // 다른 해 — 세지 않는다
        { kind: 'OTHER', reportNote: '앞 해', reportedBy: 'u-super', reportedAt: new Date(`${y - 1}-12-31T23:59:00+09:00`) },
      ],
    })
    const row = await rowOf(su, now)
    expect(row?.drillTable).toMatchObject({ drills: 3, judged: 2, minutes: 200 + 45 })
    expect(row?.drillTable?.rows.map((r) => [r.kind, r.checksDone, r.checksTotal, r.judgedAt === null])).toEqual([
      ['LOSS', 2, 5, false], ['LEAK', 3, 3, false], ['MALWARE', null, null, true],
    ])
    await createPeriodicCheck(su, { task: 'INCIDENT_DRILL_REVIEW', period, result: 'OK', memo: '' }, now)
    const saved = await prisma.periodicCheck.findFirstOrThrow({ where: { task: 'INCIDENT_DRILL_REVIEW' } })
    expect(saved.result).toBe('OK')
    expect(saved.counts).toMatchObject({ drills: 3, judged: 2, minutes: 245 })

    await featuresOn([...OFF])
    expect(await rowOf({ ...su, features: OFF }, now)).toBeUndefined()
  })

  it('0건이면 결과가 이상 있음으로 정해지고 개선 사항 메모가 필수다(서버도 확인)', async () => {
    const now = new Date('2026-12-25T09:00:00+09:00')
    const row = await rowOf(su, now)
    expect(row?.drillTable).toEqual({ drills: 0, judged: 0, minutes: 0, rows: [] })
    await expect(createPeriodicCheck(su, { task: 'INCIDENT_DRILL_REVIEW', period: row!.period, result: 'OK', memo: '' }, now)).rejects.toThrow(Invalid)
    await createPeriodicCheck(su, { task: 'INCIDENT_DRILL_REVIEW', period: row!.period, result: 'OK', memo: '훈련 계획을 다음 분기에 세운다' }, now)
    const saved = await prisma.periodicCheck.findFirstOrThrow({ where: { task: 'INCIDENT_DRILL_REVIEW' } })
    expect([saved.result, saved.memo]).toEqual(['ISSUE', '훈련 계획을 다음 분기에 세운다'])
  })
})
