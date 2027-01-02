// 구매 정보 가져오기(03-flows 14-2, 03-decisions 13-254, 리뷰 R-192). DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
// 테스트는 층 검사의 예외라 밑자료를 prisma 와 다른 모듈의 service 로 직접 만든다.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb as clean } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { Invalid, NotFound } from '@/core/domain/errors'
import { cp949Csv } from '@/tests/cp949'
import { toCsv } from '@/core/domain/csv/write'
import { parseCsv } from '@/core/domain/csv/parse'
import { registerAsset } from '@/modules/lifecycle/service'
import {
  applyPurchaseImport, countPurchaseBlank, createContract, getPurchaseImportPreview, getPurchaseImportTemplate,
} from '../service'
import { ASSET_MANAGER, OLD_ADMIN, asCtx, asUser } from '@/tests/ctx'

/** 옛 관리자 — `cost` 삭제(수정 포함) */
const admin: Ctx = asCtx('u-pi-admin', OLD_ADMIN)
/** 자산 담당자 기본값 — `cost` 는 조회뿐 */
const assetOnly: Ctx = asCtx('u-pi-asset', ASSET_MANAGER)

const HEAD = ['자산번호', '이름', '구매가', '취득일']
const file = (rows: string[][]) => new TextEncoder().encode(toCsv(HEAD, rows))

beforeEach(clean)
afterAll(async () => { await clean(); await prisma.$disconnect() })

async function asset(name: string) {
  const { id } = await registerAsset(admin, {
    name, serial: null, classId: null, attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null,
  })
  return prisma.asset.findUniqueOrThrow({ where: { id } })
}

/** 자산 다섯 — 빈 것 둘 · 값 있는 것 하나 · 일회성 구매 계약에 걸린 것 하나 · 폐기한 것 하나 */
async function world() {
  const blank1 = await asset('빈 노트북 1')
  const blank2 = await asset('빈 노트북 2')
  const priced = await asset('값 있는 모니터')
  await prisma.asset.update({ where: { id: priced.id }, data: { purchasePrice: 300_000n, purchasedAt: new Date('2025-04-01T00:00:00.000Z') } })
  const linked = await asset('계약 노트북')
  const disposed = await asset('폐기 노트북')
  await prisma.asset.update({ where: { id: disposed.id }, data: { opStatus: 'DISPOSED' } })
  await createContract(admin, {
    vendor: null, renewDate: null, currency: 'KRW', name: '노트북 구매', cycle: 'ONETIME', amount: '1500000',
    startDate: '2026-02-01', endDate: '2029-01-31', autoRenew: false, assetIds: [linked.id],
  })
  return { blank1, blank2, priced, linked, disposed }
}

const v = async (id: string) => (await prisma.asset.findUniqueOrThrow({ where: { id } })).version

describe('구매 정보 가져오기 — 권한', () => {

  it('취득일은 다섯 종류의 가져오기와 같은 날짜 형식(03-decisions 13-402 ⑤ · 리뷰 R-355)', async () => {
    const w = await world()
    const bytes = file([
      [w.blank1.assetNo, '', '1000', '2026/1/2'],
      [w.blank2.assetNo, '', '2000', '2026-01-03 00:00'],
      [w.priced.assetNo, '', '', '2025-04-01 10:00'],
    ])
    const p = await getPurchaseImportPreview(admin, bytes)
    expect(p.counts).toEqual({ updated: 2, unchanged: 0, contract: 0, error: 1 })
    await applyPurchaseImport(admin, { bytes, fingerprint: p.fingerprint })
    const day = async (id: string) => (await prisma.asset.findUniqueOrThrow({ where: { id } })).purchasedAt?.toISOString().slice(0, 10)
    expect([await day(w.blank1.id), await day(w.blank2.id)]).toEqual(['2026-01-02', '2026-01-03'])
  })
  it('cost 수정이 없으면 미리보기 · 적용 · 예시 파일 모두 없는 것과 같다(404)', async () => {
    const w = await world()
    const rows = [[w.blank1.assetNo, '', '1000', '2026-01-02']]
    for (const ctx of [assetOnly, asUser('u-pi-user')]) {
      await expect(getPurchaseImportPreview(ctx, file(rows))).rejects.toThrow(NotFound)
      await expect(applyPurchaseImport(ctx, { bytes: file(rows), fingerprint: 'x' })).rejects.toThrow(NotFound)
      await expect(getPurchaseImportTemplate(ctx)).rejects.toThrow(NotFound)
    }
    expect((await prisma.asset.findUniqueOrThrow({ where: { id: w.blank1.id } })).purchasePrice).toBeNull()
  })
})

describe('구매 정보 가져오기 — 판정 · 적용', () => {
  it('섞인 파일 — 변경 · 그대로 · 계약 연동 · 오류, 미리보기는 저장하지 않는다', async () => {
    const w = await world()
    const rows = [
      [w.blank1.assetNo, '빈 노트북 1', '1,250,000', '2026-03-02'], // 2 변경(두 칸)
      [w.priced.assetNo, '', '300000', ''], //                           3 그대로(취득일 빈칸은 그대로)
      [w.linked.assetNo, '', '999', '2026-01-01'], //                   4 계약 연동 — 건너뜀
      ['NO-SUCH-1', '', '1000', ''], //                                  5 오류 — 자산번호 없음
      [w.blank2.assetNo, '', '12a', '2026-13-01'], //                    6 오류 — 금액 · 날짜 형식
      [w.disposed.assetNo, '', '', '2025-12-31'], //                     7 변경 — 폐기 자산도 받는다
    ]
    const before = await prisma.assetEvent.count()
    const p = await getPurchaseImportPreview(admin, file(rows))
    expect(p.counts).toEqual({ updated: 2, unchanged: 1, contract: 1, error: 2 })
    expect(p.errors).toEqual([
      { rowNo: 5, reasons: ['자산번호를 찾을 수 없습니다: "NO-SUCH-1"'] },
      { rowNo: 6, reasons: ['구매가는 0 이상의 원 단위 정수로 입력하십시오.', '취득일은 YYYY-MM-DD 로 입력하십시오.'] },
    ])
    expect(await prisma.assetEvent.count()).toBe(before)

    const r = await applyPurchaseImport(admin, { bytes: file(rows), fingerprint: p.fingerprint })
    expect(r).toEqual({ applied: true, counts: { updated: 2, unchanged: 1, contract: 1, error: 2 } })
    const b1 = await prisma.asset.findUniqueOrThrow({ where: { id: w.blank1.id } })
    expect(b1.purchasePrice?.toString()).toBe('1250000')
    expect(b1.purchasedAt?.toISOString().slice(0, 10)).toBe('2026-03-02')
    const d = await prisma.asset.findUniqueOrThrow({ where: { id: w.disposed.id } })
    expect(d.purchasePrice).toBeNull()
    expect(d.purchasedAt?.toISOString().slice(0, 10)).toBe('2025-12-31')
    // 계약 연동 · 오류 줄은 손대지 않는다
    expect((await prisma.asset.findUniqueOrThrow({ where: { id: w.linked.id } })).purchasePrice).toBeNull()
    expect((await prisma.asset.findUniqueOrThrow({ where: { id: w.blank2.id } })).purchasePrice).toBeNull()

    // 바뀐 자산마다 FIELD_CHANGE · source csv · after.via import
    const events = await prisma.assetEvent.findMany({ where: { seq: { gt: 0 }, type: 'FIELD_CHANGE' }, orderBy: { seq: 'asc' } })
    const mine = events.filter((e) => e.assetId === w.blank1.id || e.assetId === w.disposed.id)
    expect(mine).toHaveLength(2)
    for (const e of mine) {
      expect(e.source).toBe('csv')
      expect((e.after as { via?: string }).via).toBe('import')
      expect(e.actorId).toBe('u-pi-admin')
    }
  })

  it('빈칸은 기존 값을 지우지 않는다 — 구매가만 적으면 취득일은 그대로', async () => {
    const w = await world()
    const rows = [[w.priced.assetNo, '', '450000', '']]
    const p = await getPurchaseImportPreview(admin, file(rows))
    expect(p.counts).toEqual({ updated: 1, unchanged: 0, contract: 0, error: 0 })
    await applyPurchaseImport(admin, { bytes: file(rows), fingerprint: p.fingerprint })
    const a = await prisma.asset.findUniqueOrThrow({ where: { id: w.priced.id } })
    expect(a.purchasePrice?.toString()).toBe('450000')
    expect(a.purchasedAt?.toISOString().slice(0, 10)).toBe('2025-04-01')
  })

  it('미리보기 뒤 자산이 바뀌면 적용하지 않고 새 미리보기를 돌려준다', async () => {
    const w = await world()
    const rows = [[w.blank1.assetNo, '', '1000', '']]
    const p = await getPurchaseImportPreview(admin, file(rows))
    await prisma.asset.update({ where: { id: w.blank1.id }, data: { purchasePrice: 1000n, version: { increment: 1 } } })
    const r = await applyPurchaseImport(admin, { bytes: file(rows), fingerprint: p.fingerprint })
    expect(r.applied).toBe(false)
    if (!r.applied) expect(r.preview.counts).toEqual({ updated: 0, unchanged: 1, contract: 0, error: 0 })
  })

  it('미리보기 뒤 일회성 구매 계약이 걸리면 아무것도 쓰지 않고 새 미리보기(계약 연동)를 돌려준다', async () => {
    const w = await world()
    const rows = [[w.blank1.assetNo, '', '1000', ''], [w.blank2.assetNo, '', '2000', '']]
    const p = await getPurchaseImportPreview(admin, file(rows))
    const c = await prisma.contract.findFirstOrThrow({ where: { cycle: 'ONETIME' } })
    await prisma.contractTarget.create({ data: { contractId: c.id, assetId: w.blank2.id } })
    const r = await applyPurchaseImport(admin, { bytes: file(rows), fingerprint: p.fingerprint })
    expect(r.applied).toBe(false)
    if (!r.applied) expect(r.preview.counts).toEqual({ updated: 1, unchanged: 0, contract: 1, error: 0 })
    expect((await prisma.asset.findUniqueOrThrow({ where: { id: w.blank1.id } })).purchasePrice).toBeNull()
    expect(await v(w.blank1.id)).toBe(w.blank1.version)
  })

  it('엑셀의 "CSV(쉼표로 분리)" 파일(CP949) — UTF-8 파일과 같은 판정. 이름이 다른 열은 알리고, 확인용 이름 열은 알리지 않는다(13-445 · 리뷰 R-415)', async () => {
    const w = await world()
    const rows = [[w.blank1.assetNo, '빈 노트북 1', '1,250,000', '2026-03-02', '예시상사']]
    const head = [...HEAD, '구매처명']
    const p = await getPurchaseImportPreview(admin, cp949Csv(head, rows))
    expect(p).toEqual(await getPurchaseImportPreview(admin, new TextEncoder().encode(toCsv(head, rows))))
    expect(p.counts).toEqual({ updated: 1, unchanged: 0, contract: 0, error: 0 })
    expect(p.unknown).toEqual(['구매처명'])
  })

  it('파일 모양 — 머리글 열이 빠짐 · 해석할 수 없음 · 줄 없음은 미리보기 전에 막는다', async () => {
    await world()
    await expect(getPurchaseImportPreview(admin, new TextEncoder().encode(toCsv(['자산번호', '구매가'], [['A', '1']]))))
      .rejects.toThrow('머리글에 열이 빠졌습니다: 취득일')
    await expect(getPurchaseImportPreview(admin, new Uint8Array([0xff, 0xfe, 0x41]))).rejects.toThrow('CSV 파일을 읽을 수 없습니다. 엑셀에서 CSV 형식으로 다시 저장하십시오.')
    await expect(getPurchaseImportPreview(admin, new TextEncoder().encode('자산번호,구매가,취득일\n'))).rejects.toThrow(Invalid)
  })
})

describe('구매 정보 가져오기 — 예시 파일', () => {
  it('구매가와 취득일이 둘 다 빈 자산의 자산번호 · 이름을 미리 채운다 — 계약 연동 · 값 있는 자산은 넣지 않는다', async () => {
    const w = await world()
    const t = await getPurchaseImportTemplate(admin)
    expect(t.filename).toMatch(/^구매 정보 가져오기 예시_\d{4}-\d{2}-\d{2}\.csv$/)
    const table = parseCsv(t.body)
    expect(table[0]).toEqual(['자산번호', '이름', '구매가', '취득일'])
    const nos = table.slice(1).map((r) => r[0])
    expect(table.find((r) => r[0] === w.blank1.assetNo)).toEqual([w.blank1.assetNo, '빈 노트북 1', '', ''])
    expect(nos.sort()).toEqual([w.blank1.assetNo, w.blank2.assetNo, w.disposed.assetNo].sort())
    expect(await countPurchaseBlank(admin)).toBe(3)
  })

  it('예시 파일을 그대로 올리면 모두 그대로다(빈칸은 지우지 않는다)', async () => {
    await world()
    const t = await getPurchaseImportTemplate(admin)
    const p = await getPurchaseImportPreview(admin, new TextEncoder().encode(t.body))
    expect(p.counts).toEqual({ updated: 0, unchanged: 3, contract: 0, error: 0 })
  })
})
