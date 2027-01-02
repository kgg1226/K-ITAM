// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
// 엑셀 · 구글 시트에서 저장한 대장 — docs/flows/integrity.md 14 "날짜 형식" · "수식 오류 값" · "열 이름이 비어 있는 열은 제외한다" · 14-1 고용형태,
// 03-decisions 13-455 · 리뷰 R-423. 자산 · 임직원 · 교육 이수 · 구매 정보 가져오기의 미리보기와 적용이 같은 판정인지 본다(원격 접속 기록은
// modules/ip-guard/tests/access-location.db.test.ts).
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { toCsv } from '@/core/domain/csv/write'
import { sheetErrorText } from '@/core/domain/csv/sheet-error'
import { registerAsset } from '@/modules/lifecycle/service'
import { applyImport, createImport, getImportPreview } from '@/modules/integrity/service'
import {
  applyPeopleImport, applyTrainingImport, createJobRole, createOrg, createPerson, getPeopleImportPreview, getTrainingImportPreview,
} from '@/modules/directory/service'
import { applyPurchaseImport, getPurchaseImportPreview } from '@/modules/cost/service'
import { OLD_ADMIN, asCtx } from '@/tests/ctx'

const admin: Ctx = asCtx('u-sheet-admin', OLD_ADMIN)
const utf8 = (head: string[], rows: string[][]) => new TextEncoder().encode(toCsv(head, rows))

beforeEach(cleanDb)
afterAll(async () => { await cleanDb(); await prisma.$disconnect() })

async function asset(name: string) {
  const { id } = await registerAsset(admin, {
    name, serial: null, classId: null, attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null,
  })
  return prisma.asset.findUniqueOrThrow({ where: { id } })
}
const day = (d: Date | null) => d?.toISOString().slice(0, 10) ?? null

describe('자산 — 한국어 날짜 · 수식 오류 값 · 이름이 없는 열', () => {
  it('미리보기와 적용이 같은 판정이다. 오류 값의 행은 기존 자산도 변경하지 않는다', async () => {
    const a = await asset('회의실 노트북')
    const b = await asset('예비 모니터')
    // 엑셀이 서식만 남은 오른쪽 열까지 저장한 빈 이름 두 개 — 한 열에만 값이 있다
    const head = ['자산번호', '이름', '무상 수리 만료', '내용연수 만료', '', '']
    const rows = [
      [a.assetNo, '회의실 노트북', '2026. 12. 1', '2029년 3월 31일 토요일', '', ''],
      [b.assetNo, '#N/A', '2026-12-01 오전 12:00', '', '메모', ''],
      ['', '#3 회의실 모니터', '20261201', '', '', ''],
    ]
    const bytes = utf8(head, rows)
    const id = (await createImport(admin, { filename: 'ledger.csv', bytes })).id
    const p = await getImportPreview(admin, id)
    expect(p.counts).toEqual({ created: 1, updated: 1, unchanged: 0, conflict: 0, error: 1 })
    expect(p.unknown).toEqual([{ letter: 'E' }])
    expect(p.rows.find((r) => r.rowNo === 3)!.errors).toEqual([sheetErrorText('이름', '#N/A')])

    await applyImport(admin, { batchId: id, version: p.batch.version })
    const after = await prisma.asset.findMany({ orderBy: { assetNo: 'asc' } })
    const got = (no: string) => after.find((x) => x.assetNo === no)!
    expect([day(got(a.assetNo).warrantyUntil), day(got(a.assetNo).eolUntil)]).toEqual(['2026-12-01', '2029-03-31'])
    expect([got(b.assetNo).name, day(got(b.assetNo).warrantyUntil)]).toEqual(['예비 모니터', null])
    expect(after.find((x) => x.name === '#3 회의실 모니터')).toMatchObject({ warrantyUntil: new Date('2026-12-01T00:00:00.000Z') })
  })
})

describe('임직원 · 교육 이수 · 구매 정보', () => {
  it('임직원 — 고용형태 "외부 인력" · 한국어 종료예정일 · 수식 오류 값. 미리보기와 적용이 같다', async () => {
    const hq = await createOrg(admin, { parentId: null, name: '본사' })
    await createOrg(admin, { parentId: hq.id, name: '운영팀' })
    await createJobRole(admin, { name: '운영 담당', cia: { c: 2, i: 2, a: 1 } })
    const head = ['이름', '이메일', '조직', '직책', '직무', '고용형태', '소속업체', '종료예정일', '']
    const rows = [
      ['가상인', 'ext.kim@example.com', '운영팀', '', '운영 담당', '외부 인력', '예시파트너스', '2027. 6. 30.', ''],
      ['나가상', 'ext.na@example.com', '운영팀', '#REF!', '운영 담당', '외부', '예시파트너스', '2027년 6월 30일', ''],
      ['다가상', 'staff.da@example.com', '운영팀', '', '운영 담당', '임직원', '', '', '비고'],
    ]
    const bytes = utf8(head, rows)
    const p = await getPeopleImportPreview(admin, bytes)
    expect(p.counts).toEqual({ created: 2, updated: 0, unchanged: 0, error: 1 })
    expect(p.errors).toEqual([{ rowNo: 3, reasons: [sheetErrorText('직책', '#REF!')] }])
    expect(p.unknown).toEqual([{ letter: 'I' }])
    const r = await applyPeopleImport(admin, { bytes, fingerprint: p.fingerprint })
    expect(r).toMatchObject({ applied: true, counts: p.counts })
    const ext = await prisma.person.findUniqueOrThrow({ where: { email: 'ext.kim@example.com' } })
    expect([ext.employment, ext.vendor, day(ext.endsOn)]).toEqual(['EXTERNAL', '예시파트너스', '2027-06-30'])
    expect(await prisma.person.count({ where: { email: 'ext.na@example.com' } })).toBe(0)
  })

  it('교육 이수 — 구글 시트의 온점 날짜를 이수일로, 이메일의 수식 오류 값은 미등록이 아니라 오류', async () => {
    await createPerson(admin, { email: 'haneul@example.com', name: '가하늘', orgId: null, jobRoleId: null })
    const head = ['이메일', '이수일']
    const bytes = utf8(head, [['haneul@example.com', '2026. 11. 3.'], ['#N/A', '2026. 11. 3.']])
    const p = await getTrainingImportPreview(admin, bytes)
    expect(p.counts).toEqual({ done: 1, unknown: 0, error: 1 })
    expect(p.errors).toEqual([{ rowNo: 3, reasons: [sheetErrorText('이메일', '#N/A')] }])
    const r = await applyTrainingImport(admin, { bytes, fingerprint: p.fingerprint })
    expect(r).toMatchObject({ applied: true })
    const done = await prisma.trainingCompletion.findMany({ select: { completedOn: true } })
    expect(done.map((d) => day(d.completedOn))).toEqual(['2026-11-03'])
  })

  it('구매 정보 — 엑셀의 한국어 취득일, 구매가의 수식 오류 값은 그 행만 오류', async () => {
    const x = await asset('구매 노트북')
    const y = await asset('구매 모니터')
    const head = ['자산번호', '이름', '구매가', '취득일']
    const bytes = utf8(head, [[x.assetNo, '', '1200000', '2026년 1월 2일'], [y.assetNo, '', '#VALUE!', '2026. 1. 2']])
    const p = await getPurchaseImportPreview(admin, bytes)
    expect(p.counts).toEqual({ updated: 1, unchanged: 0, contract: 0, error: 1 })
    expect(p.errors).toEqual([{ rowNo: 3, reasons: [sheetErrorText('구매가', '#VALUE!')] }])
    await applyPurchaseImport(admin, { bytes, fingerprint: p.fingerprint })
    const [gx, gy] = await Promise.all([x, y].map((a) => prisma.asset.findUniqueOrThrow({ where: { id: a.id } })))
    expect([gx!.purchasePrice, day(gx!.purchasedAt)]).toEqual([1200000n, '2026-01-02'])
    expect([gy!.purchasePrice, gy!.purchasedAt]).toEqual([null, null])
  })
})
