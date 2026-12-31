// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
// 계약의 "자산 연결" 후보(03-decisions 13-415, 리뷰 R-370) — 비용 수정 권한이 있어야 하고, 폐기 자산도 찾되 "폐기" 를 적으며,
// 일련번호는 보이는 사람만 그것으로 찾는다. 이름은 지어낸 것이다(03-decisions 13-150).
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb as clean } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { Forbidden, NotFound } from '@/core/domain/errors'
import { listContractAssetChoices } from '../service'
import { OLD_ADMIN, asCtx, asUser, withVisibility } from '@/tests/ctx'

const admin: Ctx = asCtx('u-admin', OLD_ADMIN)

beforeEach(clean)
afterAll(async () => { await clean(); await prisma.$disconnect() })

const asset = (assetNo: string, name: string, over: { serial?: string; opStatus?: 'IN_STOCK' | 'DISPOSED' } = {}) =>
  prisma.asset.create({ data: { assetNo, name, ...over } })

describe('계약의 자산 연결 후보', () => {
  it('자산번호 · 이름 · 일련번호로 찾고, dto 에 적은 칸만 준다', async () => {
    const a = await asset('NB-2026-0001', '예시 노트북', { serial: 'SN-EX-77' })
    await asset('MON-2026-0001', '예시 모니터')
    for (const q of ['nb-2026', '예시 노트북', 'ex-77']) {
      expect(await listContractAssetChoices(admin, q)).toEqual([
        { id: a.id, name: '예시 노트북', code: 'NB-2026-0001', orgName: null, status: 'ACTIVE' },
      ])
    }
    expect(await listContractAssetChoices(admin, '없는 이름')).toEqual([])
  })

  it('폐기 자산도 찾고 둘째 줄에 "폐기" 를 적는다 — 지난 구매 계약을 등록할 때 쓴다', async () => {
    await asset('NB-2020-0001', '지난 노트북', { opStatus: 'DISPOSED' })
    expect((await listContractAssetChoices(admin, '지난'))[0]!.orgName).toBe('폐기')
  })

  it('검색어가 없으면 20대 이하일 때만 전부 준다', async () => {
    for (let i = 1; i <= 20; i++) await asset(`NB-${String(i).padStart(4, '0')}`, `노트북 ${i}`)
    expect(await listContractAssetChoices(admin, '')).toHaveLength(20)
    await asset('NB-0021', '노트북 21')
    expect(await listContractAssetChoices(admin, '')).toEqual([])
    expect(await listContractAssetChoices(admin, '노트북')).toHaveLength(20)
  })

  it('일련번호가 숨김이면 일련번호로 찾지 못한다', async () => {
    await asset('NB-2026-0001', '예시 노트북', { serial: 'SN-EX-77' })
    const hidden = withVisibility(asCtx('u-cost', { cost: 2 }), { 'asset.serial': { general: false, manager: false } })
    expect(await listContractAssetChoices(hidden, 'ex-77')).toEqual([])
    expect(await listContractAssetChoices(hidden, 'NB-2026')).toHaveLength(1)
  })

  it('비용 권한이 없으면 404, 조회만 있으면 403', async () => {
    await expect(listContractAssetChoices(asUser('u-none'), 'NB')).rejects.toThrow(NotFound)
    await expect(listContractAssetChoices(asCtx('u-view', { asset: 1, cost: 1 }), 'NB')).rejects.toThrow(Forbidden)
  })
})
