import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { CREATE_TABLES } from '@/core/slots'
import { slots } from '@/modules'

/**
 * 만든 뒤 같은 트랜잭션에서 잇는 갈고리(04-architecture `onCreate`, rulebook 03-service, 03-decisions 13-93).
 *
 * 갈고리는 **만드는 쪽의 트랜잭션 안에서** 불린다. 갈고리가 `prisma.` 로 쓰면 그 쓰기는 트랜잭션 밖이라, 만드는 쪽이 되돌려도 남는다 —
 * 한 트랜잭션이라는 약속이 깨진다. 그래서 갈고리 파일(`modules/<이름>/hooks.ts`)과 그것이 부르는 service 함수(`…Tx`)를 읽어 막는다.
 */
const ROOT = process.cwd()
const stripComments = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')

/** service.ts 의 최상위 함수 몸통 — 다음 최상위 함수가 시작하기 전까지 */
function bodiesOf(src: string): Map<string, string> {
  const starts = [...src.matchAll(/^(?:export\s+)?(?:async\s+)?function\s+(\w+)/gm)]
  return new Map(starts.map((m, i) => [m[1]!, src.slice(m.index!, i + 1 < starts.length ? starts[i + 1]!.index! : src.length)]))
}

/** 갈고리 파일 하나와 그 모듈의 service 를 읽어 위반을 낸다. 테스트가 일부러 틀린 원문으로도 돌린다 */
function hookViolations(name: string, hookSrc: string, serviceSrc: string): string[] {
  const out: string[] = []
  const hook = stripComments(hookSrc)
  if (/\bprisma\b/.test(hook)) out.push(`${name}/hooks.ts: prisma 를 부른다 — 받은 tx 로만 쓴다`)
  if (/from\s+['"]@\/core\/infra\/db['"]/.test(hook)) out.push(`${name}/hooks.ts: db 를 들인다`)
  const imported = [...hook.matchAll(/import\s*\{([^}]*)\}\s*from\s*['"]\.\/service['"]/g)]
    .flatMap((m) => m[1]!.split(',').map((x) => x.trim().replace(/^type\s+/, '')).filter(Boolean))
  const bodies = bodiesOf(stripComments(serviceSrc))
  const seen = new Set<string>()
  const walk = (fn: string) => {
    if (seen.has(fn)) return
    seen.add(fn)
    if (!fn.endsWith('Tx')) { out.push(`${name}/hooks.ts: ${fn} 는 …Tx 가 아니다 — 갈고리는 tx 를 받는 함수만 부른다`); return }
    const body = bodies.get(fn)
    if (body === undefined) { out.push(`${name}/service.ts: ${fn} 를 찾지 못했다`); return }
    if (!/\(\s*tx\s*:\s*Prisma\.TransactionClient/.test(body)) out.push(`${name}/service.ts: ${fn} 의 첫 인자가 tx 가 아니다`)
    if (/\bprisma\./.test(body)) out.push(`${name}/service.ts: ${fn} 가 prisma 로 쓴다 — 받은 tx 로만`)
    // 같은 파일의 …Tx 를 부르면 따라간다
    for (const m of body.matchAll(/\b(\w+Tx)\s*\(/g)) if (m[1] !== fn && bodies.has(m[1]!)) walk(m[1]!)
  }
  for (const fn of imported) walk(fn)
  return out
}

const modulesDir = join(ROOT, 'modules')
const withHooks = readdirSync(modulesDir).filter((m) => existsSync(join(modulesDir, m, 'hooks.ts')))

describe('갈고리는 받은 tx 로만 쓴다 — 만드는 쪽의 트랜잭션 밖으로 새지 않는다(03-decisions 13-93)', () => {
  it('갈고리를 건 모듈은 hooks.ts 를 두고, 걸 수 있는 표는 core 의 목록 안이다', () => {
    const hooked = slots.filter((s) => s.onCreate && Object.keys(s.onCreate).length > 0)
    expect(hooked.map((s) => s.id), '지금은 둘 — account(직무 기본 라이선스) · cost(자산 등록 칸의 취득일, 13-198)').toEqual(['account', 'cost'])
    for (const s of hooked) {
      expect(withHooks, `${s.id} 는 onCreate 를 걸었는데 hooks.ts 가 없다`).toContain(s.id)
      for (const t of Object.keys(s.onCreate!)) expect(CREATE_TABLES as readonly string[]).toContain(t)
    }
  })

  it('hooks.ts 와 그것이 부르는 …Tx 함수에 prisma 가 없다', () => {
    expect(withHooks.length).toBeGreaterThan(0)
    const bad = withHooks.flatMap((m) =>
      hookViolations(m, readFileSync(join(modulesDir, m, 'hooks.ts'), 'utf8'), readFileSync(join(modulesDir, m, 'service.ts'), 'utf8')))
    expect(bad).toEqual([])
  })

  it('검사가 일한다 — prisma 를 부르는 갈고리 · …Tx 가 아닌 함수 · tx 를 받지 않거나 prisma 로 쓰는 …Tx 를 잡는다', () => {
    const service = [
      'export async function okTx(tx: Prisma.TransactionClient, ctx: Ctx) {\n  await tx.a.create({})\n  await innerTx(tx)\n}',
      'async function innerTx(tx: Prisma.TransactionClient) {\n  await prisma.a.create({})\n}',
      'export async function noTxArgTx(ctx: Ctx) {\n  return 1\n}',
      'export async function plain(ctx: Ctx) {\n  return 1\n}',
    ].join('\n\n')
    expect(hookViolations('x', "import { okTx } from './service'\nexport const h = async () => okTx(tx, ctx)", service))
      .toEqual(['x/service.ts: innerTx 가 prisma 로 쓴다 — 받은 tx 로만'])
    expect(hookViolations('x', "import { plain, noTxArgTx } from './service'", service)).toEqual([
      'x/hooks.ts: plain 는 …Tx 가 아니다 — 갈고리는 tx 를 받는 함수만 부른다',
      'x/service.ts: noTxArgTx 의 첫 인자가 tx 가 아니다',
    ])
    expect(hookViolations('x', "import { prisma } from '@/core/infra/db'\nexport const h = () => prisma.a.create({})", service)).toEqual([
      'x/hooks.ts: prisma 를 부른다 — 받은 tx 로만 쓴다', 'x/hooks.ts: db 를 들인다',
    ])
    // 주석의 prisma 는 세지 않는다
    expect(hookViolations('x', "// prisma 를 부르지 않는다\nimport { okTx } from './service'", service.replace('await prisma.a.create({})', 'await tx.a.create({})'))).toEqual([])
  })
})
