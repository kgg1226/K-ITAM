// 네트워크 구성도(03-flows 27, 03-decisions 13-253, 리뷰 R-191). DB 를 쓰는 테스트다.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb as clean } from '@/tests/db/clean'
import { Invalid, NotFound } from '@/core/domain/errors'
import { OLD_ADMIN, asCtx, asSuper, asUser } from '@/tests/ctx'
import { createNetworkMapVersion, getNetworkDraw, getNetworkMapFile, listNetworkDrawAssets, listNetworkMap } from '../service'
import { NETWORK_ASSET_LIMIT } from '@/modules/lifecycle/reads'

const sup = asSuper('u-super')
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])
const DRAWIO = new TextEncoder().encode('<mxfile host="example.com"><diagram name="망"/></mxfile>')

beforeEach(clean)
afterAll(async () => { await clean(); await prisma.$disconnect() })

describe('네트워크 구성도 — 새 판 저장과 변경 이력', () => {
  it('판 번호를 1 부터 매기고, 저장과 NETWORK_MAP_UPLOAD 가 함께 남는다. 목록은 최신이 위', async () => {
    const a = await createNetworkMapVersion(sup, { filename: '망 구성.png', bytes: PNG, note: ' 처음 올림 ' })
    const b = await createNetworkMapVersion(sup, { filename: '망 구성.drawio', bytes: DRAWIO, note: 'DB 서버 추가' })
    expect([a.version, b.version]).toEqual([1, 2])
    const logs = await prisma.changeLog.findMany({ where: { entity: 'network_map_version' }, orderBy: { at: 'asc' } })
    expect(logs.map((l) => [l.type, l.entityId, l.label])).toEqual([
      ['NETWORK_MAP_UPLOAD', a.id, '버전 1'], ['NETWORK_MAP_UPLOAD', b.id, '버전 2'],
    ])
    expect(logs[0]!.after).toEqual({ versionNo: 1, filename: '망 구성.png', note: '처음 올림' })
    const { versions } = await listNetworkMap(sup)
    expect(versions.map((v) => [v.version, v.kind, v.note])).toEqual([[2, 'drawio', 'DB 서버 추가'], [1, 'png', '처음 올림']])
    const f = await getNetworkMapFile(sup, a.id)
    expect([f.kind, f.filename, [...f.bytes]]).toEqual(['png', '망 구성.png', [...PNG]])
  })

  it('동시에 올려도 판 번호가 겹치지 않는다', async () => {
    const out = await Promise.all([1, 2, 3].map((i) => createNetworkMapVersion(sup, { filename: `망 ${i}.png`, bytes: PNG, note: `버전 ${i}` })))
    expect(out.map((o) => o.version).sort()).toEqual([1, 2, 3])
    expect(await prisma.networkMapVersion.count()).toBe(3)
  })

  it('바뀐 점이 없거나 형식이 다르면 거절하고, 파일도 행도 남기지 않는다', async () => {
    await expect(createNetworkMapVersion(sup, { filename: '망.png', bytes: PNG, note: '  ' })).rejects.toBeInstanceOf(Invalid)
    await expect(createNetworkMapVersion(sup, { filename: '망.png', bytes: DRAWIO, note: '형식 다름' })).rejects.toBeInstanceOf(Invalid)
    await expect(createNetworkMapVersion(sup, { filename: '망.svg', bytes: DRAWIO, note: '형식 다름' })).rejects.toBeInstanceOf(Invalid)
    expect(await prisma.networkMapVersion.count()).toBe(0)
    expect(await prisma.storedFile.count({ where: { key: { startsWith: 'network-map/' } } })).toBe(0)
  })

  it('최고 관리자가 아니면 조회 · 올리기 · 내려받기 모두 없는 것과 같다(404)', async () => {
    const a = await createNetworkMapVersion(sup, { filename: '망 구성.png', bytes: PNG, note: '처음 올림' })
    for (const ctx of [asCtx('u-admin', OLD_ADMIN), asUser('u-user')]) {
      await expect(listNetworkMap(ctx)).rejects.toBeInstanceOf(NotFound)
      await expect(createNetworkMapVersion(ctx, { filename: '망.png', bytes: PNG, note: '남의 판' })).rejects.toBeInstanceOf(NotFound)
      await expect(getNetworkMapFile(ctx, a.id)).rejects.toBeInstanceOf(NotFound)
    }
    expect(await prisma.networkMapVersion.count()).toBe(1)
  })
})

describe('구성도 그리기 (03-flows 48, 리뷰 R-325)', () => {
  const asset = async (name: string, attr: boolean) => {
    const cls = await prisma.classification.create({ data: { level: 1, name: `분류 ${name}`, code: attr ? 'SVR' : 'LAP' } })
    if (attr) await prisma.attrDef.create({ data: { classId: cls.id, key: 'install_location', label: '설치 위치', type: 'text' } })
    return prisma.asset.create({ data: { assetNo: `${attr ? 'SVR' : 'LAP'}-1`, name, classId: cls.id } })
  }
  const drawing = (assetId: string | null) => ({
    nodes: [
      { id: 'a', kind: 'firewall', x: 0, y: 0, name: '사무실 방화벽', sub: 'SVR-1', assetId },
      { id: 'b', kind: 'pc', x: 200, y: 0, name: '업무 PC', sub: '', assetId: null },
    ],
    zones: [], links: [{ id: 'l', from: 'a', to: 'b' }],
  })

  it('그린 버전은 그림 값이 함께 남아 이어 그릴 수 있고, 업로드한 버전은 그릴 수 없다(404)', async () => {
    const up = await createNetworkMapVersion(sup, { filename: '망.png', bytes: PNG, note: '업로드' })
    const dr = await createNetworkMapVersion(sup, { filename: '그림.png', bytes: PNG, note: '직접 그림', drawing: drawing(null) })
    const { versions } = await listNetworkMap(sup)
    expect(versions.map((v) => [v.version, v.drawn])).toEqual([[2, true], [1, false]])
    expect(await getNetworkDraw(sup, dr.id)).toMatchObject({ from: 2, drawing: drawing(null) })
    await expect(getNetworkDraw(sup, up.id)).rejects.toBeInstanceOf(NotFound)
    await expect(getNetworkDraw(sup, crypto.randomUUID())).rejects.toBeInstanceOf(NotFound)
    expect(await getNetworkDraw(sup)).toMatchObject({ from: null, drawing: { nodes: [], zones: [], links: [] } })
  })

  it('자산 후보는 설치 위치 속성이 있는 분류만 — 연결된 자산이 폐기되면 화면에 알린다', async () => {
    const fw = await asset('사무실 방화벽', true)
    await asset('노트북', false)
    expect((await getNetworkDraw(sup)).assets).toEqual([{ id: fw.id, assetNo: 'SVR-1', name: '사무실 방화벽', kind: 'firewall', disposed: false }])
    const v = await createNetworkMapVersion(sup, { filename: '그림.png', bytes: PNG, note: '직접 그림', drawing: drawing(fw.id) })
    expect((await listNetworkMap(sup)).disposed).toBe(0)
    await prisma.asset.update({ where: { id: fw.id }, data: { opStatus: 'DISPOSED' } })
    expect((await listNetworkMap(sup)).disposed).toBe(1)
    expect((await getNetworkDraw(sup, v.id)).assets).toMatchObject([{ id: fw.id, disposed: true }])
    expect((await getNetworkDraw(sup)).assets).toEqual([])
  })

  it('형식이 다른 그림 · PNG 가 아닌 파일은 거절하고, 최고 관리자가 아니면 없는 것과 같다', async () => {
    await expect(createNetworkMapVersion(sup, { filename: '그림.png', bytes: PNG, note: '직접', drawing: { nodes: [] } })).rejects.toBeInstanceOf(Invalid)
    await expect(createNetworkMapVersion(sup, { filename: '그림.png', bytes: PNG, note: '직접', drawing: null })).rejects.toBeInstanceOf(Invalid)
    await expect(createNetworkMapVersion(sup, { filename: '그림.drawio', bytes: DRAWIO, note: '직접', drawing: drawing(null) })).rejects.toBeInstanceOf(Invalid)
    expect(await prisma.networkMapVersion.count()).toBe(0)
    await expect(getNetworkDraw(asCtx('u-admin', OLD_ADMIN))).rejects.toBeInstanceOf(NotFound)
  })

  it('후보가 상한을 넘어도 연결된 자산은 모두 읽고, 폐기 집계도 정확하며, 상한 밖 자산은 서버 검색으로 찾는다(리뷰 R-328)', async () => {
    const cls = await prisma.classification.create({ data: { level: 1, name: '분류 서버', code: 'SVR' } })
    await prisma.attrDef.create({ data: { classId: cls.id, key: 'install_location', label: '설치 위치', type: 'text' } })
    const n = NETWORK_ASSET_LIMIT + 2
    await prisma.asset.createMany({ data: Array.from({ length: n }, (_, i) => ({ assetNo: `SVR-${String(i + 1).padStart(4, '0')}`, name: `서버 ${i + 1}`, classId: cls.id })) })
    const last = await prisma.asset.findFirstOrThrow({ where: { assetNo: `SVR-${String(n).padStart(4, '0')}` } })
    const draw = await getNetworkDraw(sup)
    expect(draw.more).toBe(true)
    expect(draw.assets).toHaveLength(NETWORK_ASSET_LIMIT)
    expect(draw.assets.some((a) => a.id === last.id)).toBe(false)

    // 자산번호 순으로 상한 밖인 자산을 그림에 연결 — 이어 그릴 때 빠지지 않는다
    const v = await createNetworkMapVersion(sup, { filename: '그림.png', bytes: PNG, note: '직접 그림', drawing: drawing(last.id) })
    const again = await getNetworkDraw(sup, v.id)
    expect(again.assets.find((a) => a.id === last.id)).toMatchObject({ disposed: false })
    expect(again.assets).toHaveLength(NETWORK_ASSET_LIMIT + 1)

    // 폐기 집계는 연결된 자산만 본다 — 상한에 걸려 0 이 되지 않는다
    await prisma.asset.update({ where: { id: last.id }, data: { opStatus: 'DISPOSED' } })
    expect((await listNetworkMap(sup)).disposed).toBe(1)
    expect((await getNetworkDraw(sup, v.id)).assets.find((a) => a.id === last.id)).toMatchObject({ disposed: true })

    // 상한 밖 자산은 서버 검색으로 찾는다 — 번호 · 이름, 대소문자 무시. 폐기된 자산은 후보가 아니다
    const outside = `SVR-${String(n - 1).padStart(4, '0')}`
    expect((await listNetworkDrawAssets(sup, outside.toLowerCase())).assets.map((a) => a.assetNo)).toEqual([outside])
    expect((await listNetworkDrawAssets(sup, `서버 ${n - 1}`)).assets.map((a) => a.assetNo)).toEqual([outside])
    expect((await listNetworkDrawAssets(sup, last.assetNo)).assets).toEqual([])
    expect(await listNetworkDrawAssets(sup, 'SVR-')).toMatchObject({ more: true })
    await expect(listNetworkDrawAssets(asCtx('u-admin', OLD_ADMIN), outside)).rejects.toBeInstanceOf(NotFound)
  })
})
