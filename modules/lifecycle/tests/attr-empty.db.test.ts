// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
// 자산 목록 `?attrEmpty=`(리뷰 R-43, 03-decisions 13-69 · 13-95) — 속성 수정 칸의 막는 문구 · "빈 자산 n대 보기" 의 수와
// 걸러진 목록의 줄 수가 **같은 판정 하나**인지(13-95 조건 1), 조회 범위를 넘지 않는지(조건 3) 본다.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import type { Prisma } from '@prisma/client'
import { prisma } from '@/core/infra/db'
import { cleanDb } from '@/tests/db/clean'
import { Invalid } from '@/core/domain/errors'
import { createAttrDef, createClass, getAttrEditPanel, updateAttrDef } from '@/modules/classification/service'
import { OLD_ADMIN, asCtx, asUser, withVisibility } from '@/tests/ctx'
import { countAssetsByStatus, getAttrEmptyFilter, listAssetPage, listAssets } from '../service'

const admin = asCtx('u-admin', OLD_ADMIN)

beforeEach(async () => { await cleanDb() })
afterAll(async () => { await cleanDb(); await prisma.$disconnect() })

const asset = (assetNo: string, classId: string, attrs: Prisma.InputJsonObject = {}, disposed = false) =>
  prisma.asset.create({ data: { assetNo, name: assetNo, classId, attrs, ...(disposed ? { opStatus: 'DISPOSED' as const } : {}) } })

async function setup() {
  const nb = await createClass(admin, { parentId: null, name: '노트북', code: 'NB' })
  const mem = await createAttrDef(admin, { classId: nb.id, key: 'memory_gb', label: '메모리(GB)', type: 'number', required: false, options: null })
  return { nb, mem }
}

describe('값이 빈 자산 — 수정 칸 · 막는 문구 · 걸러진 목록이 같은 판정', () => {
  it('값이 빈 폐기 자산 하나 + 운영 자산 하나 → 문구 1대 · 목록 1줄 · 필수 막힘, 운영 자산을 채우면 0대 · 0줄 · 필수로 바뀐다', async () => {
    const { nb, mem } = await setup()
    await asset('NB-2026-0001', nb.id, {}, true)
    const live = await asset('NB-2026-0002', nb.id, {})
    await asset('NB-2026-0003', nb.id, { memory_gb: 16 })

    const panel = await getAttrEditPanel(admin, mem.id)
    const page = await listAssetPage(admin, { attrEmpty: mem.id })
    const counts = await countAssetsByStatus(admin, { attrEmpty: mem.id })
    expect(panel.emptyCount).toBe(1)
    expect(panel.requiredBlock).toBe('[노트북 0002]에 값이 비어 있어 필수로 지정할 수 없습니다.')
    expect(page.rows.map((r) => r.assetNo)).toEqual(['NB-2026-0002'])
    expect([page.total, counts.total, counts.DISPOSED]).toEqual([1, 1, 0])
    await expect(updateAttrDef(admin, { id: mem.id, version: mem.version, required: true })).rejects.toThrow(Invalid)
    expect(await getAttrEmptyFilter(admin, mem.id)).toEqual({ label: '메모리(GB)' })

    await prisma.asset.update({ where: { id: live.id }, data: { attrs: { memory_gb: 8 } } })
    expect((await getAttrEditPanel(admin, mem.id)).emptyCount).toBe(0)
    expect((await listAssetPage(admin, { attrEmpty: mem.id })).total).toBe(0)
    await updateAttrDef(admin, { id: mem.id, version: mem.version, required: true })
  })

  it('다른 거르기와 AND 다 — 검색어가 맞지 않으면 0건', async () => {
    const { nb, mem } = await setup()
    await asset('NB-2026-0001', nb.id, {})
    await asset('NB-2026-0002', nb.id, {})
    expect((await listAssetPage(admin, { attrEmpty: mem.id, q: '0002' })).rows.map((r) => r.assetNo)).toEqual(['NB-2026-0002'])
    expect((await listAssets(admin, { attrEmpty: mem.id, q: '없는번호' }))).toEqual([])
  })
})

describe('걸 수 없으면 무시하지 않고 0건과 까닭(13-95 조건 3)', () => {
  it('없는 정의 · 주소가 틀린 id → 0건, 까닭 gone', async () => {
    const { nb } = await setup()
    await asset('NB-2026-0001', nb.id, {})
    for (const id of ['00000000-0000-4000-8000-000000000000', 'not-a-uuid']) {
      expect((await listAssetPage(admin, { attrEmpty: id })).total).toBe(0)
      expect((await countAssetsByStatus(admin, { attrEmpty: id })).total).toBe(0)
      expect(await getAttrEmptyFilter(admin, id)).toEqual({ blocked: 'gone' })
    }
    // 거르기가 없으면 그대로 전부다
    expect((await listAssetPage(admin, {})).total).toBe(1)
  })

  it('상세 정보(asset.attrs)가 숨김인 사람 → 0건, 까닭 hidden — 숨긴 값을 거르기로 알아내지 못한다', async () => {
    const { nb, mem } = await setup()
    await asset('NB-2026-0001', nb.id, {})
    const hidden = withVisibility(asUser('u-user'), { 'asset.attrs': { general: false, manager: true } })
    expect((await listAssetPage(hidden, { attrEmpty: mem.id })).total).toBe(0)
    expect(await getAttrEmptyFilter(hidden, mem.id)).toEqual({ blocked: 'hidden' })
    // 볼 수 있는 일반 사용자(기본값)는 같은 거르기로 1건
    expect((await listAssetPage(asUser('u-user'), { attrEmpty: mem.id })).total).toBe(1)
  })
})
