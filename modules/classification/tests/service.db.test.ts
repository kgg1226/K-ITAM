// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb as clean } from '@/tests/db/clean'
import { listChanges, listChangesForExport, type ChangeFilter } from '@/core/app/record/change-log'
import type { Ctx } from '@/core/domain/auth/ctx'
import { Conflict, Forbidden, Invalid } from '@/core/domain/errors'
import {
  createAttrDef, createClass, deleteClass, getAssetNoPreview, listAttrDefs, listClassTree, updateClass,
} from '../service'
import { OLD_ADMIN, asCtx, asUser } from '@/tests/ctx'

/** 즉시 내보내기의 변경 이력 칸 · 줄을 한 글자로 — 들어 있는 값만 본다(파일 모양은 evidence 테스트가 본다) */
async function exportText(ctx: Parameters<typeof listChangesForExport>[0], f: ChangeFilter = {}, mask = false): Promise<string> {
  // 내보내기 창구는 기간의 두 끝을 요구한다(리뷰 63) — 이 테스트들은 넓은 기간으로 부른다
  const r = await listChangesForExport(ctx, { from: '2000-01-01', to: '2099-12-31', ...f, limit: 50_000 }, { mask })
  return [r.header, ...r.rows].map((row) => row.join(',')).join('\n')
}

const admin: Ctx = asCtx('u-admin', OLD_ADMIN)
const user: Ctx = asUser('u-user')

beforeEach(async () => {
  // CASCADE 를 쓰지 않는다. asset.class_id FK 때문에 asset·asset_event·attachment 까지 비워진다.
  await prisma.changeLog.deleteMany()
  await prisma.attrDef.deleteMany()
  await prisma.classification.deleteMany()
})

afterAll(async () => {
  // CASCADE 를 쓰지 않는다. asset.class_id FK 때문에 asset·asset_event·attachment 까지 비워진다.
  await prisma.changeLog.deleteMany()
  await prisma.attrDef.deleteMany()
  await prisma.classification.deleteMany()
  await prisma.$disconnect()
})

describe('인가', () => {
  it('USER 는 분류를 만들 수 없다', async () => {
    await expect(createClass(user, { parentId: null, name: '노트북', code: 'NB' }))
      .rejects.toThrow(Forbidden)
  })

  it('USER 도 조회는 된다 — 자산 등록 화면이 읽어야 한다', async () => {
    await createClass(admin, { parentId: null, name: '노트북', code: 'NB' })
    expect(await listClassTree(user)).toHaveLength(1)
  })
})

describe('다음 번호 미리보기(U-12e)', () => {
  it('지금 일련번호 + 1 을 보이고, 몇 번을 읽어도 카운터를 올리지 않는다', async () => {
    const before = await prisma.appSetting.findUnique({ where: { id: 1 }, select: { assetNoSeq: true } })
    const want = (before?.assetNoSeq ?? 0) + 1
    expect((await getAssetNoPreview(user)).nextSeq).toBe(want)
    expect((await getAssetNoPreview(user)).nextSeq).toBe(want)
    const after = await prisma.appSetting.findUnique({ where: { id: 1 }, select: { assetNoSeq: true } })
    expect(after?.assetNoSeq ?? null).toBe(before?.assetNoSeq ?? null)
  })
})

describe('트리', () => {
  it('3단계까지만 만들 수 있다', async () => {
    const a = await createClass(admin, { parentId: null, name: '대', code: 'AA' })
    const b = await createClass(admin, { parentId: a.id, name: '중', code: 'BB' })
    const c = await createClass(admin, { parentId: b.id, name: '소', code: 'CC' })
    expect([a.level, b.level, c.level]).toEqual([1, 2, 3])
    await expect(createClass(admin, { parentId: c.id, name: '세', code: 'DD' }))
      .rejects.toThrow(Conflict)
  })

  it('코드는 트리 전체에서 유일하다 — 자산번호에 들어가기 때문', async () => {
    await createClass(admin, { parentId: null, name: '노트북', code: 'NB' })
    await expect(createClass(admin, { parentId: null, name: '넷북', code: 'NB' }))
      .rejects.toThrow(Conflict)
  })
})

describe('삭제 보호', () => {
  it('하위 분류가 있으면 지울 수 없다', async () => {
    const a = await createClass(admin, { parentId: null, name: '대', code: 'AA' })
    await createClass(admin, { parentId: a.id, name: '중', code: 'BB' })
    await expect(deleteClass(admin, a.id)).rejects.toThrow(Conflict)
  })

  it('그 분류를 쓰는 자산이 있으면 지울 수 없다', async () => {
    const a = await createClass(admin, { parentId: null, name: '대', code: 'AA' })
    await prisma.asset.create({
      data: { assetNo: 'T-DEL-1', name: '테스트', classId: a.id },
    })
    await expect(deleteClass(admin, a.id)).rejects.toThrow(Conflict)
    await prisma.asset.deleteMany({ where: { assetNo: 'T-DEL-1' } })
  })

  it('딸린 속성 정의는 분류와 함께 지워진다', async () => {
    const a = await createClass(admin, { parentId: null, name: '대', code: 'AA' })
    await createAttrDef(admin, {
      classId: a.id, key: 'ram', label: '램', type: 'text', required: false, options: null,
    })
    await deleteClass(admin, a.id, { confirmed: true })
    expect(await prisma.attrDef.count()).toBe(0)
  })
})

describe('속성 상속', () => {
  it('중분류에 정의한 속성이 소분류 조회에 나온다', async () => {
    const a = await createClass(admin, { parentId: null, name: '대', code: 'AA' })
    const b = await createClass(admin, { parentId: a.id, name: '중', code: 'BB' })
    const c = await createClass(admin, { parentId: b.id, name: '소', code: 'CC' })

    await createAttrDef(admin, {
      classId: b.id, key: 'ram', label: '램', type: 'text', required: false, options: null,
    })
    await createAttrDef(admin, {
      classId: c.id, key: 'ssd', label: 'SSD', type: 'number', required: true, options: null,
    })

    const defs = await listAttrDefs(admin, c.id)
    expect(defs.map((d) => d.key).sort()).toEqual(['ram', 'ssd'])
    expect(defs.find((d) => d.key === 'ram')!.inherited).toBe(true)
    expect(defs.find((d) => d.key === 'ssd')!.inherited).toBe(false)
  })
})

describe('낙관적 잠금', () => {
  it('그 사이 남이 고쳤으면 저장이 막힌다', async () => {
    const a = await createClass(admin, { parentId: null, name: '대', code: 'AA' })
    await updateClass(admin, { id: a.id, version: 0, name: '먼저' })
    await expect(updateClass(admin, { id: a.id, version: 0, name: '나중' }))
      .rejects.toThrow(Conflict)
  })
})

describe('변경 이력', () => {
  it('분류를 만들면 CLASS_CREATE 가 같은 트랜잭션에서 남는다', async () => {
    const a = await createClass(admin, { parentId: null, name: '노트북', code: 'NB' })
    const logs = await prisma.changeLog.findMany({ where: { entityId: a.id } })
    expect(logs).toHaveLength(1)
    expect(logs[0].type).toBe('CLASS_CREATE')
    expect(logs[0].label).toBe('노트북 (NB)')
    expect(logs[0].actorId).toBe(admin.userId)
    expect(logs[0].before).toBeNull()
    expect(logs[0].after).not.toBeNull()
  })

  it('수정 이력에 전후 값이 모두 남는다', async () => {
    const a = await createClass(admin, { parentId: null, name: '노트북', code: 'NB' })
    await updateClass(admin, { id: a.id, version: 0, name: '랩톱' })
    const log = await prisma.changeLog.findFirst({
      where: { entityId: a.id, type: 'CLASS_UPDATE' },
    })
    expect((log!.before as { name: string }).name).toBe('노트북')
    expect((log!.after as { name: string }).name).toBe('랩톱')
  })

  it('변경이 막히면 이력도 남지 않는다', async () => {
    const a = await createClass(admin, { parentId: null, name: '대', code: 'AA' })
    await createClass(admin, { parentId: a.id, name: '중', code: 'BB' })
    await expect(deleteClass(admin, a.id)).rejects.toThrow(Conflict)
    const logs = await prisma.changeLog.findMany({ where: { type: 'CLASS_DELETE' } })
    expect(logs).toHaveLength(0)
  })

  it('낙관적 잠금 충돌이면 이력도 남지 않는다', async () => {
    const a = await createClass(admin, { parentId: null, name: '대', code: 'AA' })
    await updateClass(admin, { id: a.id, version: 0, name: '먼저' })
    await expect(updateClass(admin, { id: a.id, version: 0, name: '나중' })).rejects.toThrow(Conflict)
    const logs = await prisma.changeLog.findMany({ where: { entityId: a.id, type: 'CLASS_UPDATE' } })
    expect(logs).toHaveLength(1)
  })

  it('대상 하나만 거르기 — 종류가 하나일 때 그 대상 id 의 줄만, 내보내기도 같은 조건(03-decisions 13-24)', async () => {
    const a = await createClass(admin, { parentId: null, name: '노트북', code: 'NB' })
    const b = await createClass(admin, { parentId: null, name: '모니터', code: 'MN' })
    await updateClass(admin, { id: a.id, version: 0, name: '랩톱' })
    const only = await listChanges(admin, { entity: ['classification'], entityId: a.id })
    expect(only.map((r) => r.label)).toHaveLength(2)
    expect(await listChanges(admin, { entity: 'classification', entityId: b.id })).toHaveLength(1)
    // 종류가 여럿이면 id 는 뜻이 없다 — 거르지 않는다
    expect(await listChanges(admin, { entity: ['classification', 'attr_def'], entityId: a.id })).toHaveLength(3)
    const csv = await exportText(admin, { entity: 'classification', entityId: b.id })
    expect(csv).toContain('모니터')
    expect(csv).not.toContain('랩톱')
  })

  it('USER 는 이력을 볼 수 없다', async () => {
    await expect(listChanges(user)).rejects.toThrow(Forbidden)
  })

  it('목록에는 전후 값이 담기지 않는다', async () => {
    await createClass(admin, { parentId: null, name: '노트북', code: 'NB' })
    const rows = await listChanges(admin)
    expect(rows).toHaveLength(1)
    expect(Object.keys(rows[0])).not.toContain('before')
    expect(rows[0].hasDetail).toBe(true)
  })

  it('내보내기(마스킹 끔)에는 전후 값이 들어가고, 가림을 켜면 대상 · 변경 전 · 변경 후 칸이 없다(03-decisions 13-31)', async () => {
    const a = await createClass(admin, { parentId: null, name: '노트북', code: 'NB' })
    await updateClass(admin, { id: a.id, version: 0, name: '랩톱' })
    const csv = await exportText(admin)
    expect(csv).toContain('변경 전')
    expect(csv).toContain('노트북')
    expect(csv).toContain('랩톱')
    const masked = await listChangesForExport(admin, { from: '2000-01-01', to: '2099-12-31', limit: 10 }, { mask: true })
    expect(masked.header).toEqual(['시각', '작업명', '내용', '코드', '대상 종류', '동작', '수행자', '출처'])
    expect(masked.dropped).toEqual(['대상', '변경 전', '변경 후'])
    expect(JSON.stringify(masked.rows)).not.toMatch(/노트북|랩톱/)
    await expect(listChangesForExport(user, { from: '2000-01-01', to: '2099-12-31', limit: 10 }, { mask: true })).rejects.toThrow(Forbidden)
    // 기간의 두 끝이 다 맞지 않으면 전부를 돌려주지 않고 거부한다(리뷰 63)
    for (const bad of [{}, { from: '2026-11-01' }, { from: '2026-02-30', to: '2026-03-01' }]) {
      await expect(listChangesForExport(admin, { ...bad, limit: 10 }, { mask: false })).rejects.toThrow(Invalid)
    }
  })
})
