// 즉시 내보내기 "위험 평가 자료"(03-flows 15, 03-decisions 13-327, 리뷰 R-279).
// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { Forbidden } from '@/core/domain/errors'
import { DEFAULT_ON, type FeatureId } from '@/core/domain/features'
import { parseCsv } from '@/core/domain/csv/parse'
import { createOrg, createPerson } from '@/modules/directory/service'
import { registerAsset } from '@/modules/lifecycle/service'
import { OLD_ADMIN, asCtx } from '@/tests/ctx'
import { createInstantExport, getInstantExport } from '../service'

const on = (c: Ctx): Ctx => ({ ...c, features: new Set<FeatureId>([...DEFAULT_ON, 'risk-export']) })
const admin: Ctx = on(asCtx('u-r279-admin', OLD_ADMIN))
const off: Ctx = { ...admin, features: new Set<FeatureId>(DEFAULT_ON) }
/** 자산 · 내보내기는 되지만 보안 사고(`loss`)를 볼 수 없는 사람 */
const noLoss: Ctx = on(asCtx('u-r279-noloss', { ...OLD_ADMIN, loss: 0 }))
const blank = { attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null, serial: null }

const env = { endpoint: process.env.ENDPOINT_PROVIDER, cloud: process.env.CLOUD_PROVIDER }
beforeEach(cleanDb)
afterEach(() => {
  if (env.endpoint === undefined) delete process.env.ENDPOINT_PROVIDER; else process.env.ENDPOINT_PROVIDER = env.endpoint
  if (env.cloud === undefined) delete process.env.CLOUD_PROVIDER; else process.env.CLOUD_PROVIDER = env.cloud
})
afterAll(async () => { await cleanDb(); await prisma.$disconnect() })

/** zip 을 끝머리에서 거꾸로 읽는다(instant-r45.db.test.ts 와 같은 방법) */
function unzip(z: Uint8Array): Map<string, string> {
  const v = new DataView(z.buffer, z.byteOffset, z.byteLength)
  const end = z.length - 22
  let p = v.getUint32(end + 16, true)
  const out = new Map<string, string>()
  for (let i = 0; i < v.getUint16(end + 10, true); i++) {
    const size = v.getUint32(p + 24, true)
    const nameLen = v.getUint16(p + 28, true)
    const local = v.getUint32(p + 42, true)
    const name = new TextDecoder().decode(z.subarray(p + 46, p + 46 + nameLen))
    const at = local + 30 + v.getUint16(local + 26, true)
    out.set(name, new TextDecoder('utf-8', { ignoreBOM: true }).decode(z.subarray(at, at + size)))
    p += 46 + nameLen
  }
  return out
}

const riskCsv = async (ctx: Ctx, mask = false) =>
  parseCsv(unzip((await createInstantExport(ctx, { targets: ['risk'], mask, ...(mask ? {} : { reason: 'AUDIT' }) })).bytes).get('위험 평가 자료.csv')!)

describe('위험 평가 자료 내보내기', () => {
  it('대상 줄은 기능이 켜졌을 때만 자산 목록 바로 아래 · 꺼졌으면 만들 수 없다 · 기록은 다른 대상과 같다', async () => {
    await registerAsset(admin, { name: '파일 서버', classId: null, ...blank })
    const keys = (await getInstantExport(admin)).targets.map((t) => t.key)
    expect(keys.slice(0, 2)).toEqual(['assets', 'risk'])
    expect((await getInstantExport(admin)).targets.find((t) => t.key === 'risk')).toMatchObject({
      label: '위험 평가 자료', available: true, note: '자산별 · 판단 칸 4개 비움',
    })
    expect((await getInstantExport(off)).targets.some((t) => t.key === 'risk')).toBe(false)
    await expect(createInstantExport(off, { targets: ['risk'], mask: true })).rejects.toThrow(Forbidden)

    const r = await createInstantExport(admin, { targets: ['risk'], mask: true })
    const log = await prisma.changeLog.findFirstOrThrow({ where: { entity: 'instant_export', type: 'EXPORT_GENERATED' } })
    expect(log.label).toContain('위험 평가 자료')
    expect((log.after as { files: { name: string; rows: number }[] }).files).toEqual([{ name: '위험 평가 자료.csv', rows: 1 }])
    expect(r.summary.files[0]).toMatchObject({ name: '위험 평가 자료.csv', rows: 1 })
  })

  it('자동 칸 — 조직 · 관리 책임자 · CIA · 등급 · 보안 지원 종료 · PC 보안 · 클라우드 대조 · 최근 1년 사고 수, 판단 칸 넷은 빈 칸', async () => {
    process.env.ENDPOINT_PROVIDER = 'intune'
    process.env.CLOUD_PROVIDER = 'aws'
    const org = await createOrg(admin, { parentId: null, name: '재무팀' })
    const mgr = await createPerson(admin, { email: 'mgr@example.com', name: '한서진', orgId: null, jobRoleId: null })
    const holder = await createPerson(admin, { email: 'holder@example.com', name: '오지훈', orgId: org.id, jobRoleId: null })
    const pc = await registerAsset(admin, { name: '업무용 노트북', classId: null, ...blank, osProduct: 'windows', osRelease: '10-22h2', osEdition: 'pro' })
    const web = await registerAsset(admin, { name: '고객 웹 서버', classId: null, ...blank, attrs: { resource_id: 'i-0abc' } })
    const gone = await registerAsset(admin, { name: '옛 서버', classId: null, ...blank, attrs: { resource_id: 'i-0old' } })
    await prisma.asset.update({ where: { id: pc.id }, data: { holderId: holder.id, managerId: mgr.id, ciaC: 3, ciaI: 3, ciaA: 3 } })
    await prisma.asset.update({ where: { id: web.id }, data: { sharedOrgId: org.id } })
    await prisma.endpointStatus.create({ data: { assetId: pc.id, provider: 'intune', encrypted: false, compliant: true, collectedAt: new Date() } })
    await prisma.cloudMissing.create({ data: { assetId: gone.id, since: new Date() } })
    await prisma.osEol.create({ data: { product: 'windows', release: '10-22h2', edition: 'pro', label: 'Windows 10 22H2', eolDate: new Date('2025-10-14') } })
    // 신고 둘(하나는 1년 넘음) · 승격 하나 — 1년 안은 둘
    const day = 86_400_000
    await prisma.assetEvent.createMany({ data: [
      { assetId: pc.id, type: 'LOST_REPORT', occurredAt: new Date(Date.now() - 30 * day) },
      { assetId: pc.id, type: 'AUDIT_ESCALATE', occurredAt: new Date(Date.now() - 200 * day) },
      { assetId: pc.id, type: 'LOST_REPORT', occurredAt: new Date(Date.now() - 400 * day) },
    ] })

    const [head, ...rows] = await riskCsv(admin)
    expect(head).toEqual([
      '자산번호', '이름', '분류', '상태', '사용 조직', '관리 책임자', 'C·I·A', '보안 등급', '보안 지원 종료', 'PC 보안', '클라우드 대조', '사고(1년)',
      '위협', '취약성', '위험도', '보호대책',
    ])
    const by = new Map(rows.map((r) => [r[1], r]))
    expect(by.get('업무용 노트북')!.slice(4, 12)).toEqual(['재무팀', '한서진', '3·3·3', '1등급', '2025/10/14 종료', '미준수', '', '2'])
    // 공용 배정이면 그 조직, OS 가 없으면 종료일 빈칸, 연동했어도 보고가 없으면 PC 보안 빈칸(13-361 ③), 사고 0 도 0
    const w = by.get('고객 웹 서버')!
    expect([w[4], w[5], w[8], w[9], w[10], w[11]]).toEqual(['재무팀', '', '', '', '그대로', '0'])
    expect(by.get('옛 서버')![10]).toBe('목록에 없음')
    expect(rows.every((r) => r.slice(-4).every((v) => v === ''))).toBe(true)
    expect(unzip((await createInstantExport(admin, { targets: ['risk'], mask: true })).bytes).get('목록.txt')).not.toContain('연동 꺼짐')
    // 관리 책임자는 가림을 따른다
    const masked = await riskCsv(admin, true)
    expect(masked.find((r) => r[1] === '업무용 노트북')![5]).not.toBe('한서진')
  })

  it('고른 자산으로 오면 위험 평가 자료도 그 자산만 — 자산 목록과 같은 범위(리뷰 392)', async () => {
    const a = await registerAsset(admin, { name: '파일 서버', classId: null, ...blank })
    await registerAsset(admin, { name: '모니터', classId: null, ...blank })
    const r = await createInstantExport(admin, { targets: ['risk'], mask: true, assetIds: [a.id] })
    const rows = parseCsv(unzip(r.bytes).get('위험 평가 자료.csv')!).slice(1)
    expect(rows.map((x) => x[1])).toEqual(['파일 서버'])
    // 고른 것이 없으면 폐기하지 않은 자산 전부
    expect((await riskCsv(admin, true)).slice(1).map((x) => x[1]).sort()).toEqual(['모니터', '파일 서버'])
  })

  it('보안 사고를 볼 수 없으면 사고 칸째 빠진다 · 연동하지 않은 설치처는 PC 보안 · 클라우드 대조 칸이 남고 빈칸 · 목록.txt 에 연동 꺼짐', async () => {
    delete process.env.ENDPOINT_PROVIDER
    delete process.env.CLOUD_PROVIDER
    const a = await registerAsset(admin, { name: '노트북', classId: null, ...blank, attrs: { resource_id: 'i-0abc' } })
    await prisma.endpointStatus.create({ data: { assetId: a.id, provider: 'intune', encrypted: false, compliant: false, collectedAt: new Date() } })
    await prisma.assetEvent.create({ data: { assetId: a.id, type: 'LOST_REPORT' } })

    const [head, row] = await riskCsv(noLoss)
    expect(head).not.toContain('사고(1년)')
    expect(head!.slice(-5)).toEqual(['클라우드 대조', '위협', '취약성', '위험도', '보호대책'])
    expect(row!.slice(9, 11)).toEqual(['', ''])
    // 칸은 남고(13-361 ②) 목록.txt 에 꺼진 연동 한 줄(④)
    const z = unzip((await createInstantExport(noLoss, { targets: ['risk'], mask: true })).bytes)
    expect(z.get('목록.txt')).toContain('    PC 보안 상태 · 클라우드 대조: 연동 꺼짐')
    expect((await getInstantExport(noLoss)).targets.find((t) => t.key === 'risk')!.title).not.toContain('사고')
  })
})
