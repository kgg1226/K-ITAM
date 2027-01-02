import { NO_PERMS } from '@/core/domain/auth/ctx'
import { describe, expect, it } from 'vitest'
import { parseCsv } from '@/core/domain/csv/parse'
import type { AssetEventRowDto, AssetShapeDto } from '@/modules/lifecycle/reads'
import {
  assetsFile, changeSummary, changesFile, costsFile, deploysFile, disposedFile, isLastMonthlyAttempt, manifestText, manualPeriods,
  periodRange, previousPeriod, retentionCutoff, type Lookup,
  changesFilterOf, changesFilterText, defaultPeriod, instantFilename, instantLoginsFile, instantManifestText, orderTargets,
  periodProblem, periodText, type InstantLookup,
  bundleFilename, rangeBounds, rangeFilename, rangeMonths, rangeProblem, rangeYears, yearRange,
  INSTANT_TARGETS, PERIOD_TARGETS, RISK_JUDGE_COLUMNS, instantRiskFile, riskOffText, instantCostsFile, instantSoftwareFile, instantUsersFile, quickPeriod,
} from './rules'

const shape = (over: Partial<AssetShapeDto> = {}): AssetShapeDto => ({
  id: 'a1', assetNo: 'NB-1', name: '노트북', classId: 'c1', serial: 'S1', model: 'T14',
  opStatus: 'IN_USE', incidentStatus: 'NONE', incidentKind: null, auditUnchecked: false, holderId: 'p1', managerId: null,
  cia: { c: 2, i: 2, a: 1 }, osProduct: 'windows', osRelease: '11', osEdition: 'pro', osDetail: null, osDetailAt: null,
  warrantyUntil: '2027-03-31', eolUntil: null, attrs: { cpu: 'i5', secret: true },
  ...over,
})

const look: Lookup = {
  classPath: (id) => (id === 'c1' ? '노트북 > 업무용' : id === 'c2' ? '모니터' : ''),
  attrLabels: (id) => (id === 'c1' ? [{ key: 'cpu', label: 'CPU' }, { key: 'secret', label: '보안 칩' }] : []),
  person: (id) => (id === 'p1' ? { name: '홍길동', orgPath: '본사 > 개발팀', title: '선임' } : id === 'p2' ? { name: '김철수', orgPath: null, title: null } : null),
  actor: (id) => (id ? '관리자' : '시스템'),
  opStatus: { IN_USE: '사용 중', IN_STOCK: '재고', DISPOSED: '폐기' },
  eventType: { REGISTER: '등록', ASSIGN: '배정', DISPOSE: '폐기', FIELD_CHANGE: '정보 수정' },
  source: { ui: '화면', system: '시스템' },
  contractCycle: { ANNUAL: '연간' },
  yes: '예', no: '아니요',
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
    const [header, row] = csv(assetsFile([shape({ managerId: 'p2', osDetail: '26100.10253', osDetailAt: '2026-12-10' })], look).text)
    expect(header).toEqual(['자산번호', '이름', '분류', '시리얼', '모델', '운영 상태', '사고 상태', '실사 미확인', '사용자', '사용자 조직',
      '사용자 직책', '관리 책임자', '기밀성', '무결성', '가용성', 'OS', 'OS 상세 버전', 'OS 상세 버전 기록일', '무상 수리 만료', '내용연수 만료', '속성'])
    // OS 상세 버전 · 기록일(13-444 · 리뷰 R-414)
    expect(row).toEqual(['NB-1', '노트북', '노트북 > 업무용', 'S1', 'T14', '사용 중', '', '', '홍길동', '본사 > 개발팀',
      '선임', '김철수', '2', '2', '1', 'windows 11 pro', '26100.10253', '2026-12-10', '2027-03-31', '', 'CPU: i5 · 보안 칩: 예'])
  })

  it('OS 열 — 수집한 에디션 값은 화면과 같은 이름으로 출력하고, 입력한 글자는 그대로다(13-450 · 리뷰 R-420)', () => {
    const [, row] = csv(assetsFile([shape({ osProduct: 'windows', osRelease: '11-24h2', osEdition: 'w' })], look).text)
    expect(row![15]).toBe('windows 11-24h2 Home · Pro')
    const [, typed] = csv(assetsFile([shape({ osProduct: 'windows', osRelease: '11', osEdition: 'pro' })], look).text)
    expect(typed![15]).toBe('windows 11 pro')
  })

  it('관리 책임자가 없으면 빈 칸이다(리뷰 R-53)', () => {
    const [, row] = csv(assetsFile([shape({ managerId: null })], look).text)
    expect(row![11]).toBe('')
  })

  it('수식으로 읽힐 이름은 작은따옴표가 붙는다', () => {
    const { text } = assetsFile([shape({ name: '=HYPERLINK("http://x","y")' })], look)
    expect(text).toContain(`"'=HYPERLINK(""http://x"",""y"")"`)
    // 다시 읽으면 가져오기가 `'` 를 뗀다(03-decisions 13-402 ④ · 리뷰 R-355)
    expect(csv(text)[1]![1]).toBe('=HYPERLINK("http://x","y")')
  })
})

describe('자산 변동 이력 — 변경된 칸', () => {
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
      id: 'k', version: 0, name: 'Sketchline', vendor: 'Sketchline Inc.', cycle: 'ANNUAL' as const, amount: '1200000.00', currency: 'KRW',
      fxAuto: false, fxRate: null, fxSource: null, startDate: '2026-01-01', endDate: '2026-12-31', months: 12, renewDate: null, autoRenew: false,
      terminatedAt: null, archivedAt: null, targets: [{ kind: 'SOFTWARE' as const, targetId: 's', name: 'Sketchline', planId: null, planName: null, label: 'Sketchline' }], paymentCount: 0, renewDays: null, previousId: null, cloudAccountId: null, renewed: false, security: null,
    }
    const f = costsFile([
      { kind: "CONTRACT" as const, contract: base, accrualKrw: '100000', accrualNote: null, paidKrw: '0' },
      { kind: "CONTRACT" as const, contract: { ...base, name: '끝난 계약', terminatedAt: '2026-06-30' }, accrualKrw: '0', accrualNote: '해지', paidKrw: '-5000' },
    ], look)
    const rows = csv(f.text)
    expect(rows[1]).toEqual(['Sketchline', 'Sketchline Inc.', 'Sketchline', '연간', '2026-01-01', '2026-12-31', '1200000', 'KRW', '', '100000', '', '0', '진행'])
    expect(rows[2]!.at(-2)).toBe('-5000') // 음수 금액에 ' 가 붙지 않는다
    expect(rows[2]!.at(-1)).toBe('해지')
  })
})

describe('배포 기록(03-flows 15 "배포 기록", 13-304 ② · 리뷰 R-258)', () => {
  it('배포가 없던 달은 파일을 넣지 않는다', () => {
    expect(deploysFile([], look)).toBeNull()
  })
  it('시각 · 커밋 40자 · PR · 버전 · 결과 · 복귀 · 실패 단계 — 화면과 같은 말, 수행자 칸은 없다', () => {
    const sha = '9f3c2e1aa0b1c2d3e4f5061728394a5b6c7d8e9f'
    const f = deploysFile([
      { at: new Date('2026-10-19T12:05:00Z'), commit: sha, pr: 131, version: '0.2.0', result: 'OK', restored: false, stage: null },
      { at: new Date('2026-10-19T02:18:00Z'), commit: sha.slice(0, 7), pr: null, version: null, result: 'FAIL', restored: true, stage: 'NGINX' },
    ], look)!
    expect(f.name).toBe('배포 기록.csv')
    expect(f.rows).toBe(2)
    const [head, ok, fail] = csv(f.text)
    expect(head).toEqual(['시각', '커밋', 'PR', '버전', '결과', '이전 버전 복귀', '실패 단계'])
    expect(ok).toEqual(['2026-10-19 21:05', sha, '131', 'v0.2.0', '성공', '아니요', ''])
    expect(fail).toEqual(['2026-10-19 11:18', sha.slice(0, 7), '', '', '실패', '예', '전환 뒤 헬스체크'])
  })
  it('목록.txt — 배포가 없던 달은 "이달 배포 없음"', () => {
    const t = manifestText({ period: '2026-10', generatedAt: new Date('2026-11-01T00:00:00Z'), origin: '자동', files: [], disposedNone: false, deploysNone: true })
    expect(t).toContain('배포 기록.csv  — 이달 배포 없음')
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
  it('사용자는 이름 · 조직 · 직책만 적는다고 적는다 — 파일의 "사용자 직책" 칸과 같은 말(03-decisions 13-176 ⑥, 리뷰 R-91 다)', () => {
    const t = manifestText({ period: '2026-10', generatedAt: new Date('2026-11-01T00:00:00Z'), origin: '자동', files: [], disposedNone: false })
    expect(t).toContain('사용자는 이름 · 조직 · 직책만 적는다. 이메일은 넣지 않는다.')
    expect(t).not.toContain('이름과 조직만')
  })
})

describe('즉시 내보내기 — 기간 칸(03-flows 15 "기간 · 파일 형식", 리뷰 62)', () => {
  it('기본값은 이번 달 1일 ~ 오늘(한국 날짜) — 한국 오전 8시 30분이면 UTC 로는 전날이어도 한국 날짜', () => {
    // 2026-11-30T23:30Z = 한국 2026-12-01 08:30 — UTC 로 자르면 11월이 된다
    expect(defaultPeriod(new Date('2026-11-30T23:30:00Z'))).toEqual({ from: '2026-12-01', to: '2026-12-01' })
    expect(defaultPeriod(new Date('2026-11-29T03:00:00Z'))).toEqual({ from: '2026-11-01', to: '2026-11-29' })
  })
  it('종료일이 시작일보다 앞서면 reversed, 빈 칸 · 없는 날은 missing, 같은 날은 된다', () => {
    expect(periodProblem({ from: '2026-11-10', to: '2026-11-09' })).toBe('reversed')
    expect(periodProblem({ from: '2026-11-10', to: '2026-11-10' })).toBeNull()
    expect(periodProblem({ from: '2026-11-01', to: '2026-11-29' })).toBeNull()
    expect(periodProblem({ from: '2026-02-30', to: '2026-03-01' })).toBe('missing')
    expect(periodProblem({ from: '', to: '2026-11-29' })).toBe('missing')
    expect(periodProblem(null)).toBe('missing')
  })
  it('기간의 글자는 yyyy/mm/dd', () => {
    expect(periodText({ from: '2026-11-01', to: '2026-11-29' })).toBe('2026/11/01 ~ 2026/11/29')
  })
  it('대상은 정한 순서로 — 자산 · 계정 · 변경 이력 · 로그인 이력 · 실사, 모르는 값은 버린다', () => {
    expect(orderTargets(['audit', 'logins', 'x', 'changes', 'assets'])).toEqual(['assets', 'changes', 'logins', 'audit'])
  })
  it('묶음 이름은 한국 날짜(리뷰 01 R-6 (나) — 한국 오전 9시 전에 전날이 되지 않는다)', () => {
    expect(instantFilename(new Date('2026-11-06T23:30:00Z'))).toBe('K-ITAM_내보내기_20261107.zip')
  })
})

describe('즉시 내보내기 — 변경 이력 화면에서 들고 온 거르기(03-decisions 13-32)', () => {
  const PERSON = '11111111-2222-4333-8444-555555555555'
  it('대상 하나는 화면과 같은 판정 — 종류 하나 · uuid 일 때만', () => {
    const f = changesFilterOf('person', PERSON)
    expect(f).toEqual({ entity: ['person'], target: { entity: 'person', entityId: PERSON, label: '임직원 한 명' } })
    expect(changesFilterText(f!)).toBe('임직원 한 명')
    // id 모양이 틀리면 대상 하나는 버리고 종류만 거른다
    expect(changesFilterOf('person', 'not-a-uuid')).toEqual({ entity: ['person'], target: null })
  })
  it('대상 종류는 용어집 표에 있는 것만 — 모르는 값은 버리고, 남은 것이 없으면 거르지 않는다', () => {
    const f = changesFilterOf(['classification', 'nope', 'app_setting'], undefined)
    expect(f!.entity.sort()).toEqual(['app_setting', 'classification'])
    expect(changesFilterText({ entity: ['classification'], target: null })).toMatch(/^대상 종류 /)
    expect(changesFilterOf(['nope'], undefined)).toBeNull()
    expect(changesFilterOf(undefined, undefined)).toBeNull()
  })
})

describe('즉시 내보내기 — 로그인 이력 파일(03-decisions 13-30)', () => {
  const ilook: InstantLookup = {
    ...look,
    login: (v) => v, checker: () => null, autoChecker: (p) => `자동(${p})`, accountStatus: {}, auditStatus: {},
    loginAccount: (userId, maskedId) => (userId === 'u1' ? '홍*동 (hon***@example.com)' : maskedId),
  }
  it('칸은 시각 · 결과 · 실패 까닭 · 계정 · IP · 기기 · 새 기기 — 등록되지 않은 아이디는 받은 가린 값 그대로, IP 는 가리지 않는다', () => {
    const f = instantLoginsFile([
      { at: '2026-11-29 09:00', result: '성공', failReason: null, userId: 'u1', maskedId: 'hon***@example.com', ip: '10.0.0.5', device: 'Chrome · macOS', newDevice: true },
      { at: '2026-11-29 08:59', result: '실패', failReason: '이메일 또는 비밀번호 오류', userId: null, maskedId: 'adm***', ip: '203.0.113.9', device: null, newDevice: false },
    ], ilook)
    const rows = csv(f.text)
    expect(rows[0]).toEqual(['시각', '결과', '실패 사유', '계정', 'IP', '기기', '새 기기'])
    expect(rows[1]).toEqual(['2026-11-29 09:00', '성공', '', '홍*동 (hon***@example.com)', '10.0.0.5', 'Chrome · macOS', '예'])
    expect(rows[2]).toEqual(['2026-11-29 08:59', '실패', '이메일 또는 비밀번호 오류', 'adm***', '203.0.113.9', '', '아니요'])
    expect(f.name).toBe('로그인 이력.csv')
  })
})

describe('즉시 내보내기 — 목록.txt', () => {
  const base = {
    generatedAt: new Date('2026-11-29T03:00:00Z'), targets: '변경 이력 · 로그인 이력', changesFilter: null,
    masked: true, dropped: ['대상', '변경 전', '변경 후'], hasLogins: true, withEmail: true,
    files: [{ name: '변경 이력.csv', rows: 2, sha256: 'cd'.repeat(32) }],
  }
  it('기간 · 뺀 칸 · 로그인 이력의 마스킹 · 이메일이 드는 파일을 적는다', () => {
    const t = instantManifestText({ ...base, period: { from: '2026-11-01', to: '2026-11-29' } })
    expect(t).toContain('기간: 2026/11/01 ~ 2026/11/29 (한국 날짜, 변경 이력 · 로그인 이력 · 비용에 적용)')
    expect(t).toContain('마스킹으로 대상 · 변경 전 · 변경 후 칸을 뺐다')
    expect(t).toContain('등록되지 않은 아이디는 마스킹 설정과 상관없이 항상 마스킹했다')
    expect(t).toContain('"이름 (이메일)"')
    expect(t).toContain('사용자는 이름 · 조직 · 직책만 적는다. 변경 이력의 수행자와 로그인 이력의 계정은 "이름 (이메일)" 로 적는다.')
  })
  it('기간이 걸리는 대상이 없으면 기간 줄이 없고, 이메일은 넣지 않는다고 적는다', () => {
    const t = instantManifestText({ ...base, targets: '자산 목록', period: null, dropped: [], hasLogins: false, withEmail: false })
    expect(t).not.toContain('기간:')
    expect(t).not.toContain('뺐다')
    expect(t).toContain('사용자는 이름 · 조직 · 직책만 적는다. 이메일은 넣지 않는다.')
    expect(t).not.toContain('이름과 조직만')
  })
  it('변경 이력 화면의 거르기를 적는다', () => {
    const t = instantManifestText({ ...base, period: { from: '2026-11-01', to: '2026-11-29' }, changesFilter: { entity: ['person'], target: { entity: 'person', entityId: 'x', label: '임직원 한 명' } } })
    expect(t).toContain('변경 이력 필터: 임직원 한 명')
  })
})

describe('즉시 내보내기 — 소프트웨어 · K-ITAM 사용자 · 비용(03-decisions 13-107 ~ 13-110, 리뷰 R-45)', () => {
  const csv = (text: string) => parseCsv(text)

  it('대상 열(핵심 자산 복구 계획 R-256 · 위험 평가 자료 R-279 는 자산 목록 바로 아래) — 기간이 걸리는 것은 변경 이력 · 로그인 이력 · 비용 · 고른 순서와 상관없이 정한 순서', () => {
    expect(INSTANT_TARGETS).toEqual(['assets', 'risk', 'accounts', 'changes', 'logins', 'audit', 'software', 'users', 'costs', 'recovery'])
    expect(orderTargets(['accounts', 'risk', 'assets'])).toEqual(['assets', 'risk', 'accounts'])
    expect(PERIOD_TARGETS).toEqual(['changes', 'logins', 'costs'])
    expect(orderTargets(['costs', 'users', 'assets', 'software'])).toEqual(['assets', 'software', 'users', 'costs'])
  })

  it('"이번 달 · 지난달 · 올해" — 한국 날짜, 해가 바뀌는 1월 · 윤년 2월', () => {
    // 한국 시각 2027-01-01 08:00 = UTC 2026-12-31 23:00 — 한국 날짜로 센다
    const jan1 = new Date('2026-12-31T23:00:00Z')
    expect(quickPeriod('thisMonth', jan1)).toEqual({ from: '2027-01-01', to: '2027-01-01' })
    expect(quickPeriod('lastMonth', jan1)).toEqual({ from: '2026-12-01', to: '2026-12-31' })
    expect(quickPeriod('thisYear', jan1)).toEqual({ from: '2027-01-01', to: '2027-01-01' })
    const mar = new Date('2028-03-15T03:00:00Z')
    expect(quickPeriod('lastMonth', mar)).toEqual({ from: '2028-02-01', to: '2028-02-29' })
    expect(quickPeriod('thisMonth', mar)).toEqual(defaultPeriod(mar))
  })

  it('소프트웨어 — 플랜 없는 줄은 시트 · 이용자가 빈 칸, 상한 없으면 "n / 무제한", 갱신일 칸은 볼 때만', () => {
    const rows = [
      { software: 'Talkbase', type: 'SaaS', plan: 'Pro', used: 2, cap: 5, users: 2, renewOn: '2026-12-31', manager: '김*원' },
      { software: 'Talkbase', type: 'SaaS', plan: 'Viewer', used: 0, cap: null, users: 3, renewOn: null, manager: '김*원' },
      { software: '위키', type: '내부 시스템', plan: null, used: null, cap: null, users: null, renewOn: null, manager: null },
    ]
    expect(csv(instantSoftwareFile(rows, true, '무제한').text)).toEqual([
      ['소프트웨어', '종류', '플랜', '시트', '사용자', '갱신일', '관리 책임자'],
      ['Talkbase', 'SaaS', 'Pro', '2 / 5', '2', '2026-12-31', '김*원'],
      ['Talkbase', 'SaaS', 'Viewer', '0 / 무제한', '3', '', '김*원'],
      ['위키', '내부 시스템', '', '', '', '', ''],
    ])
    expect(csv(instantSoftwareFile(rows, false, '무제한').text)[0]).not.toContain('갱신일')
  })

  it('K-ITAM 사용자 — 마지막 로그인은 KST 시각, 만든 날은 KST 날짜, 그룹은 " · " 로 · 가림은 넘긴 함수가 한다', () => {
    const f = instantUsersFile([
      { email: 'park@example.com', name: '박관리', title: '선임', superadmin: false, groups: ['비용', '자산 담당'], locked: false,
        lastLoginAt: new Date('2026-11-30T16:30:00Z'), createdAt: new Date('2026-01-01T15:30:00Z'),
        org: '정보보호팀', ipRestricted: true, perms: { ...NO_PERMS, asset: 3, cost: 1 }, basis: [{ kind: 'group', name: '비용' }, { kind: 'own' }, { kind: 'manager', label: 'Talkbase' }] },
    ], {
      login: (v) => (v ? `${v.slice(0, 3)}***` : v), name: (v) => `${v[0]}*`, superadmin: '최고 관리자', user: '일반 사용자', active: '사용 중', locked: '로그인 차단',
      yes: '예', areas: [{ key: 'asset', label: '자산' }, { key: 'cost', label: '비용' }, { key: 'loss', label: '보안 사고 판정' }],
      level: (n) => ['없음', '조회', '수정', '삭제'][n]!, basis: (b) => (b.kind === 'group' ? `그룹: ${b.name}` : b.kind === 'own' ? '개별 추가' : b.kind === 'manager' ? `관리 책임자: ${b.label}` : '최고 관리자'),
    })
    // 직책(13-134 · 리뷰 R-54)은 이름 뒤 — 가림 함수를 거치지 않는다(가려도 남는다)
    expect(csv(f.text)[0]!.slice(0, 3)).toEqual(['로그인 계정', '이름', '직책'])
    expect(csv(f.text)[0]!.slice(8)).toEqual(['소속', 'IP 제한 대상', '자산', '비용', '보안 사고 판정', '근거'])
    expect(csv(f.text)[1]).toEqual([
      'par***', '박*', '선임', '일반 사용자', '비용 · 자산 담당', '사용 중', '2026-12-01 01:30', '2026-01-02',
      // 소속 · 근거는 가리지 않는다(13-390 ③) — 근거는 " · " 로
      '정보보호팀', '예', '삭제', '조회', '없음', '그룹: 비용 · 개별 추가 · 관리 책임자: Talkbase',
    ])
  })

  it('비용 — 금액은 숫자 칸, 일회성은 월 환산 · 기간 합계 · 달 칸이 빈 칸 · 수식처럼 보이는 계약 이름은 따옴표 앞에 \' · 비고 칸(13-124)', () => {
    const f = instantCostsFile({ months: ['2026-12'], rows: [
      { kind: 'CONTRACT', contractId: 'c1', name: '=HYPERLINK("x")', targets: 'Notewell', startDay: '2026-12-01', endDay: '2027-11-30', amountKrw: '3360000', months: 12, monthlyKrw: '280000', periodKrw: '280000', oneTime: false, note: null, currency: 'KRW', amountOriginal: '3360000.00', byMonth: ['280000'] },
      { kind: 'CONTRACT', contractId: 'c2', name: '설치비', targets: 'Notewell', startDay: '2026-12-01', endDay: '2026-12-01', amountKrw: '900000', months: 1, monthlyKrw: null, periodKrw: null, oneTime: true, note: null, currency: 'KRW', amountOriginal: '900000.00', byMonth: [null] },
    ] }, { yes: '예', no: '아니요' })
    expect(f.text).toContain(`"'=HYPERLINK(""x"")"`)
    // 칸 이름은 13-242 로 맞췄고 순서는 그대로 — 뒤에 계약 통화 · 계약 금액(계약 통화) · 달 칸(13-165)
    expect(csv(f.text)[0]).toEqual([
      '계약', '대상', '계약 기간', '계약 금액(원화)', '계약 개월 수', '월간 비용', '기간 합계', '일회성', '비고', '계약 통화', '계약 금액(계약 통화)', '2026/12',
    ])
    // 내보낸 글자에는 수식 방지 `'` 가 있고, 다시 읽으면 가져오기가 뗀다(03-decisions 13-402 ④ · 리뷰 R-355)
    expect(f.text).toContain(`"'=HYPERLINK(""x"")"`)
    expect(csv(f.text).slice(1)).toEqual([
      ['=HYPERLINK("x")', 'Notewell', '2026-12-01 ~ 2027-11-30', '3360000', '12', '280000', '280000', '아니요', '', 'KRW', '3360000', '280000'],
      ['설치비', 'Notewell', '2026-12-01 ~ 2026-12-01', '900000', '1', '', '', '예', '', 'KRW', '900000', ''],
    ])
  })

  it('비용 — 달 칸은 기간의 달마다 하나(머리 yyyy/mm), 걸치지 않은 달은 빈 칸 · 외화 계약은 계약 통화와 원래 금액(13-165)', () => {
    const f = instantCostsFile({ months: ['2026-11', '2026-12', '2027-01'], rows: [
      { kind: 'CONTRACT', contractId: 'c4', name: 'Talkbase 월간', targets: 'Talkbase', startDay: '2026-12-01', endDay: '2027-11-30', amountKrw: '144000', months: 1, monthlyKrw: '144000', periodKrw: '288000', oneTime: false, note: null, currency: 'USD', amountOriginal: '100.50', byMonth: [null, '144000', '144000'] },
    ] }, { yes: '예', no: '아니요' })
    expect(csv(f.text)[0]!.slice(9)).toEqual(['계약 통화', '계약 금액(계약 통화)', '2026/11', '2026/12', '2027/01'])
    expect(csv(f.text)[1]!.slice(9)).toEqual(['USD', '100.5', '', '144000', '144000'])
  })

  it('비용 — 기간에 걸친 계약이 없어도 달 칸 머리는 그대로', () => {
    const f = instantCostsFile({ months: ['2026-12'], rows: [] }, { yes: '예', no: '아니요' })
    expect(csv(f.text)[0]!.at(-1)).toBe('2026/12')
    expect(f.rows).toBe(0)
  })

  it('비용 — 플랜 단가 줄은 계약 "단가 기준" · 계약 기간 · 금액 · 개월 수가 빈 칸, 덮인 계약은 월 환산 · 기간 합계 · 달 칸이 빈 칸과 "단가로 셈"(13-124)', () => {
    const f = instantCostsFile({ months: ['2026-12'], rows: [
      { kind: 'PLAN', contractId: null, name: '단가 기준', targets: 'Sketchline · Professional', startDay: null, endDay: null, amountKrw: null, months: null, monthlyKrw: '300000', periodKrw: '300000', oneTime: false, note: '시트 10시트 × ₩30,000', currency: 'KRW', amountOriginal: null, byMonth: ['300000'] },
      { kind: 'CONTRACT', contractId: 'c3', name: 'Sketchline 연간', targets: 'Sketchline', startDay: '2026-12-01', endDay: '2027-11-30', amountKrw: '3000000', months: 12, monthlyKrw: null, periodKrw: null, oneTime: false, note: '단가 기준', currency: 'KRW', amountOriginal: '3000000.00', byMonth: [null] },
    ] }, { yes: '예', no: '아니요' })
    expect(csv(f.text).slice(1)).toEqual([
      ['단가 기준', 'Sketchline · Professional', '', '', '', '300000', '300000', '아니요', '시트 10시트 × ₩30,000', 'KRW', '', '300000'],
      ['Sketchline 연간', 'Sketchline', '2026-12-01 ~ 2027-11-30', '3000000', '12', '', '', '아니요', '단가 기준', 'KRW', '3000000', ''],
    ])
  })
})

describe('즉시 내보내기 — 위험 평가 자료(03-decisions 13-327, 리뷰 R-279)', () => {
  const riskLook = {
    ...look, withIncidents: true, today: '2026-12-25', grade: (g: 1 | 2 | 3) => `${g}등급`,
    eos: (day: string, ended: boolean) => (ended ? `${day} 종료` : `지원 중 · ${day} 까지`),
    pc: { OK: '준수', FAIL: '미준수' }, cloud: { SAME: '그대로', MISSING: '목록에 없음' },
  }
  const now = (over: Partial<AssetShapeDto> = {}) => ({ ...shape(over), purchasedAt: null })
  const facts = (over: Record<string, unknown> = {}) => ({ assetId: 'a1', sharedOrgName: null, pc: null, cloud: null, incidents: 0, ...over })

  it('칸 순서 — 자동 칸 열둘 뒤 오른쪽 끝에 판단 칸 넷(위협 · 취약성 · 위험도 · 보호대책)', () => {
    const f = instantRiskFile([], riskLook)
    expect(f.name).toBe('위험 평가 자료.csv')
    expect(f.columns).toEqual([
      '자산번호', '이름', '분류', '상태', '사용 조직', '관리 책임자', 'C·I·A', '보안 등급', '보안 지원 종료', 'PC 보안', '클라우드 대조', '사고(1년)',
      '위협', '취약성', '위험도', '보호대책',
    ])
    expect(f.columns!.slice(-4)).toEqual([...RISK_JUDGE_COLUMNS])
  })

  it('값 — 값이 없는 칸은 빈칸(13-361 ③) · 조직 · 관리 책임자 이름 · CIA "3·3·3" · 등급 · 종료일 · PC 보안 · 클라우드 대조 · 사고 0 도 0 · 판단 칸 넷은 빈 칸', () => {
    const f = instantRiskFile([
      { asset: now({ cia: { c: 3, i: 3, a: 3 }, managerId: 'p2' }), facts: facts({ pc: 'FAIL', incidents: 2 }), eos: '2026-10-14' },
      { asset: now({ id: 'a2', assetNo: 'SV-1', holderId: null }), facts: facts({ assetId: 'a2', sharedOrgName: '재무팀', cloud: 'SAME' }), eos: '2027-06-30' },
      { asset: now({ id: 'a3', assetNo: 'MO-1', classId: 'c2' }), facts: facts({ assetId: 'a3' }), eos: null },
    ], riskLook)
    const [head, ...rows] = csv(f.text)
    expect(head).toHaveLength(16)
    expect(rows[0]).toEqual(['NB-1', '노트북', '노트북 > 업무용', '사용 중', '본사 > 개발팀', '김철수', '3·3·3', '1등급', '2026-10-14 종료', '미준수', '', '2', '', '', '', ''])
    expect(rows[1]!.slice(4, 12)).toEqual(['재무팀', '', '2·2·1', '2등급', '지원 중 · 2027-06-30 까지', '', '그대로', '0'])
    expect(rows[2]!.slice(8, 12)).toEqual(['', '', '', '0'])
    expect(rows.every((r) => r.slice(-4).every((v) => v === ''))).toBe(true)
  })

  it('보안 사고 조회가 없으면 사고 칸째 뺀다 — 판단 칸 넷은 그대로 끝', () => {
    const f = instantRiskFile([{ asset: now(), facts: facts({ incidents: 3 }), eos: null }], { ...riskLook, withIncidents: false })
    expect(f.columns).not.toContain('사고(1년)')
    expect(f.columns!.slice(-5)).toEqual(['클라우드 대조', ...RISK_JUDGE_COLUMNS])
    expect(csv(f.text)[1]).toHaveLength(15)
  })

  it('점수가 1~3 밖인 옛 자료는 등급 칸을 비운다(던지지 않는다)', () => {
    const f = instantRiskFile([{ asset: now({ cia: { c: 0, i: 2, a: 2 } }), facts: null, eos: null }], riskLook)
    expect(csv(f.text)[1]![7]).toBe('')
  })

  it('꺼진 연동은 목록.txt 의 그 파일 줄 아래 한 줄 — 둘 다면 한 줄로 · 켜진 연동은 적지 않음(13-361 ④)', () => {
    expect(riskOffText(true, true)).toBe('PC 보안 상태 · 클라우드 대조: 연동 꺼짐')
    expect(riskOffText(true, false)).toBe('PC 보안 상태: 연동 꺼짐')
    expect(riskOffText(false, true)).toBe('클라우드 대조: 연동 꺼짐')
    expect(riskOffText(false, false)).toBeNull()
    const m = instantManifestText({
      generatedAt: new Date('2026-12-25T00:00:00Z'), targets: '위험 평가 자료', period: null, changesFilter: null, masked: true,
      dropped: [], hasLogins: false, withEmail: false, riskOff: riskOffText(true, false),
      files: [{ name: '위험 평가 자료.csv', rows: 2, sha256: 'ab' }, { name: '자산 목록.csv', rows: 2, sha256: 'cd' }],
    }).split('\r\n')
    const at = m.findIndex((l) => l.startsWith('  위험 평가 자료.csv'))
    expect(m[at + 1]).toBe('    PC 보안 상태: 연동 꺼짐')
    expect(m[at + 2]).toMatch(/^  자산 목록\.csv/)
  })
})

describe('월별 묶음의 기간 다운로드(03-flows 15, 13-390 ② · 리뷰 R-331)', () => {
  const now = new Date('2026-12-29T03:00:00Z')
  it('범위는 3년 전 1월 ~ 이번 달', () => {
    expect(rangeBounds(now)).toEqual({ min: '2023-01', max: '2026-12' })
    expect(rangeProblem({ from: '2023-01', to: '2026-12' }, now)).toBeNull()
    expect(rangeProblem({ from: '2022-12', to: '2023-01' }, now)).toBe('outOfRange')
    expect(rangeProblem({ from: '2026-12', to: '2027-01' }, now)).toBe('outOfRange')
    expect(rangeProblem({ from: '2026-09', to: '2026-07' }, now)).toBe('reversed')
    expect(rangeProblem({ from: '2026-7', to: '2026-09' }, now)).toBe('format')
    expect(rangeProblem({ from: '2026-00', to: '2026-01' }, now)).toBe('format')
  })
  it('달 목록 · 연도 칸 · 파일 이름', () => {
    expect(rangeMonths('2025-11', '2026-02')).toEqual(['2025-11', '2025-12', '2026-01', '2026-02'])
    expect(rangeMonths('2026-03', '2026-03')).toEqual(['2026-03'])
    expect(rangeYears(['2025-02', '2026-11', '2026-01', '2022-12'], now)).toEqual([{ year: 2026, count: 2 }, { year: 2025, count: 1 }])
    expect(yearRange(2026, now)).toEqual({ from: '2026-01', to: '2026-12' })
    expect(rangeFilename('2025-12', '2026-01')).toBe('K-ITAM_월별 묶음_202512-202601.zip')
    expect(bundleFilename('2026-11')).toBe('월간 내보내기 2026-11.zip')
  })
})
