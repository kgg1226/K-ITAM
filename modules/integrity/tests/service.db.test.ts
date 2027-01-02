// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb } from '@/tests/db/clean'
import { dayOf } from '@/core/domain/day'
import type { Ctx } from '@/core/domain/auth/ctx'
import { Conflict, Invalid, NotFound } from '@/core/domain/errors'
import { DISPOSE_NOT_IMPORTED, MEDIA_NOT_IMPORTED } from '../rules'
import { registerAsset, runAction, updateAsset } from '@/modules/lifecycle/service'
import { createPerson } from '@/modules/directory/service'
import { createAttrDef, createClass, updateClass } from '@/modules/classification/service'
import { kstToday, shiftDays } from '@/core/domain/day'
import {
  applyImport, createImport, discardImport, getImportPreview, getRevertPlan, listImports, revertImport, runImportCleanup,
} from '../service'
import { encodeCp949 } from '@/tests/cp949'
import { OLD_ADMIN, asCtx, asSuper, asUser } from '@/tests/ctx'

/** 적용 중 칸 변경을 일부러 실패시키는 스위치 — 앞 행까지 모두 되돌아가는지 본다(03-flows 14). */
const fault = vi.hoisted(() => ({ updateAfter: -1, updates: 0, failLog: false }))
vi.mock('@/core/app/asset/import', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/core/app/asset/import')>()
  return {
    ...real,
    updateImported: async (...args: Parameters<typeof real.updateImported>) => {
      fault.updates += 1
      if (fault.updateAfter >= 0 && fault.updates > fault.updateAfter) throw new Error('칸 변경 실패 (테스트가 일부러 냄)')
      return real.updateImported(...args)
    },
  }
})
vi.mock('@/core/app/record/change-log', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/core/app/record/change-log')>()
  return {
    ...real,
    writeChangeLog: async (...args: Parameters<typeof real.writeChangeLog>) => {
      if (fault.failLog) throw new Error('이력 기록 실패 (테스트가 일부러 냄)')
      return real.writeChangeLog(...args)
    },
  }
})

const admin: Ctx = asCtx('u-admin', OLD_ADMIN)
const su: Ctx = asSuper('u-su')
const user: Ctx = asUser('u-user')

beforeEach(cleanDb)
afterEach(() => { fault.updateAfter = -1; fault.updates = 0; fault.failLog = false })
afterAll(async () => { await cleanDb(); await prisma.$disconnect() })

const DAY = 86_400_000
const bytesOf = (lines: string[]) => new TextEncoder().encode(lines.join('\n'))

async function pc(name: string, serial: string | null = null) {
  const { id } = await registerAsset(admin, {
    name, serial, classId: null, attrs: {}, model: null,
    osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null,
  })
  return prisma.asset.findUniqueOrThrow({ where: { id } })
}
const assetOf = (id: string) => prisma.asset.findUniqueOrThrow({ where: { id } })
/** 자산 상세의 폐기 — 다시 적기 · 사유를 거친다(R-35). 가져오기로는 폐기하지 않는다(리뷰 51) */
const disposeAsset = (a: { id: string; assetNo: string; serial: string | null }) =>
  runAction(su, { id: a.id, action: 'DISPOSE', confirmAssetNo: a.assetNo, confirmSerial: a.serial, reason: '테스트 — 노후' })
const eventsOf = async (id: string) =>
  (await prisma.assetEvent.findMany({ where: { assetId: id }, orderBy: { occurredAt: 'asc' } }))

let seq = 0
async function person(name = '홍길동') {
  seq += 1
  return createPerson(admin, { email: `p${seq}@example.com`, name, orgId: null, jobRoleId: null })
}

async function upload(lines: string[], ctx: Ctx = admin) {
  return (await createImport(ctx, { filename: 'assets.csv', bytes: bytesOf(lines) })).id
}
async function apply(id: string, ctx: Ctx = admin) {
  const p = await getImportPreview(ctx, id)
  return applyImport(ctx, { batchId: id, version: p.batch.version })
}
const batchOf = (id: string) => prisma.importBatch.findUniqueOrThrow({ where: { id } })

describe('대조표 — 03-flows 14 의 여섯 경우', () => {
  async function six() {
    const a = await pc('둘 다 일치', 'S-A')
    const b = await pc('번호만 적음', 'S-B')
    const c = await pc('시리얼 빈 자산')
    const d = await pc('번호만 맞음', 'S-D')
    const e = await pc('시리얼만 맞음', 'S-E')
    const f = await pc('서로 다른 자산 F', 'S-F')
    const g = await pc('서로 다른 자산 G', 'S-G')
    const id = await upload([
      '자산번호,시리얼,이름',
      ',S-NEW,새 노트북', // 2 — 둘 다 신규
      `${a.assetNo},S-A,이름 바꿈 A`, // 3 — 둘 다 일치
      `${b.assetNo},,이름 바꿈 B`, // 4 — 번호만 적음
      `${c.assetNo},S-C,`, // 5 — 비어 있던 시리얼을 채움
      `${d.assetNo},S-X,`, // 6 — ASSET_NO_ONLY
      `NB-NONE,${e.serial},`, // 7 — SERIAL_ONLY
      `${f.assetNo},${g.serial},`, // 8 — DIFFERENT_ASSETS
    ])
    return { a, b, c, d, e, f, g, id }
  }

  it('미리보기가 행마다 갈린다', async () => {
    const { id } = await six()
    const p = await getImportPreview(admin, id)
    expect(p.rows.map((r) => [r.rowNo, r.kind])).toEqual([
      [2, 'NEW'], [3, 'UPDATE'], [4, 'UPDATE'], [5, 'UPDATE'], [6, 'CONFLICT'], [7, 'CONFLICT'], [8, 'CONFLICT'],
    ])
    expect(p.rows.slice(4).map((r) => r.conflict!.matchType)).toEqual(['ASSET_NO_ONLY', 'SERIAL_ONLY', 'DIFFERENT_ASSETS'])
    expect(p.rows[4]!.conflict).toMatchObject({ field: 'serial', oldValue: 'S-D', newValue: 'S-X' })
    expect(p.counts).toEqual({ created: 1, updated: 3, unchanged: 0, conflict: 3, error: 0 })
    // 미리보기는 아무것도 바꾸지 않는다
    expect(await prisma.asset.count()).toBe(7)
  })

  it('적용하면 신규·변경만 반영하고, 충돌은 건너뛰어 기록한다', async () => {
    const { a, b, c, d, e, f, g, id } = await six()
    expect(await apply(id)).toEqual({ created: 1, updated: 3, unchanged: 0, conflict: 3, error: 0 })

    expect((await assetOf(a.id)).name).toBe('이름 바꿈 A')
    expect((await assetOf(b.id)).name).toBe('이름 바꿈 B')
    expect((await assetOf(c.id)).serial).toBe('S-C')
    const created = await prisma.asset.findFirstOrThrow({ where: { serial: 'S-NEW' } })
    expect([created.name, created.opStatus]).toEqual(['새 노트북', 'IN_STOCK'])
    // 충돌 자산은 그대로
    for (const x of [d, e, f, g]) expect((await assetOf(x.id)).version).toBe(x.version)

    const conflicts = await prisma.importConflict.findMany({ where: { batchId: id }, orderBy: { rowNo: 'asc' } })
    expect(conflicts.map((x) => [x.rowNo, x.matchType, x.action])).toEqual([
      [6, 'ASSET_NO_ONLY', 'SKIPPED'], [7, 'SERIAL_ONLY', 'SKIPPED'], [8, 'DIFFERENT_ASSETS', 'SKIPPED'],
    ])
    const batch = await batchOf(id)
    expect([batch.status, batch.createdCount, batch.updatedCount, batch.conflictCount]).toEqual(['APPLIED', 1, 3, 3])
  })

  it('행마다 이력이 남고 모두 source csv 와 batchId 를 단다', async () => {
    const { a, id } = await six()
    await apply(id)
    const csvEvents = await prisma.assetEvent.findMany({ where: { batchId: id } })
    expect(csvEvents.map((x) => x.type).sort()).toEqual(['IMPORT_UPDATE', 'IMPORT_UPDATE', 'IMPORT_UPDATE', 'REGISTER'])
    expect(csvEvents.every((x) => x.source === 'csv' && x.actorId === admin.userId)).toBe(true)
    expect((await eventsOf(a.id)).at(-1)!.type).toBe('IMPORT_UPDATE')
    expect(await prisma.changeLog.findMany({ where: { entityId: id }, orderBy: { at: 'asc' }, select: { type: true } }))
      .toEqual([{ type: 'IMPORT_UPLOAD' }, { type: 'IMPORT_APPLY' }])
  })

  it('같은 값이면 변경으로 세지 않는다', async () => {
    const a = await pc('그대로', 'S-A')
    const id = await upload(['자산번호,시리얼,이름', `${a.assetNo},S-A,그대로`])
    expect(await apply(id)).toMatchObject({ unchanged: 1, updated: 0 })
    expect(await prisma.assetEvent.count({ where: { batchId: id } })).toBe(0)
  })
})

describe('신규 자산번호 — 적혀 있으면 그 번호, 비면 자동 (2026-11-07)', () => {
  it('적힌 번호로 등록하고, 빈칸이면 양식대로 발급한다', async () => {
    const id = await upload(['자산번호,시리얼,이름', 'IMP-0001,S-1,적은 번호', ',S-2,자동 번호'])
    await apply(id)
    expect((await prisma.asset.findFirstOrThrow({ where: { serial: 'S-1' } })).assetNo).toBe('IMP-0001')
    const auto = await prisma.asset.findFirstOrThrow({ where: { serial: 'S-2' } })
    expect(auto.assetNo).not.toBe('')
    expect(auto.assetNo).not.toBe('IMP-0001')
  })

  it('새 자산은 이름이 있어야 한다', async () => {
    const p = await getImportPreview(admin, await upload(['자산번호,시리얼,이름', 'IMP-0002,S-3,']))
    expect(p.rows[0]).toMatchObject({ kind: 'ERROR' })
    expect(p.rows[0]!.errors.join()).toMatch(/이름/)
  })
})

describe('가져오는 칸과 빼는 칸', () => {
  it('사고 상태·실사·CIA 열은 알리기만 하고 바꾸지 않는다', async () => {
    const a = await pc('노트북', 'S-A')
    const id = await upload(['자산번호,사고 상태,기밀성,메모,모델', `${a.assetNo},분실,3,아무거나,T14`])
    const p = await getImportPreview(admin, id)
    expect(p.ignored).toEqual([
      { where: '자산 상세에서 변경', names: ['사고 상태'] },
      { where: '할당과 직무에 따라 자동 변경', names: ['기밀성'] },
    ])
    expect(p.unknown).toEqual(['메모'])
    await apply(id)
    const after = await assetOf(a.id)
    expect([after.model, after.incidentStatus, after.ciaC, after.ciaI, after.ciaA]).toEqual(['T14', 'NONE', a.ciaC, a.ciaI, a.ciaA])
  })

  it('엑셀의 "CSV(쉼표로 분리)" 파일(CP949) — 확장 한글 이름 그대로 등록하고, 원본을 다시 읽는 적용도 같다(13-445 · 리뷰 R-415)', async () => {
    const a = await pc('노트북', 'S-A')
    const bytes = encodeCp949(['자산번호,이름,모델,사용자 조직,OS,속성', `${a.assetNo},노트북,T14,인사팀,Windows 11,`, ',똠방 노트북,X1,,,'].join('\r\n'))
    const { id } = await createImport(admin, { filename: 'assets.csv', bytes })
    const p = await getImportPreview(admin, id)
    expect(p.counts).toMatchObject({ created: 1, updated: 1 })
    expect(p.ignored).toEqual([
      { where: '임직원 정보에서 변경', names: ['사용자 조직'] },
      { where: '예시 파일의 열로 나누어 입력', names: ['OS', '속성'] },
    ])
    expect(p.unknown).toEqual([])
    await apply(id)
    expect((await assetOf(a.id)).model).toBe('T14')
    expect(await prisma.asset.count({ where: { name: '똠방 노트북' } })).toBe(1)
  })

  it('빈 칸은 바꾸지 않는다', async () => {
    const a = await pc('노트북', 'S-A')
    await updateAsset(admin, { id: a.id, version: a.version, name: '노트북', serial: 'S-A', classId: null, attrs: {}, model: 'X1', osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null })
    await apply(await upload(['자산번호,모델,이름', `${a.assetNo},,새 이름`]))
    expect([(await assetOf(a.id)).name, (await assetOf(a.id)).model]).toEqual(['새 이름', 'X1'])
  })

  it('예전 머리("보증 만료일" · "내용연수 만료일")로 만든 파일도 같은 칸으로 들어간다(13-97 · R-52)', async () => {
    const a = await pc('노트북 예전', 'S-OLD')
    const b = await pc('노트북 지금', 'S-NOW')
    await apply(await upload(['자산번호,보증 만료일,내용연수 만료일', `${a.assetNo},2027-03-31,2030-12-31`]))
    await apply(await upload(['자산번호,무상 수리 만료,내용연수 만료', `${b.assetNo},2027-03-31,2030-12-31`]))
    for (const x of [await assetOf(a.id), await assetOf(b.id)]) {
      expect([dayOf(x.warrantyUntil), dayOf(x.eolUntil)]).toEqual(['2027-03-31', '2030-12-31'])
    }
    // 이력의 칸 변경도 같다 — 머리가 달라도 같은 칸을 고쳤다
    const last = async (id: string) => (await eventsOf(id)).at(-1)!
    expect([(await last(a.id)).type, (await last(b.id)).type]).toEqual(['IMPORT_UPDATE', 'IMPORT_UPDATE'])
  })

  it('날짜 오류는 지금 이름으로 알린다 — 예전 머리로 올려도', async () => {
    const a = await pc('노트북', 'S-A')
    const p = await getImportPreview(admin, await upload(['자산번호,보증 만료일', `${a.assetNo},2026-13-01`]))
    expect(p.rows[0]!.kind).toBe('ERROR')
    expect(JSON.stringify(p.rows[0])).toContain('무상 수리 만료')
    expect(JSON.stringify(p.rows[0])).not.toContain('보증 만료일')
    // 열 이름 뒤에 조사를 붙이지 않는다 — 고정된 말 "날짜 칸" 을 앞에(03-decisions 13-171 ④, 리뷰 R-80 라 ②)
    expect(p.rows[0]!.errors).toEqual(['날짜 칸 무상 수리 만료: YYYY-MM-DD 로 입력하십시오(받은 값: 2026-13-01).'])
  })

  it('미리보기의 바뀌는 칸 — 속성은 묶음 하나가 아니라 바뀐 열쇠마다 한 줄(attrs.<열쇠>)이다(리뷰 R-80 라 ①)', async () => {
    const hw = await createClass(admin, { parentId: null, name: '하드웨어', code: 'HW' })
    await createAttrDef(admin, { classId: hw.id, key: 'maker', label: '제조사', type: 'text', required: false, options: null })
    await createAttrDef(admin, { classId: hw.id, key: 'inch', label: '크기', type: 'number', required: false, options: null })
    const { id } = await registerAsset(admin, {
      name: '모니터', serial: 'S-M', classId: hw.id, attrs: { maker: '예시전자', inch: 24 }, model: null,
      osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null,
    })
    const a = await assetOf(id)
    const p = await getImportPreview(admin, await upload([
      '자산번호,이름,속성:maker,속성:inch', `${a.assetNo},큰 모니터,예시전자,27`,
    ]))
    expect(p.rows[0]!.kind).toBe('UPDATE')
    expect(p.rows[0]!.changes).toEqual([
      { field: 'name', oldValue: '모니터', newValue: '큰 모니터' },
      { field: 'attrs.inch', oldValue: '24', newValue: '27' },
    ])
  })

  it('미리보기의 분류는 id 가 아니라 CSV 에 적는 분류 코드, 참/거짓은 예 · 아니요다(리뷰 R-82 가)', async () => {
    const nb = await createClass(admin, { parentId: null, name: '노트북', code: 'NB' })
    const mon = await createClass(admin, { parentId: null, name: '모니터', code: 'MON' })
    await createAttrDef(admin, { classId: nb.id, key: 'mdm', label: 'MDM 등록', type: 'boolean', required: false, options: null })
    const reg = async (name: string, classId: string | null, attrs: Record<string, unknown>) => assetOf((await registerAsset(admin, {
      name, serial: null, classId, attrs, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null,
    })).id)
    const moved = await reg('옮길 노트북', nb.id, { mdm: false })
    const bare = await reg('분류 없는 자산', null, {})
    const flag = await reg('MDM 노트북', nb.id, { mdm: false })
    const p = await getImportPreview(admin, await upload([
      '자산번호,분류,속성:mdm', `${moved.assetNo},MON,`, `${bare.assetNo},NB,`, `${flag.assetNo},,예`,
    ]))
    expect(p.rows.map((r) => [r.kind, r.changes])).toEqual([
      ['UPDATE', [{ field: 'classId', oldValue: 'NB', newValue: 'MON' }]],
      ['UPDATE', [{ field: 'classId', oldValue: '(빈 칸)', newValue: 'NB' }]],
      ['UPDATE', [{ field: 'attrs.mdm', oldValue: '아니요', newValue: '예' }]],
    ])
    // id 는 미리보기 어디에도 없다 — 저장 값(적용)은 그대로 id 다
    expect(JSON.stringify(p.rows)).not.toContain(nb.id)
    expect(JSON.stringify(p.rows)).not.toContain(mon.id)
  })

  it('오류 행은 적용하지 않는다 — 날짜·운영 상태·사용자·파일 안 겹침', async () => {
    const a = await pc('노트북', 'S-A')
    const id = await upload([
      '자산번호,시리얼,이름,무상 수리 만료,운영 상태,사용자',
      `${a.assetNo},,날짜 틀림,2026-13-01,,`,
      ',S-2,상태 모름,,분실,',
      ',S-3,사용자 없음,,,nobody@example.com',
      ',S-2,겹침,,,',
    ])
    const p = await getImportPreview(admin, id)
    expect(p.rows.map((r) => r.kind)).toEqual(['ERROR', 'ERROR', 'ERROR', 'ERROR'])
    expect(await apply(id)).toMatchObject({ error: 4, created: 0, updated: 0 })
    expect((await assetOf(a.id)).name).toBe('노트북')
    expect(await prisma.asset.count()).toBe(1)
  })
})

describe('운영 상태·사용자 — 전이표로 한 단계만', () => {
  it('재고 자산에 사용자를 적으면 배정하고 ASSIGN 을 남긴다', async () => {
    const a = await pc('노트북', 'S-A')
    const p = await person()
    await apply(await upload(['자산번호,운영 상태,사용자', `${a.assetNo},사용 중,${p.email}`]))
    const after = await assetOf(a.id)
    expect([after.opStatus, after.holderId]).toEqual(['IN_USE', p.id])
    const last = (await eventsOf(a.id)).at(-1)!
    expect([last.type, last.source]).toEqual(['ASSIGN', 'csv'])
  })

  it('칸도 바꾸고 상태도 옮기면 전이를 먼저, 칸 변경을 나중에 남긴다', async () => {
    const a = await pc('노트북', 'S-A')
    const p = await person()
    await apply(await upload(['자산번호,운영 상태,사용자,이름', `${a.assetNo},사용 중,${p.email},배정한 노트북`]))
    expect((await eventsOf(a.id)).slice(-2).map((e) => e.type)).toEqual(['ASSIGN', 'IMPORT_UPDATE'])
  })

  it('두 단계를 건너뛰면 오류 — 초기화를 건너뛰지 않는다', async () => {
    const a = await pc('노트북', 'S-A')
    const p = await person()
    await apply(await upload(['자산번호,사용자', `${a.assetNo},${p.email}`]))
    const id = await upload(['자산번호,운영 상태', `${a.assetNo},재고`])
    expect((await getImportPreview(admin, id)).rows[0]!.kind).toBe('ERROR')
    await apply(id)
    expect((await assetOf(a.id)).opStatus).toBe('IN_USE')
  })

  it('자산번호 영구결번(R-35) — 폐기한 자산의 번호로 들어온 행은 그 자산을 고치는 행이 되어 막힌다', async () => {
    const a = await pc('노트북', 'S-A')
    await disposeAsset(a)
    const row = (await getImportPreview(admin, await upload(['자산번호,이름', `${a.assetNo},새 노트북`]))).rows[0]!
    expect(row.kind).toBe('ERROR')
    expect(row.errors).toContain('폐기된 자산은 수정할 수 없습니다.')
    expect(await prisma.asset.count({ where: { assetNo: a.assetNo } })).toBe(1)
  })

  it('폐기는 가져오기로 하지 않는다(13-10 · R35-1 (가)) — 관리자 · 최고 관리자 모두 폐기 행은 오류이고 자산은 그대로다', async () => {
    const a = await pc('노트북', 'S-A')
    for (const [ctx, lines] of [
      [admin, ['자산번호,운영 상태', `${a.assetNo},폐기`]],
      [su, ['자산번호,운영 상태', `${a.assetNo},폐기`]],
      [su, ['자산번호,운영 상태', `${a.assetNo},DISPOSED`]],
    ] as const) {
      const id = await upload([...lines], ctx)
      const row = (await getImportPreview(ctx, id)).rows[0]!
      expect(row.kind).toBe('ERROR')
      expect(row.errors).toContain(DISPOSE_NOT_IMPORTED)
      await apply(id, ctx)
      expect((await assetOf(a.id)).opStatus).toBe('IN_STOCK')
    }
    // 이벤트도 남지 않는다 — 등록 하나뿐
    expect((await eventsOf(a.id)).map((e) => e.type)).toEqual(['REGISTER'])
  })

  it('새 자산 행에 "폐기" 를 적어도 오류 — 등록되지 않는다', async () => {
    const id = await upload(['이름,시리얼,운영 상태', '새 노트북,S-NEW,폐기'], su)
    const row = (await getImportPreview(su, id)).rows[0]!
    expect(row.kind).toBe('ERROR')
    expect(row.errors).toContain(DISPOSE_NOT_IMPORTED)
    await apply(id, su)
    expect(await prisma.asset.count({ where: { serial: 'S-NEW' } })).toBe(0)
  })

  it('이미 폐기한 자산에 "폐기" 를 다시 적거나 비워 두고 바뀌는 칸이 없으면 그대로(13-49 · 03-flows 14) — 오류가 아니다', async () => {
    const a = await pc('노트북', 'S-A')
    await disposeAsset(a)
    const before = (await eventsOf(a.id)).map((e) => e.type)
    const version = (await assetOf(a.id)).version
    const assetLogs = await prisma.changeLog.count({ where: { entityId: a.id } })
    // 내보낸 파일을 고치지 않고 다시 넣는 모양 — 이름 · 시리얼이 지금 값과 같고 상태는 "폐기" · 코드 · 빔
    for (const status of ['폐기', 'DISPOSED', '']) {
      const id = await upload(['자산번호,이름,시리얼,운영 상태', `${a.assetNo},노트북,S-A,${status}`], su)
      const p = await getImportPreview(su, id)
      const row = p.rows[0]!
      expect(row.kind).toBe('UNCHANGED')
      expect(row.errors).toEqual([])
      expect(row.action).toBeNull()
      expect(row.changes).toEqual([])
      expect(p.counts).toMatchObject({ unchanged: 1, error: 0 })
      await apply(id, su)
    }
    // 적용해도 자산은 그대로다 — 판 · 이벤트 · 그 자산의 변경 이력이 늘지 않는다(묶음 기록만 남는다)
    const after = await assetOf(a.id)
    expect(after.opStatus).toBe('DISPOSED')
    expect(after.version).toBe(version)
    expect((await eventsOf(a.id)).map((e) => e.type)).toEqual(before)
    expect(await prisma.changeLog.count({ where: { entityId: a.id } })).toBe(assetLogs)
  })

  it('폐기한 자산의 행에 바뀌는 칸이 있으면 "고칠 수 없습니다" — 상태를 "폐기" 로 적어도 같다(13-49)', async () => {
    const a = await pc('노트북', 'S-A')
    await disposeAsset(a)
    for (const status of ['폐기', '']) {
      const row = (await getImportPreview(su, await upload(['자산번호,이름,운영 상태', `${a.assetNo},새 이름,${status}`], su))).rows[0]!
      expect(row.kind).toBe('ERROR')
      expect(row.errors).toEqual(['폐기된 자산은 수정할 수 없습니다.'])
    }
    expect((await assetOf(a.id)).name).toBe('노트북')
  })

  it('폐기한 자산에 다른 상태를 적으면 오류이고 자산은 그대로다', async () => {
    const a = await pc('노트북', 'S-A')
    await disposeAsset(a)
    const id = await upload(['자산번호,운영 상태', `${a.assetNo},재고`], su)
    const row = (await getImportPreview(su, id)).rows[0]!
    expect(row.kind).toBe('ERROR')
    expect(row.errors).not.toContain(DISPOSE_NOT_IMPORTED)
    // 바뀌는 칸이 없으니 "고칠 수 없습니다" 가 아니라 상태 오류가 보인다(13-49)
    expect(row.errors).toEqual(['폐기된 자산은 상태를 변경할 수 없습니다.'])
    await apply(id, su)
    expect((await assetOf(a.id)).opStatus).toBe('DISPOSED')
  })
})

describe('적용은 한 트랜잭션 (03-flows 14 · 절대 규칙 6)', () => {
  it('적용 중 한 행이 실패하면 앞 행도, 충돌 기록도, 묶음 상태도 모두 되돌아간다', async () => {
    const a = await pc('하나', 'S-A')
    const b = await pc('둘', 'S-B')
    const d = await pc('충돌', 'S-D')
    const id = await upload([
      '자산번호,시리얼,이름',
      `${a.assetNo},,바뀐 하나`,
      `${b.assetNo},,바뀐 둘`,
      ',S-NEW,새것',
      `${d.assetNo},S-X,`,
    ])
    fault.updateAfter = 1 // 두 번째 칸 변경에서 실패
    await expect(apply(id)).rejects.toThrow(/칸 변경 실패/)
    expect((await assetOf(a.id)).name).toBe('하나')
    expect((await assetOf(b.id)).name).toBe('둘')
    expect(await prisma.asset.count({ where: { serial: 'S-NEW' } })).toBe(0)
    expect(await prisma.importConflict.count()).toBe(0)
    expect(await prisma.assetEvent.count({ where: { batchId: id } })).toBe(0)
    expect((await batchOf(id)).status).toBe('READY')
    expect(await prisma.changeLog.count({ where: { type: 'IMPORT_APPLY' } })).toBe(0)

    // 고치고 다시 누르면 된다
    fault.updateAfter = -1
    expect(await apply(id)).toMatchObject({ created: 1, updated: 2, conflict: 1 })
  })

  it('두 번 적용하지 않고, 오래된 화면의 version 으로는 적용하지 않는다', async () => {
    const a = await pc('하나', 'S-A')
    const id = await upload(['자산번호,이름', `${a.assetNo},바뀐 하나`])
    const p = await getImportPreview(admin, id)
    await expect(applyImport(admin, { batchId: id, version: p.batch.version + 1 })).rejects.toThrow(Conflict)
    expect((await assetOf(a.id)).name).toBe('하나')
    await applyImport(admin, { batchId: id, version: p.batch.version })
    await expect(applyImport(admin, { batchId: id, version: p.batch.version })).rejects.toThrow(Conflict)
  })

  it('버리면 적용할 수 없다', async () => {
    const a = await pc('하나', 'S-A')
    const id = await upload(['자산번호,이름', `${a.assetNo},바뀐 하나`])
    await discardImport(admin, { batchId: id, version: (await batchOf(id)).version })
    expect((await batchOf(id)).status).toBe('DISCARDED')
    await expect(apply(id)).rejects.toThrow(Conflict)
    expect(await prisma.changeLog.count({ where: { type: 'IMPORT_DISCARD' } })).toBe(1)
  })
})

describe('올리기', () => {
  it('원본을 FileStore 에 두고 묶음을 READY 로 만든다', async () => {
    const id = await upload(['자산번호,이름', 'X-1,하나'])
    const b = await batchOf(id)
    expect([b.status, b.rowCount, b.uploadedBy]).toEqual(['READY', 1, admin.userId])
    expect(await prisma.storedFile.count({ where: { key: b.fileKey! } })).toBe(1)
  })

  it('묶음을 만들지 못하면 올린 원본도 지운다', async () => {
    fault.failLog = true
    await expect(upload(['자산번호,이름', 'X-1,하나'])).rejects.toThrow(/이력 기록 실패/)
    expect(await prisma.importBatch.count()).toBe(0)
    expect(await prisma.storedFile.count()).toBe(0)
  })

  it('형식이 틀리면 받지 않는다 — 머리글 없음 · 해석할 수 없는 파일 · 2,000행 초과', async () => {
    await expect(upload(['모델,메모', 'T14,x'])).rejects.toThrow(Invalid)
    // 끝에 한 바이트만 남은 파일 — UTF-8 도 CP949 도 아니다(13-445 · 리뷰 R-415)
    await expect(createImport(admin, { filename: 'x.csv', bytes: new Uint8Array([0x2c, 0x0a, 0xc0]) })).rejects.toThrow(/CSV 파일을 읽을 수 없습니다/)
    const many = ['자산번호,이름', ...Array.from({ length: 2_001 }, (_, i) => `X-${i},n`)]
    await expect(upload(many)).rejects.toThrow(/2,000행/)
    expect(await prisma.importBatch.count()).toBe(0)
  })
})

describe('되돌리기 — 시스템 운영자, 칸만, 뒤에 또 바뀐 자산은 건너뜀', () => {
  it('칸을 되돌리고 REVERT 를 남긴다. 등록과 상태 전이는 되돌리지 않는다', async () => {
    const a = await pc('하나', 'S-A')
    const p = await person()
    const id = await upload(['자산번호,시리얼,이름,사용자', `${a.assetNo},,바뀐 하나,${p.email}`, ',S-NEW,새것,'])
    await apply(id)

    expect((await getRevertPlan(su, id)).revert.map((x) => x.assetId)).toEqual([a.id])
    expect(await revertImport(su, { batchId: id, version: (await batchOf(id)).version })).toEqual({ reverted: 1, skipped: 0 })
    const after = await assetOf(a.id)
    expect([after.name, after.opStatus, after.holderId]).toEqual(['하나', 'IN_USE', p.id])
    expect((await eventsOf(a.id)).at(-1)!.type).toBe('REVERT')
    expect(await prisma.asset.count({ where: { serial: 'S-NEW' } })).toBe(1)
    expect((await batchOf(id)).status).toBe('REVERTED')
    expect(await prisma.changeLog.count({ where: { type: 'IMPORT_REVERT' } })).toBe(1)
  })

  it('뒤에 또 바뀐 자산은 건너뛰고, 확인 팝업에 미리 보여 준다 (2026-11-07)', async () => {
    const a = await pc('하나', 'S-A')
    const b = await pc('둘', 'S-B')
    const id = await upload(['자산번호,이름', `${a.assetNo},바뀐 하나`, `${b.assetNo},바뀐 둘`])
    await apply(id)
    const now = await assetOf(b.id)
    await updateAsset(admin, { id: b.id, version: now.version, name: '손으로 고친 둘', serial: 'S-B', classId: null, attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null })

    const plan = await getRevertPlan(su, id)
    expect(plan.revert.map((x) => x.assetId)).toEqual([a.id])
    expect(plan.skip).toEqual([{ assetId: b.id, assetNo: b.assetNo, name: '손으로 고친 둘', reason: 'CHANGED_LATER' }])
    expect(await revertImport(su, { batchId: id, version: (await batchOf(id)).version })).toEqual({ reverted: 1, skipped: 1 })
    expect((await assetOf(a.id)).name).toBe('하나')
    expect((await assetOf(b.id)).name).toBe('손으로 고친 둘')
  })

  it('결과 줄 — 적용한 묶음은 되돌린 수가 없고, 되돌린 묶음은 실제로 되돌린 자산 수만 센다. 미리보기 · 버린 묶음은 결과가 없다(13-239)', async () => {
    const a = await pc('하나', 'S-A')
    const b = await pc('둘', 'S-B')
    const id = await upload(['자산번호,이름', `${a.assetNo},바뀐 하나`, `${b.assetNo},바뀐 둘`, ',새것'])
    expect((await getImportPreview(admin, id)).result).toBeNull()
    await apply(id)
    const applied = await getImportPreview(admin, id)
    expect(applied.result).toMatchObject({ reverted: null })
    expect(typeof applied.result!.appliedBy).toBe('string')
    expect([applied.batch.created, applied.batch.updated]).toEqual([1, 2])
    const now = await assetOf(b.id)
    await updateAsset(admin, { id: b.id, version: now.version, name: '손으로 고친 둘', serial: 'S-B', classId: null, attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null })
    await revertImport(su, { batchId: id, version: (await batchOf(id)).version })
    expect((await getImportPreview(admin, id)).result).toMatchObject({ reverted: 1 })

    const dropped = await upload(['자산번호,이름', `${a.assetNo},또 바뀐 하나`])
    await discardImport(admin, { batchId: dropped, version: (await batchOf(dropped)).version })
    expect((await getImportPreview(admin, dropped)).result).toBeNull()
  })

  it('관리자는 되돌리지 못하고, 적용 뒤 3개월이 지나면 되돌리지 않는다', async () => {
    const a = await pc('하나', 'S-A')
    const id = await upload(['자산번호,이름', `${a.assetNo},바뀐 하나`])
    await apply(id)
    const v = (await batchOf(id)).version
    await expect(revertImport(admin, { batchId: id, version: v })).rejects.toThrow(NotFound)
    expect((await listImports(admin))[0]!.revertable).toBe(false)
    expect((await listImports(su))[0]!.revertable).toBe(true)

    await prisma.importBatch.update({ where: { id }, data: { appliedAt: new Date(Date.now() - 100 * DAY) } })
    await expect(revertImport(su, { batchId: id, version: v })).rejects.toThrow(Conflict)
    expect((await assetOf(a.id)).name).toBe('바뀐 하나')
  })
})

describe('권한', () => {
  it('일반 사용자에게는 가져오기가 없는 것과 같다 — 404', async () => {
    await expect(upload(['자산번호,이름', 'X-1,하나'], user)).rejects.toThrow(NotFound)
    await expect(listImports(user)).rejects.toThrow(NotFound)
    const id = await upload(['자산번호,이름', 'X-1,하나'])
    await expect(getImportPreview(user, id)).rejects.toThrow(NotFound)
    await expect(applyImport(user, { batchId: id, version: 0 })).rejects.toThrow(NotFound)
  })
})

describe('보관 기간 정리 (매일 02:00) — 03-flows 14 "원본과 묶음의 보관"', () => {
  const after = (days: number) => new Date(Date.now() + days * DAY)

  it('1개월이 지나면 원본만 지우고, 적용하지 않은 묶음은 버린 것으로 바꾼다. 지운 기록을 남긴다', async () => {
    const a = await pc('하나', 'S-A')
    const ready = await upload(['자산번호,이름', `${a.assetNo},바뀐 하나`])
    const applied = await upload(['자산번호,시리얼', `${a.assetNo},S-X`]) // 충돌 하나
    await apply(applied)
    const keys = [(await batchOf(ready)).fileKey!, (await batchOf(applied)).fileKey!]

    expect(await runImportCleanup(after(20))).toEqual({ files: 0, batches: 0 })
    expect(await runImportCleanup(after(32))).toEqual({ files: 2, batches: 0 })
    expect(await prisma.storedFile.count({ where: { key: { in: keys } } })).toBe(0)
    expect([(await batchOf(ready)).status, (await batchOf(ready)).fileKey]).toEqual(['DISCARDED', null])
    expect([(await batchOf(applied)).status, (await batchOf(applied)).fileKey]).toEqual(['APPLIED', null])

    const purges = await prisma.changeLog.findMany({ where: { type: 'IMPORT_PURGE' } })
    expect(purges).toHaveLength(2)
    expect(purges.every((p) => p.source === 'system' && p.actorId === null)).toBe(true)

    // 적용한 묶음은 원본 없이도 충돌 기록을 보여 준다
    const p = await getImportPreview(admin, applied)
    expect([p.batch.hasOriginal, p.conflicts.length, p.rows.length]).toEqual([false, 1, 0])
    await expect(apply(ready)).rejects.toThrow(Conflict)

    expect(await runImportCleanup(after(33))).toEqual({ files: 0, batches: 0 })
  })

  it('묶음·충돌은 적용 뒤 3개월에 지운다 — 올린 시각이 아니라 적용 시각으로 센다', async () => {
    const a = await pc('하나', 'S-A')
    const id = await upload(['자산번호,시리얼,이름', `${a.assetNo},,바뀐 하나`, `NB-NONE,S-A,`])
    // 20일 전에 올려 두고 오늘 적용한 묶음
    await prisma.importBatch.update({ where: { id }, data: { uploadedAt: new Date(Date.now() - 20 * DAY) } })
    await apply(id)

    // 올린 뒤로는 3개월이 지났지만 적용 뒤로는 아직 — 남는다
    expect((await runImportCleanup(after(80))).batches).toBe(0)
    expect(await prisma.importBatch.count({ where: { id } })).toBe(1)

    expect((await runImportCleanup(after(95))).batches).toBe(1)
    expect(await prisma.importBatch.count({ where: { id } })).toBe(0)
    expect(await prisma.importConflict.count({ where: { batchId: id } })).toBe(0)
    // 자산 이력은 3년 — 묶음을 지워도 남는다
    expect(await prisma.assetEvent.count({ where: { batchId: id } })).toBe(1)
    expect(await prisma.changeLog.count({ where: { type: 'IMPORT_PURGE', entityId: id, action: 'DELETE' } })).toBe(1)
  })
})

describe('보조저장매체 배정은 가져오기로 하지 않는다(03-decisions 13-260 · 리뷰 R-198)', () => {
  /** 대분류 "저장매체"(표시) 아래 "USB 메모리" — 하위가 물려받는다. 따로 "노트북"(표시 없음) */
  async function setup() {
    const top = await createClass(admin, { parentId: null, name: '저장매체', code: 'SM' })
    await updateClass(admin, { id: top.id, version: top.version, removableMedia: true })
    const usb = await createClass(admin, { parentId: top.id, name: 'USB 메모리', code: 'USB' })
    const nb = await createClass(admin, { parentId: null, name: '노트북', code: 'NB' })
    const { id } = await registerAsset(admin, {
      name: '보안 USB 32GB', serial: 'S-USB', classId: usb.id, attrs: {}, model: null,
      osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null,
    })
    return { top, usb, nb, media: await assetOf(id), holder: await person('한지우'), other: await person('서도윤') }
  }
  const lend = (assetId: string, holderId: string, approverId: string) =>
    runAction(admin, { id: assetId, action: 'ASSIGN', holderId, loan: { approverId, reason: '외부 교육 자료 옮김', dueAt: shiftDays(kstToday(), 40) } })

  it('매체 자산에 사용자를 적은 행은 오류 — 원장 · 이력 그대로', async () => {
    const s = await setup()
    const id = await upload(['자산번호,운영 상태,사용자', `${s.media.assetNo},사용 중,${s.holder.email}`])
    const row = (await getImportPreview(admin, id)).rows[0]!
    expect(row.kind).toBe('ERROR')
    expect(row.errors).toEqual([MEDIA_NOT_IMPORTED])
    expect(await apply(id)).toMatchObject({ error: 1, updated: 0 })
    const after = await assetOf(s.media.id)
    expect([after.opStatus, after.holderId, after.loanDueAt]).toEqual(['IN_STOCK', null, null])
    expect((await eventsOf(s.media.id)).map((e) => e.type)).toEqual(['REGISTER'])
  })

  it('신규 행도 매체 분류에 사용자를 적으면 오류 — 재고로도 등록하지 않는다. 표시 없는 분류는 그대로 배정된다', async () => {
    const s = await setup()
    const id = await upload([
      '이름,시리얼,분류,사용자',
      `새 USB,S-NEW-USB,USB,${s.holder.email}`,
      `새 노트북,S-NEW-NB,NB,${s.holder.email}`,
    ])
    const rows = (await getImportPreview(admin, id)).rows
    expect(rows.map((r) => r.kind)).toEqual(['ERROR', 'NEW'])
    expect(rows[0]!.errors).toEqual([MEDIA_NOT_IMPORTED])
    await apply(id)
    expect(await prisma.asset.count({ where: { serial: 'S-NEW-USB' } })).toBe(0)
    expect((await prisma.asset.findFirstOrThrow({ where: { serial: 'S-NEW-NB' } })).holderId).toBe(s.holder.id)
  })

  it('지금 사용자와 같은 사람을 적은 행은 그대로(UNCHANGED) — 대여 칸도 그대로', async () => {
    const s = await setup()
    await lend(s.media.id, s.holder.id, s.other.id)
    const before = await assetOf(s.media.id)
    const id = await upload(['자산번호,운영 상태,사용자', `${s.media.assetNo},사용 중,${s.holder.email}`])
    expect((await getImportPreview(admin, id)).rows[0]!.kind).toBe('UNCHANGED')
    await apply(id)
    const after = await assetOf(s.media.id)
    expect([after.version, after.loanDueAt, after.loanApproverId]).toEqual([before.version, before.loanDueAt, s.other.id])
  })

  it('회수 행(초기화 필요)은 가져오기로 되고, 화면 회수와 같은 동작으로 대여 칸을 지운다 — 이력 RETURN(csv)', async () => {
    const s = await setup()
    await lend(s.media.id, s.holder.id, s.other.id)
    expect((await assetOf(s.media.id)).loanDueAt).not.toBeNull()
    const id = await upload(['자산번호,운영 상태', `${s.media.assetNo},초기화 필요`])
    const row = (await getImportPreview(admin, id)).rows[0]!
    expect([row.kind, row.errors]).toEqual(['UPDATE', []])
    await apply(id)
    const after = await assetOf(s.media.id)
    expect([after.opStatus, after.loanApproverId, after.loanReason, after.loanDueAt]).toEqual(['WIPE_REQUIRED', null, null, null])
    const last = (await eventsOf(s.media.id)).at(-1)!
    expect([last.type, last.source]).toEqual(['RETURN', 'csv'])
  })

  it('미리보기 뒤 분류에 보조저장매체 표시를 켜면 적용 때 다시 판정해 오류로 바뀐다', async () => {
    const s = await setup()
    const { id: laptopId } = await registerAsset(admin, {
      name: 'Novabook 14', serial: 'S-NB', classId: s.nb.id, attrs: {}, model: null,
      osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null,
    })
    const laptop = await assetOf(laptopId)
    const id = await upload(['자산번호,운영 상태,사용자', `${laptop.assetNo},사용 중,${s.holder.email}`])
    const p = await getImportPreview(admin, id)
    expect(p.rows[0]!.kind).toBe('UPDATE')
    const nb = await prisma.classification.findUniqueOrThrow({ where: { id: s.nb.id } })
    await updateClass(admin, { id: nb.id, version: nb.version, removableMedia: true })
    expect(await applyImport(admin, { batchId: id, version: p.batch.version })).toMatchObject({ error: 1, updated: 0 })
    expect((await assetOf(laptopId)).holderId).toBeNull()
  })
})
