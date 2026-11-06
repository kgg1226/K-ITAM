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
 * 이력을 남기지 않아도 되는 표. **남기는 쪽에 이유를 적는다.**
 * - `costAccrual`: 월 환산 파생값. 원인인 계약·결제 변경이 이미 `change_log` 에 남는다.
 *   파생값마다 남기면 계약 한 번 고칠 때 이력이 수십 건 생긴다(01-structure "따르고 있는 것").
 * - `osEol`: 외부에서 수집한 값. 사람이 바꾸지 않는다.
 *
 * 트랜잭션 요구는 이 표들에도 그대로 걸린다. 빠지는 것은 이력뿐이다.
 */
const LOG_EXEMPT_TABLES = ['costAccrual', 'osEol']

/**
 * 결정이 나지 않아 잠시 비켜 둔 함수. **결정이 나면 이 줄을 지운다.**
 * 더는 위반하지 않는데 여기 남아 있으면 아래 검사가 빨개진다 — 예외가 조용히 굳지 않게.
 */
const PENDING: Record<string, string> = {
  'eol/confirmEol':
    'R-1 정할 것 — eol_review 가 판정·확인자·시각을 들고 있어 change_log 와 이중 기록이 된다. ' +
    '이력으로 인정할지(03-service 에 예외) 둘 다 남길지 미정.',
}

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
  const needsLog = writes.some((w) => !LOG_EXEMPT_TABLES.includes(w.table))
  if (needsLog) {
    const logs = [...fn.body.matchAll(/\bwriteChangeLog\s*\(\s*(\w+)/g)]
    if (logs.length === 0) {
      const tables = [...new Set(writes.filter((w) => !LOG_EXEMPT_TABLES.includes(w.table)).map((w) => w.table))]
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
})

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
