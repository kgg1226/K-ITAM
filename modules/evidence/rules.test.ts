import { describe, expect, it } from 'vitest'
import { parseCsv } from '@/core/domain/csv/parse'
import type { AssetEventRowDto, AssetShapeDto } from '@/modules/lifecycle/reads'
import {
  assetsFile, changeSummary, changesFile, costsFile, disposedFile, isLastMonthlyAttempt, manifestText, manualPeriods,
  periodRange, previousPeriod, retentionCutoff, type Lookup,
} from './rules'

const shape = (over: Partial<AssetShapeDto> = {}): AssetShapeDto => ({
  id: 'a1', assetNo: 'NB-1', name: '노트북', classId: 'c1', serial: 'S1', model: 'T14',
  opStatus: 'IN_USE', incidentStatus: 'NONE', auditUnchecked: false, holderId: 'p1',
  cia: { c: 2, i: 2, a: 1 }, osProduct: 'windows', osRelease: '11', osEdition: 'pro',
  warrantyUntil: '2027-03-31', eolUntil: null, attrs: { cpu: 'i5', secret: true },
  ...over,
})

const look: Lookup = {
  classPath: (id) => (id === 'c1' ? '노트북 > 업무용' : id === 'c2' ? '모니터' : ''),
  attrLabels: (id) => (id === 'c1' ? [{ key: 'cpu', label: 'CPU' }, { key: 'secret', label: '보안 칩' }] : []),
  person: (id) => (id === 'p1' ? { name: '홍길동', orgPath: '본사 > 개발팀' } : id === 'p2' ? { name: '김철수', orgPath: null } : null),
  actor: (id) => (id ? '관리자' : '시스템'),
  opStatus: { IN_USE: '사용 중', IN_STOCK: '재고', DISPOSED: '폐기' },
  incidentStatus: { NONE: '', LOST: '분실' },
  eventType: { REGISTER: '등록', ASSIGN: '배정', DISPOSE: '폐기', FIELD_CHANGE: '정보 수정' },
  source: { ui: '화면', system: '시스템' },
  contractCycle: { ANNUAL: '연간' },
  yes: '예', no: '아니오',
}

const csv = (text: string) => parseCsv(text)

describe('기간 — 03-flows 15', () => {
  it('지난달은 한국 달력이다 — 한국 12월 1일 08:30 은 UTC 로 11월 30일', () => {
    expect(previousPeriod(new Date('2026-11-30T23:30:00Z'))).toBe('2026-11')
    expect(previousPeriod(new Date('2026-12-31T15:30:00Z'))).toBe('2026-12') // 한국 2027-01-01 00:30
  })

  it('달의 범위는 한국 1일 00:00 부터 다음 달 1일 00:00 전까지', () => {
    const r = periodRange('2026-10')
    expect([r.from.toISOString(), r.to.toISOString()]).toEqual(['2026-09-30T15:00:00.000Z', '2026-10-31T15:00:00.000Z'])
  })

  it('수동 생성은 지난 12개월 중 묶음이 없는 달 — 이번 달은 없다', () => {
    const now = new Date('2026-11-08T03:00:00Z')
    const got = manualPeriods(now, new Set(['2026-10', '2026-08']))
    expect(got[0]).toBe('2026-09')
    expect(got).not.toContain('2026-11')
    expect(got).not.toContain('2026-10')
    expect(got).toHaveLength(10)
    expect(got.at(-1)).toBe('2025-11')
  })

  it('재시도는 09:30 이 마지막이다', () => {
    expect(isLastMonthlyAttempt(new Date('2026-11-01T00:20:00Z'))).toBe(false) // 09:20 KST
    expect(isLastMonthlyAttempt(new Date('2026-11-01T00:30:00Z'))).toBe(true)  // 09:30 KST
  })

  it('보관 기한은 5년 전', () => {
    expect(retentionCutoff(new Date('2031-11-08T00:00:00Z')).toISOString()).toBe('2026-11-08T00:00:00.000Z')
  })
})

describe('자산 현황 — 사용자는 이름·조직만', () => {
  it('칸이 03-flows 15 의 순서이고 속성은 정의 순서로 한 칸', () => {
    const [header, row] = csv(assetsFile([shape()], look).text)
    expect(header).toEqual(['자산번호', '이름', '분류', '시리얼', '모델', '운영 상태', '사고 상태', '실사 미확인', '사용자', '사용자 조직',
      '기밀성', '무결성', '가용성', 'OS', '보증 만료일', '내용연수 만료일', '속성'])
    expect(row).toEqual(['NB-1', '노트북', '노트북 > 업무용', 'S1', 'T14', '사용 중', '', '', '홍길동', '본사 > 개발팀',
      '2', '2', '1', 'windows 11 pro', '2027-03-31', '', 'CPU: i5 · 보안 칩: 예'])
  })

  it('수식으로 읽힐 이름은 작은따옴표가 붙는다', () => {
    const [, row] = csv(assetsFile([shape({ name: '=HYPERLINK("http://x","y")' })], look).text)
    expect(row![1]).toBe(`'=HYPERLINK("http://x","y")`)
  })
})

describe('자산 변동 이력 — 바뀐 칸', () => {
  const ev = (over: Partial<AssetEventRowDto>): AssetEventRowDto => ({
    at: new Date('2026-10-15T01:00:00Z'), assetId: 'a1', type: 'ASSIGN',
    before: shape({ holderId: null, opStatus: 'IN_STOCK' }), after: shape(), actorId: 'u1', source: 'ui', note: null, ...over,
  })

  it('사용자는 이름, 상태는 화면 이름으로 전 → 후', () => {
    expect(changeSummary(ev({}), look)).toBe('운영 상태: 재고 → 사용 중 · 사용자: (빈 칸) → 홍길동')
  })

  it('자산번호가 바뀌면 옛 번호가 바뀐 칸에 남는다 — 증적에서 옛 번호로 찾는다(03-flows "자산번호를 바꿀 때")', () => {
    const e = ev({ type: 'ASSET_NO_CHANGE', before: shape({ assetNo: 'GEN-2026-0001' }), after: shape({ assetNo: 'NB-2026-0042' }) })
    expect(changeSummary(e, look)).toBe('자산번호: GEN-2026-0001 → NB-2026-0042')
    expect(changesFile([e], look).text).toContain('GEN-2026-0001')
  })

  it('등록은 한 마디, 같은 값은 적지 않는다', () => {
    expect(changeSummary(ev({ type: 'REGISTER', before: null }), look)).toBe('등록')
    expect(changeSummary(ev({ before: shape(), after: shape() }), look)).toBe('')
  })

  it('폐기가 없으면 파일을 넣지 않는다', () => {
    expect(disposedFile([ev({})], look)).toBeNull()
    const f = disposedFile([ev({ type: 'DISPOSE', note: '노후' })], look)!
    expect(csv(f.text)[1]).toEqual(['2026-10-15 10:00', 'NB-1', '노트북', '노트북 > 업무용', 'S1', 'T14', '노후', '관리자'])
  })
})

describe('계약·비용', () => {
  it('금액은 숫자 칸, 상태는 해지·보관·진행', () => {
    const base = {
      id: 'k', version: 0, name: 'Figma', vendor: 'Figma Inc.', cycle: 'ANNUAL' as const, amount: '1200000.00', currency: 'KRW',
      fxAuto: false, fxRate: null, fxSource: null, startDate: '2026-01-01', endDate: '2026-12-31', months: 12, renewDate: null, autoRenew: false,
      terminatedAt: null, archivedAt: null, targets: [{ kind: 'SOFTWARE' as const, targetId: 's', name: 'Figma', planId: null, planName: null, label: 'Figma' }], paymentCount: 0, renewDays: null,
    }
    const f = costsFile([
      { contract: base, accrualKrw: '100000', accrualNote: null, paidKrw: '0' },
      { contract: { ...base, name: '끝난 계약', terminatedAt: '2026-06-30' }, accrualKrw: '0', accrualNote: '해지', paidKrw: '-5000' },
    ], look)
    const rows = csv(f.text)
    expect(rows[1]).toEqual(['Figma', 'Figma Inc.', 'Figma', '연간', '2026-01-01', '2026-12-31', '1200000', 'KRW', '', '100000', '', '0', '진행'])
    expect(rows[2]!.at(-2)).toBe('-5000') // 음수 금액에 ' 가 붙지 않는다
    expect(rows[2]!.at(-1)).toBe('해지')
  })
})

describe('목록.txt', () => {
  it('기간·파일별 행 수와 해시, 폐기가 없으면 그 사실을 적는다', () => {
    const t = manifestText({
      period: '2026-10', generatedAt: new Date('2026-11-01T00:00:00Z'), origin: '자동',
      files: [{ name: '자산 현황.csv', rows: 3, sha256: 'ab'.repeat(32) }], disposedNone: true,
    })
    expect(t).toContain('기간: 2026-10 (2026-10-01 00:00 ~ 2026-11-01 00:00 전, KST)')
    expect(t).toContain('만든 시각: 2026-11-01 09:00 KST')
    expect(t).toContain(`자산 현황.csv  3행  sha256 ${'ab'.repeat(32)}`)
    expect(t).toContain('폐기 자산.csv  — 이달 폐기 없음')
  })
})
