// 자산 목록 쪽 구분(03-decisions ⑩ S-5, step-U U-12c, 05-questions U12-9 (가) 권고 값). DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
// 완료 조건 — 앞 500건에서 잘리지 않고 전체를 센다 · 쪽끼리 겹치지 않고 빠지지 않는다 · 건수가 필터 버튼과 같은 조건이다.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb } from '@/tests/db/clean'
import { asCtx, asUser } from '@/tests/ctx'
import { ASSET_PAGE_SIZE, ASSET_PAGE_SIZES, countAssetsByStatus, listAssetPage, registerAsset, runAction } from '../service'

const editor = asCtx('editor', { asset: 2 })
const viewer = asUser('viewer')
const blank = {
  serial: null, attrs: {}, model: null, osProduct: null,
  osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null,
}
/** 한 쪽보다 셋 많게 — 두 쪽이 생긴다 */
const N = ASSET_PAGE_SIZE + 3

beforeAll(async () => {
  await cleanDb()
  const role = await prisma.jobRole.create({ data: { name: '쪽 테스트 직무', ciaC: 1, ciaI: 1, ciaA: 1 }, select: { id: true } })
  const holder = await prisma.person.create({ data: { email: 'page-holder@example.local', name: '쓰는사람', jobRoleId: role.id }, select: { id: true } })
  for (let i = 0; i < N; i++) {
    const { id } = await registerAsset(editor, { name: `쪽 테스트 ${String(i).padStart(3, '0')}`, classId: null, ...blank })
    // 일곱 대마다 한 대는 사용 중 — 필터 버튼 건수와 대조한다
    if (i % 7 === 0) await runAction(editor, { id, action: 'ASSIGN', holderId: holder.id })
  }
})
afterAll(async () => { await cleanDb(); await prisma.$disconnect() })

describe('listAssetPage — 자산 목록 한 쪽', () => {
  it(`${N}대면 두 쪽 — 1쪽 ${ASSET_PAGE_SIZE}줄(1–${ASSET_PAGE_SIZE}), 2쪽 3줄(${ASSET_PAGE_SIZE + 1}–${N})`, async () => {
    const one = await listAssetPage(editor, {}, 1)
    const two = await listAssetPage(editor, {}, 2)
    expect(one.total).toBe(N)
    expect(one.rows).toHaveLength(ASSET_PAGE_SIZE)
    expect(one.range).toMatchObject({ page: 1, pages: 2, from: 1, to: ASSET_PAGE_SIZE })
    expect(two.rows).toHaveLength(3)
    expect(two.range).toMatchObject({ page: 2, pages: 2, from: ASSET_PAGE_SIZE + 1, to: N })
  })

  it('쪽끼리 겹치지 않고 빠지지 않는다 — 두 쪽을 이으면 자산번호 순 전체', async () => {
    const all = await prisma.asset.findMany({ select: { assetNo: true }, orderBy: { assetNo: 'asc' } })
    const one = await listAssetPage(editor, {}, 1)
    const two = await listAssetPage(editor, {}, 2)
    expect([...one.rows, ...two.rows].map((r) => r.assetNo)).toEqual(all.map((a) => a.assetNo))
  })

  it('넘친 쪽 번호는 마지막 쪽으로 붙인다 — 빈 쪽을 보이지 않는다', async () => {
    const far = await listAssetPage(editor, {}, 99)
    expect(far.range.page).toBe(2)
    expect(far.rows).toHaveLength(3)
  })

  it('건수는 필터 버튼과 같은 조건이다 — 사용 중만 거르면 total 이 "사용 중" 버튼 건수와 같다', async () => {
    const counts = await countAssetsByStatus(editor, {})
    const inUse = await listAssetPage(editor, { opStatus: 'IN_USE' }, 1)
    expect(inUse.total).toBe(counts.IN_USE)
    expect(inUse.total).toBe(Math.ceil(N / 7))
    expect(inUse.rows.every((r) => r.opStatus === 'IN_USE')).toBe(true)
    expect((await listAssetPage(editor, {}, 1)).total).toBe(counts.total)
  })

  it('쪽 크기(13-13) — 10건씩이면 6쪽, 마지막 쪽은 3줄', async () => {
    const one = await listAssetPage(editor, {}, 1, 10)
    expect(one.size).toBe(10)
    expect(one.rows).toHaveLength(10)
    expect(one.range).toMatchObject({ page: 1, pages: Math.ceil(N / 10), from: 1, to: 10 })
    const last = await listAssetPage(editor, {}, 99, 10)
    expect(last.rows).toHaveLength(N % 10)
    expect(last.range).toMatchObject({ page: Math.ceil(N / 10), to: N })
  })

  it('쪽 크기 — 여섯 값 밖은 기본 50건(service 도 다시 거른다 — 한 번에 전부 읽지 않게)', async () => {
    expect([...ASSET_PAGE_SIZES]).toEqual([10, 25, 50, 100, 250, 500])
    for (const bad of [7, 0, -1, 100000]) {
      const r = await listAssetPage(editor, {}, 1, bad)
      expect(r.size).toBe(ASSET_PAGE_SIZE)
      expect(r.rows).toHaveLength(ASSET_PAGE_SIZE)
    }
    expect((await listAssetPage(editor, {}, 1, 100)).rows).toHaveLength(N)
  })

  it('동작할 수 있는 줄 표시(canAct) — `asset` 수정이면 모두 참, 조회만 하는 사람은 모두 거짓', async () => {
    expect((await listAssetPage(editor, {}, 1)).rows.every((r) => r.canAct)).toBe(true)
    expect((await listAssetPage(viewer, {}, 1)).rows.some((r) => r.canAct)).toBe(false)
  })
})
