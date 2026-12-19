// 로그 가림막 — 절대 규칙 9 (리뷰 01 R-4).
// 정확히 같은 열쇠만 가리던 동안 `userEmail`·중첩 객체·오류 본문이 그대로 나갔다.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { errFields, log, scrub } from './log'

const MAIL = 'hong.gildong@example.com'

afterEach(() => { vi.restoreAllMocks() })

describe('열쇠 이름 — 포함 관계로 본다', () => {
  it('변형 열쇠도 가린다', () => {
    const out = scrub({
      userEmail: MAIL, personName: '홍길동', sessionToken: 't', newPassword: 'p',
      mailBody: '본문', docTitle: '제목', errorMessage: '메시지', clientSecret: 's',
      setCookie: 'c', Authorization: 'Bearer x', EMAIL: MAIL,
    })
    for (const v of Object.values(out)) expect(v).toBe('[마스킹]')
  })

  it('무엇이 실패했는지 알려주는 칸은 그대로 둔다', () => {
    const fields = { id: 'a1', kind: 'EOL_SCHEMA', job: 'fx-collect', ms: 12, tries: 2, giveUp: false, product: 'windows' }
    expect(scrub(fields)).toEqual(fields)
  })
})

describe('값 안까지 본다', () => {
  it('중첩 객체의 열쇠도 가린다', () => {
    const out = scrub({ user: { id: 'u1', email: MAIL, name: '홍길동', org: { name: '보안팀', id: 'o1' } } })
    expect(out).toEqual({ user: { id: 'u1', email: '[마스킹]', name: '[마스킹]', org: { name: '[마스킹]', id: 'o1' } } })
  })

  it('배열 안의 객체도 가린다', () => {
    expect(scrub({ rows: [{ id: 1, email: MAIL }, { id: 2, email: MAIL }] }))
      .toEqual({ rows: [{ id: 1, email: '[마스킹]' }, { id: 2, email: '[마스킹]' }] })
  })

  it('문자열 안에 섞인 메일 주소를 가린다', () => {
    expect(scrub({ why: `550 ${MAIL} 수신 거부` })).toEqual({ why: '550 [마스킹] 수신 거부' })
  })

  it('작업 반환값처럼 모양을 모르는 값도 같은 그물을 지난다', () => {
    const out = JSON.stringify(scrub({ result: { saved: 1, failed: [{ product: 'w', why: MAIL }] } }))
    expect(out).not.toContain(MAIL)
    expect(out).toContain('"saved":1')
  })

  it('깊이 3 에서 끊는다 — 순환 참조에도 멈춘다', () => {
    expect(scrub({ a: { b: { c: { d: 1 } } } })).toEqual({ a: { b: { c: '[생략]' } } })
    const loop: Record<string, unknown> = { id: 1 }
    loop.self = loop
    expect(() => JSON.stringify(scrub({ loop }))).not.toThrow()
  })
})

describe('오류는 이름과 코드만', () => {
  /** Prisma 고유키 충돌을 흉내 낸다. 본문에 충돌한 행의 값이 들어 있다. */
  function p2002() {
    const e = new Error(`Unique constraint failed: Key (email)=(${MAIL}) already exists.`)
    e.name = 'PrismaClientKnownRequestError'
    // 열거되는 칸에도 값이 실려 온다. 이름은 메일처럼 모양으로 알아볼 수 없다.
    return Object.assign(e, { code: 'P2002', meta: { target: ['name'], detail: 'Key (name)=(홍길동) already exists.' } })
  }

  it('errFields 는 본문을 버린다', () => {
    expect(errFields(p2002())).toEqual({ errType: 'PrismaClientKnownRequestError', errCode: 'P2002' })
    expect(errFields(new TypeError('x'))).toEqual({ errType: 'TypeError' })
    expect(errFields('문자열로 던짐')).toEqual({ errType: 'string' })
  })

  it('오류를 통째로 넘겨도 본문이 나가지 않는다', () => {
    const out = JSON.stringify(scrub({ err: p2002(), nested: { cause: p2002() } }))
    expect(out).not.toContain(MAIL)
    expect(out).toContain('P2002')
  })

  it('오류의 열거되는 칸(meta 등)에 실린 이름도 나가지 않는다', () => {
    const out = JSON.stringify(scrub({ err: p2002() }))
    expect(out).not.toContain('홍길동')
    expect(JSON.parse(out)).toEqual({ err: { errType: 'PrismaClientKnownRequestError', errCode: 'P2002' } })
  })

  it('실제로 찍히는 한 줄에 메일 주소가 없다', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    log.error({ job: 'notify-flush', ...errFields(p2002()), user: { email: MAIL }, err: p2002() }, '작업 실패')
    expect(spy).toHaveBeenCalledTimes(1)
    const line = String(spy.mock.calls[0]![0])
    expect(line).not.toContain(MAIL)
    expect(JSON.parse(line)).toMatchObject({ level: 'error', msg: '작업 실패', errCode: 'P2002' })
  })
})

describe('호출부 — 오류를 문자열로 통째로 넘기지 않는다', () => {
  const ROOT = process.cwd()
  function walk(dir: string): string[] {
    if (!existsSync(dir)) return []
    let out: string[] = []
    for (const name of readdirSync(dir)) {
      if (name === 'node_modules' || name.startsWith('.')) continue
      const p = join(dir, name)
      if (statSync(p).isDirectory()) out = out.concat(walk(p))
      else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(p)
    }
    return out
  }

  it('log.*({ ... }) 의 칸에 String(e)·.message·.stack 이 없다', () => {
    const files = ['app', 'core', 'modules', 'lib'].flatMap((d) => walk(join(ROOT, d)))
    expect(files.length, '검사할 소스를 못 찾았다').toBeGreaterThan(50)
    const bad: string[] = []
    let calls = 0
    for (const f of files) {
      if (f.endsWith(join('core', 'infra', 'log.ts'))) continue
      const src = readFileSync(f, 'utf8')
      for (const m of src.matchAll(/\blog\.(?:debug|info|warn|error)\(\s*(\{[^}]*\})/g)) {
        calls += 1
        if (/String\(|\.message\b|\.stack\b/.test(m[1]!)) bad.push(`${relative(ROOT, f)}: ${m[1]!.replace(/\s+/g, ' ')}`)
      }
    }
    // 호출을 하나도 못 찾으면 이 검사는 늘 초록이다(07-pitfalls 41).
    expect(calls, 'log 호출을 못 찾았다').toBeGreaterThan(5)
    expect(bad, '오류는 errFields(e) 로 넘긴다').toEqual([])
  })
})
