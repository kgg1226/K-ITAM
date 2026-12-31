// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
// 내보낸 자산 목록을 다시 가져올 때(03-flows 14 "내보낸 파일을 다시 가져올 때", 03-decisions 13-402 · 리뷰 R-355)
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { toCsv } from '@/core/domain/csv/write'
import { maskName } from '@/core/domain/mask'
import { registerAsset, runAction } from '@/modules/lifecycle/service'
import { createPerson } from '@/modules/directory/service'
import { createAttrDef, createClass } from '@/modules/classification/service'
import { applyImport, createImport, getImportPreview } from '../service'
import { ROUNDTRIP } from '../rules'
import { OLD_ADMIN, asCtx } from '@/tests/ctx'

const admin: Ctx = asCtx('u-rt-admin', OLD_ADMIN)

beforeEach(cleanDb)
afterAll(async () => { await cleanDb(); await prisma.$disconnect() })

/** 내보내기와 같은 꼴(UTF-8 BOM · 따옴표 · 수식 방지 `'`)로 만든다 */
const file = (head: string[], rows: string[][]) => new TextEncoder().encode(toCsv(head, rows))
async function upload(bytes: Uint8Array) {
  return (await createImport(admin, { filename: 'assets.csv', bytes })).id
}
async function apply(id: string) {
  const p = await getImportPreview(admin, id)
  return applyImport(admin, { batchId: id, version: p.batch.version })
}

async function world() {
  const it = await createClass(admin, { parentId: null, name: 'IT 장비', code: 'IT' })
  const nb = await createClass(admin, { parentId: it.id, name: '노트북', code: 'NB' })
  await createAttrDef(admin, { classId: nb.id, key: 'tag', label: '관리 태그', type: 'text', required: false, options: null })
  const hong = await createPerson(admin, { email: 'gildong.hong@example.com', name: '홍길동', orgId: null, jobRoleId: null })
  const reg = (name: string, serial: string | null, attrs: Record<string, unknown> = {}, model: string | null = null) => registerAsset(admin, {
    name, serial, classId: nb.id, attrs, model, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null,
  })
  const a1 = await reg('노트북 A-01', '356938035643809', { tag: '202612310001' }, '-20 예시 모델')
  const a2 = await reg('노트북 A-02', '00482913', { tag: '007' })
  await runAction(admin, { id: a1.id, action: 'ASSIGN', holderId: hong.id })
  const rows = await prisma.asset.findMany({ where: { id: { in: [a1.id, a2.id] } }, orderBy: { name: 'asc' } })
  return { nb, hong, a1: rows[0]!, a2: rows[1]! }
}

const HEAD = ['자산번호', '이름', '분류', '시리얼', '모델', '운영 상태', '사용자', '무상 수리 만료', '속성:tag']

describe('내보낸 자산 목록을 다시 가져올 때 — 03-decisions 13-402', () => {
  it('분류 경로 · 사용자 이름(마스킹 적용 · 해제) · 수식 방지 기호 · 날짜 형식 — 수정하지 않은 파일은 모두 그대로', async () => {
    const w = await world()
    for (const holder of ['홍길동', maskName('홍길동')!]) {
      const id = await upload(file(HEAD, [
        [w.a1.assetNo, '노트북 A-01', 'IT 장비 > 노트북', '356938035643809', '-20 예시 모델', '사용 중', holder, '', '202612310001'],
        [w.a2.assetNo, '노트북 A-02', 'IT 장비 › 노트북', '00482913', '', '재고', '', '', '007'],
      ]))
      const p = await getImportPreview(admin, id)
      expect(p.counts).toEqual({ created: 0, updated: 0, unchanged: 2, conflict: 0, error: 0 })
      expect(p.rows.flatMap((r) => r.notes)).toEqual([])
    }
  })

  it('기존 자산 — 지수 표기 · 앞자리 0 칸은 유지하고 알리며, 나머지 칸만 변경하고 이력에 유지한 칸이 없다', async () => {
    const w = await world()
    const id = await upload(file(HEAD, [
      [w.a1.assetNo, '노트북 A-01', 'NB', '3.56938E+14', '-20 예시 모델', '', '', '2027/7/2', '2.02612E+11'],
      [w.a2.assetNo, '노트북 A-02 수정', 'NB', '482913', '', '', '', '2027-07-03 00:00', '7'],
    ]))
    const p = await getImportPreview(admin, id)
    expect(p.counts).toEqual({ created: 0, updated: 2, unchanged: 0, conflict: 0, error: 0 })
    const [r1, r2] = p.rows
    expect(r1!.notes).toEqual([ROUNDTRIP.keptExponent('시리얼'), ROUNDTRIP.keptExponent('속성:tag')])
    expect(r1!.changes.map((c) => c.field)).toEqual(['warrantyUntil'])
    expect(r2!.notes).toEqual([ROUNDTRIP.keptZeros('시리얼'), ROUNDTRIP.keptZeros('속성:tag')])
    expect(r2!.changes.map((c) => c.field).sort()).toEqual(['name', 'warrantyUntil'])

    await apply(id)
    const after1 = await prisma.asset.findUniqueOrThrow({ where: { id: w.a1.id } })
    const after2 = await prisma.asset.findUniqueOrThrow({ where: { id: w.a2.id } })
    expect([after1.serial, (after1.attrs as Record<string, unknown>).tag, after1.warrantyUntil?.toISOString().slice(0, 10)]).toEqual(['356938035643809', '202612310001', '2027-07-02'])
    expect([after2.serial, (after2.attrs as Record<string, unknown>).tag, after2.name, after2.warrantyUntil?.toISOString().slice(0, 10)]).toEqual(['00482913', '007', '노트북 A-02 수정', '2027-07-03'])
    // 이력에는 바뀐 칸만 — 시리얼 · 속성은 앞뒤가 같다
    const ev = await prisma.assetEvent.findFirstOrThrow({ where: { assetId: w.a1.id, type: 'IMPORT_UPDATE' } })
    const before = ev.before as Record<string, unknown>
    const afterEv = ev.after as Record<string, unknown>
    expect(afterEv.serial).toBe(before.serial)
    expect(afterEv.attrs).toEqual(before.attrs)
    const logs = await prisma.changeLog.findMany({ where: { entity: 'asset', entityId: w.a1.id, type: 'IMPORT_UPDATE' } })
    for (const l of logs) expect(JSON.stringify(l.after)).not.toContain('E+')
  })

  it('신규 자산 — 지수 표기 시리얼 · 속성은 오류이고 저장되지 않는다. 앞자리 0은 받은 값으로 등록', async () => {
    await world()
    const before = await prisma.asset.count()
    const id = await upload(file(HEAD, [
      ['', '새 노트북 1', 'NB', '3.56938E+14', '', '', '', '', ''],
      ['', '새 노트북 2', 'NB', 'SN-NEW-2', '', '', '', '', '2.02612E+11'],
      ['', '새 노트북 3', 'NB', '482914', '', '', '', '', ''],
    ]))
    const p = await getImportPreview(admin, id)
    expect(p.counts).toEqual({ created: 1, updated: 0, unchanged: 0, conflict: 0, error: 2 })
    expect(p.rows[0]!.errors).toEqual([ROUNDTRIP.exponent('시리얼', '3.56938E+14')])
    expect(p.rows[1]!.errors).toEqual([ROUNDTRIP.exponent('속성:tag', '2.02612E+11')])
    await apply(id)
    expect(await prisma.asset.count()).toBe(before + 1)
    expect(await prisma.asset.count({ where: { serial: { contains: 'E+' } } })).toBe(0)
  })

  it('시리얼만 있는 행의 지수 표기는 대조할 수 없어 오류다', async () => {
    await world()
    const id = await upload(file(['시리얼', '모델'], [['3.56938E+14', '새 모델']]))
    const p = await getImportPreview(admin, id)
    expect(p.counts.error).toBe(1)
    expect(p.rows[0]!.errors).toContain(ROUNDTRIP.exponent('시리얼', '3.56938E+14'))
  })

  it('사용자 · 분류 · 운영 상태 오류 문구 — 열 이름: 이유(받은 값: …)', async () => {
    const w = await world()
    await createClass(admin, { parentId: null, name: '사무용품', code: 'OF' })
    const of = await prisma.classification.findFirstOrThrow({ where: { code: 'OF' } })
    await createClass(admin, { parentId: of.id, name: '모니터', code: 'MNA' })
    // 같은 경로의 최하위 분류 둘 — 화면은 같은 이름의 형제를 막지만 예전 자료 · 직접 입력으로 생길 수 있다
    const of2 = await prisma.classification.create({ data: { parentId: null, level: 1, name: '사무용품', code: 'OFB', order: 9 } })
    await createClass(admin, { parentId: of2.id, name: '모니터', code: 'MNB' })
    const id = await upload(file(HEAD, [
      [w.a1.assetNo, '', '', '', '', '', '김철수', '', ''],
      [w.a2.assetNo, '', '', '', '', '', '홍길동', '', ''],
      [w.a2.assetNo.replace(/\d+$/, '9999'), '새 자산', 'IT 장비', '', '', '', '', '', ''],
      ['', '새 자산 2', '사무용품 > 모니터', '', '', '', '', '', ''],
      ['', '새 자산 3', '', '', '', '사용', 'nobody@example.com', '', ''],
    ]))
    const p = await getImportPreview(admin, id)
    expect(p.rows.map((r) => r.errors)).toEqual([
      [ROUNDTRIP.holderName('김철수')],
      // 지금 사용자가 없는 자산의 이름 — 이름으로 사람을 찾지 않는다
      [ROUNDTRIP.holderName('홍길동')],
      [ROUNDTRIP.classMissing('IT 장비')],
      [ROUNDTRIP.classDup('사무용품 > 모니터')],
      [ROUNDTRIP.opStatus('사용'), ROUNDTRIP.holderMissing('nobody@example.com')],
    ])
  })
})
