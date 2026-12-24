// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
// 기본 속성 템플릿(03-flows 23, 단계 U-11).
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { prisma } from '@/core/infra/db'
import type { Ctx } from '@/core/domain/auth/ctx'
import { Conflict, Forbidden, Invalid } from '@/core/domain/errors'
import { createAttrDef, createAttrDefsFromTemplate, createClass, getAttrTemplatePanel } from '../service'
import { OLD_ADMIN, asCtx, asUser } from '@/tests/ctx'

/** 줄마다 남기는 이력을 n 번째에서 일부러 실패시킨다 — 앞 줄까지 모두 되돌아가는지 본다. */
const fault = vi.hoisted(() => ({ failAt: 0, calls: 0 }))
vi.mock('@/core/app/record/change-log', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/core/app/record/change-log')>()
  return {
    ...real,
    writeChangeLog: async (...args: Parameters<typeof real.writeChangeLog>) => {
      fault.calls += 1
      if (fault.failAt > 0 && fault.calls === fault.failAt) throw new Error('이력 기록 실패 (테스트가 일부러 냄)')
      return real.writeChangeLog(...args)
    },
  }
})

const admin: Ctx = asCtx('u-admin', OLD_ADMIN)
const viewer: Ctx = asCtx('u-view', { classification: 1 })
const user: Ctx = asUser('u-user')
const TPL = '노트북 · 데스크톱'

async function clean() {
  // CASCADE 를 쓰지 않는다. asset.class_id FK 때문에 asset·asset_event·attachment 까지 비워진다.
  await prisma.changeLog.deleteMany()
  await prisma.attrDef.deleteMany()
  await prisma.classification.deleteMany()
}
beforeEach(clean)
afterEach(() => { fault.failAt = 0; fault.calls = 0 })
afterAll(async () => { await clean(); await prisma.$disconnect() })

/** 하드웨어(maker) › 노트북(ram · storage · mdm). 노트북에서 템플릿을 열면 새로 고를 수 있는 것이 넷이다. */
async function laptop() {
  const hw = await createClass(admin, { parentId: null, name: '하드웨어', code: 'HW' })
  const nb = await createClass(admin, { parentId: hw.id, name: '노트북', code: 'NB' })
  await createAttrDef(admin, { classId: hw.id, key: 'maker', label: '제조사', type: 'text', required: true, options: null })
  await createAttrDef(admin, { classId: nb.id, key: 'ram', label: '메모리', type: 'select', required: true, options: ['8 GB', '16 GB'] })
  await createAttrDef(admin, { classId: nb.id, key: 'storage', label: '저장 공간', type: 'select', required: false, options: ['256 GB'] })
  await createAttrDef(admin, { classId: nb.id, key: 'mdm', label: 'MDM 등록', type: 'boolean', required: true, options: null })
  await prisma.changeLog.deleteMany()
  fault.calls = 0
  return { hw, nb }
}

describe('기본 속성 템플릿 (03-flows 23)', () => {
  it('노트북에서 "노트북 · 데스크톱" 을 열면 이미 있는 키(물려받은 것 포함)는 고를 수 없다', async () => {
    const { nb } = await laptop()
    const p = await getAttrTemplatePanel(admin, nb.id)
    expect(p.className).toBe('노트북')
    expect(p.templates.map((t) => t.name)).toHaveLength(8)
    expect(p.existing).toEqual({ maker: '하드웨어', ram: null, storage: null, mdm: null })
    const free = p.templates.find((t) => t.name === TPL)!.attrs.map((a) => a.key).filter((k) => !(k in p.existing))
    expect(free).toEqual(['cpu', 'disk_enc', 'mac_address', 'purchase_vendor'])
  })

  it('패널은 지금 분류에 맞는 템플릿으로 열린다 — 이름 · 상위 이름 · 없으면 첫 템플릿(13-177 · R-92)', async () => {
    const { hw, nb } = await laptop()
    const mac = await createClass(admin, { parentId: nb.id, name: '노바북', code: 'MB' })
    const at = async (id: string) => { const p = await getAttrTemplatePanel(admin, id); return p.templates[p.initial]!.name }
    expect(await at(nb.id)).toBe(TPL)
    // 하위 분류 "노바북" 은 맞는 템플릿이 없어 상위 "노트북" 으로 올라가 찾는다
    expect(await at(mac.id)).toBe(TPL)
    // "하드웨어" 는 맞는 것이 없고 상위도 없다 — 첫 템플릿
    expect(await at(hw.id)).toBe('문서')
  })

  it('고른 4개를 추가하면 속성 4칸과 변경 이력 4줄이 한 번에 생긴다 — 템플릿 순서로 마지막 뒤에, after 에 템플릿 이름', async () => {
    const { nb } = await laptop()
    const r = await createAttrDefsFromTemplate(admin, { classId: nb.id, template: TPL, keys: ['purchase_vendor', 'cpu', 'mac_address', 'disk_enc'] })
    expect(r).toEqual({ created: 4 })
    const defs = await prisma.attrDef.findMany({ where: { classId: nb.id }, orderBy: { order: 'asc' } })
    expect(defs.map((d) => [d.key, d.order])).toEqual([
      ['ram', 0], ['storage', 1], ['mdm', 2], ['cpu', 3], ['disk_enc', 4], ['mac_address', 5], ['purchase_vendor', 6],
    ])
    expect(defs.find((d) => d.key === 'disk_enc')).toMatchObject({ label: '디스크 암호화', type: 'boolean', required: false })
    const logs = await prisma.changeLog.findMany({ where: { type: 'ATTR_CREATE' }, orderBy: { at: 'asc' } })
    expect(logs).toHaveLength(4)
    expect(logs.every((l) => l.source === 'ui' && l.actorId === 'u-admin')).toBe(true)
    expect(logs.map((l) => (l.after as { template?: string }).template)).toEqual([TPL, TPL, TPL, TPL])
    expect(logs.map((l) => l.label)).toContain('노트북 · CPU (cpu)')
  })

  it('중간에 하나가 실패하면 하나도 생기지 않는다 — 속성도 이력도', async () => {
    const { nb } = await laptop()
    fault.failAt = 3
    await expect(createAttrDefsFromTemplate(admin, { classId: nb.id, template: TPL, keys: ['cpu', 'disk_enc', 'mac_address', 'purchase_vendor'] }))
      .rejects.toThrow('이력 기록 실패')
    expect(await prisma.attrDef.count({ where: { classId: nb.id } })).toBe(3)
    expect(await prisma.changeLog.count()).toBe(0)
  })

  it('이미 있는 키를 고르면 하나도 만들지 않는다 — 이 분류 · 상위 모두', async () => {
    const { nb } = await laptop()
    for (const taken of ['ram', 'maker']) {
      await expect(createAttrDefsFromTemplate(admin, { classId: nb.id, template: TPL, keys: ['cpu', taken] })).rejects.toThrow(Conflict)
    }
    expect(await prisma.attrDef.count({ where: { classId: nb.id } })).toBe(3)
    expect(await prisma.changeLog.count()).toBe(0)
  })

  it('없는 템플릿 · 템플릿에 없는 키 · 빈 선택은 받지 않는다', async () => {
    const { nb } = await laptop()
    await expect(createAttrDefsFromTemplate(admin, { classId: nb.id, template: '없는 템플릿', keys: ['cpu'] })).rejects.toThrow(Invalid)
    await expect(createAttrDefsFromTemplate(admin, { classId: nb.id, template: TPL, keys: ['imei'] })).rejects.toThrow(Invalid)
    await expect(createAttrDefsFromTemplate(admin, { classId: nb.id, template: TPL, keys: [] })).rejects.toThrow(Invalid)
  })

  it('classification 수정 권한이 없으면 패널도 추가도 없다', async () => {
    const { nb } = await laptop()
    for (const ctx of [viewer, user]) {
      await expect(getAttrTemplatePanel(ctx, nb.id)).rejects.toThrow(Forbidden)
      await expect(createAttrDefsFromTemplate(ctx, { classId: nb.id, template: TPL, keys: ['cpu'] })).rejects.toThrow(Forbidden)
    }
    expect(await prisma.attrDef.count({ where: { classId: nb.id } })).toBe(3)
  })
})
