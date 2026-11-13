// 월간 내보내기의 판단과 파일 모양(03-flows 15). DB 를 모른다 — 읽은 것을 받아 글자로 만든다.

import { toCsv, type CsvCell } from '@/core/domain/csv/write'
import { kstMonthStart, kstPeriod, kstStamp, shiftPeriod } from '@/core/domain/day'
import type { AssetEventRowDto, AssetShapeDto } from '@/modules/lifecycle/reads'
import type { MonthlyCostDto } from '@/modules/cost/reads'

/** 묶음 안의 파일 이름(03-flows 15 의 표). */
export const FILES = {
  assets: '자산 현황.csv',
  changes: '자산 변동 이력.csv',
  disposed: '폐기 자산.csv',
  costs: '계약·비용.csv',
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
  person: (id: string | null) => { name: string; orgPath: string | null } | null
  actor: (id: string | null) => string
  opStatus: Record<string, string>
  incidentStatus: Record<string, string>
  eventType: Record<string, string>
  source: Record<string, string>
  contractCycle: Record<string, string>
  yes: string
  no: string
}

const os = (a: AssetShapeDto) => [a.osProduct, a.osRelease, a.osEdition].filter(Boolean).join(' ')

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

export type CsvFile = { name: string; text: string; rows: number }

export function assetsFile(assets: AssetShapeDto[], look: Lookup): CsvFile {
  const header = ['자산번호', '이름', '분류', '시리얼', '모델', '운영 상태', '사고 상태', '실사 미확인', '사용자', '사용자 조직',
    '기밀성', '무결성', '가용성', 'OS', '보증 만료일', '내용연수 만료일', '속성']
  const rows: CsvCell[][] = assets.map((a) => {
    const p = look.person(a.holderId)
    return [
      a.assetNo, a.name, look.classPath(a.classId), a.serial, a.model,
      look.opStatus[a.opStatus] ?? a.opStatus, look.incidentStatus[a.incidentStatus] || null,
      a.auditUnchecked ? look.yes : null, p?.name ?? null, p?.orgPath ?? null,
      a.cia.c, a.cia.i, a.cia.a, os(a) || null, a.warrantyUntil, a.eolUntil, attrsText(a, look) || null,
    ]
  })
  return { name: FILES.assets, text: toCsv(header, rows), rows: rows.length }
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
    ['사고 상태', look.incidentStatus[b.incidentStatus] || '없음', look.incidentStatus[a.incidentStatus] || '없음'],
    ['실사 미확인', show.yesNo(b.auditUnchecked), show.yesNo(a.auditUnchecked)],
    ['사용자', look.person(b.holderId)?.name ?? '', look.person(a.holderId)?.name ?? ''],
    ['CIA', `${b.cia.c}/${b.cia.i}/${b.cia.a}`, `${a.cia.c}/${a.cia.i}/${a.cia.a}`],
    ['OS', os(b), os(a)],
    ['보증 만료일', show.text(b.warrantyUntil), show.text(a.warrantyUntil)],
    ['내용연수 만료일', show.text(b.eolUntil), show.text(a.eolUntil)],
    ['속성', attrsText(b, look), attrsText(a, look)],
  ]
  return fields
    .filter(([, x, y]) => x !== y)
    .map(([label, x, y]) => `${label}: ${x || '(빈 칸)'} → ${y || '(빈 칸)'}`)
    .join(' · ')
}

export function changesFile(events: AssetEventRowDto[], look: Lookup): CsvFile {
  const header = ['시각', '자산번호', '자산 이름', '무엇', '바뀐 칸', '사유', '출처', '수행자']
  const rows: CsvCell[][] = events.map((e) => {
    const s = e.after ?? e.before
    return [
      kstStamp(e.at), s?.assetNo ?? null, s?.name ?? null, look.eventType[e.type] ?? e.type,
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
  const header = ['계약', '업체', '대상', '주기', '시작일', '종료일', '계약 금액', '통화', '기준 환율', '월 환산(원)', '보정 사유', '그달 결제(원)', '상태']
  const rows: CsvCell[][] = costs.map(({ contract: c, accrualKrw, accrualNote, paidKrw }) => [
    c.name, c.vendor, c.targets.map((t) => t.name).filter(Boolean).join(' · ') || null,
    look.contractCycle[c.cycle] ?? c.cycle, c.startDate, c.endDate,
    Number(c.amount), c.currency, c.fxRate === null ? null : Number(c.fxRate),
    accrualKrw === null ? null : Number(accrualKrw), accrualNote, Number(paidKrw),
    c.terminatedAt ? '해지' : c.archivedAt ? '보관' : '진행',
  ])
  return { name: FILES.costs, text: toCsv(header, rows), rows: rows.length }
}

/** 목록.txt — 기간·만든 시각·파일별 행 수와 SHA-256. 받은 파일이 그때 만든 것과 같은지 보는 자리. */
export function manifestText(input: {
  period: string
  generatedAt: Date
  origin: string
  files: { name: string; rows: number; sha256: string }[]
  disposedNone: boolean
}): string {
  const { from, to } = periodRange(input.period)
  const lines = [
    '자산 원장 월간 내보내기 (ISMS-P 증적)',
    `기간: ${input.period} (${kstStamp(from)} ~ ${kstStamp(to)} 전, KST)`,
    `만든 시각: ${kstStamp(input.generatedAt)} KST`,
    `만든 길: ${input.origin}`,
    '',
    '파일:',
    ...input.files.map((f) => `  ${f.name}  ${f.rows}행  sha256 ${f.sha256}`),
    ...(input.disposedNone ? [`  ${FILES.disposed}  — 이달 폐기 없음`] : []),
    '',
    `보관: 만든 뒤 ${RETENTION_YEARS}년. 지나면 지우고 그 기록을 남긴다.`,
    '사용자는 이름과 조직만 적는다. 이메일은 넣지 않는다.',
  ]
  return lines.join('\r\n') + '\r\n'
}
