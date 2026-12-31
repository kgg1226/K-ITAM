// 속성 정의 수정(03-decisions 13-60 · 13-69 · 13-95, 리뷰 R-43). DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
// 자산 목록 `?attrEmpty=` 와 같은 판정인지는 modules/lifecycle/tests/attr-empty.db.test.ts 가 본다.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import type { Prisma } from '@prisma/client'
import { prisma } from '@/core/infra/db'
import { cleanDb as clean } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { Conflict, Forbidden, Invalid } from '@/core/domain/errors'
import { createAttrDef, createClass, getAttrEditPanel, listAttrEmptyAssets, updateAttrDef } from '../service'
import { OLD_ADMIN, asCtx, asUser } from '@/tests/ctx'

const admin: Ctx = asCtx('u-admin', OLD_ADMIN)

beforeEach(async () => { await clean() })
afterAll(async () => { await clean(); await prisma.$disconnect() })

const cls = (name: string, code: string, parentId: string | null = null) => createClass(admin, { parentId, name, code })
const asset = (assetNo: string, classId: string, attrs: Prisma.InputJsonObject = {}, disposed = false) =>
  prisma.asset.create({ data: { assetNo, name: assetNo, classId, attrs, ...(disposed ? { opStatus: 'DISPOSED' as const } : {}) } })
const defRow = (id: string) => prisma.attrDef.findUniqueOrThrow({ where: { id } })
const update = async (id: string, input: Omit<Parameters<typeof updateAttrDef>[1], 'id' | 'version'>, ctx = admin) =>
  updateAttrDef(ctx, { id, version: (await defRow(id)).version, ...input })

/** 노트북 > 개발용 · 디자인용, 모니터(다른 갈래). 노트북에 `usage`(선택 목록), 모니터에도 같은 키 `usage` */
async function tree() {
  const nb = await cls('노트북', 'NB')
  const dev = await cls('개발용', 'DEV', nb.id)
  const dsn = await cls('디자인용', 'DSN', nb.id)
  const mon = await cls('모니터', 'MON')
  const usage = await createAttrDef(admin, { classId: nb.id, key: 'usage', label: '사용 용도', type: 'select', required: false, options: ['개발', '디자인', '테스트'] })
  const monUsage = await createAttrDef(admin, { classId: mon.id, key: 'usage', label: '용도', type: 'text', required: false, options: null })
  return { nb, dev, dsn, mon, usage, monUsage }
}

describe('수정 칸 — 정의된 곳 · 적용 범위 · 잠금 건수', () => {
  it('적용 범위는 정의가 놓인 분류와 하위, 수는 폐기 제외 — 잠금 건수는 폐기를 넣고 따로 센다(13-95 조건 2)', async () => {
    const t = await tree()
    await asset('DEV-2026-0001', t.dev.id, { usage: '개발' })
    await asset('DEV-2026-0002', t.dev.id, { usage: '개발' }, true)
    await asset('DSN-2026-0001', t.dsn.id, { usage: '디자인' })
    await asset('DSN-2026-0002', t.dsn.id, {})
    await asset('MON-2026-0001', t.mon.id, { usage: '회의실' })

    const p = await getAttrEditPanel(admin, t.usage.id)
    expect(p.definedAt).toEqual({ id: t.nb.id, name: '노트북' })
    expect(p.scopeNames).toEqual(['개발용', '디자인용'])
    expect(p.liveCount).toBe(3)
    expect(p.others).toEqual(['모니터'])
    expect(p.valued).toEqual({ total: 3, disposed: 1 })
    expect(p.optionUse).toEqual([
      { value: '개발', total: 2, disposed: 1 }, { value: '디자인', total: 1, disposed: 0 }, { value: '테스트', total: 0, disposed: 0 },
    ])
    expect(p.emptyCount).toBe(1)
    expect(p.requiredBlock).toBe('[디자인용 0002]에 값이 비어 있어 필수로 지정할 수 없습니다.')
  })

  it('하위 분류가 같은 키를 따로 정의하면 그 하위는 범위에서 빠지고 "따로 정의된 것" 에 적힌다', async () => {
    const t = await tree()
    await createAttrDef(admin, { classId: t.dsn.id, key: 'usage', label: '디자인 용도', type: 'text', required: false, options: null })
    await asset('DEV-2026-0001', t.dev.id, {})
    await asset('DSN-2026-0001', t.dsn.id, {})

    const p = await getAttrEditPanel(admin, t.usage.id)
    expect(p.scopeNames).toEqual(['개발용'])
    expect(p.liveCount).toBe(1)
    // 분류 단계 순(대 → 소)
    expect(p.others).toEqual(['모니터', '디자인용'])
    expect(p.requiredBlock).toBe('[개발용 0001]에 값이 비어 있어 필수로 지정할 수 없습니다.')
  })

  it('수정 칸은 classification 수정 권한이 있을 때만', async () => {
    const t = await tree()
    await expect(getAttrEditPanel(asUser('u-user'), t.usage.id)).rejects.toThrow(Forbidden)
  })
})

describe('고치기 — 막는 것과 이력', () => {
  it('필수 — 값이 빈 운영 자산이 있으면 막고, 폐기 자산은 비어도 막지 않는다(13-95 조건 1)', async () => {
    const t = await tree()
    await asset('DEV-2026-0001', t.dev.id, {}, true)
    const live = await asset('DEV-2026-0002', t.dev.id, {})

    await expect(update(t.usage.id, { required: true })).rejects.toThrow(
      new Invalid('[개발용 0002]에 값이 비어 있어 필수로 지정할 수 없습니다.'),
    )
    expect((await listAttrEmptyAssets(admin, t.usage.id)).ids).toEqual([live.id])

    await prisma.asset.update({ where: { id: live.id }, data: { attrs: { usage: '개발' } } })
    await update(t.usage.id, { required: true })
    expect((await defRow(t.usage.id)).required).toBe(true)
    expect((await listAttrEmptyAssets(admin, t.usage.id)).ids).toEqual([])
  })

  it('타입 — 값이 있는 자산이 폐기뿐이어도 막는다(폐기 m대 포함). 값이 없으면 바뀌고 선택지는 비워진다', async () => {
    const t = await tree()
    const gone = await asset('DEV-2026-0001', t.dev.id, { usage: '개발' }, true)
    await expect(update(t.usage.id, { type: 'text' })).rejects.toThrow(
      new Invalid('값이 있는 자산이 1대(폐기 1대 포함) 있어 타입을 변경할 수 없습니다.'),
    )

    await prisma.asset.update({ where: { id: gone.id }, data: { attrs: {} } })
    await update(t.usage.id, { type: 'text' })
    const after = await defRow(t.usage.id)
    expect([after.type, after.options]).toEqual(['text', null])
  })

  it('선택 목록으로 바꾸면 선택지를 함께 받는다 — 빈 값 · 겹침 · 0개는 막는다', async () => {
    const t = await tree()
    await expect(update(t.monUsage.id, { type: 'select' })).rejects.toThrow(Invalid)
    await expect(update(t.monUsage.id, { type: 'select', options: ['회의실', ' '] })).rejects.toThrow(Invalid)
    await expect(update(t.monUsage.id, { type: 'select', options: ['회의실', '회의실 '] })).rejects.toThrow(Invalid)
    await update(t.monUsage.id, { type: 'select', options: [' 회의실', '개인'] })
    const after = await defRow(t.monUsage.id)
    expect([after.type, after.options]).toEqual(['select', ['회의실', '개인']])
  })

  it('선택지 — 쓰는 자산(폐기 포함)이 있는 값은 뺄 수 없고, 쓰지 않는 값은 빼고 순서를 바꾼다', async () => {
    const t = await tree()
    await asset('DEV-2026-0001', t.dev.id, { usage: '개발' }, true)
    await asset('DSN-2026-0001', t.dsn.id, { usage: '디자인' })
    // 다른 갈래(모니터)의 같은 키 값은 세지 않는다
    await asset('MON-2026-0001', t.mon.id, { usage: '테스트' })

    await expect(update(t.usage.id, { options: ['디자인', '테스트'] })).rejects.toThrow(
      new Invalid('선택지 "개발" 를 쓰는 자산이 1대(폐기 1대 포함) 있어 삭제할 수 없습니다.'),
    )
    // 이름 바꾸기는 빼고 더하는 것이다
    await expect(update(t.usage.id, { options: ['개발팀', '디자인', '테스트'] })).rejects.toThrow(Invalid)

    await update(t.usage.id, { options: ['디자인', '개발', '운영'] })
    expect((await defRow(t.usage.id)).options).toEqual(['디자인', '개발', '운영'])
  })

  it('막히면 정의도 이력도 바뀌지 않는다 · 고치면 ATTR_UPDATE 한 줄(전 · 후)', async () => {
    const t = await tree()
    await asset('DEV-2026-0001', t.dev.id, {})
    const v0 = (await defRow(t.usage.id)).version
    await expect(update(t.usage.id, { required: true, label: '용도' })).rejects.toThrow(Invalid)
    expect(await defRow(t.usage.id)).toMatchObject({ version: v0, label: '사용 용도', required: false })
    expect(await prisma.changeLog.count({ where: { entity: 'attr_def', entityId: t.usage.id, type: 'ATTR_UPDATE' } })).toBe(0)

    await update(t.usage.id, { label: '용도', order: 3 })
    const logs = await prisma.changeLog.findMany({ where: { entity: 'attr_def', entityId: t.usage.id, type: 'ATTR_UPDATE' } })
    expect(logs).toHaveLength(1)
    expect(logs[0]).toMatchObject({ before: expect.objectContaining({ label: '사용 용도' }), after: expect.objectContaining({ label: '용도', order: 3 }) })
  })

  it('먼저 고친 사람이 있으면 Conflict · 권한이 없으면 Forbidden', async () => {
    const t = await tree()
    const v = (await defRow(t.usage.id)).version
    await updateAttrDef(admin, { id: t.usage.id, version: v, label: '용도' })
    await expect(updateAttrDef(admin, { id: t.usage.id, version: v, label: '용도2' })).rejects.toThrow(Conflict)
    await expect(update(t.usage.id, { label: '용도3' }, asUser('u-user'))).rejects.toThrow(Forbidden)
  })
})
