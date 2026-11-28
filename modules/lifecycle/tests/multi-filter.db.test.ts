// 자산 목록 필터 여러 개 고르기(03-decisions 13-7, 01-structure R-36). DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
// 완료 조건 — 줄 안 OR · AND, 줄 사이 AND, 건수(버튼 하나만 골랐을 때 · 다른 줄은 걸린 채), 목록 · 건수 · 쪽 구분이 같은 조건.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { createClass } from '@/modules/classification/service'
import { OLD_ADMIN, asCtx } from '@/tests/ctx'
import { countAssetsByStatus, listAssetPage, registerAsset, runAction } from '../service'

const admin: Ctx = asCtx('u-admin', OLD_ADMIN)
const blank = {
  serial: null, attrs: {}, model: null, osProduct: null,
  osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null,
}
let nb = ''
let mon = ''

beforeAll(async () => {
  await cleanDb()
  nb = (await createClass(admin, { parentId: null, name: '노트북', code: 'NB' })).id
  mon = (await createClass(admin, { parentId: null, name: '모니터', code: 'MON' })).id
  const role = await prisma.jobRole.create({ data: { name: '거르기 직무', ciaC: 1, ciaI: 1, ciaA: 1 }, select: { id: true } })
  const holder = await prisma.person.create({ data: { email: 'filter-holder@example.local', name: '쓰는사람', jobRoleId: role.id }, select: { id: true } })
  // 노트북: 사용 중 · 사용 중이면서 분실 의심 · 재고 · 재고이면서 분실 의심. 모니터: 사용 중 · 재고
  const make = async (key: string, classId: string, use: boolean, lost: boolean) => {
    const a = await registerAsset(admin, { name: key, classId, ...blank })
    if (use) await runAction(admin, { id: a.id, action: 'ASSIGN', holderId: holder.id })
    if (lost) await prisma.asset.update({ where: { id: a.id }, data: { incidentStatus: 'SUSPECT_LOST' } })
  }
  await make('nb-use', nb, true, false)
  await make('nb-use-lost', nb, true, true)
  await make('nb-stock', nb, false, false)
  await make('nb-stock-lost', nb, false, true)
  await make('mon-use', mon, true, false)
  await make('mon-stock', mon, false, false)
})
afterAll(async () => { await cleanDb(); await prisma.$disconnect() })

const names = async (f: Parameters<typeof listAssetPage>[1]) =>
  (await listAssetPage(admin, f, 1)).rows.map((r) => r.name).sort()

describe('필터 버튼 줄 — 한 줄 안 OR · AND', () => {
  it('OR(기본) — 사용 중 OR 분실 은 하나라도 맞는 자산', async () => {
    expect(await names({ statuses: ['IN_USE', 'LOST'] })).toEqual(['mon-use', 'nb-stock-lost', 'nb-use', 'nb-use-lost'])
  })

  it('AND — 사용 중 AND 분실 은 둘 다 맞는 자산만(운영 상태와 사고 상태가 겹친다)', async () => {
    expect(await names({ statuses: ['IN_USE', 'LOST'], statusOp: 'and' })).toEqual(['nb-use-lost'])
  })

  it('운영 상태끼리 AND 는 0건 — 한 자산은 운영 상태를 하나만 가진다', async () => {
    expect(await names({ statuses: ['IN_USE', 'IN_STOCK'], statusOp: 'and' })).toEqual([])
    expect(await names({ statuses: ['IN_USE', 'IN_STOCK'] })).toHaveLength(6)
  })
})

describe('줄과 줄 사이는 AND — 분류(여럿 고르면 OR) 와 필터 버튼', () => {
  it('사용 중 AND 분실 · AND 분류가 노트북', async () => {
    expect(await names({ statuses: ['IN_USE', 'LOST'], statusOp: 'and', classIds: [nb] })).toEqual(['nb-use-lost'])
  })

  it('사용 중 · AND 분류가 노트북 OR 모니터', async () => {
    expect(await names({ statuses: ['IN_USE'], classIds: [nb, mon] })).toEqual(['mon-use', 'nb-use', 'nb-use-lost'])
  })

  it('분류가 모니터 · AND 분실 → 0건', async () => {
    expect(await names({ statuses: ['LOST'], classIds: [mon] })).toEqual([])
  })
})

describe('건수 — 버튼마다 그 버튼 하나만 골랐을 때(다른 줄 조건은 걸린 채)', () => {
  it('필터 버튼 줄의 고른 값은 건수에 걸리지 않고, 분류 줄은 걸린다', async () => {
    const onlyNb = await countAssetsByStatus(admin, { classIds: [nb], statuses: ['IN_USE'], statusOp: 'and' })
    expect(onlyNb).toMatchObject({ total: 4, IN_USE: 2, IN_STOCK: 2, LOST: 2 })
    // 버튼 하나만 고른 목록의 total 과 같다
    for (const b of ['IN_USE', 'IN_STOCK', 'LOST'] as const) {
      expect((await listAssetPage(admin, { classIds: [nb], statuses: [b] }, 1)).total).toBe(onlyNb[b])
    }
  })

  it('목록의 total 은 쪽 구분 전체 — 결과 문장의 건수', async () => {
    const r = await listAssetPage(admin, { statuses: ['IN_USE', 'LOST'] }, 1, 10)
    expect(r.total).toBe(4)
    expect(r.rows.map((x) => x.name).sort()).toEqual(['mon-use', 'nb-stock-lost', 'nb-use', 'nb-use-lost'])
  })
})
