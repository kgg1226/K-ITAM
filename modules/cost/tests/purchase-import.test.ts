// 구매 정보 가져오기 판정(03-flows 14-2, 리뷰 R-192) — DB 없이 판정 표를 본다.
import { describe, expect, it } from 'vitest'
import {
  countPurchaseJudged, judgePurchaseRows, parsePurchasePrice, purchaseTemplateFilename, readPurchaseHeader, type PurchaseLookAsset,
} from '../rules'

const at = { 자산번호: 0, 구매가: 1, 취득일: 2 }
const A = (no: string, over: Partial<PurchaseLookAsset> = {}): PurchaseLookAsset => ({
  id: `id-${no}`, version: 3, assetNo: no, purchasePrice: null, purchasedAt: null, writable: true, ...over,
})
const look = (assets: PurchaseLookAsset[], linked: string[] = []) => ({ assets, contractLinked: new Set(linked), today: '2026-12-17' })

describe('구매가 칸', () => {
  it('쉼표를 걷은 0 이상 원 단위 정수만 받는다', () => {
    expect(parsePurchasePrice('1,250,000')).toBe('1250000')
    expect(parsePurchasePrice('0')).toBe('0')
    expect(parsePurchasePrice('007')).toBe('7')
    expect(parsePurchasePrice('-1')).toBeNull()
    expect(parsePurchasePrice('12.5')).toBeNull()
    expect(parsePurchasePrice('1000000000000')).toBeNull()
    expect(parsePurchasePrice('999999999999')).toBe('999999999999')
  })

  // 화면 칸과 같은 해석(13-440 ④ · 리뷰 R-401) — 수정 전에는 셋 다 오류 행이고 `1,2,3` 은 123 으로 받았다
  it('₩ · "원" · .00 을 제외하고 해석하고, 세 자리가 아닌 쉼표와 0이 아닌 소수는 오류다', () => {
    expect(parsePurchasePrice('₩1,200,000')).toBe('1200000')
    expect(parsePurchasePrice('1,200,000원')).toBe('1200000')
    expect(parsePurchasePrice('1,200,000.00')).toBe('1200000')
    expect(parsePurchasePrice('1,2,3')).toBeNull()
    expect(parsePurchasePrice('1200000.50')).toBeNull()
    expect(parsePurchasePrice('$1,200')).toBeNull()
    expect(parsePurchasePrice('-₩5,000')).toBeNull()
  })
})

describe('머리글 · 파일 이름', () => {
  it('열 순서와 상관없이 찾고, 빠진 열을 알려 준다 — 이름 열은 읽지 않는다', () => {
    expect(readPurchaseHeader(['취득일', '이름', '자산번호', '구매가'])).toEqual({ at: { 자산번호: 2, 구매가: 3, 취득일: 0 }, unknown: [] })
    // 예시 파일의 확인용 `이름` 열은 모르는 열로 알리지 않는다. 그 밖의 열은 unknown(리뷰 R-415)
    expect(readPurchaseHeader(['자산번호', '이름', '구매가', '취득일', '구매처명'])).toMatchObject({ unknown: ['구매처명'] })
    expect(readPurchaseHeader(['자산번호', '구매가'])).toEqual({ missing: ['취득일'] })
    expect(purchaseTemplateFilename('2026-12-17')).toBe('구매 정보 가져오기 예시_2026-12-17.csv')
  })

  it('머리글은 공백을 지우고 비교한다(리뷰 R-374)', () => {
    expect(readPurchaseHeader(['자산 번호', ' 구매 가', '취득 일 '])).toEqual({ at: { 자산번호: 0, 구매가: 1, 취득일: 2 }, unknown: [] })
  })
})

describe('줄 판정 — 03-flows 14-2 표', () => {
  it('다섯 결과 — 자산번호 없음 · 계약 연동 · 변경 · 그대로 · 형식 오류', () => {
    const rows = judgePurchaseRows(at, [
      ['NB-404', '1000', ''],
      ['NB-001', '1000', '2026-01-01'],
      ['NB-002', '1,000', '2026-01-01'],
      ['NB-003', '500', '2025-05-05'],
      ['NB-004', '1.5', '2026-01-01 09:00'],
    ], look([
      A('NB-001'), A('NB-002'), A('NB-003', { purchasePrice: '500', purchasedAt: '2025-05-05' }), A('NB-004'),
    ], ['id-NB-001']))
    expect(rows.map((r) => r.kind)).toEqual(['ERROR', 'CONTRACT', 'UPDATE', 'UNCHANGED', 'ERROR'])
    expect(rows[0]).toEqual({ rowNo: 2, kind: 'ERROR', reasons: ['자산번호를 찾을 수 없습니다: "NB-404"'] })
    expect(rows[2]).toEqual({ rowNo: 4, kind: 'UPDATE', assetId: 'id-NB-002', version: 3, set: { purchasePrice: '1000', purchasedAt: '2026-01-01' } })
    expect(rows[4]).toMatchObject({ kind: 'ERROR', reasons: ['구매가는 0 이상의 원 단위 정수로 입력하십시오.', '취득일은 YYYY-MM-DD 로 입력하십시오.'] })
    expect(countPurchaseJudged(rows)).toEqual({ updated: 1, unchanged: 1, contract: 1, error: 2 })
  })

  it('빈칸은 그 칸을 그대로 둔다 — 바뀐 칸만 고친다', () => {
    const [r] = judgePurchaseRows(at, [['NB-001', '', '2026-02-02']], look([A('NB-001', { purchasePrice: '900', purchasedAt: '2025-01-01' })]))
    expect(r).toMatchObject({ kind: 'UPDATE', set: { purchasePrice: '900', purchasedAt: '2026-02-02' } })
  })

  it('없는 날 · 오늘 뒤 취득일은 오류다 — 오늘은 받는다', () => {
    const rows = judgePurchaseRows(at, [
      ['NB-001', '', '2026-02-30'], ['NB-002', '', '2026-12-18'], ['NB-003', '', '2026-12-17'],
    ], look([A('NB-001'), A('NB-002'), A('NB-003')]))
    expect(rows.map((r) => (r.kind === 'ERROR' ? r.reasons : r.kind))).toEqual([
      ['취득일은 YYYY-MM-DD 로 입력하십시오.'], ['취득일 — 미래 날짜 불가'], 'UPDATE',
    ])
  })

  it('파일 안 자산번호 중복은 두 줄 모두 오류 · 자산번호 빈칸은 오류 · 읽는 칸이 모두 빈 줄은 건너뛴다', () => {
    const rows = judgePurchaseRows(at, [
      ['NB-001', '1', ''], ['', '', ''], ['NB-001', '2', ''], ['', '5', ''],
    ], look([A('NB-001')]))
    expect(rows.map((r) => [r.rowNo, r.kind])).toEqual([[2, 'ERROR'], [4, 'ERROR'], [5, 'ERROR']])
    expect(rows[0]).toMatchObject({ reasons: ['같은 자산번호가 파일에 두 번 이상 있습니다.'] })
    expect(rows[2]).toMatchObject({ reasons: ['자산번호 칸이 비어 있습니다.'] })
  })

  it('쓸 수 없는 자산(관리 책임자 판정)은 없는 자산번호와 같다 — 계약 연동보다 앞선다', () => {
    const rows = judgePurchaseRows(at, [['NB-001', '1', '']], look([A('NB-001', { writable: false })], ['id-NB-001']))
    expect(rows[0]).toMatchObject({ kind: 'ERROR', reasons: ['자산번호를 찾을 수 없습니다: "NB-001"'] })
  })

  it('계약 연동 자산에 형식 오류가 있으면 오류가 먼저다', () => {
    const rows = judgePurchaseRows(at, [['NB-001', 'abc', '']], look([A('NB-001')], ['id-NB-001']))
    expect(rows[0]!.kind).toBe('ERROR')
  })
})
