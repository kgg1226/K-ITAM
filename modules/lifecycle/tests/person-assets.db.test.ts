// 임직원 상세의 보유 자산 조각(screens.md "임직원 상세", 05-questions U8-4 (가), 단계 U-8). DB 를 쓰는 테스트다.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb as clean } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { kstToday } from '@/core/domain/day'
import { panelsOf } from '@/core/slots'
import { listPersonAssets, registerAsset, runAction } from '../service'
import { OLD_ADMIN, asCtx, asUser } from '@/tests/ctx'

const admin: Ctx = asCtx('u-admin', OLD_ADMIN)

beforeEach(clean)
afterAll(async () => { await clean(); await prisma.$disconnect() })

async function asset(name: string) {
  return registerAsset(admin, {
    name, serial: null, classId: null, attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null,
    warrantyUntil: null, eolUntil: null,
  })
}

describe('임직원 상세 — 보유 자산', () => {
  it('관리 권한이면 다 보이고 할당일이 붙는다 · 일반 사용자에게는 조각이 없다 · 본인은 보인다 · 관리 책임자는 맡은 자산만', async () => {
    const p = await prisma.person.create({ data: { name: '김지원', email: 'kim@pa.test' } })
    const mgr = await prisma.person.create({ data: { name: '관리', email: 'mgr@pa.test' } })
    const nb = await asset('노트북')
    const ph = await asset('휴대폰')
    await asset('남는 자산')
    for (const a of [nb, ph]) await runAction(admin, { id: a.id, action: 'ASSIGN', holderId: p.id })
    await prisma.asset.update({ where: { id: ph.id }, data: { managerId: mgr.id } })

    const all = (await listPersonAssets(admin, p.id))!
    expect(all.map((r) => r.name).sort()).toEqual(['노트북', '휴대폰'])
    expect(all.every((r) => r.assignedOn === kstToday())).toBe(true)

    expect(await listPersonAssets(asUser('u-user'), p.id)).toBeNull()
    expect((await listPersonAssets(asUser('u-kim', p.id), p.id))!.map((r) => r.name).sort()).toEqual(['노트북', '휴대폰'])
    expect((await listPersonAssets(asUser('u-mgr', mgr.id), p.id))!.map((r) => r.name)).toEqual(['휴대폰'])
    // 자산이 없는 본인도 조각은 보인다(빈 목록)
    expect(await listPersonAssets(asUser('u-mgr', mgr.id), mgr.id)).toEqual([])
  })

  it('임직원 상세의 조각은 보유 자산(lifecycle) · 라이선스(account) 순서이고, 직무 화면에는 기본 라이선스(account)가 놓인다', () => {
    expect(panelsOf(asUser('u-user'), 'person.detail').map((p) => p.order)).toEqual([10, 20])
    expect(panelsOf(asUser('u-user'), 'job.detail').map((p) => p.order)).toEqual([10])
  })
})
