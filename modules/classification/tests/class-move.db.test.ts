// 분류 옮기기(03-flows 20, 03-decisions 6-3). DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import type { Prisma } from '@prisma/client'
import { prisma } from '@/core/infra/db'
import { cleanDb as clean } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { Conflict, Forbidden } from '@/core/domain/errors'
import { createAttrDef, createClass, getClassMoveImpact, listAttrDefs, moveClass } from '../service'
import { OLD_ADMIN, asCtx, asUser } from '@/tests/ctx'

const admin: Ctx = asCtx('u-admin', OLD_ADMIN)
const user: Ctx = asUser('u-user')

beforeEach(async () => { await clean() })
afterAll(async () => { await clean(); await prisma.$disconnect() })

const cls = (name: string, code: string, parentId: string | null = null) =>
  createClass(admin, { parentId, name, code })
const attr = (classId: string, key: string, o: { required?: boolean; type?: 'text' | 'number' } = {}) =>
  createAttrDef(admin, { classId, key, label: key.toUpperCase(), type: o.type ?? 'text', required: o.required ?? false, options: null })
const asset = (assetNo: string, classId: string, attrs: Prisma.InputJsonObject = {}) =>
  prisma.asset.create({ data: { assetNo, name: assetNo, classId, attrs } })
const row = (id: string) => prisma.classification.findUniqueOrThrow({ where: { id } })
const move = async (id: string, parentId: string | null, ctx = admin) =>
  moveClass(ctx, { id, version: (await row(id)).version, parentId })

describe('옮기기 — 하위와 함께 단계가 바뀐다', () => {
  it('중분류를 대분류로 올리면 소분류도 한 단계 올라가고, 코드 · 자산번호 · 속성 값은 그대로다', async () => {
    const pc = await cls('PC', 'PC')
    const nb = await cls('노트북', 'NB', pc.id)
    const ul = await cls('울트라북', 'UL', nb.id)
    const other = await cls('기타', 'ET')
    const a = await asset('UL-2026-0001', ul.id, { ram: '16' })
    const v0 = (await row(nb.id)).version

    await move(nb.id, null)

    const [n, u] = [await row(nb.id), await row(ul.id)]
    expect([n.parentId, n.level, u.parentId, u.level]).toEqual([null, 1, nb.id, 2])
    expect(n.version).toBe(v0 + 1)
    expect([n.code, u.code]).toEqual(['NB', 'UL'])
    // 새 상위(맨 위)의 맨 끝 순서
    expect(n.order).toBeGreaterThan((await row(other.id)).order)
    const after = await prisma.asset.findUniqueOrThrow({ where: { id: a.id } })
    expect([after.assetNo, after.classId, after.attrs]).toEqual(['UL-2026-0001', ul.id, { ram: '16' }])

    const logs = await prisma.changeLog.findMany({ where: { type: 'CLASS_MOVE' } })
    expect(logs).toHaveLength(1)
    expect(logs[0]!.entityId).toBe(nb.id)
    expect(logs[0]!.before).toMatchObject({ parentId: pc.id, level: 2, parentPath: ['PC'], children: [{ id: ul.id, level: 3 }] })
    expect(logs[0]!.after).toMatchObject({ parentId: null, level: 1, parentPath: [], children: [{ id: ul.id, level: 2 }], assets: 1 })
  })

  it('대분류를 다른 대분류 아래로 내리면 중분류가 된다 — 자산이 없는 말단 아래로는 옮긴다', async () => {
    const a = await cls('가', 'GA')
    const b = await cls('나', 'NA')
    await move(b.id, a.id)
    expect([(await row(b.id)).level, (await row(b.id)).parentId]).toEqual([2, a.id])
  })
})

describe('막는 경우 — 막히면 아무것도 바뀌지 않는다', () => {
  it('하위까지 세어 3단계를 넘으면 막는다', async () => {
    const pc = await cls('PC', 'PC')
    const nb = await cls('노트북', 'NB', pc.id)
    await cls('울트라북', 'UL', nb.id)
    const etc = await cls('기타', 'ET')
    await expect(move(pc.id, etc.id)).rejects.toThrow(/3단계/)
    expect([(await row(pc.id)).parentId, (await row(pc.id)).level, (await row(nb.id)).level]).toEqual([null, 1, 2])
    expect(await prisma.changeLog.count({ where: { type: 'CLASS_MOVE' } })).toBe(0)
    expect((await getClassMoveImpact(admin, { id: pc.id, parentId: etc.id })).blocked).toBe('TOO_DEEP')
  })

  it('새 상위가 자산이 붙은 말단이면 막는다', async () => {
    const leaf = await cls('모니터', 'MO')
    await asset('MO-2026-0001', leaf.id)
    const x = await cls('기타', 'ET')
    await expect(move(x.id, leaf.id)).rejects.toThrow("'모니터' 분류에 자산 1대가 있어 그 아래로 이동할 수 없습니다.")
    expect((await row(x.id)).parentId).toBeNull()
    expect(await prisma.changeLog.count({ where: { type: 'CLASS_MOVE' } })).toBe(0)
    expect((await getClassMoveImpact(admin, { id: x.id, parentId: leaf.id })).blocked).toBe('PARENT_HAS_ASSETS')
  })

  it('폐기한 자산만 붙은 말단도 막는다 — 폐기해도 분류를 가리킨다', async () => {
    const leaf = await cls('모니터', 'MO')
    await prisma.asset.create({ data: { assetNo: 'MO-2026-0002', name: 'x', classId: leaf.id, opStatus: 'DISPOSED' } })
    const x = await cls('기타', 'ET')
    await expect(move(x.id, leaf.id)).rejects.toThrow(Conflict)
  })

  it('자기 자신 · 자기 하위 아래로, 지금과 같은 상위로는 막는다', async () => {
    const a = await cls('가', 'GA')
    const b = await cls('나', 'NA', a.id)
    await expect(move(a.id, a.id)).rejects.toThrow(Conflict)
    await expect(move(a.id, b.id)).rejects.toThrow(Conflict)
    await expect(move(b.id, a.id)).rejects.toThrow(Conflict)
    expect(await prisma.changeLog.count({ where: { type: 'CLASS_MOVE' } })).toBe(0)
  })

  it('다른 사람이 먼저 고쳤으면 막는다(낙관적 잠금)', async () => {
    const a = await cls('가', 'GA')
    const b = await cls('나', 'NA')
    await expect(moveClass(admin, { id: b.id, version: 99, parentId: a.id })).rejects.toThrow(/먼저 수정했/)
    expect((await row(b.id)).parentId).toBeNull()
  })

  it('분류를 고칠 수 없는 사람은 미리보기도 옮기기도 못 한다', async () => {
    const a = await cls('가', 'GA')
    const b = await cls('나', 'NA')
    await expect(getClassMoveImpact(user, { id: b.id, parentId: a.id })).rejects.toThrow(Forbidden)
    await expect(move(b.id, a.id, user)).rejects.toThrow(Forbidden)
  })
})

describe('미리보기 — 옮기기 전에 보이는 것', () => {
  it('영향 자산 수 · 빠지는 속성(값 있는 자산 수) · 새로 필수인 속성(빈 자산 수) · 형식이 바뀌는 속성', async () => {
    const pc = await cls('PC', 'PC')
    await attr(pc.id, 'ram')
    await attr(pc.id, 'size', { type: 'number' })
    const nb = await cls('노트북', 'NB', pc.id)
    await attr(nb.id, 'battery')
    const ul = await cls('울트라북', 'UL', nb.id)
    const mon = await cls('모니터', 'MO')
    await attr(mon.id, 'panel', { required: true })
    await attr(mon.id, 'size', { type: 'text' })
    await asset('UL-1', ul.id, { ram: '16', size: 14 })
    await asset('UL-2', ul.id, { ram: '  ', panel: 'IPS' })
    await asset('UL-3', ul.id, {})

    const i = await getClassMoveImpact(admin, { id: nb.id, parentId: mon.id })
    expect(i).toMatchObject({
      blocked: null, fromParentPath: ['PC'], toParentPath: ['모니터'], fromLevel: 2, toLevel: 2,
      childClasses: 1, assets: 3,
    })
    // ram 은 빠지고 값이 든 자산은 UL-1 하나(UL-2 는 공백뿐)
    expect(i.removed).toEqual([{ key: 'ram', label: 'RAM', assets: 1 }])
    // panel 은 새로 필수 — 빈 자산은 UL-1 · UL-3
    expect(i.newlyRequired).toEqual([{ key: 'panel', label: 'PANEL', assets: 2 }])
    // size 는 number → text — 값이 든 자산은 UL-1
    expect(i.typeChanged).toEqual([{ key: 'size', label: 'SIZE', assets: 1, from: 'number', to: 'text' }])
    // 노트북이 직접 가진 battery 는 따라가므로 바뀌지 않는다
    expect([...i.removed, ...i.newlyRequired].map((x) => x.key)).not.toContain('battery')
    // 미리보기는 아무것도 바꾸지 않는다
    expect((await row(nb.id)).parentId).toBe(pc.id)
  })

  it('하위가 같은 키를 직접 정의했으면 상위가 바뀌어도 그 키는 바뀌지 않는다', async () => {
    const a = await cls('가', 'GA')
    await attr(a.id, 'os')
    const b = await cls('나', 'NA', a.id)
    await attr(b.id, 'os')
    const c = await cls('다', 'DA')
    const i = await getClassMoveImpact(admin, { id: b.id, parentId: c.id })
    expect(i.removed).toEqual([])
  })
})

describe('빠진 속성의 값은 보관된다(6-3 ㄷ (가))', () => {
  it('옮기면 화면의 속성에서 빠지지만 값은 남고, 다시 옮기면 다시 보인다', async () => {
    const pc = await cls('PC', 'PC')
    await attr(pc.id, 'ram')
    const nb = await cls('노트북', 'NB', pc.id)
    const a = await asset('NB-1', nb.id, { ram: '16' })
    const etc = await cls('기타', 'ET')

    await move(nb.id, etc.id)
    expect((await listAttrDefs(admin, nb.id)).map((d) => d.key)).not.toContain('ram')
    expect((await prisma.asset.findUniqueOrThrow({ where: { id: a.id } })).attrs).toEqual({ ram: '16' })

    await move(nb.id, pc.id)
    expect((await listAttrDefs(admin, nb.id)).map((d) => d.key)).toContain('ram')
  })
})
