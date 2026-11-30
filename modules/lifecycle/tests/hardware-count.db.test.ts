// 대시보드 카드 줄 "하드웨어 자산"(03-decisions 13-102, 리뷰 R-49). DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb as clean } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { createClass } from '@/modules/classification/service'
import { getDashboard, getHardwareCount } from '../service'
import { OLD_ADMIN, asCtx, asUser } from '@/tests/ctx'

const admin: Ctx = asCtx('u-admin', OLD_ADMIN)

beforeEach(clean)
afterAll(async () => { await clean(); await prisma.$disconnect() })

let seq = 0
const asset = (classId: string | null, disposed = false) =>
  prisma.asset.create({ data: { assetNo: `HW-2026-${String(++seq).padStart(4, '0')}`, name: `자산 ${seq}`, classId, ...(disposed ? { opStatus: 'DISPOSED' as const } : {}) } })
const many = async (n: number, classId: string | null, disposed = false) => { for (let i = 0; i < n; i++) await asset(classId, disposed) }

describe('하드웨어 자산 — 보유(폐기 제외) 대수와 대분류별 앞 셋 + 기타', () => {
  it('말단 분류는 대분류로 묶고, 폐기는 세지 않으며, 분류 없는 자산은 "분류 없음" 한 묶음', async () => {
    const nb = await createClass(admin, { parentId: null, name: '노트북', code: 'NB' })
    const dev = await createClass(admin, { parentId: nb.id, name: '개발용', code: 'DEV' })
    const dsn = await createClass(admin, { parentId: nb.id, name: '디자인용', code: 'DSN' })
    const mon = await createClass(admin, { parentId: null, name: '모니터', code: 'MON' })
    const tab = await createClass(admin, { parentId: null, name: '태블릿', code: 'TAB' })
    await many(4, dev.id)
    await many(3, dsn.id)
    await many(2, dsn.id, true)
    await many(5, mon.id)
    await many(2, tab.id)
    await many(1, null)

    const h = await getHardwareCount(admin)
    expect(h.total).toBe(15)
    expect(h.top).toEqual([{ name: '노트북', count: 7 }, { name: '모니터', count: 5 }, { name: '태블릿', count: 2 }])
    expect(h.rest).toBe(1)
    // 자산 상태 막대(같은 조회 범위)의 폐기 아닌 수와 같다
    const d = await getDashboard(admin)
    expect(d.byStatus.filter((s) => s.status !== 'DISPOSED').reduce((n, s) => n + s.count, 0)).toBe(h.total)
  })

  it('비용 공개 설정에 묶지 않는다 — 일반 사용자도 같은 수를 본다', async () => {
    await many(2, null)
    expect(await getHardwareCount(asUser('u-user'))).toEqual({ total: 2, top: [{ name: '분류 없음', count: 2 }], rest: 0 })
  })
})
