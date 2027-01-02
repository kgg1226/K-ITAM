import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb as clean } from '@/tests/db/clean'
import { kstToday } from '@/core/domain/day'
import { listAssetPage } from '@/modules/lifecycle/service'
import { assetFilterOf } from '@/modules/lifecycle/rules'
import { countDueSoon } from '@/modules/expiry/service'
import { asSuper } from '@/tests/ctx'

/**
 * **오늘 할 일 "무상 수리 만료" 와 그 항목이 여는 자산 목록의 건수가 같다**(03-decisions 13-401 ③ · 리뷰 R-354).
 * 경계 — 오늘 · 30일 뒤는 들고, 어제(이미 만료, 13-451 · 리뷰 R-416) · 31일 뒤 · 폐기한 자산 · 무상 수리 만료일이 없는 자산은 빠진다.
 */
const admin = asSuper('u-r354')
const shift = (n: number) => { const d = new Date(`${kstToday()}T00:00:00.000Z`); d.setUTCDate(d.getUTCDate() + n); return d }

beforeEach(clean)
afterAll(async () => { await clean(); await prisma.$disconnect() })

describe('무상 수리 만료 — 오늘 할 일과 자산 목록(R-354 · R-416)', () => {
  it('오늘 · 30일 뒤 둘, 어제 · 31일 뒤 · 폐기 · 날짜 없음은 빠지고 두 숫자가 같다', async () => {
    await prisma.asset.createMany({
      data: [
        { assetNo: 'R354-1', name: '어제 만료', warrantyUntil: shift(-1) },
        { assetNo: 'R354-2', name: '오늘 만료', warrantyUntil: shift(0) },
        { assetNo: 'R354-3', name: '30일 뒤 만료', warrantyUntil: shift(30) },
        { assetNo: 'R354-4', name: '31일 뒤 만료', warrantyUntil: shift(31) },
        { assetNo: 'R354-5', name: '폐기한 자산', warrantyUntil: shift(-3), opStatus: 'DISPOSED' },
        { assetNo: 'R354-6', name: '날짜 없음' },
      ],
    })
    const today = await countDueSoon(admin)
    const { filter } = assetFilterOf({ due: 'warranty' }, { classes: [], people: [], orgs: [], canRegister: true })
    expect(filter.dueWarranty).toBe(true)
    const page = await listAssetPage(admin, filter, 1, 50)
    expect(today.warranty).toBe(2)
    expect(page.total).toBe(2)
    expect(page.rows.map((r) => r.assetNo).sort()).toEqual(['R354-2', 'R354-3'])
  })

  it('모르는 값(`due=x`)은 무시한다 — 거르지 않은 목록', async () => {
    const { filter } = assetFilterOf({ due: 'x' }, { classes: [], people: [], orgs: [], canRegister: true })
    expect(filter.dueWarranty).toBeUndefined()
  })
})
