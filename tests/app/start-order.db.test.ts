// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
// 대시보드 시작 순서(flows/core-common 49 · 03-decisions 13-396 ① · 리뷰 R-342) — 실제 모듈 등록의 완료 판정을 DB 로 본다.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb } from '@/tests/db/clean'
import { asCtx, asSuper, asUser } from '@/tests/ctx'
import { startOrderOf } from '@/core/slots'
import { dismissGuide, dismissedGuidesOf, resetGuides } from '@/core/app/settings/prefs'
import { START_ORDER_GUIDE } from '@/core/domain/start-order'

const sup = asSuper('u-super')

beforeEach(cleanDb)
afterAll(async () => { await cleanDb(); await prisma.$disconnect() })

const doneOf = async () => (await startOrderOf(sup, false))?.steps.map((s) => s.done) ?? null

describe('시작 순서 — 등록된 데이터로 완료를 판정한다', () => {
  it('새 설치는 0 / 6, 다음 단계는 분류', async () => {
    const v = (await startOrderOf(sup, false))!
    expect(v.done).toBe(0)
    expect(v.next).toBe(0)
    expect(v.steps.map((s) => s.id)).toEqual(['classification', 'org-role', 'people', 'asset', 'software', 'contract'])
  })

  it('최고 관리자 본인만 등록한 상태에서는 임직원 단계가 미완료, 두 번째 사람부터 완료', async () => {
    await prisma.person.create({ data: { name: '관리 담당', email: 'admin-owner@example.com' } })
    expect((await doneOf())![2]).toBe(false)
    await prisma.person.create({ data: { name: '한지민', email: 'jimin.han@example.com' } })
    expect((await doneOf())![2]).toBe(true)
  })

  it('조직만 있고 직무가 없으면 "직무 추가" — 직무까지 있으면 완료', async () => {
    await prisma.org.create({ data: { name: '경영지원팀' } })
    const step = (await startOrderOf(sup, false))!.steps[1]!
    expect(step).toMatchObject({ done: false, button: '직무 추가', href: '/settings/job-roles?new=1' })
    await prisma.jobRole.create({ data: { name: '자산 담당' } })
    expect((await startOrderOf(sup, false))!.steps[1]).toMatchObject({ done: true, button: '조직 추가' })
  })

  it('여섯 단계를 완료하면 카드가 없다 — 데이터를 지워 조건이 깨지면 다시 보인다', async () => {
    const cls = await prisma.classification.create({ data: { level: 1, name: '노트북', code: 'NB' } })
    await prisma.org.create({ data: { name: '경영지원팀' } })
    await prisma.jobRole.create({ data: { name: '자산 담당' } })
    await prisma.person.createMany({ data: [{ name: '관리 담당', email: 'admin-owner@example.com' }, { name: '한지민', email: 'jimin.han@example.com' }] })
    await prisma.asset.create({ data: { assetNo: 'NB-0001', name: '업무용 노트북', classId: cls.id } })
    const sw = await prisma.software.create({ data: { name: 'Example Docs', type: 'SAAS' } })
    expect(await doneOf()).toEqual([true, true, true, true, true, false])
    await prisma.contract.create({
      data: { name: 'Example Docs 연간', cycle: 'ANNUAL', amount: 1_200_000, currency: 'KRW', startDate: new Date('2026-01-01'), endDate: new Date('2026-12-31'), months: 12 },
    })
    expect(await startOrderOf(sup, false)).toBeNull()
    await prisma.software.delete({ where: { id: sw.id } })
    expect((await startOrderOf(sup, false))!.next).toBe(4)
  })

  it('권한이 하나라도 없는 사람과 일반 사용자에게는 보이지 않는다', async () => {
    expect(await startOrderOf(asUser('u-1'), false)).toBeNull()
    expect(await startOrderOf(asCtx('u-2', { asset: 2, directory: 2, job_grade: 2, software: 2, cost: 2 }), false)).toBeNull()
  })

  it('숨기면 보이지 않고, 일반 설정의 "모두 다시 보기" 로 돌아온다 — 닫아 둔 안내에 센다', async () => {
    await prisma.user.upsert({ where: { id: 'u-super' }, create: { id: 'u-super', email: 'super@example.com', name: '최고 관리' }, update: {} })
    await dismissGuide(sup, { key: START_ORDER_GUIDE })
    const dismissed = await dismissedGuidesOf(sup)
    expect(dismissed).toContain(START_ORDER_GUIDE)
    expect(await startOrderOf(sup, dismissed.includes(START_ORDER_GUIDE))).toBeNull()
    expect(await resetGuides(sup)).toEqual({ reset: 1 })
    expect(await dismissedGuidesOf(sup)).not.toContain(START_ORDER_GUIDE)
  })
})
