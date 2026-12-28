import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
// 런타임 값을 읽는다 — 작업은 slot.ts 여러 곳에 흩어져 있고 합쳐 본 뒤에야 빠진 것이 드러난다.
import { allJobs } from '@/core/slots'
import { slots } from '@/modules'
import { readDoc } from './doc-text'

/**
 * 예약 작업의 정본은 `docs/design/05-operations.md` 의 "스케줄 작업"·"보관 기간 정리 작업" 표다.
 *
 * 표에는 있는데 코드에 없는 작업이 다섯 있었다 — 초기화 필요 알림과 보관 기간 정리 넷. 그중 하나는
 * 절대 규칙 9 가 약속한 `login_log` 1년 삭제였다(리뷰 01 R-14). 또 `modules/evidence/slot.ts` 는
 * 단계 8 부터 `modules/index.ts` 에 없어, 선언해 둔 월간 내보내기 작업 셋이 한 번도 예약되지 않았다.
 * 둘 다 어느 가드도 보지 않던 자리다. 표와 코드를 양쪽에서 맞댄다.
 *
 * app 안의 작업은 `allJobs()`, backup 컨테이너의 작업은 `deploy/backup/crontab` 과 맞춘다.
 */

const ROOT = process.cwd()
const DOC = 'docs/design/05-operations.md'
const CRONTAB = 'deploy/backup/crontab'
/** "보관 기간 정리 | 매일 02:00" — 보관 기간 정리 표의 작업은 모두 이 시각에 돈다. */
const CLEANUP_CRON = '0 2 * * *'

const md = readDoc(DOC)

/** 그 머리글 바로 아래 첫 표를 칸으로 가른다. 머리 행과 구분선(`|---|`)은 뺀다. */
function tableUnder(heading: string, header: string[]): string[][] {
  const lines = md.split('\n')
  const at = lines.findIndex((l) => l.trim() === heading)
  if (at < 0) throw new Error(`${DOC} 에서 "${heading}" 머리글을 찾지 못했다`)
  const start = lines.findIndex((l, i) => i > at && l.startsWith('|'))
  if (start < 0) throw new Error(`"${heading}" 아래에 표가 없다`)
  const rows: string[][] = []
  for (let i = start; i < lines.length && lines[i]!.startsWith('|'); i++) {
    rows.push(lines[i]!.split('|').slice(1, -1).map((c) => c.trim()))
  }
  // 칸 순서가 바뀌면 아래 검사가 엉뚱한 칸을 읽는다. 머리 행으로 먼저 확인한다.
  if (rows[0]!.join('|') !== header.join('|')) {
    throw new Error(`"${heading}" 표의 머리 행이 바뀌었다(${rows[0]!.join(' | ')}) — 이 가드의 칸 번호를 함께 고친다`)
  }
  return rows.slice(2)
}

type Named =
  | { kind: 'app'; name: string }
  | { kind: 'backup'; script: string }
  | { kind: 'none' }
  | { kind: 'below' }
  | { kind: 'unread'; cell: string }

/** 이름 칸 읽기. 읽지 못한 칸은 그냥 넘기지 않는다 — 침묵이 통과처럼 보인다(07-pitfalls 56). */
function named(cell: string): Named {
  const app = /^`([a-z][a-z0-9-]*)`$/.exec(cell)
  if (app) return { kind: 'app', name: app[1]! }
  const backup = /^backup 컨테이너 `([\w.-]+\.sh)`$/.exec(cell)
  if (backup) return { kind: 'backup', script: backup[1]! }
  if (cell === '—') return { kind: 'none' }
  if (cell === '아래 표') return { kind: 'below' }
  return { kind: 'unread', cell }
}

/**
 * 시각 칸을 cron 으로. 표에 쓰는 모양 다섯만 안다("매월 n일" 의 날은 1 ~ 28). 모르는 모양은 `null` — 위반으로 센다.
 * "N분마다" 는 분 칸에 N 간격을 둔 cron 이다(05-questions U8-3 (가), 단계 U-8).
 * "이틀에 한 번" 은 매일 깨어나 날짜로 가른다(05-operations "초기화 필요 알림의 48시간마다").
 */
function cronOf(when: string): string | null {
  if (when === '1분마다') return '* * * * *'
  const everyMin = /^(\d+)분마다$/.exec(when)
  if (everyMin && Number(everyMin[1]) > 1 && 60 % Number(everyMin[1]) === 0) return `*/${Number(everyMin[1])} * * * *`
  // 날짜는 1 ~ 28 일만 — 29일 이후는 없는 달이 있어 그달에 돌지 않는다. 소비자물가 수집은 매월 20일(리뷰 R-101)
  const monthly = /^매월 ([1-9]|1\d|2[0-8])일 (\d\d:\d\d(?: · \d\d:\d\d)*)$/.exec(when)
  if (monthly) {
    const times = monthly[2]!.split(' · ').map((t) => t.split(':').map(Number) as [number, number])
    if (new Set(times.map(([h]) => h)).size !== 1) return null
    return `${times.map(([, m]) => m).join(',')} ${times[0]![0]} ${Number(monthly[1])} * *`
  }
  const daily = /^매일 (\d\d):(\d\d)$/.exec(when) ?? /^48시간마다 — 이틀에 한 번 (\d\d):(\d\d)$/.exec(when)
  if (daily) return `${Number(daily[2])} ${Number(daily[1])} * * *`
  return null
}

const schedule = tableUnder('## 스케줄 작업', ['작업', '이름', '시각', '실패 시'])
  .map(([label, name, when]) => ({ label: label!, named: named(name!), when: when! }))
const cleanup = tableUnder('### 보관 기간 정리 작업', ['대상', '이름', '처리'])
  .map(([label, name]) => ({ label: label!, named: named(name!) }))

const jobs = allJobs()
const jobNames = jobs.map((j) => j.name)
const docScheduled = schedule.flatMap((r) => (r.named.kind === 'app' ? [r.named.name] : []))
const docCleanup = [...new Set(cleanup.flatMap((r) => (r.named.kind === 'app' ? [r.named.name] : [])))]
const docNames = [...docScheduled, ...docCleanup]

/** crontab 의 `분 시 일 월 요일 /backup/<스크립트>` 줄. */
function crontab(): { script: string; cron: string }[] {
  return readFileSync(join(ROOT, CRONTAB), 'utf8')
    .split('\n')
    .filter((l) => l.trim() !== '' && !l.trim().startsWith('#'))
    .map((l) => {
      const m = /^(\S+)\s+(\S+)\s+(\S+)\s+(\S+)\s+(\S+)\s+\/backup\/([\w.-]+\.sh)\b/.exec(l.trim())
      if (!m) throw new Error(`${CRONTAB} 의 줄을 읽지 못했다: ${l}`)
      return { script: m[6]!, cron: m.slice(1, 6).join(' ') }
    })
}

describe('예약 작업 — 05-operations 의 표와 코드가 같다 (리뷰 01 R-14)', () => {
  it('가드가 빈 것을 보고 있지 않다', () => {
    // 표를 못 읽거나 작업을 못 모으면 아래 검사는 전부 초록이 된다(07-pitfalls 41).
    expect(schedule.length, '"스케줄 작업" 표를 못 읽었다').toBeGreaterThan(8)
    expect(cleanup.length, '"보관 기간 정리 작업" 표를 못 읽었다').toBeGreaterThan(4)
    expect(jobs.length, 'allJobs() 가 비었다').toBeGreaterThan(8)
    expect(docScheduled.length, '표에서 app 작업 이름을 못 읽었다').toBeGreaterThan(5)
    expect(crontab().length, 'crontab 을 못 읽었다').toBeGreaterThan(1)
  })

  it('표의 이름 칸을 전부 읽는다 — 읽지 못한 칸을 넘기지 않는다', () => {
    const unread = [...schedule, ...cleanup]
      .flatMap((r) => (r.named.kind === 'unread' ? [`${r.label}: 이름 칸 "${r.named.cell}"`] : []))
    expect(unread).toEqual([])
    // "아래 표" 는 보관 기간 정리 한 줄뿐이다. 다른 줄이 이 말로 검사를 비켜 가지 못하게 한다.
    expect(schedule.filter((r) => r.named.kind === 'below').map((r) => r.label)).toEqual(['보관 기간 정리'])
    // 보관 기간 정리 표의 작업은 전부 app 안에서 돈다.
    expect(cleanup.filter((r) => r.named.kind !== 'app').map((r) => r.label)).toEqual([])
  })

  it('보관 기간 정리 표의 작업은 모두 purge 표시가 있고, 그 밖의 작업에는 없다 — 기능이 꺼져도 정리는 돈다(13-345)', () => {
    const marked = jobs.filter((j) => j.purge).map((j) => j.name).sort()
    expect(marked).toEqual([...docCleanup].filter((n) => jobNames.includes(n)).sort())
  })

  it('표에 적힌 작업은 모두 allJobs() 에 있다 — 표에만 있는 작업을 두지 않는다', () => {
    const missing = docNames.filter((n) => !jobNames.includes(n))
    expect(missing, `${DOC} 의 표에는 있는데 어느 slot.ts · coreJobs 에도 등록되지 않았다`).toEqual([])
  })

  it('allJobs() 의 작업은 모두 표에 있다 — 문서에 없는 작업을 돌리지 않는다', () => {
    const missing = jobNames.filter((n) => !docNames.includes(n))
    expect(missing, `등록돼 도는데 ${DOC} 의 표에 없다 — 표를 먼저 고친다`).toEqual([])
  })

  it('작업 이름이 겹치지 않는다 — 이름이 잠금 열쇠다', () => {
    // 두 작업의 이름이 같으면 한쪽이 잠금을 잡은 동안 다른 쪽은 "이미 돌고 있다" 며 건너뛴다.
    const dup = jobNames.filter((n, i) => jobNames.indexOf(n) !== i)
    expect(dup).toEqual([])
    const dupDoc = docScheduled.filter((n, i) => docScheduled.indexOf(n) !== i)
    expect(dupDoc, '"스케줄 작업" 표에 같은 이름이 두 번 있다').toEqual([])
  })

  it('작업이 도는 시각이 표와 같다', () => {
    const bad: string[] = []
    for (const r of schedule) {
      if (r.named.kind !== 'app') continue
      const want = cronOf(r.when)
      const job = jobs.find((j) => r.named.kind === 'app' && j.name === r.named.name)
      if (want === null) bad.push(`${r.label}: 시각 칸 "${r.when}" 을 읽지 못했다`)
      else if (job && job.cron !== want) bad.push(`${r.named.name}: 표는 "${r.when}"(${want}), 코드는 ${job.cron}`)
    }
    // 보관 기간 정리는 표에 "매일 02:00" 한 줄로 적혀 있다. 그 아래 작업 전부가 그 시각이다.
    const below = schedule.find((r) => r.named.kind === 'below')
    expect(below && cronOf(below.when), '"보관 기간 정리" 줄의 시각이 바뀌었다').toBe(CLEANUP_CRON)
    for (const n of docCleanup) {
      const job = jobs.find((j) => j.name === n)
      if (job && job.cron !== CLEANUP_CRON) bad.push(`${n}: 보관 기간 정리는 ${CLEANUP_CRON}, 코드는 ${job.cron}`)
    }
    expect(bad).toEqual([])
  })

  it('backup 컨테이너의 작업은 crontab 과 같다 — 이름과 시각', () => {
    const doc = schedule.flatMap((r) => (r.named.kind === 'backup' ? [{ script: r.named.script, when: r.when, label: r.label }] : []))
    const tab = crontab()
    const bad: string[] = []
    for (const d of doc) {
      const line = tab.find((t) => t.script === d.script)
      const want = cronOf(d.when)
      if (!line) bad.push(`${d.script}(${d.label}): 표에는 있는데 ${CRONTAB} 에 없다`)
      else if (want === null) bad.push(`${d.label}: 시각 칸 "${d.when}" 을 읽지 못했다`)
      else if (line.cron !== want) bad.push(`${d.script}: 표는 "${d.when}"(${want}), crontab 은 ${line.cron}`)
    }
    for (const t of tab) {
      if (!doc.some((d) => d.script === t.script)) bad.push(`${t.script}: ${CRONTAB} 에는 있는데 표에 없다`)
    }
    expect(bad).toEqual([])
  })
})

describe('모듈 등록 — slot.ts 를 둔 모듈은 모두 modules/index.ts 에 있다', () => {
  // 빠뜨린 모듈은 오류 없이 사라진다. 메뉴가 안 보이고 작업이 예약되지 않을 뿐이라, 화면을
  // 주소로 직접 여는 e2e 도 이것을 보지 못했다(evidence, 단계 8 → R-14).
  const declared = readdirSync(join(ROOT, 'modules'))
    .filter((name) => statSync(join(ROOT, 'modules', name)).isDirectory())
    .filter((name) => existsSync(join(ROOT, 'modules', name, 'slot.ts')))

  it('가드가 빈 것을 보고 있지 않다', () => {
    expect(declared.length, 'modules/*/slot.ts 를 못 찾았다').toBeGreaterThan(8)
    expect(slots.length, 'modules/index.ts 의 slots 가 비었다').toBeGreaterThan(8)
  })

  it('등록되지 않은 모듈이 없다', () => {
    const registered = slots.map((s) => s.id)
    expect(declared.filter((name) => !registered.includes(name)), 'modules/index.ts 의 slots 에 없다').toEqual([])
    // 폴더 이름과 slot 의 id 가 다르면 위 검사가 엉뚱하게 빨개진다. 같은 이름을 쓴다.
    expect(registered.filter((id) => !declared.includes(id)), 'slot 의 id 가 모듈 폴더 이름과 다르다').toEqual([])
    expect(registered.filter((id, i) => registered.indexOf(id) !== i), '같은 모듈이 두 번 등록됐다').toEqual([])
  })
})
