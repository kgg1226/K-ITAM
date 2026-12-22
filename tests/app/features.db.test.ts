// 기능 켜고 끄기 저장(03-flows 37, 03-decisions 13-341 · 리뷰 R-287) — 최고 관리자만 · 사유 필수 · 변경 이력 · 요청 문맥에 실림. DB 를 쓰는 테스트다.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb as clean } from '@/tests/db/clean'
import { asCtx, asSuper, asUser } from '@/tests/ctx'
import { Invalid, NotFound } from '@/core/domain/errors'
import { DEFAULT_ON } from '@/core/domain/features'
import { featuresNow, saveFeature } from '@/core/app/settings/features'
import { ctxOfUser } from '@/core/app/access/perms'
import { navItems } from '@/core/slots'
import { MAX_LEVEL } from '@/core/domain/auth/ctx'

const tag = `feat-${Date.now().toString(36)}`
const SU = `${tag}-su`
const su = asSuper(SU)
const log = () => prisma.changeLog.findMany({ where: { entityId: 'featuresOn' }, orderBy: { at: 'asc' } })

beforeEach(async () => {
  await clean()
  await prisma.user.upsert({ where: { id: SU }, create: { id: SU, name: '기능 시험 최고', email: `${SU}@example.com`, role: 'SUPERADMIN' }, update: {} })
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
    await expect(saveFeature(su, { id: 'nope', on: false, reason: '시험' })).rejects.toBeInstanceOf(Invalid)
    await expect(saveFeature(su, { id: 'eol', on: 'no', reason: '시험' })).rejects.toBeInstanceOf(Invalid)
    await expect(saveFeature(su, { id: 'asset', on: false, reason: '시험' })).rejects.toBeInstanceOf(Invalid)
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
