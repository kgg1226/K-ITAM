// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
// 자산이 있는 분류에는 하위 분류를 추가하지 않는다 — docs/flows/classification.md 20 "하위 분류를 추가할 때", 03-decisions 13-457 · 리뷰 R-425.
// 사용 중인 자산 · 폐기한 자산만 있는 분류에는 추가되지 않고 변경 이력도 남지 않는다. 세분화하는 순서(새 분류 → 기존 분류 이동 → 새 분류 아래 추가)
// 를 실행하면 자산 수정이 저장되고, 내보낸 자산 목록을 다시 가져오면 모두 "그대로" 다.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { Conflict } from '@/core/domain/errors'
import { registerAsset, updateAsset } from '@/modules/lifecycle/service'
import { createInstantExport } from '@/modules/evidence/service'
import { createClass, getClassMoveImpact, listClassTree, moveClass } from '@/modules/classification/service'
import { createImport, getImportPreview } from '@/modules/integrity/service'
import { OLD_ADMIN, asCtx } from '@/tests/ctx'

const admin: Ctx = asCtx('u-subclass-admin', OLD_ADMIN)

beforeEach(cleanDb)
afterAll(async () => { await cleanDb(); await prisma.$disconnect() })

const reg = (name: string, classId: string) => registerAsset(admin, {
  name, serial: null, classId, attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null,
})
const creates = () => prisma.changeLog.count({ where: { type: 'CLASS_CREATE' } })

/** 즉시 내보내기 zip 에서 자산 목록 한 파일(tests/app/lost-char.db.test.ts 와 같은 읽기) */
function assetCsvOf(z: Uint8Array): Uint8Array {
  const v = new DataView(z.buffer, z.byteOffset, z.byteLength)
  const end = z.length - 22
  let p = v.getUint32(end + 16, true)
  for (let i = 0; i < v.getUint16(end + 10, true); i++) {
    const size = v.getUint32(p + 24, true)
    const nameLen = v.getUint16(p + 28, true)
    const local = v.getUint32(p + 42, true)
    const name = new TextDecoder().decode(z.subarray(p + 46, p + 46 + nameLen))
    const at = local + 30 + v.getUint16(local + 26, true)
    if (name === '자산 목록.csv') return z.subarray(at, at + size)
    p += 46 + nameLen
  }
  throw new Error('zip 에 자산 목록.csv 가 없습니다')
}

async function world() {
  const it = await createClass(admin, { parentId: null, name: 'IT 장비', code: 'IT' })
  const nb = await createClass(admin, { parentId: it.id, name: '노트북', code: 'NB' })
  const ids: string[] = []
  for (const n of ['영업 노트북', '개발 노트북', '예비 노트북']) ids.push((await reg(n, nb.id)).id)
  // 폐기한 자산 한 대 — 폐기도 분류를 가리킨다
  await prisma.asset.update({ where: { id: ids[2]! }, data: { opStatus: 'DISPOSED' } })
  return { it, nb, ids }
}

describe('하위 분류를 추가할 때', () => {
  it('사용 중인 자산이 있는 분류에는 추가하지 않고 변경 이력도 남지 않는다. 트리는 직접 붙은 수를 함께 보낸다', async () => {
    const { it: top, nb } = await world()
    const before = await creates()
    const add = createClass(admin, { parentId: nb.id, name: '맥북', code: 'MB' })
    await expect(add).rejects.toThrow(Conflict)
    await expect(createClass(admin, { parentId: nb.id, name: '맥북', code: 'MB' })).rejects.toThrow(
      "'노트북' 분류에 자산 3대(폐기 1대 포함)가 있어 하위 분류를 추가할 수 없습니다. 같은 위치에 새 분류를 추가한 뒤 '노트북' 분류를 그 아래로 이동하십시오.",
    )
    expect(await creates()).toBe(before)
    expect(await prisma.classification.count({ where: { parentId: nb.id } })).toBe(0)

    const tree = await listClassTree(admin)
    const node = tree.find((n) => n.id === top.id)!.children.find((n) => n.id === nb.id)!
    expect(node.ownAssets).toEqual({ total: 3, disposed: 1 })
    expect(node.assetCount).toBe(2) // 트리의 숫자는 그대로 폐기를 뺀다(13-45)
    expect(tree.find((n) => n.id === top.id)!.ownAssets).toEqual({ total: 0, disposed: 0 })
  })

  it('폐기한 자산만 있는 분류에도 추가하지 않는다 — 폐기 대수만 있으면 괄호 안도 같다', async () => {
    const mo = await createClass(admin, { parentId: null, name: '모니터', code: 'MO' })
    const a = await reg('지난 모니터', mo.id)
    await prisma.asset.update({ where: { id: a.id }, data: { opStatus: 'DISPOSED' } })
    const before = await creates()
    await expect(createClass(admin, { parentId: mo.id, name: '대형', code: 'LG' })).rejects.toThrow(
      "'모니터' 분류에 자산 1대(폐기 1대 포함)가 있어 하위 분류를 추가할 수 없습니다.",
    )
    expect(await creates()).toBe(before)
  })

  it('자산이 없는 분류에는 추가된다', async () => {
    const mo = await createClass(admin, { parentId: null, name: '모니터', code: 'MO' })
    const lg = await createClass(admin, { parentId: mo.id, name: '대형', code: 'LG' })
    expect(lg.parentId).toBe(mo.id)
  })

  it('이동의 거절도 같은 형식의 문장이다 — 미리보기와 확정', async () => {
    const { nb } = await world()
    const x = await createClass(admin, { parentId: null, name: '기타', code: 'ET' })
    const impact = await getClassMoveImpact(admin, { id: x.id, parentId: nb.id })
    expect(impact.blocked).toBe('PARENT_HAS_ASSETS')
    expect(impact.parentAssets).toEqual({ name: '노트북', total: 3, disposed: 1 })
    await expect(moveClass(admin, { id: x.id, version: x.version, parentId: nb.id })).rejects.toThrow(
      "'노트북' 분류에 자산 3대(폐기 1대 포함)가 있어 그 아래로 이동할 수 없습니다.",
    )
  })

  it('세분화하는 순서 — 새 분류 추가 → 기존 분류 이동 → 새 분류 아래 추가. 자산 수정이 저장되고 다시 가져오면 모두 그대로다', async () => {
    const { it: top, nb, ids } = await world()
    const all = await createClass(admin, { parentId: top.id, name: '노트북 전체', code: 'NA' })
    await moveClass(admin, { id: nb.id, version: nb.version, parentId: all.id })
    const mac = await createClass(admin, { parentId: all.id, name: '맥북', code: 'MB' })
    expect((await prisma.classification.findUniqueOrThrow({ where: { id: nb.id } })).parentId).toBe(all.id)
    expect(mac.parentId).toBe(all.id)

    // 자산은 기존 분류를 따라간다 — 한 대도 수정하지 않았고, 수정하면 저장된다
    const a = await prisma.asset.findUniqueOrThrow({ where: { id: ids[0]! } })
    expect(a.classId).toBe(nb.id)
    await updateAsset(admin, {
      id: a.id, version: a.version, name: '영업 노트북 2', serial: null, classId: nb.id, attrs: {}, model: null,
      osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null,
    })
    expect((await prisma.asset.findUniqueOrThrow({ where: { id: a.id } })).name).toBe('영업 노트북 2')

    const r = await createInstantExport(admin, { targets: ['assets'], mask: false, reason: 'AUDIT' })
    const csv = assetCsvOf(r.bytes)
    const lines = new TextDecoder().decode(csv).trim().split('\n').length - 1
    const id = (await createImport(admin, { filename: 'assets.csv', bytes: csv })).id
    const p = await getImportPreview(admin, id)
    // 내보낸 행 전부가 "그대로" 다(폐기한 자산은 내보낸 자산 목록에 없다)
    expect(lines).toBe(2)
    expect(p.counts).toEqual({ created: 0, updated: 0, unchanged: lines, conflict: 0, error: 0 })
  })
})
