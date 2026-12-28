// 기능 켜고 끄기 저장(03-flows 37, 03-decisions 13-341 · 리뷰 R-287) — 최고 관리자만 · 사유 필수 · 변경 이력 · 요청 문맥에 실림. DB 를 쓰는 테스트다.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb as clean } from '@/tests/db/clean'
import { asCtx, asSuper, asUser } from '@/tests/ctx'
import { Invalid, NotFound } from '@/core/domain/errors'
import { DEFAULT_ON } from '@/core/domain/features'
import { featureOnSince, featuresNow, listFeatures, saveFeature } from '@/core/app/settings/features'
import { listPeriodicChecks } from '@/core/app/record/periodic-check'
import { runJob } from '@/core/app/scheduler'
import { vi } from 'vitest'
import { ctxOfUser } from '@/core/app/access/perms'
import { allJobs, navItems } from '@/core/slots'
import { MAX_LEVEL } from '@/core/domain/auth/ctx'

const tag = `feat-${Date.now().toString(36)}`
const SU = `${tag}-su`
const su = asSuper(SU)
const log = () => prisma.changeLog.findMany({ where: { entityId: 'featuresOn' }, orderBy: { at: 'asc' } })

beforeEach(async () => {
  await clean()
  await prisma.user.upsert({ where: { id: SU }, create: { id: SU, name: '기능 테스트 최고', email: `${SU}@example.com`, role: 'SUPERADMIN' }, update: {} })
})
afterAll(async () => {
  await clean()
  await prisma.user.deleteMany({ where: { id: { startsWith: tag } } })
  await prisma.$disconnect()
})

describe('기능 켜고 끄기 저장 (R-287)', () => {
  it('설정 행이 없으면 운영 묶음 모두 켬 — 처음 설치 · 업데이트 설치처 같은 값', async () => {
    expect([...(await featuresNow())]).toEqual(DEFAULT_ON)
    const row = await prisma.appSetting.upsert({ where: { id: 1 }, create: {}, update: {}, select: { featuresOn: true } })
    expect(row.featuresOn).toEqual(DEFAULT_ON)
  })

  it('최고 관리자가 아니면 404 — 모든 권한을 가진 관리자 · 일반 사용자 모두', async () => {
    await expect(saveFeature(asCtx(`${tag}-ad`, MAX_LEVEL), { id: 'eol', on: false, reason: '쓰지 않음' })).rejects.toBeInstanceOf(NotFound)
    await expect(saveFeature(asUser(`${tag}-us`), { id: 'eol', on: false, reason: '쓰지 않음' })).rejects.toBeInstanceOf(NotFound)
    expect((await featuresNow()).has('eol')).toBe(true)
    expect(await log()).toEqual([])
  })

  it('모르는 기능 · 기본 기능 끄기 · 사유 없음은 400', async () => {
    await expect(saveFeature(su, { id: 'nope', on: false, reason: '테스트' })).rejects.toBeInstanceOf(Invalid)
    await expect(saveFeature(su, { id: 'eol', on: 'no', reason: '테스트' })).rejects.toBeInstanceOf(Invalid)
    await expect(saveFeature(su, { id: 'asset', on: false, reason: '테스트' })).rejects.toBeInstanceOf(Invalid)
    await expect(saveFeature(su, { id: 'eol', on: false, reason: '  ' })).rejects.toBeInstanceOf(Invalid)
    await expect(saveFeature(su, { id: 'eol', on: false, reason: 'x'.repeat(201) })).rejects.toBeInstanceOf(Invalid)
    expect(await log()).toEqual([])
  })

  it('끄면 이전 → 이후 · 사유가 변경 이력에 남고, 같은 상태면 남기지 않는다. 다시 켜면 그대로', async () => {
    expect(await saveFeature(su, { id: 'eol', on: false, reason: '  보안 지원 종료 관리를 다른 곳에서 함  ' })).toEqual({ changed: 1 })
    expect(await saveFeature(su, { id: 'eol', on: false, reason: '한 번 더' })).toEqual({ changed: 0 })
    expect((await featuresNow()).has('eol')).toBe(false)
    expect(await saveFeature(su, { id: 'eol', on: true, reason: '다시 씀' })).toEqual({ changed: 1 })
    expect([...(await featuresNow())]).toEqual(DEFAULT_ON)
    const rows = await log()
    expect(rows).toHaveLength(2)
    expect(rows[0]).toMatchObject({
      entity: 'app_setting', type: 'SETTING_UPDATE', label: '기능', action: 'UPDATE', actorId: SU,
      before: { featuresOn: DEFAULT_ON },
      after: { featuresOn: DEFAULT_ON.filter((x) => x !== 'eol'), reason: '보안 지원 종료 관리를 다른 곳에서 함' },
    })
    expect(rows[1]).toMatchObject({ after: { featuresOn: DEFAULT_ON, reason: '다시 씀' } })
  })

  it('요청 문맥이 켠 기능을 싣고, 메뉴가 그것으로 걸러진다', async () => {
    await saveFeature(su, { id: 'feedback', on: false, reason: '의견함 쓰지 않음' })
    const user = await prisma.user.findUniqueOrThrow({ where: { id: SU } })
    const ctx = await ctxOfUser(prisma, user)
    expect(ctx.features?.has('feedback')).toBe(false)
    expect(ctx.features?.has('eol')).toBe(true)
    expect(navItems(ctx).some((n) => n.href === '/feedback')).toBe(false)
    expect(navItems({ ...ctx, features: undefined }).some((n) => n.href === '/feedback')).toBe(true)
  })
})

describe('기능 탭 · 예약 작업 · 정기 점검 (2차)', () => {
  const withOn = async () => ctxOfUser(prisma, await prisma.user.findUniqueOrThrow({ where: { id: SU } }))

  it('기능 탭 목록 — 최고 관리자만, 묶음 셋(기본 잠김 · 운영 켬 · 보안과 심사는 처음에 꺼짐)', async () => {
    await expect(listFeatures(asCtx(`${tag}-ad`, MAX_LEVEL))).rejects.toBeInstanceOf(NotFound)
    const dto = await listFeatures(su)
    expect(dto.groups.map((g) => g.group)).toEqual(['BASIC', 'OPS', 'AUDIT'])
    // 보안과 심사 첫 기능 — 보안 교육 · 서약 자동 수집(리뷰 R-244). 처음 설치 때 꺼져 있다(13-339)
    expect(dto.groups[2]!.rows.map((r) => r.id)).toEqual(['training-sync', 'key-roles', 'public-servers', 'recovery-plan', 'security-systems', 'location-review', 'protective-equipment', 'segregation-review', 'wireless-check', 'workplace-check', 'internet-control', 'vendor-security', 'site-work', 'violation-action', 'incident-drill', 'risk-export'])
    expect(dto.groups[2]!.rows.every((r) => !r.on && r.locked === null)).toBe(true)
    expect(dto.groups[0]!.rows.every((r) => r.on && r.locked === 'basic')).toBe(true)
    // 운영 묶음은 켜진 채 설치된다 — 업무 도구 시트 · 임직원 자동 반영 · 클라우드 구성도는 연결 정보가 있어야 해서 처음에 꺼짐(13-349 ② · 13-350)
    expect(dto.groups[1]!.rows.every((r) => r.on === !['seat-sync', 'people-sync', 'unlisted-apps', 'cloud-map'].includes(r.id) && r.locked === null)).toBe(true)
    await saveFeature(su, { id: 'eol', on: false, reason: '테스트' })
    const after = await listFeatures(su)
    expect(after.groups[1]!.rows.find((r) => r.id === 'eol')!.on).toBe(false)
  })

  it('꺼진 기능의 작업은 건너뛰고, 보관 기간 정리 작업은 돈다(13-345)', async () => {
    await saveFeature(su, { id: 'feedback', on: false, reason: '테스트' })
    const plain = vi.fn(async () => 'ran')
    const purge = vi.fn(async () => 'ran')
    await runJob({ name: `${tag}-plain`, cron: '0 2 * * *', feature: 'feedback', run: plain })
    await runJob({ name: `${tag}-purge`, cron: '0 2 * * *', feature: 'feedback', purge: true, run: purge })
    expect(plain).not.toHaveBeenCalled()
    expect(purge).toHaveBeenCalledOnce()
  })

  it('월간 내보내기를 끈 채 실제 정리 작업(export-cleanup)을 돌리면 5년 지난 묶음이 지워지고 EXPORT_PURGE 가 남는다(13-345)', async () => {
    await saveFeature(su, { id: 'monthly-export', on: false, reason: '테스트' })
    expect((await featuresNow()).has('monthly-export')).toBe(false)
    const sixYearsAgo = new Date(Date.now() - 6 * 366 * 24 * 60 * 60 * 1000)
    const old = await prisma.exportSnapshot.create({
      data: { period: '1990-01', fileKey: `${tag}-old`, sha256: '0'.repeat(64), size: 0, files: [], hasCost: false, origin: 'SCHEDULE', generatedAt: sixYearsAgo },
    })
    const fresh = await prisma.exportSnapshot.create({
      data: { period: '1990-02', fileKey: `${tag}-new`, sha256: '0'.repeat(64), size: 0, files: [], hasCost: false, origin: 'SCHEDULE' },
    })
    const job = allJobs().find((j) => j.name === 'export-cleanup')!
    expect(job.feature).toBe('monthly-export')
    await runJob(job)
    expect(await prisma.exportSnapshot.findUnique({ where: { id: old.id } })).toBeNull()
    expect(await prisma.exportSnapshot.findUnique({ where: { id: fresh.id } })).not.toBeNull()
    const purge = await prisma.changeLog.findMany({ where: { type: 'EXPORT_PURGE', entityId: old.id } })
    expect(purge).toHaveLength(1)
  })

  it('자산 실사를 끄면 정기 점검의 실사 줄이 없고, 다시 켜면 꺼져 있던 동안 끝난 해는 묻지 않는다', async () => {
    const has = async () => (await listPeriodicChecks(await withOn())).rows.some((r) => r.task === 'ASSET_AUDIT')
    expect(await has()).toBe(true)
    await saveFeature(su, { id: 'inventory-audit', on: false, reason: '테스트' })
    expect(await has()).toBe(false)
    await saveFeature(su, { id: 'inventory-audit', on: true, reason: '테스트' })
    const since = (await featureOnSince(['inventory-audit'])).get('inventory-audit')
    expect(since).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    const row = (await listPeriodicChecks(await withOn())).rows.find((r) => r.task === 'ASSET_AUDIT')!
    // 오늘 켰으므로 올해 줄이고 기한 지남이 아니다(지난해는 꺼진 동안 끝남)
    expect(row.period).toBe(since!.slice(0, 4))
    expect(row.overdue).toBe(false)
  })
})
