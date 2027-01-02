// 월간 내보내기의 판단과 파일 모양(03-flows 15). DB 를 모른다 — 읽은 것을 받아 글자로 만든다.

import { toCsv, type CsvCell } from '@/core/domain/csv/write'
import { incidentEventName, incidentTag, osEditionText } from '@/core/locales/ko'
import { isOsEdition } from '@/core/domain/os-name'
import { MONTH_RE, kstDayOf, kstMonthStart, kstPeriod, kstStamp, kstToday, periodProblem, shiftPeriod } from '@/core/domain/day'
import { pickMany, type QueryValue } from '@/core/domain/multi-filter'
import { CHANGE_ENTITY_WORDS, CHANGE_ENUM_WORDS, changeEntityWord } from '@/core/domain/change-words'
import { changeTarget, type ChangeTarget } from '@/core/domain/change-target'
import type { AssetEventRowDto, AssetNowDto, AssetShapeDto, RecoveryExportRow, RiskFactsDto } from '@/modules/lifecycle/reads'
import { securityGrade } from '@/core/domain/security-grade'
import type { FeatureId } from '@/core/domain/features'
import type { CostExportDto, MonthlyCostDto } from '@/modules/cost/reads'
import type { AccountExportRowDto } from '@/modules/account/reads'
import type { AuditExportDto } from '@/modules/inventory-audit/reads'
import type { LoginLogExportDto } from '@/modules/ip-guard/reads'
import type { ChangeExportFile } from '@/core/app/record/change-log'
import type { LedgerUserRow } from '@/core/app/access/ledger-users'
import type { DeployRow } from '@/core/app/record/deploy-record'

/** 묶음 안의 파일 이름(03-flows 15 의 표). */
export const FILES = {
  assets: '자산 현황.csv',
  changes: '자산 변동 이력.csv',
  disposed: '폐기 자산.csv',
  costs: '계약·비용.csv',
  // 운영 배포 기록(2026-12-22, 03-decisions 13-304 ② · 리뷰 R-258) — 배포가 있던 달에만
  deploys: '배포 기록.csv',
  manifest: '목록.txt',
} as const

/** 보관 5년(03-flows 15 "보관과 파기"). */
export const RETENTION_YEARS = 5
/** 수동 생성으로 고를 수 있는 지난 달 수. */
export const MANUAL_MONTHS = 12

// ── 기간 ─────────────────────────────────────────────

/** 지금 만들 묶음의 달 — 한국 달력의 지난달. */
export function previousPeriod(now: Date): string {
  return shiftPeriod(kstPeriod(now), -1)
}

/** 그 달의 [시작, 끝). 끝은 다음 달 1일 00:00(KST) — 말일 24:00 이다. */
export function periodRange(period: string): { from: Date; to: Date } {
  return { from: kstMonthStart(period), to: kstMonthStart(shiftPeriod(period, 1)) }
}

/** 수동으로 만들 수 있는 달 — 지난 12개월 중 아직 묶음이 없는 달. 이번 달은 말일이 오지 않았다. */
export function manualPeriods(now: Date, existing: Set<string>): string[] {
  const cur = kstPeriod(now)
  const out: string[] = []
  for (let i = 1; i <= MANUAL_MONTHS; i++) {
    const p = shiftPeriod(cur, -i)
    if (!existing.has(p)) out.push(p)
  }
  return out
}

// ── 월별 묶음의 기간 다운로드(03-flows 15 "월별 묶음의 기간 다운로드", 13-390 ② · 리뷰 R-331) ──

/** 기간 다운로드로 고를 수 있는 해 — 올해부터 3년 전까지. 그보다 오래된 묶음은 달별 버튼으로 받는다 */
export const RANGE_YEARS_BACK = 3

/** 고를 수 있는 달의 범위 — 3년 전 1월부터 이번 달까지(이번 달은 묶음이 아직 없을 뿐 고를 수는 있다) */
export function rangeBounds(now: Date): { min: string; max: string } {
  const cur = kstPeriod(now)
  return { min: `${Number(cur.slice(0, 4)) - RANGE_YEARS_BACK}-01`, max: cur }
}

export type RangeProblem = 'format' | 'reversed' | 'outOfRange'

/** 서버와 화면이 같은 판정을 한다 — 형식 · 순서 · 범위. 벗어나면 서버는 400 */
export function rangeProblem(r: { from: string; to: string }, now: Date): RangeProblem | null {
  if (!MONTH_RE.test(r.from) || !MONTH_RE.test(r.to)) return 'format'
  // 순서는 다른 기간 칸과 같은 판정 하나(13-425 · 리뷰 R-382)
  if (periodProblem(r) === 'reversed') return 'reversed'
  const { min, max } = rangeBounds(now)
  if (r.from < min || r.to > max) return 'outOfRange'
  return null
}

/** 기간 안의 달 — 시작 달부터 끝 달까지(둘 다 포함) */
export function rangeMonths(from: string, to: string): string[] {
  const out: string[] = []
  for (let p = from; p <= to; p = shiftPeriod(p, 1)) out.push(p)
  return out
}

/** 연도 선택 칸 — 올해부터 3년 전까지 중 묶음이 있는 해만, 최근 해부터. 수는 그 해에 받을 수 있는 묶음 수 */
export function rangeYears(periods: readonly string[], now: Date): { year: number; count: number }[] {
  const { min, max } = rangeBounds(now)
  const counts = new Map<number, number>()
  for (const p of periods) if (p >= min && p <= max) counts.set(Number(p.slice(0, 4)), (counts.get(Number(p.slice(0, 4))) ?? 0) + 1)
  return [...counts].map(([year, count]) => ({ year, count })).sort((a, b) => b.year - a.year)
}

/** 연 단위 기간 — 그 해 1월 ~ 12월(이번 해는 이번 달까지) */
export function yearRange(year: number, now: Date): { from: string; to: string } {
  const { max } = rangeBounds(now)
  const to = `${year}-12`
  return { from: `${year}-01`, to: to > max ? max : to }
}

/** 기간 다운로드 파일 이름 — 실제로 담은 첫 달 · 마지막 달 */
export function rangeFilename(first: string, last: string): string {
  return `K-ITAM_월별 묶음_${first.replace('-', '')}-${last.replace('-', '')}.zip`
}

/** 묶음 하나의 파일 이름 — 달별 다운로드와 같다(기간 다운로드의 zip 안 이름도 이것) */
export function bundleFilename(period: string): string {
  return `월간 내보내기 ${period}.zip`
}

/** 1일 09:00·09:10·09:20·09:30 중 마지막인가 — 이때도 실패하면 알린다(05-operations). */
export function isLastMonthlyAttempt(now: Date): boolean {
  return new Date(now.getTime() + 9 * 3_600_000).getUTCMinutes() >= 30
}

/** 보관 기한 — 이보다 먼저 만든 묶음을 지운다. */
export function retentionCutoff(now: Date): Date {
  const d = new Date(now)
  d.setUTCFullYear(d.getUTCFullYear() - RETENTION_YEARS)
  return d
}

// ── 이름 찾기 — 부르는 쪽이 원장에서 읽어 넘긴다 ──────────

export type Lookup = {
  classPath: (id: string | null) => string
  attrLabels: (classId: string | null) => { key: string; label: string }[]
  person: (id: string | null) => { name: string; orgPath: string | null; title?: string | null } | null
  actor: (id: string | null) => string
  opStatus: Record<string, string>
  eventType: Record<string, string>
  source: Record<string, string>
  contractCycle: Record<string, string>
  yes: string
  no: string
}

const os = (a: AssetShapeDto) => [a.osProduct, a.osRelease, a.osEdition].filter(Boolean).join(' ')

/**
 * 자산 현황 · 자산 목록의 "OS" 열(13-450 · 리뷰 R-420) — 에디션이 수집한 값(`w` 등)이면 화면과 같은 이름("Home · Pro")으로 출력한다.
 * 저장된 글자는 그대로다. CSV 가져오기 · 내보내기의 "OS 에디션" 열은 왕복을 위해 저장된 값을 유지한다
 */
const osColumn = (a: AssetShapeDto) =>
  [a.osProduct, a.osRelease, a.osEdition && isOsEdition(a.osEdition) ? osEditionText[a.osEdition] : a.osEdition].filter(Boolean).join(' ')

/** 속성 칸 하나 — 분류의 속성 정의 순서대로 `라벨: 값`. 정의에 없는 열쇠는 뒤에 열쇠 이름으로. */
export function attrsText(a: AssetShapeDto, look: Lookup): string {
  const defs = look.attrLabels(a.classId)
  const seen = new Set<string>()
  const parts: string[] = []
  const val = (v: unknown) => (typeof v === 'boolean' ? (v ? look.yes : look.no) : String(v))
  for (const d of defs) {
    seen.add(d.key)
    const v = a.attrs[d.key]
    if (v !== undefined && v !== null && v !== '') parts.push(`${d.label}: ${val(v)}`)
  }
  for (const [k, v] of Object.entries(a.attrs)) {
    if (!seen.has(k) && v !== undefined && v !== null && v !== '') parts.push(`${k}: ${val(v)}`)
  }
  return parts.join(' · ')
}

// ── 파일 넷 ──────────────────────────────────────────

/** 묶음 안의 CSV 하나. `columns` 는 즉시 내보내기의 "포함 항목"(화면의 생성 결과)이 쓴다 */
export type CsvFile = { name: string; text: string; rows: number; columns?: string[] }

/**
 * 자산 현황의 칸 — 월간 `자산 현황.csv` 와 즉시 내보내기 `자산 목록.csv` 가 같이 쓴다(두 길의 칸이 어긋나지 않게).
 * 끝나는 날 두 칸은 지금 이름이다(03-decisions 13-97) — CSV 가져오기가 같은 머리로 받는다.
 */
const ASSET_HEADER = ['자산번호', '이름', '분류', '시리얼', '모델', '운영 상태', '사고 상태', '실사 미확인', '사용자', '사용자 조직',
  '사용자 직책', '관리 책임자', '기밀성', '무결성', '가용성', 'OS', 'OS 상세 버전', 'OS 상세 버전 기록일', '무상 수리 만료', '내용연수 만료', '속성']

function assetRow(a: AssetShapeDto, look: Lookup): CsvCell[] {
  const p = look.person(a.holderId)
  return [
    a.assetNo, a.name, look.classPath(a.classId), a.serial, a.model,
    look.opStatus[a.opStatus] ?? a.opStatus, incidentTag(a.incidentStatus, a.incidentKind) || null,
    a.auditUnchecked ? look.yes : null, p?.name ?? null, p?.orgPath ?? null,
    // 사용자 직책(03-decisions 13-134 · 리뷰 R-54) — 가림을 켜도 남는다(조직과 같은 쪽)
    p?.title ?? null,
    // 관리 책임자(03-decisions 13-98 · 리뷰 R-53) — 맡은 사람의 이름. 가림이면 `look` 이 가린 이름을 돌려준다
    look.person(a.managerId)?.name ?? null,
    // OS 상세 버전 · 기록일(13-444 · 리뷰 R-414) — 월간은 말일 시점의 값(이력의 자산 모양)
    a.cia.c, a.cia.i, a.cia.a, osColumn(a) || null, a.osDetail, a.osDetailAt, a.warrantyUntil, a.eolUntil, attrsText(a, look) || null,
  ]
}

export function assetsFile(assets: AssetShapeDto[], look: Lookup): CsvFile {
  const rows = assets.map((a) => assetRow(a, look))
  return { name: FILES.assets, text: toCsv(ASSET_HEADER, rows), rows: rows.length }
}

/** 이벤트의 앞뒤를 비교해 바뀐 칸을 `칸: 전 → 후` 로 잇는다. 등록은 "등록" 한 마디. */
export function changeSummary(e: AssetEventRowDto, look: Lookup): string {
  if (!e.before) return look.eventType.REGISTER ?? '등록'
  if (!e.after) return ''
  const b = e.before
  const a = e.after
  const show = {
    text: (v: string | null) => v ?? '',
    yesNo: (v: boolean) => (v ? look.yes : look.no),
  }
  const fields: [string, string, string][] = [
    ['자산번호', b.assetNo, a.assetNo],
    ['이름', b.name, a.name],
    ['분류', look.classPath(b.classId), look.classPath(a.classId)],
    ['시리얼', show.text(b.serial), show.text(a.serial)],
    ['모델', show.text(b.model), show.text(a.model)],
    ['운영 상태', look.opStatus[b.opStatus] ?? b.opStatus, look.opStatus[a.opStatus] ?? a.opStatus],
    ['사고 상태', incidentTag(b.incidentStatus, b.incidentKind) || '없음', incidentTag(a.incidentStatus, a.incidentKind) || '없음'],
    ['실사 미확인', show.yesNo(b.auditUnchecked), show.yesNo(a.auditUnchecked)],
    ['사용자', look.person(b.holderId)?.name ?? '', look.person(a.holderId)?.name ?? ''],
    ['CIA', `${b.cia.c}/${b.cia.i}/${b.cia.a}`, `${a.cia.c}/${a.cia.i}/${a.cia.a}`],
    ['OS', os(b), os(a)],
    ['OS 상세 버전', show.text(b.osDetail), show.text(a.osDetail)],
    // 끝나는 날 이름(03-decisions 13-97 · 리뷰 R-52)
    ['무상 수리 만료', show.text(b.warrantyUntil), show.text(a.warrantyUntil)],
    ['내용연수 만료', show.text(b.eolUntil), show.text(a.eolUntil)],
    ['속성', attrsText(b, look), attrsText(a, look)],
  ]
  return fields
    .filter(([, x, y]) => x !== y)
    .map(([label, x, y]) => `${label}: ${x || '(빈 칸)'} → ${y || '(빈 칸)'}`)
    .join(' · ')
}

/**
 * 변동 이력의 "무엇" — 이벤트 이름. 분실 외 사고의 신고 · 확정 · 종결은 "사고 신고 · 악성코드" 처럼 종류를 붙인다(13-412 · 리뷰 R-366).
 * 종류는 신고면 뒤, 판정이면 앞 모양에 있다.
 */
function changeWhat(e: AssetEventRowDto, look: Lookup): string {
  const kind = (e.type === 'LOST_REPORT' ? e.after : e.before)?.incidentKind ?? null
  return incidentEventName(e.type, kind) ?? look.eventType[e.type] ?? e.type
}

export function changesFile(events: AssetEventRowDto[], look: Lookup): CsvFile {
  const header = ['시각', '자산번호', '자산 이름', '무엇', '변경된 칸', '사유', '출처', '수행자']
  const rows: CsvCell[][] = events.map((e) => {
    const s = e.after ?? e.before
    return [
      kstStamp(e.at), s?.assetNo ?? null, s?.name ?? null, changeWhat(e, look),
      changeSummary(e, look) || null, e.note, look.source[e.source] ?? e.source, look.actor(e.actorId),
    ]
  })
  return { name: FILES.changes, text: toCsv(header, rows), rows: rows.length }
}

/** 그달 폐기 — 없으면 null(파일을 넣지 않는다, 03-flows 15). */
export function disposedFile(events: AssetEventRowDto[], look: Lookup): CsvFile | null {
  const disposed = events.filter((e) => e.type === 'DISPOSE')
  if (disposed.length === 0) return null
  const header = ['폐기 시각', '자산번호', '이름', '분류', '시리얼', '모델', '사유', '수행자']
  const rows: CsvCell[][] = disposed.map((e) => {
    const s = (e.after ?? e.before)!
    return [kstStamp(e.at), s.assetNo, s.name, look.classPath(s.classId), s.serial, s.model, e.note, look.actor(e.actorId)]
  })
  return { name: FILES.disposed, text: toCsv(header, rows), rows: rows.length }
}

export function costsFile(costs: MonthlyCostDto[], look: Lookup): CsvFile {
  const header = ['계약', '공급자', '대상', '주기', '시작일', '종료일', '계약 금액', '통화', '기준 환율', '월간 비용(원)', '보정 사유', '그달 결제(원)', '상태']
  const rows: CsvCell[][] = costs.map((r) => {
    // 플랜 단가 줄(13-124, 리뷰 R-38) — 계약 "단가 기준", 대상 "소프트웨어 · 플랜", 보정 사유 칸에 "좌석 n석 × 월 x"
    if (r.kind === 'PLAN') {
      return ['단가 기준', null, r.label, null, null, null, null, null, null, r.accrualKrw === null ? null : Number(r.accrualKrw), r.accrualNote, null, null]
    }
    const { contract: c, accrualKrw, accrualNote, paidKrw } = r
    return [
      c.name, c.vendor, c.targets.map((t) => t.label).filter(Boolean).join(', ') || null,
      look.contractCycle[c.cycle] ?? c.cycle, c.startDate, c.endDate,
      Number(c.amount), c.currency, c.fxRate === null ? null : Number(c.fxRate),
      accrualKrw === null ? null : Number(accrualKrw), accrualNote, Number(paidKrw),
      c.terminatedAt ? '해지' : c.archivedAt ? '보관' : '진행',
    ]
  })
  return { name: FILES.costs, text: toCsv(header, rows), rows: rows.length }
}

/**
 * 그달 운영 배포 기록(03-flows 15 "배포 기록", 13-304 ②) — 없으면 null(폐기 자산과 같이 파일을 넣지 않는다). 오래된 순.
 * 결과 · 실패 단계는 변경 이력 화면과 같은 말(06-glossary "상태값"), 수행자 칸은 없다(모두 "자동 배포"). 커밋은 40자 그대로. 버전은 `v0.2.0` 꼴, 이 칸 전 줄은 빈칸(13-315 · 리뷰 R-267).
 */
export function deploysFile(rows: DeployRow[], look: Pick<Lookup, 'yes' | 'no'>): CsvFile | null {
  if (rows.length === 0) return null
  const header = ['시각', '커밋', 'PR', '버전', '결과', '이전 버전 복귀', '실패 단계']
  const cells: CsvCell[][] = rows.map((d) => [
    kstStamp(d.at), d.commit, d.pr, d.version ? `v${d.version}` : null, CHANGE_ENUM_WORDS.DeployResult![d.result] ?? d.result,
    d.restored ? look.yes : look.no, d.stage ? CHANGE_ENUM_WORDS.DeployStage![d.stage] ?? d.stage : null,
  ])
  return { name: FILES.deploys, text: toCsv(header, cells), rows: cells.length }
}

/** 목록.txt — 기간·만든 시각·파일별 행 수와 SHA-256. 받은 파일이 그때 만든 것과 같은지 보는 자리. */
export function manifestText(input: {
  period: string
  generatedAt: Date
  origin: string
  files: { name: string; rows: number; sha256: string }[]
  disposedNone: boolean
  /** 그달 운영 배포가 없었다 — "배포 없음" 한 줄(03-flows 15, 13-304 ②). 옛 호출은 넘기지 않는다 */
  deploysNone?: boolean
}): string {
  const { from, to } = periodRange(input.period)
  const lines = [
    'K-ITAM 월간 내보내기 (ISMS-P 증적)',
    `기간: ${input.period} (${kstStamp(from)} ~ ${kstStamp(to)} 전, KST)`,
    `만든 시각: ${kstStamp(input.generatedAt)} KST`,
    `만든 길: ${input.origin}`,
    '',
    '파일:',
    ...input.files.map((f) => `  ${f.name}  ${f.rows}행  sha256 ${f.sha256}`),
    ...(input.disposedNone ? [`  ${FILES.disposed}  — 이달 폐기 없음`] : []),
    ...(input.deploysNone ? [`  ${FILES.deploys}  — 이달 배포 없음`] : []),
    '',
    `보관: 만든 뒤 ${RETENTION_YEARS}년. 지나면 삭제하고 그 기록을 남긴다.`,
    '사용자는 이름 · 조직 · 직책만 적는다. 이메일은 넣지 않는다.',
  ]
  return lines.join('\r\n') + '\r\n'
}

// ── 즉시 내보내기 (03-flows 15 "즉시 내보내기", 단계 U-12i) ────────────

/** 즉시 내보내기의 대상 — 화면 · api · 기록이 이 순서로 적는다(정본 Ex13 의 줄 순서) */
// 소프트웨어 · 원장 사용자 · 비용은 2026-12-01(03-decisions 13-62 · 13-107 ~ 13-110, 리뷰 R-45)
// 핵심 자산 복구 계획은 2026-12-23(03-decisions 13-302, 리뷰 R-256) — 기능 `recovery-plan` 이 켜졌을 때만 줄이 있다
// 위험 평가 자료는 2026-12-25(03-decisions 13-327, 리뷰 R-279) — 자산 목록 바로 아래. 기능 `risk-export` 가 켜졌을 때만 줄이 있다
export const INSTANT_TARGETS = ['assets', 'risk', 'accounts', 'changes', 'logins', 'audit', 'software', 'users', 'costs', 'recovery'] as const
export type InstantTarget = (typeof INSTANT_TARGETS)[number]

/**
 * 기능이 켜졌을 때만 줄이 있는 대상(03-flows 37 "꺼진 동안") — 등록(`slot`) 밖에서 숨는 자리라 구조 테스트(tests/arch/features)이 이 표도 센다
 */
export const INSTANT_TARGET_FEATURE = { recovery: 'recovery-plan', risk: 'risk-export' } as const satisfies Partial<Record<InstantTarget, FeatureId>>

/** 기간이 걸리는 대상 — 나머지는 지금 모습(자산 · 계정 · 소프트웨어 · 원장 사용자)이거나 최근 회차(실사)다(03-flows 15 "기간 · 파일 형식") */
export const PERIOD_TARGETS: readonly InstantTarget[] = ['changes', 'logins', 'costs']

/** 처음 열었을 때 골라 둔 대상 — 정본 Ex13(자산 목록 · 계정 목록) */
export const DEFAULT_PICKED: readonly InstantTarget[] = ['assets', 'accounts']

/** 생성 결과 요약을 싣는 응답 머리 — 파일과 따로 두지 않으려고(서버에 남기지 않는다). 값은 encodeURIComponent 한 JSON */
export const INSTANT_SUMMARY_HEADER = 'x-export-summary'

/** 즉시 내보내기 묶음 안의 파일 이름 */
export const INSTANT_FILES = {
  assets: '자산 목록.csv',
  risk: '위험 평가 자료.csv',
  accounts: '소프트웨어 계정 목록.csv',
  changes: '변경 이력.csv',
  logins: '로그인 이력.csv',
  audit: '자산 실사 결과.csv',
  software: '소프트웨어.csv',
  users: 'K-ITAM 사용자.csv',
  costs: '비용.csv',
  recovery: '핵심 자산 복구 계획.csv',
  manifest: '목록.txt',
} as const

/** 대상 하나의 행 상한 — 넘으면 만들지 않는다(몰래 자르지 않는다). 예전 변경 이력 CSV 의 상한과 같은 수 */
export const INSTANT_ROW_LIMIT = 50_000

/** 묶음 이름 — `K-ITAM_내보내기_YYYYMMDD.zip`(한국 날짜) */
export function instantFilename(now: Date): string {
  return `K-ITAM_내보내기_${kstToday(now).replaceAll('-', '')}.zip`
}

/** 기간 — 한국 날짜 ISO(`2026-11-01`). 끝일 하루 전부를 넣는다(`kstDayRange`) */
export type InstantPeriod = { from: string; to: string }

/** 기간 칸의 기본값 — 이번 달 1일 ~ 오늘(한국 날짜, 리뷰 62) */
export function defaultPeriod(now: Date): InstantPeriod {
  const today = kstToday(now)
  return { from: `${today.slice(0, 8)}01`, to: today }
}

/**
 * "이번 달 · 지난달 · 올해" 단추(03-decisions 13-107, 그림 U7 ②) — 이번 달 1일 ~ 오늘, 지난달 1일 ~ 말일, 올해 1월 1일 ~ 오늘.
 * 기본값(`defaultPeriod`)은 "이번 달" 과 같다. 계산 본문은 `core/domain/day` 한 곳이다 — 변경 이력(core 화면)의 기간 버튼도
 * 같은 함수를 쓴다(13-232, R-139). core 는 모듈을 import 하지 않으므로(절대 규칙 4) 본문을 core 에 두고 여기서 내보낸다
 */
export { QUICK_PERIODS, quickPeriod, type QuickPeriod } from '@/core/domain/day'

/**
 * 기간이 쓸 수 있는가 — 규칙 본문은 `core/domain/day` 한 곳이다. 변경 이력(core 화면)도 같은 규칙으로 역순을 가린다(리뷰 R-132, 13-229).
 * core 는 모듈을 import 하지 않으므로(절대 규칙 4) 규칙을 core 에 두고 여기서 내보낸다
 */
export { periodProblem } from '@/core/domain/day'

/** 기간의 글자 — `2026/11/01 ~ 2026/11/29`(화면의 날짜 꼴 — 03-decisions 9-5) */
export function periodText(p: InstantPeriod): string {
  return `${p.from.replaceAll('-', '/')} ~ ${p.to.replaceAll('-', '/')}`
}

/**
 * 변경 이력 화면에서 들고 온 거르기(03-decisions 13-32) — 대상 종류(06-glossary 표에 있는 것만)와 대상 하나(`changeTarget` 이 거른 것만).
 * 화면의 목록과 같은 판정이다 — 모르는 값은 버린다. 거를 것이 없으면 null(변경 이력 전부)
 */
export type ChangesFilter = { entity: string[]; target: ChangeTarget | null }

const CHANGE_KINDS = Object.keys(CHANGE_ENTITY_WORDS)

export function changesFilterOf(entity: QueryValue, id: QueryValue): ChangesFilter | null {
  const target = changeTarget(entity, id)
  const kinds = target ? [target.entity] : pickMany(entity, CHANGE_KINDS)
  return kinds.length === 0 ? null : { entity: kinds, target }
}

/** 거르기의 글자 — "임직원 한 명" · "대상 종류 분류 · 사용자" */
export function changesFilterText(f: ChangesFilter): string {
  return f.target ? f.target.label : `대상 종류 ${f.entity.map(changeEntityWord).join(' · ')}`
}

/** 대상 줄을 고른 순서와 상관없이 정한 순서로 · 겹침 없이 */
export function orderTargets(picked: readonly string[]): InstantTarget[] {
  return INSTANT_TARGETS.filter((t) => picked.includes(t))
}

/**
 * 즉시 내보내기의 이름 찾기 — 월간의 `Lookup` 에 **이미 가린 값**을 돌려주는 셋을 더한다. 가림 여부는 부르는 쪽(service)이
 * 이 함수들에 담는다 — 파일 모양을 만드는 이 파일은 가림을 모른다.
 */
export type InstantLookup = Lookup & {
  /** 로그인 아이디(가림이면 가린 값) */
  login: (v: string | null) => string | null
  /** 실사 항목을 확인한 계정의 이름(가림이면 가린 값) */
  checker: (userId: string | null) => string | null
  /** 자동으로 확인한 항목의 확인자 칸 — "자동(Intune)"(docs/flows/inventory-audit "자동 확인", 리뷰 R-435) */
  autoChecker: (provider: string) => string
  accountStatus: Record<string, string>
  auditStatus: Record<string, string>
  /**
   * 로그인 이력의 계정 칸 — 등록된 계정은 "이름 (이메일)"(가림이면 가린 값), 아니면 **이미 가린** 입력 아이디(13-30).
   * 원문은 로그인 이력 모듈 밖으로 나오지 않는다
   */
  loginAccount: (userId: string | null, maskedId: string | null) => string | null
}

/** 자산 목록 — 월간 자산 현황의 칸 + 취득일 */
export function instantAssetsFile(assets: AssetNowDto[], look: Lookup): CsvFile {
  const header = [...ASSET_HEADER, '취득일']
  const rows = assets.map((a) => [...assetRow(a, look), a.purchasedAt])
  return { name: INSTANT_FILES.assets, text: toCsv(header, rows), rows: rows.length, columns: header }
}

/** 계정 목록 — 사용자는 이름 · 조직(공용 계정은 책임자), 로그인 아이디는 그 서비스의 계정 식별자 */
export function instantAccountsFile(accounts: AccountExportRowDto[], look: InstantLookup): CsvFile {
  // 사용자 직책(03-decisions 13-134 · 리뷰 R-54) — "사용자 조직" 바로 뒤, 가림을 켜도 남는다
  const header = ['소프트웨어', '플랜', '사용자', '사용자 조직', '사용자 직책', '로그인 아이디', '공용', '관리자 권한', '시트 사용', '상태', '만든 날']
  const yn = (b: boolean) => (b ? look.yes : look.no)
  const rows: CsvCell[][] = accounts.map((r) => {
    const p = look.person(r.personId)
    return [
      r.software, r.plan, p?.name ?? null, p?.orgPath ?? null, p?.title ?? null, look.login(r.loginId),
      yn(r.isShared), yn(r.isAdmin), yn(r.consumesSeat), look.accountStatus[r.status] ?? r.status, r.createdOn,
    ]
  })
  return { name: INSTANT_FILES.accounts, text: toCsv(header, rows), rows: rows.length, columns: header }
}

/** 자산 실사 결과 — 가장 최근 회차. 자산은 회차의 자산 id 로 찾은 지금 모습(사용자는 지금 사용자). 자산번호 순 */
export function instantAuditFile(audit: AuditExportDto, assets: Map<string, AssetShapeDto>, look: InstantLookup): CsvFile {
  const header = ['회차', '자산번호', '이름', '분류', '사용자', '결과', '확인한 사람', '확인 시각', '유예 만료일']
  const rows: CsvCell[][] = audit.items
    .map((i) => ({ i, a: assets.get(i.assetId) ?? null }))
    .sort((x, y) => (x.a?.assetNo ?? '').localeCompare(y.a?.assetNo ?? ''))
    .map(({ i, a }) => [
      audit.round.name, a?.assetNo ?? null, a?.name ?? null, a ? look.classPath(a.classId) : null,
      a ? look.person(a.holderId)?.name ?? null : null, look.auditStatus[i.status] ?? i.status,
      i.autoProvider ? look.autoChecker(i.autoProvider) : look.checker(i.checkedBy), i.checkedAt, i.graceUntil,
    ])
  return { name: INSTANT_FILES.audit, text: toCsv(header, rows), rows: rows.length, columns: header }
}

/** 변경 이력 — core 가 만든 칸과 줄(가림이면 대상 · 변경 전 · 변경 후 칸이 이미 빠져 있다, 13-31) */
export function instantChangesFile(file: ChangeExportFile): CsvFile {
  return { name: INSTANT_FILES.changes, text: toCsv(file.header, file.rows), rows: file.rows.length, columns: file.header }
}

/** 로그인 이력 — 시각 · 결과 · 실패 까닭 · 계정 · IP · 기기 · 새 기기(13-30). IP 는 가리지 않는다(조사에 쓰는 값) */
export function instantLoginsFile(rows: LoginLogExportDto[], look: InstantLookup): CsvFile {
  const header = ['시각', '결과', '실패 사유', '계정', 'IP', '기기', '새 기기']
  const out: CsvCell[][] = rows.map((r) => [
    r.at, r.result, r.failReason, look.loginAccount(r.userId, r.maskedId), r.ip, r.device, r.newDevice ? look.yes : look.no,
  ])
  return { name: INSTANT_FILES.logins, text: toCsv(header, out), rows: out.length, columns: header }
}

/** 소프트웨어 파일 한 줄의 재료 — 서버가 account · cost 의 읽기 창구로 모은다(관리 책임자 이름은 이미 가린 값) */
export type SoftwareExportRow = {
  software: string
  type: string
  /** 플랜이 없는 소프트웨어는 null(빈 칸) */
  plan: string | null
  used: number | null
  /** null 이면 상한 없음 */
  cap: number | null
  users: number | null
  renewOn: string | null
  manager: string | null
}

/**
 * 소프트웨어 — **플랜마다 한 줄**(03-decisions 13-109). 좌석은 "사용 / 상한"(상한이 없으면 "n / 무제한"), 이용자는 그 플랜의 활성 계정 수.
 * 갱신일은 비용의 칸이라 `cost` 조회가 없으면 칸째 뺀다(`withRenew`). 관리 책임자 열의 머리는 "관리 책임자"(13-98).
 */
export function instantSoftwareFile(rows: SoftwareExportRow[], withRenew: boolean, unlimited: string): CsvFile {
  const header = ['소프트웨어', '종류', '플랜', '시트', '사용자', ...(withRenew ? ['갱신일'] : []), '관리 책임자']
  const out: CsvCell[][] = rows.map((r) => [
    r.software, r.type, r.plan,
    r.plan === null || r.used === null ? null : `${r.used} / ${r.cap === null ? unlimited : r.cap}`,
    r.plan === null ? null : r.users,
    ...(withRenew ? [r.renewOn] : []),
    r.manager,
  ])
  return { name: INSTANT_FILES.software, text: toCsv(header, out), rows: out.length, columns: header }
}

/**
 * K-ITAM 사용자 · 권한 — 이 시스템의 로그인 계정(03-decisions 13-110 · 13-390 ③, ISMS-P 2.5 · 2.5.5). 마지막 로그인은 KST `YYYY-MM-DD HH:mm`, 만든 날은 KST 날짜.
 * 로그인 계정(이메일) · 이름은 가림이면 `look` 이 가린 값을 돌려준다. 소속 · 근거는 가리지 않는다(근거의 이름은 자산 · 소프트웨어 · 그룹 이름).
 * 뒤에 소속 · IP 제한 대상 · 항목별 실제 권한(`look.areas` 순) · 근거(" · " 로 이음)를 붙인다 — 관리 권한이 없는 계정은 모두 "없음" · 근거 빈칸
 */
export function instantUsersFile(
  rows: LedgerUserRow[],
  look: {
    login: (v: string | null) => string | null; name: (v: string) => string; superadmin: string; user: string; active: string; locked: string
    yes: string
    areas: readonly { key: keyof LedgerUserRow['perms']; label: string }[]
    level: (n: LedgerUserRow['perms'][keyof LedgerUserRow['perms']]) => string
    basis: (b: LedgerUserRow['basis'][number]) => string
  },
): CsvFile {
  // 직책(03-decisions 13-134 · 리뷰 R-54) — 계정과 이어진 임직원의 직책. 가림을 켜도 남는다
  const header = [
    '로그인 계정', '이름', '직책', '사용자 종류', '권한 그룹', '상태', '마지막 로그인', '만든 날',
    '소속', 'IP 제한 대상', ...look.areas.map((a) => a.label), '근거',
  ]
  const out: CsvCell[][] = rows.map((u) => [
    look.login(u.email), look.name(u.name), u.title, u.superadmin ? look.superadmin : look.user, u.groups.join(' · ') || null,
    u.locked ? look.locked : look.active, u.lastLoginAt ? kstStamp(u.lastLoginAt) : null, kstDayOf(u.createdAt),
    u.org, u.ipRestricted ? look.yes : null, ...look.areas.map((a) => look.level(u.perms[a.key])), u.basis.map(look.basis).join(' · ') || null,
  ])
  return { name: INSTANT_FILES.users, text: toCsv(header, out), rows: out.length, columns: header }
}

/**
 * 비용 — 계약마다 한 줄(03-decisions 13-108). 금액 · 월 환산 · 기간 합계는 원 단위 숫자. 일회성 계약은 월 환산 · 기간 합계 · 달 칸이 빈 칸이고
 * 일회성 "예" 다. 기간 합계의 합계는 대시보드 · 비용 화면과 같은 읽기라 맞는다(cost 의 `listCostsForExport`).
 * 지금 칸 뒤에 계약 통화 · 계약 금액(계약 통화), 그 뒤에 기간 안의 달마다 한 칸(머리 `yyyy/mm`, 원화) — 13-165 · 13-242. 칸 이름은 13-242 로 맞췄다.
 */
export function instantCostsFile(file: CostExportDto, look: { yes: string; no: string }): CsvFile {
  // 비고(13-124, 리뷰 R-38) — 플랜 단가 줄은 "좌석 n석 × 월 x", 단가 플랜에 덮인 계약은 "단가로 셈"(월 환산 · 기간 합계 · 달 칸은 비움)
  const header = [
    '계약', '대상', '계약 기간', '계약 금액(원화)', '계약 개월 수', '월간 비용', '기간 합계', '일회성', '비고', '계약 통화', '계약 금액(계약 통화)',
    ...file.months.map((m) => m.replace('-', '/')),
  ]
  const num = (v: string | null) => (v === null ? null : Number(v))
  const out: CsvCell[][] = file.rows.map((r) => [
    r.name, r.targets, r.startDay && r.endDay ? `${r.startDay} ~ ${r.endDay}` : null, num(r.amountKrw), r.months,
    num(r.monthlyKrw), num(r.periodKrw), r.oneTime ? look.yes : look.no, r.note,
    r.currency, num(r.amountOriginal), ...r.byMonth.map(num),
  ])
  return { name: INSTANT_FILES.costs, text: toCsv(header, out), rows: out.length, columns: header }
}

/** 즉시 내보내기의 목록.txt — 만든 시각 · 대상 · 기간 · 가림 여부 · 파일별 행 수와 SHA-256 */
export function instantManifestText(input: {
  generatedAt: Date
  targets: string
  /** 기간이 걸리는 대상을 골랐을 때만 */
  period: InstantPeriod | null
  /** 변경 이력 화면에서 들고 온 거르기(13-32) */
  changesFilter: ChangesFilter | null
  masked: boolean
  /** 가림으로 뺀 변경 이력의 칸(13-31) */
  dropped: string[]
  hasLogins: boolean
  /** 이메일이 드는 파일(변경 이력의 수행자 · 로그인 이력의 계정)이 있는가 */
  withEmail: boolean
  files: { name: string; rows: number; sha256: string }[]
  /** 위험 평가 자료를 냈고 연동이 꺼진 칸이 있을 때 그 파일 줄 아래 한 줄(13-361 ④, `riskOffText`) */
  riskOff?: string | null
}): string {
  const lines = [
    'K-ITAM 즉시 내보내기',
    `만든 시각: ${kstStamp(input.generatedAt)} KST`,
    `대상: ${input.targets}`,
    ...(input.period ? [`기간: ${periodText(input.period)} (한국 날짜, 변경 이력 · 로그인 이력 · 비용에 적용)`] : []),
    ...(input.changesFilter ? [`변경 이력 필터: ${changesFilterText(input.changesFilter)}`] : []),
    `개인정보 마스킹: ${input.masked ? '켬 — 이름은 가운데 글자, 로그인 아이디 · 이메일은 앞 3글자를 남기고 마스킹했다' : '끔'}`,
    ...(input.dropped.length > 0
      ? [`  변경 이력 — 마스킹으로 ${input.dropped.join(' · ')} 칸을 뺐다. 그 칸에는 이름 · 이메일이 정해진 자리 없이 들어 있다.`]
      : []),
    ...(input.hasLogins
      ? ['  로그인 이력 — 등록되지 않은 아이디는 마스킹 설정과 상관없이 항상 마스킹했다. 입력한 아이디 원문은 넣지 않는다.']
      : []),
    '',
    '파일:',
    ...input.files.flatMap((f) => [
      `  ${f.name}  ${f.rows}행  sha256 ${f.sha256}`,
      ...(f.name === INSTANT_FILES.risk && input.riskOff ? [`    ${input.riskOff}`] : []),
    ]),
    '',
    '이 파일은 서버에 보관하지 않는다. 만든 사실(대상 · 기간 · 마스킹 · 행 수 · 묶음의 sha256)만 변경 이력에 남는다.',
    input.withEmail
      ? '사용자는 이름 · 조직 · 직책만 적는다. 변경 이력의 수행자와 로그인 이력의 계정은 "이름 (이메일)" 로 적는다.'
      : '사용자는 이름 · 조직 · 직책만 적는다. 이메일은 넣지 않는다.',
  ]
  return lines.join('\r\n') + '\r\n'
}

/**
 * 핵심 자산 복구 계획(03-flows 40, 13-302 · 리뷰 R-256) — 지금 모습. 값은 lifecycle 이 화면의 말로 바꿔 준다.
 * 복구 담당은 사람 이름이라 가림을 따른다(`name`)
 */
export function instantRecoveryFile(
  rows: RecoveryExportRow[], look: { classPath: (id: string | null) => string; name: (v: string) => string },
): CsvFile {
  const header = ['자산번호', '이름', '분류', '복구 목표', '데이터 손실 허용', '대체 수단', '복구 담당', '절차 문서', '최근 테스트일', '걸린 시간', '결과', '테스트 기록 수']
  const out: CsvCell[][] = rows.map((r) => [
    r.assetNo, r.name, look.classPath(r.classId), r.rto || null, r.rpo || null, r.alternative || null, r.owner ? look.name(r.owner) : null,
    r.doc || null, r.testedOn || null, r.took || null, r.result || null, r.tests,
  ])
  return { name: INSTANT_FILES.recovery, text: toCsv(header, out), rows: out.length, columns: header }
}

/** 위험 평가 자료 한 줄의 재료 — 자산 모양 · 자산 쪽 자동 값(lifecycle) · 보안 지원 종료일(eol, 없으면 null) */
export type RiskExportRow = { asset: AssetNowDto; facts: RiskFactsDto | null; eos: string | null }

/**
 * 위험 평가 자료의 꺼진 연동 한 줄(03-decisions 13-361 ④) — 빈칸이 "연동 꺼짐" 인지 "자료 없음" 인지 파일만 보고 가리게.
 * 켜진 연동은 적지 않는다. 둘 다 켜졌으면 null
 */
export function riskOffText(pcOff: boolean, cloudOff: boolean): string | null {
  const off = [...(pcOff ? ['PC 보안 상태'] : []), ...(cloudOff ? ['클라우드 대조'] : [])]
  return off.length > 0 ? `${off.join(' · ')}: 연동 꺼짐` : null
}

/** 위험 평가 자료의 판단 칸 — 설치처가 받은 파일에서 채운다. 이름은 고정(isms-ch1-survey 6절 디자인 합의) */
export const RISK_JUDGE_COLUMNS = ['위협', '취약성', '위험도', '보호대책'] as const

/**
 * 위험 평가 자료(03-flows 15 "즉시 내보내기", 03-decisions 13-327 · 리뷰 R-279) — 자산마다 자동 칸, 오른쪽 끝에 빈 판단 칸 넷.
 * 보안 사고 칸은 보안 사고 조회가 있을 때만 둔다(`withIncidents` — 소프트웨어 갱신일과 같은 "원장을 가진 쪽 조회" 규칙). 0 도 0 이다.
 * 사용 조직은 사람의 조직(공용 배정이면 그 조직), 관리 책임자는 이름이라 가림을 따른다(`look.person`).
 * 값이 없는 칸은 다른 내보내기 파일과 같이 빈칸이다 — "—" 를 쓰지 않는다(13-361 ③). 연동을 꺼도 칸은 남는다(13-361 ②)
 */
export function instantRiskFile(
  rows: RiskExportRow[],
  look: Lookup & {
    withIncidents: boolean
    today: string
    grade: (g: 1 | 2 | 3) => string
    eos: (day: string, ended: boolean) => string
    pc: Record<'OK' | 'FAIL', string>
    cloud: Record<'SAME' | 'MISSING', string>
  },
): CsvFile {
  const header = [
    '자산번호', '이름', '분류', '상태', '사용 조직', '관리 책임자', 'C·I·A', '보안 등급', '보안 지원 종료', 'PC 보안', '클라우드 대조',
    ...(look.withIncidents ? ['사고(1년)'] : []), ...RISK_JUDGE_COLUMNS,
  ]
  const out: CsvCell[][] = rows.map(({ asset: a, facts: f, eos }) => {
    const grade = gradeOf(a.cia)
    return [
      a.assetNo, a.name, look.classPath(a.classId), look.opStatus[a.opStatus] ?? a.opStatus,
      look.person(a.holderId)?.orgPath ?? f?.sharedOrgName ?? null, look.person(a.managerId)?.name ?? null,
      `${a.cia.c}·${a.cia.i}·${a.cia.a}`, grade ? look.grade(grade) : null,
      eos ? look.eos(eos, eos <= look.today) : null,
      f?.pc ? look.pc[f.pc] : null, f?.cloud ? look.cloud[f.cloud] : null,
      ...(look.withIncidents ? [f?.incidents ?? 0] : []), ...RISK_JUDGE_COLUMNS.map(() => null),
    ]
  })
  return { name: INSTANT_FILES.risk, text: toCsv(header, out), rows: out.length, columns: header }
}

/** 보안 등급 — 점수가 1~3 밖이면(옛 자료) 칸을 비운다 */
function gradeOf(cia: { c: number; i: number; a: number }): 1 | 2 | 3 | null {
  try { return securityGrade(cia.c, cia.i, cia.a) } catch { return null }
}
