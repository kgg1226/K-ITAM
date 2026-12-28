import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

/**
 * 절대 규칙 6 — service 함수 하나가 트랜잭션 하나다. 상태 변경과 이력 기록을 같은 경계에 둔다.
 *
 * 이 가드가 없는 동안 `eol` 이 쓰기 세 곳에서 트랜잭션도 이력도 빠뜨렸는데 `tests/arch` 는
 * 초록이었다(docs/review/01-structure.md R-1·R-3). 적어 둔 규칙은 가드가 아니다.
 *
 * 범위는 `modules/<이름>/service.ts` 다. core/app 의 쓰기(수집기·알림 기록·채번)는 service
 * 함수가 아니므로 여기서 보지 않는다.
 *
 * **세는 방법에 주의한다.** `lifecycle` 은 `unitOfWork.run()` 을 쓰고 이력은 `event.append()` 로
 * 남긴다(rulebook/03-service). `$transaction` 만 세면 lifecycle 이 트랜잭션 0건으로 보인다 —
 * 세는 쪽이 틀린 것이다(01-structure "따르고 있는 것").
 */

const ROOT = process.cwd()

const TX_IDIOMS = ['$transaction(', 'unitOfWork.run(']

/**
 * 이력을 남기지 않아도 되는 표. **정본은 rulebook/03-service "이력을 따로 남기지 않는 자리"
 * 의 표다** — 이유도 거기 적는다. 아래 검사가 이 목록과 그 표가 같은지 본다.
 * - `costAccrual`: 월 환산 파생값. 원인인 계약·결제 변경이 이미 `change_log` 에 남는다.
 * - `planSeatMonth`: 플랜의 달별 좌석 · 단가 파생값(리뷰 R-38). 원인인 플랜 · 계정 변경이 이미 `change_log` 에 남는다.
 * - `eolReview`: 행 하나가 곧 "누가 언제 무엇으로 확인했다" 는 기록이다(2026-11-07 확정).
 *
 * 트랜잭션 요구는 이 표들에도 그대로 걸린다. 빠지는 것은 이력뿐이다.
 *
 * `os_eol` 은 여기 없다. 수집기(core/app/eol)만 쓰고 service 는 쓰지 않으므로 이 가드의 범위 밖이다.
 */
const LOG_EXEMPT_TABLES = ['costAccrual', 'eolReview', 'auditItem', 'planSeatMonth', 'cpiRate', 'trainingSyncRun', 'trainingSyncUnknown', 'seatSyncRun', 'seatSyncUnmatched', 'peopleSyncRun', 'peopleSyncSeen', 'peopleSyncCheck', 'unlistedAppRun', 'unlistedApp', 'violationCase']

/**
 * 이력이 change_log 가 아니라 **asset_event** 인 자산 곁의 표(02-data-model). 쓰면 같은 함수 안에서 `event.append(` 로 남겨야 한다 —
 * 핵심 자산 복구 계획 · 테스트 기록(03-flows 40 "기록", 리뷰 R-256)
 */
const ASSET_EVENT_TABLES = ['recoveryPlan', 'recoveryTest']

/**
 * 결정이 나지 않아 잠시 비켜 둔 함수. **결정이 나면 이 줄을 지운다.**
 * 더는 위반하지 않는데 여기 남아 있으면 아래 검사가 빨개진다 — 예외가 조용히 굳지 않게.
 */
const PENDING: Record<string, string> = {}

const WRITE_OPS = 'create|createMany|update|updateMany|upsert|delete|deleteMany'

/** 스키마 원본(.prisma)에서 모델 이름을 읽어 delegate 이름으로 바꾼다. 생성물을 보지 않는다(07-pitfalls 43). */
function delegates(): string[] {
  const dir = join(ROOT, 'prisma/schema')
  const out: string[] = []
  for (const f of readdirSync(dir)) {
    if (!f.endsWith('.prisma')) continue
    for (const m of readFileSync(join(dir, f), 'utf8').matchAll(/^model\s+(\w+)\s*\{/gm)) {
      out.push(m[1]![0]!.toLowerCase() + m[1]!.slice(1))
    }
  }
  return out
}

type Write = { receiver: string; table: string; op: string }
type Fn = {
  file: string
  module: string
  name: string
  exported: boolean
  /** 호출한 쪽의 트랜잭션을 받아 쓰는 조각. 경계는 호출한 쪽이 연다. */
  txHelper: boolean
  body: string
  writes: Write[]
}

function functionsOf(file: string, module: string, tables: string[]): Fn[] {
  const src = readFileSync(file, 'utf8')
  const head = /^(export\s+)?(?:async\s+)?function\s+(\w+)\s*\(([^)]*)\)/gm
  const starts = [...src.matchAll(head)]
  const writeRe = new RegExp(`\\b(\\w+)\\.(${tables.join('|')})\\.(${WRITE_OPS})\\s*\\(`, 'g')
  return starts.map((m, i) => {
    const end = i + 1 < starts.length ? starts[i + 1]!.index! : src.length
    const body = src.slice(m.index!, end)
    return {
      file,
      module,
      name: m[2]!,
      exported: Boolean(m[1]),
      txHelper: /TransactionClient/.test(m[3]!),
      body,
      writes: [...body.matchAll(writeRe)].map((w) => ({ receiver: w[1]!, table: w[2]!, op: w[3]! })),
    }
  })
}

/**
 * 이력으로 세는 호출 — `writeChangeLog` · `writeSystemChangeLog` · `writeCollectChangeLog`(자동 수집, 리뷰 R-244), 그리고 관리 책임자 이관의 `recordManagerChange`
 * (permission_change MANAGER — 03-service "변경 이력을 남긴다", 2026-11-24 단계 U-5).
 */
const LOG_CALL = /\b(?:write(?:System|Collect)?ChangeLog|recordManagerChange)\s*\(\s*(\w+)/g

/** 함수가 부르는 트랜잭션 조각 가운데 이력을 남기는 것이 있는가. 조각이 조각을 부르면 따라간다. */
function helperLogs(fn: Fn, all: Fn[], seen = new Set<string>()): boolean {
  seen.add(fn.name)
  for (const h of all) {
    if (!h.txHelper || h.module !== fn.module || seen.has(h.name)) continue
    if (!new RegExp(`\\b${h.name}\\s*\\(`).test(fn.body)) continue
    if ([...h.body.matchAll(LOG_CALL)].length > 0 || helperLogs(h, all, seen)) return true
  }
  return false
}

/** 함수가 부르는 트랜잭션 조각들의 쓰기까지 합친다. 조각이 조각을 부르면 따라간다. */
function effectiveWrites(fn: Fn, all: Fn[], seen = new Set<string>()): Write[] {
  seen.add(fn.name)
  let out = [...fn.writes]
  for (const h of all) {
    if (!h.txHelper || h.module !== fn.module || seen.has(h.name)) continue
    if (new RegExp(`\\b${h.name}\\s*\\(`).test(fn.body)) out = out.concat(effectiveWrites(h, all, seen))
  }
  return out
}

function scan() {
  const tables = delegates()
  const fns: Fn[] = []
  const files: string[] = []
  const modulesDir = join(ROOT, 'modules')
  for (const name of readdirSync(modulesDir)) {
    const file = join(modulesDir, name, 'service.ts')
    if (!existsSync(file)) continue
    files.push(file)
    fns.push(...functionsOf(file, name, tables))
  }
  return { tables, files, fns }
}

/** 한 함수의 위반 목록. 비어 있으면 규칙 6 을 따른다. */
function violations(fn: Fn, all: Fn[]): string[] {
  const out: string[] = []
  const id = `${fn.module}/${fn.name}`

  // 1 · 트랜잭션 밖 쓰기. `prisma.<표>.<쓰기>` 는 어떤 경계에도 묶이지 않는다.
  for (const w of fn.writes) {
    if (w.receiver === 'prisma') out.push(`${id}: prisma.${w.table}.${w.op} 가 트랜잭션 밖에서 쓴다`)
  }

  // 트랜잭션 조각은 경계를 열지 않는다. 그 쓰기는 부른 쪽에서 센다.
  if (fn.txHelper) return out

  const writes = effectiveWrites(fn, all)
  const usesUow = fn.body.includes('unitOfWork.run(')
  if (writes.length === 0 && !usesUow) return out

  // 2 · 경계. 쓰기가 둘 이상이거나 이력과 함께라면 한 트랜잭션이어야 한다.
  const txAt = Math.min(
    ...TX_IDIOMS.map((t) => fn.body.indexOf(t)).filter((i) => i >= 0),
    Number.POSITIVE_INFINITY,
  )
  if (txAt === Number.POSITIVE_INFINITY) out.push(`${id}: 쓰기를 하는데 트랜잭션(${TX_IDIOMS.join(' · ')})을 열지 않는다`)

  // 3 · 이력. 자산은 asset_event(uow 의 event.append), 그 밖은 change_log.
  if (usesUow && !/\bevent\.append\s*\(/.test(fn.body)) {
    out.push(`${id}: unitOfWork.run 안에서 event.append 로 이력을 남기지 않는다`)
  }
  const eventTables = writes.filter((w) => ASSET_EVENT_TABLES.includes(w.table))
  if (eventTables.length > 0 && !/\bevent\.append\s*\(/.test(fn.body)) {
    out.push(`${id}: ${[...new Set(eventTables.map((w) => w.table))].join(', ')} 를 바꾸는데 event.append 로 자산 이력을 남기지 않는다`)
  }
  const needsLog = writes.some((w) => !LOG_EXEMPT_TABLES.includes(w.table) && !ASSET_EVENT_TABLES.includes(w.table))
  if (needsLog) {
    // 사람이 누르지 않은 변경은 writeSystemChangeLog 로 남긴다(03-service "변경 이력을 남긴다"). 같은 것으로 센다.
    const logs = [...fn.body.matchAll(LOG_CALL)]
    // 트랜잭션을 받는 조각이 남긴 이력도 센다 — 조각은 부른 쪽의 경계 안에서만 돈다
    if (logs.length === 0 && !helperLogs(fn, all)) {
      const tables = [...new Set(writes.filter((w) => !LOG_EXEMPT_TABLES.includes(w.table) && !ASSET_EVENT_TABLES.includes(w.table)).map((w) => w.table))]
      out.push(`${id}: ${tables.join(', ')} 를 바꾸는데 writeChangeLog 를 부르지 않는다`)
    }
    for (const l of logs) {
      if (l[1] === 'prisma') out.push(`${id}: writeChangeLog 를 트랜잭션이 아닌 prisma 로 부른다`)
      else if (l.index! < txAt) out.push(`${id}: writeChangeLog 가 트랜잭션보다 먼저 나온다 — 경계 밖이다`)
    }
  }
  return out
}

describe('절대 규칙 6 — 쓰기는 트랜잭션 안에서, 같은 경계에서 이력을 남긴다', () => {
  const { tables, files, fns } = scan()

  it('가드가 빈 것을 보고 있지 않다', () => {
    // 아무것도 못 읽으면 아래 검사는 전부 초록이 된다(07-pitfalls 41·43).
    expect(tables.length, '스키마에서 모델을 못 읽었다').toBeGreaterThan(0)
    expect(files.length, 'modules/*/service.ts 를 못 찾았다').toBeGreaterThan(0)
    const writers = fns.filter((f) => f.writes.length > 0)
    expect(writers.length, '쓰기를 하는 service 함수를 하나도 못 찾았다').toBeGreaterThan(0)
    for (const t of LOG_EXEMPT_TABLES) expect(tables, `예외 표 ${t} 가 스키마에 없다`).toContain(t)
  })

  it('service 의 쓰기는 트랜잭션 안에 있고 이력을 남긴다', () => {
    const bad = fns
      .filter((f) => !(`${f.module}/${f.name}` in PENDING))
      .flatMap((f) => violations(f, fns))
    expect(bad).toEqual([])
  })

  it('미결 예외는 아직 필요한 것만 남아 있다', () => {
    const stale: string[] = []
    for (const [id, why] of Object.entries(PENDING)) {
      const fn = fns.find((f) => `${f.module}/${f.name}` === id)
      if (!fn) stale.push(`${id}: 함수가 없다 — 이름이 바뀌었으면 예외도 옮긴다`)
      else if (violations(fn, fns).length === 0) stale.push(`${id}: 더는 위반하지 않는다 — 예외를 지운다 (${why})`)
    }
    expect(stale).toEqual([])
  })

  it('이력 예외 표는 03-service 의 목록과 같다 — 문서에 없는 예외를 코드에서 만들지 않는다', () => {
    const declared = declaredLogExempt()
    expect(declared.length, '03-service.md 의 예외 표에서 자리를 못 읽었다').toBeGreaterThan(0)
    expect([...LOG_EXEMPT_TABLES].sort()).toEqual([...declared].sort())
  })

  it('이력 예외 표마다 그것을 쓰는 service 함수가 있다 — 쓰는 곳이 없는 예외는 지운다', () => {
    const written = new Set(fns.flatMap((f) => f.writes.map((w) => w.table)))
    const stale = LOG_EXEMPT_TABLES.filter((t) => !written.has(t))
    expect(stale, 'service 가 쓰지 않는 표를 예외로 두고 있다').toEqual([])
  })
})

/**
 * rulebook/03-service "이력을 따로 남기지 않는 …" 표의 첫 칸에 적힌 표 이름(`snake_case`)을
 * delegate 이름(camelCase)으로 읽는다. 함수 이름처럼 괄호 안에 적힌 것은 표가 아니다.
 */
function declaredLogExempt(): string[] {
  const md = readFileSync(join(ROOT, 'docs/rulebook/03-service.md'), 'utf8')
  const section = /### 이력을 따로 남기지 않는[^\n]*\n([\s\S]*?)\n(?:#{2,3} |```)/.exec(md)
  if (!section) throw new Error('03-service.md 에서 "이력을 따로 남기지 않는" 절을 찾지 못했다')
  const out: string[] = []
  for (const line of section[1]!.split('\n')) {
    const cells = line.split('|')
    if (cells.length < 3) continue
    const first = cells[1]!
    if (/^\s*-+\s*$/.test(first)) continue
    const m = /^\s*`([a-z_]+)`/.exec(first)
    if (m) out.push(m[1]!.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase()))
  }
  return out
}

/**
 * 함수 이름 접두어 — rulebook/03-service "함수 이름 접두어".
 *
 * **목록의 정본은 그 문서의 표다.** 여기 복사해 두면 문서만 고치고 이 파일을 빠뜨린다
 * (layer.test.ts 가 CLAUDE.md 의 층을 읽는 것과 같은 이유). 표의 첫 칸에 적힌 `접두어` 만 읽는다.
 */
function declaredPrefixes(): string[] {
  const md = readFileSync(join(ROOT, 'docs/rulebook/03-service.md'), 'utf8')
  const section = /## 함수 이름 접두어\n([\s\S]*?)\n## /.exec(md)
  if (!section) throw new Error('03-service.md 에서 "함수 이름 접두어" 절을 찾지 못했다')
  const out: string[] = []
  for (const line of section[1]!.split('\n')) {
    const cells = line.split('|')
    if (cells.length < 3) continue
    const first = cells[1]!
    if (/^\s*-+\s*$/.test(first)) continue
    for (const m of first.matchAll(/`([a-z]+)`/g)) out.push(m[1]!)
  }
  return out
}

describe('service 함수 이름은 정한 접두어로 시작한다 — 같은 일을 두 가지로 부르지 않는다', () => {
  const prefixes = declaredPrefixes()
  const exported = scan().fns.filter((f) => f.exported)

  it('가드가 빈 것을 보고 있지 않다', () => {
    expect(prefixes.length, '03-service.md 의 표에서 접두어를 못 읽었다').toBeGreaterThan(8)
    for (const p of ['list', 'get', 'create', 'update', 'delete']) expect(prefixes).toContain(p)
    expect(exported.length, '내보낸 service 함수를 못 찾았다').toBeGreaterThan(20)
  })

  it('표에 없는 접두어(remove·set 등)를 쓰지 않는다', () => {
    const ok = (name: string) => prefixes.some((p) => name.startsWith(p) && /[A-Z]/.test(name[p.length] ?? ''))
    const bad = exported
      .filter((f) => !ok(f.name))
      .map((f) => `${f.module}/${f.name} — 03-service 의 접두어 표를 따르거나 표에 먼저 적는다`)
    expect(bad).toEqual([])
  })
})
