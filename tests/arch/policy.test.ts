// 권한 판정은 core/domain/auth/policy.ts 한 곳에서만 역할 · 실제 권한 · 공개 범위 · IP 제한 대상을 읽는다.
// 한 군데라도 ctx.role · ctx.perms 를 직접 보면 그 코드만 판정 체계 밖에 남아 따로 고쳐야 한다 —
// 07-permissions "코드" · "지금부터 지킬 세 가지" 1, step-U §3 "판정은 policy.ts 안에서만 바꿉니다".
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = process.cwd()

/** 소스 파일을 모은다. 테스트와 node_modules 는 뺀다. */
function sources(dir: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'tests') continue
    const full = join(dir, name)
    if (statSync(full).isDirectory()) {
      sources(full, out)
      continue
    }
    if (!/\.tsx?$/.test(name) || /\.test\.tsx?$/.test(name)) continue
    out.push(full)
  }
  return out
}

/** 역할을 직접 읽는 모양. policy.ts 가 쓰는 표현을 그대로 찾는다. */
const READS_ROLE = [
  /\bctx\.role\b/,
  /\brole\s*===\s*['"](?:USER|ADMIN|SUPERADMIN)['"]/,
  /['"](?:USER|ADMIN|SUPERADMIN)['"]\s*===\s*\w*\.?role\b/,
]

/**
 * 실제 권한 · 공개 범위 · IP 제한 대상을 직접 읽는 모양(2026-11-24, 단계 U-3). 이름이 `ctx` 로 끝나는 값의
 * 칸을 읽거나(`ctx.perms` · `myCtx?.visibility`), 구조 분해로 꺼내는 것(`const { perms } = ctx`)을 센다.
 * ctx 를 **만드는** 자리(`{ perms: … }`)는 읽는 것이 아니므로 세지 않는다.
 */
const READS_PERMS = [
  /\b\w*[cC]tx\??\.(?:perms|visibility|ipRestricted)\b/,
  /\{[^}]*\b(?:perms|visibility|ipRestricted)\b[^}]*\}\s*=\s*\w*[cC]tx\b/,
]

/**
 * 역할을 읽어도 되는 곳. **늘리려면 왜 여기여야 하는지 쓸 수 있어야 한다.**
 * 테스트와 시드는 ctx 를 만들어 쓰므로 예외다.
 */
const ALLOWED = [
  'core/domain/auth/policy.ts', // 정본
  'core/domain/auth/ctx.ts', // Role 타입 정의
  'core/auth/require-ctx.ts', // 세션에서 역할을 읽어 ctx 를 만든다
]

describe('권한 판정', () => {
  it('policy.ts 밖에서 역할 · 실제 권한 · 공개 범위 · IP 제한 대상을 직접 읽지 않는다', () => {
    const files = ['app', 'modules', 'core'].flatMap((d) => sources(join(ROOT, d)))
    expect(files.length).toBeGreaterThan(20)

    const offenders: string[] = []
    for (const f of files) {
      const rel = relative(ROOT, f).split('\\').join('/')
      if (ALLOWED.includes(rel)) continue
      const src = readFileSync(f, 'utf8')
      for (const [i, line] of src.split('\n').entries()) {
        // 주석에서 설명하는 것은 괜찮다.
        const code = line.replace(/\/\/.*$/, '').replace(/\/\*[\s\S]*?\*\//g, '')
        if ([...READS_ROLE, ...READS_PERMS].some((re) => re.test(code))) {
          offenders.push(`${rel}:${i + 1}  ${line.trim()}`)
        }
      }
    }

    expect(
      offenders,
      `역할 · 권한을 직접 읽는 곳이 있다. policy.ts 의 can* 함수를 거쳐라:\n${offenders.join('\n')}`,
    ).toEqual([])
  })

  it('검사가 일한다 — 읽는 모양은 잡고, 만드는 모양은 지나간다', () => {
    const hit = (line: string) => [...READS_ROLE, ...READS_PERMS].some((re) => re.test(line))
    expect(hit('if (ctx.perms.cost >= 2) {')).toBe(true)
    expect(hit('const v = myCtx?.visibility[key]')).toBe(true)
    expect(hit('return sessionCtx.ipRestricted')).toBe(true)
    expect(hit('const { perms, role } = ctx')).toBe(true)
    expect(hit("if (ctx.role === 'SUPERADMIN')")).toBe(true)
    expect(hit('return { ...base, perms: effectivePerms(rows), ipRestricted: listed > 0 }')).toBe(false)
    expect(hit('visibility?: FieldSpec[]')).toBe(false)
  })

  it('허용 목록에 사라진 파일이 남아 있지 않다', () => {
    const missing: string[] = []
    for (const f of ALLOWED) {
      if (!existsSync(join(ROOT, f))) missing.push(f)
    }
    expect(missing, `허용 목록에 없는 파일: ${missing.join(', ')}`).toEqual([])
  })
})
