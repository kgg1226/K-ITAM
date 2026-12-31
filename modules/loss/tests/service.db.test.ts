// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
// 테스트는 층 검사의 예외라 다른 모듈의 service 를 직접 불러 밑자료를 만든다.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { Conflict, Invalid, NotFound } from '@/core/domain/errors'
import { assetActionsOf } from '@/core/slots'
import { createPerson } from '@/modules/directory/service'
import { countAssetsByStatus, listAssets, registerAsset, runAction } from '@/modules/lifecycle/service'
import { confirmLoss, dismissLoss, getReportTarget, listIncidents, reportLoss } from '../service'
import { OLD_ADMIN, asCtx, asUser } from '@/tests/ctx'

const admin: Ctx = asCtx('u-admin', OLD_ADMIN)

beforeEach(cleanDb)
afterAll(async () => { await cleanDb(); await prisma.$disconnect() })

/** 사람 하나와 그 사람이 쓰는 노트북 하나. 일반 사용자 ctx 는 그 사람으로 들어온다. */
async function held() {
  const p = await createPerson(admin, { email: `p-${Math.random()}@example.com`, name: '사용자', orgId: null, jobRoleId: null })
  const a = await registerAsset(admin, {
    name: '노트북', serial: null, classId: null, attrs: {}, model: null,
    osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null,
  })
  await runAction(admin, { id: a.id, action: 'ASSIGN', holderId: p.id })
  const user: Ctx = asUser(`u-${p.id}`, p.id)
  return { personId: p.id, assetId: a.id, user }
}

const assetOf = (id: string) => prisma.asset.findUniqueOrThrow({ where: { id } })
const events = (id: string) => prisma.assetEvent.findMany({ where: { assetId: id }, orderBy: { occurredAt: 'asc' } })

describe('분실 신고 — 확인 1: 사용자 재확인 (03-flows 8)', () => {
  it('자기 자산은 신고하고, 사유·수행자가 이력에 남고, 관리자에게 알림이 간다', async () => {
    const { assetId, user } = await held()
    await reportLoss(user, { assetId, reason: '지하철에 두고 내림' })
    expect((await assetOf(assetId)).incidentStatus).toBe('SUSPECT_LOST')
    const e = (await events(assetId)).at(-1)!
    expect([e.type, e.note, e.actorId, e.source]).toEqual(['LOST_REPORT', '지하철에 두고 내림', user.userId, 'ui'])
    expect(await prisma.notificationLog.count({ where: { kind: 'LOST_REPORTED', targetId: assetId } })).toBe(1)
  })

  it('남의 자산은 신고 화면부터 404 다 — 있다는 것도 드러내지 않는다', async () => {
    const mine = await held()
    const other = await held()
    await expect(getReportTarget(mine.user, other.assetId)).rejects.toThrow(NotFound)
    await expect(reportLoss(mine.user, { assetId: other.assetId, reason: 'x' })).rejects.toThrow(NotFound)
    expect((await assetOf(other.assetId)).incidentStatus).toBe('NONE')
  })

  it('관리자는 아무 자산이나 신고한다', async () => {
    const { assetId } = await held()
    await reportLoss(admin, { assetId, reason: '사용자 연락 두절' })
    expect((await assetOf(assetId)).incidentStatus).toBe('SUSPECT_LOST')
  })

  it('이미 판정을 기다리는 자산은 다시 신고하지 않는다', async () => {
    const { assetId, user } = await held()
    await reportLoss(user, { assetId, reason: '처음' })
    await expect(reportLoss(user, { assetId, reason: '두 번째' })).rejects.toThrow(NotFound)
    expect((await events(assetId)).filter((e) => e.type === 'LOST_REPORT')).toHaveLength(1)
  })

  it('사유 없이는 신고하지 않는다', async () => {
    const { assetId, user } = await held()
    await expect(reportLoss(user, { assetId, reason: '   ' })).rejects.toThrow(Invalid)
  })

  it('자산 상세의 "사고 신고" 는 신고할 수 있을 때만 보인다 (assetActions)', async () => {
    const { assetId, user, personId } = await held()
    const brief = { id: assetId, holderId: personId, opStatus: 'IN_USE', incidentStatus: 'NONE' }
    expect(assetActionsOf(user, brief).map((a) => a.label)).toContain('사고 신고')
    expect(assetActionsOf(user, { ...brief, holderId: 'someone-else' })).toEqual([])
    expect(assetActionsOf(user, { ...brief, incidentStatus: 'SUSPECT_LOST' })).toEqual([])
    expect(assetActionsOf(admin, { ...brief, opStatus: 'DISPOSED' })).toEqual([])
    expect(assetActionsOf(user, brief)[0]!.href).toBe(`/incidents/report?asset=${assetId}`)
  })
})

describe('판정 — 확인 2: 관리자 (03-flows 8)', () => {
  async function reported() {
    const h = await held()
    await reportLoss(h.user, { assetId: h.assetId, reason: '분실' })
    const a = await assetOf(h.assetId)
    return { ...h, version: a.version }
  }

  it('확정하면 분실, 사유가 남고, 운영 상태는 그대로다', async () => {
    const { assetId, version } = await reported()
    await confirmLoss(admin, { assetId, reason: '사용자 확인, 원격 잠금 실행', version })
    const a = await assetOf(assetId)
    expect([a.incidentStatus, a.opStatus]).toEqual(['LOST', 'IN_USE'])
    const e = (await events(assetId)).at(-1)!
    expect([e.type, e.note, e.actorId]).toEqual(['LOST_CONFIRM', '사용자 확인, 원격 잠금 실행', admin.userId])
  })

  it('오탐 종결은 없음으로 돌리고 기록은 남긴다', async () => {
    const { assetId, version } = await reported()
    await dismissLoss(admin, { assetId, reason: '책상 서랍에 있었음', version })
    expect((await assetOf(assetId)).incidentStatus).toBe('NONE')
    expect((await events(assetId)).map((e) => e.type)).toEqual(['REGISTER', 'ASSIGN', 'LOST_REPORT', 'LOST_DISMISS'])
  })

  it('분실로 확정한 자산을 되찾으면 없음으로 돌린다 — 새 자산으로 다시 등록하지 않게', async () => {
    const { assetId, version } = await reported()
    await confirmLoss(admin, { assetId, reason: '분실', version })
    await dismissLoss(admin, { assetId, reason: '택시 회사에서 연락 옴', version: (await assetOf(assetId)).version })
    expect((await assetOf(assetId)).incidentStatus).toBe('NONE')
  })

  it('판정을 마치면 실사 미확인 표시도 내린다', async () => {
    const { assetId } = await reported()
    await prisma.asset.update({ where: { id: assetId }, data: { auditUnchecked: true } })
    await confirmLoss(admin, { assetId, reason: '분실', version: (await assetOf(assetId)).version })
    expect((await assetOf(assetId)).auditUnchecked).toBe(false)
  })

  it('표에 없는 판정은 거부한다 — 신고되지 않은 자산을 확정하지 않는다', async () => {
    const { assetId } = await held()
    await expect(confirmLoss(admin, { assetId, reason: 'x', version: (await assetOf(assetId)).version })).rejects.toThrow(Conflict)
    expect((await assetOf(assetId)).incidentStatus).toBe('NONE')
  })

  it('오래된 화면의 version 으로는 판정하지 않는다', async () => {
    const { assetId, version } = await reported()
    await expect(confirmLoss(admin, { assetId, reason: 'x', version: version - 1 })).rejects.toThrow()
    expect((await assetOf(assetId)).incidentStatus).toBe('SUSPECT_LOST')
  })

  it('일반 사용자는 판정도 목록도 없는 것과 같다 — 404', async () => {
    const { assetId, user, version } = await reported()
    await expect(confirmLoss(user, { assetId, reason: 'x', version })).rejects.toThrow(NotFound)
    await expect(listIncidents(user)).rejects.toThrow(NotFound)
  })

  it('목록은 판정 대기와 분실 확정을 나누고, 경위와 기밀성 3 을 보여 준다', async () => {
    const a = await reported()
    await prisma.asset.update({ where: { id: a.assetId }, data: { ciaC: 3 } })
    const b = await reported()
    await confirmLoss(admin, { assetId: b.assetId, reason: '분실', version: b.version })

    const { awaiting, lost, recent } = await listIncidents(admin)
    expect(awaiting.map((r) => r.assetId)).toEqual([a.assetId])
    expect(awaiting[0]!.reportNote).toBe('분실')
    expect(awaiting[0]!.highConfidentiality).toBe(true)
    expect(lost.map((r) => r.assetId)).toEqual([b.assetId])
    expect(recent[0]!.type).toBe('LOST_CONFIRM')
  })
})

describe('보안 사고 종류 — 13-286 · R-240', () => {
  it('종류를 골라 신고하면 자산과 이력에 종류가 남고, 알림 글도 그 종류다', async () => {
    const { assetId, user } = await held()
    await reportLoss(user, { assetId, reason: '수상한 첨부 파일 실행', kind: 'MALWARE' })
    const a = await assetOf(assetId)
    expect([a.incidentStatus, a.incidentKind]).toEqual(['SUSPECT_LOST', 'MALWARE'])
    const e = (await events(assetId)).at(-1)!
    expect((e.after as { incidentKind?: string }).incidentKind).toBe('MALWARE')
    const n = await prisma.notificationLog.findFirstOrThrow({ where: { kind: 'LOST_REPORTED', targetId: assetId } })
    expect(JSON.stringify(n)).toContain('악성코드')
  })

  it('악성코드 조치 완료는 사고 없음으로 돌아가고 종류를 지운다 — 분실 확정 표에 오르지 않는다', async () => {
    const { assetId, user } = await held()
    await reportLoss(user, { assetId, reason: 'x', kind: 'MALWARE' })
    await confirmLoss(admin, { assetId, reason: '백신 검사 · 재설치', version: (await assetOf(assetId)).version })
    const a = await assetOf(assetId)
    expect([a.incidentStatus, a.incidentKind]).toEqual(['NONE', null])
    expect((await events(assetId)).at(-1)!.type).toBe('LOST_CONFIRM')
    const { lost, recent } = await listIncidents(admin)
    expect(lost).toEqual([])
    expect(recent[0]!.kind).toBe('MALWARE')
  })

  it('자산 목록의 "분실" 건수와 필터는 종류가 분실인 자산만 — 두 값이 같다(13-412 · 리뷰 R-366)', async () => {
    const m = await held()
    await reportLoss(m.user, { assetId: m.assetId, reason: 'x', kind: 'MALWARE' })
    expect((await countAssetsByStatus(admin)).LOST).toBe(0)
    expect(await listAssets(admin, { lost: true })).toEqual([])
    expect(await listAssets(admin, { statuses: ['LOST'] })).toEqual([])
    // 목록 줄은 종류를 싣는다 — 태그가 "사고 · 악성코드"
    expect((await listAssets(admin)).find((r) => r.id === m.assetId)?.incidentKind).toBe('MALWARE')

    const l = await held()
    await reportLoss(l.user, { assetId: l.assetId, reason: 'x' })
    // 종류 칸이 빈 이전 기록도 분실이다
    const old = await held()
    await reportLoss(old.user, { assetId: old.assetId, reason: 'x' })
    await prisma.asset.update({ where: { id: old.assetId }, data: { incidentKind: null } })
    const counts = await countAssetsByStatus(admin)
    const rows = await listAssets(admin, { lost: true })
    expect(counts.LOST).toBe(2)
    expect(rows.map((r) => r.id).sort()).toEqual([l.assetId, old.assetId].sort())
    expect((await listAssets(admin, { statuses: ['LOST'] })).length).toBe(counts.LOST)
  })

  it('마이그레이션 앞의 기록 — 종류가 비어 있는 신고는 분실로 읽는다', async () => {
    const { assetId, user } = await held()
    await reportLoss(user, { assetId, reason: '예전 신고' })
    // 13-286 앞에 쌓인 자산과 이력을 흉내 낸다 — 종류 칸 없음
    await prisma.asset.update({ where: { id: assetId }, data: { incidentKind: null } })
    const e = (await events(assetId)).at(-1)!
    const { incidentKind: _drop, ...after } = e.after as Record<string, unknown>
    await prisma.assetEvent.update({ where: { id: e.id }, data: { after: after as object } })

    const { awaiting, recent, year } = await listIncidents(admin)
    expect(awaiting.map((r) => [r.assetId, r.kind])).toEqual([[assetId, 'LOSS']])
    expect(recent[0]!.kind).toBe('LOSS')
    expect(year.counts).toEqual([{ kind: 'LOSS', n: 1 }])
  })

  it('값 줄은 올해 종류별 신고 건수 — 0 인 종류는 빠진다', async () => {
    for (const kind of ['LOSS', 'LEAK', 'LEAK'] as const) {
      const { assetId, user } = await held()
      await reportLoss(user, { assetId, reason: 'x', kind })
    }
    const { year } = await listIncidents(admin)
    expect(year.counts).toEqual([{ kind: 'LOSS', n: 1 }, { kind: 'LEAK', n: 2 }])
  })

  it('"종류" 선택은 판정 대기 표와 최근 처리에 걸린다', async () => {
    const a = await held()
    await reportLoss(a.user, { assetId: a.assetId, reason: 'x', kind: 'CARRY' })
    const b = await held()
    await reportLoss(b.user, { assetId: b.assetId, reason: 'y' })
    const r = await listIncidents(admin, { kind: 'CARRY' })
    expect(r.awaiting.map((x) => x.assetId)).toEqual([a.assetId])
    expect(r.recent.every((x) => x.kind === 'CARRY')).toBe(true)
    expect(r.year.counts).toEqual([{ kind: 'LOSS', n: 1 }, { kind: 'CARRY', n: 1 }])
  })
})
