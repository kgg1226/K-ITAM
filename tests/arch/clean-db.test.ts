// cleanDb 가 표를 빠뜨리면 다음에 추가된 표의 행이 테스트 파일 사이에 남아,
// 전혀 관계없는 테스트가 유니크 제약으로 빨개진다. 표를 늘릴 때마다 반복되는 실수라
// 사람 기억에 맡기지 않고 여기서 센다. DB 에 붙지 않는다.
//
// **`.prisma` 파일을 직접 읽는다.** 생성된 클라이언트(`Prisma.dmmf`)를 읽으면
// `prisma generate` 를 잊은 사이에는 새 표가 보이지 않아 **가드가 조용히 통과한다** —
// 단계 5-A 에서 표 3개를 더하고도 12건이 전부 초록이었다(07-pitfalls 43).
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = process.cwd()

/**
 * 일부러 남기는 표. 지우는 쪽이 아니라 **남기는 쪽에 이유를 적는다.**
 * 여기에 한 줄 더 넣으려면 왜 테스트 사이에 남아야 하는지 쓸 수 있어야 한다.
 */
const KEEP: Record<string, string> = {
  User: '시드로 만든 시스템 운영자가 살아 있어야 로그인 왕복 검증을 돌린다',
  Session: 'User 를 남기므로 세션도 남긴다',
  Account: 'better-auth 의 비밀번호가 여기 붙어 있다 (소프트웨어 계정이 아니다)',
  Verification: 'better-auth 가 쓰는 임시 표. 테스트가 만들지 않는다',
}

/** 모델 이름 → prisma 클라이언트 속성 이름. Prisma 규칙은 첫 글자만 소문자다. */
function prop(model: string): string {
  return model.charAt(0).toLowerCase() + model.slice(1)
}

describe('cleanDb', () => {
  const source = readFileSync(join(ROOT, 'tests/db/clean.ts'), 'utf8')
  const dir = join(ROOT, 'prisma/schema')
  const models = readdirSync(dir)
    .filter((f) => f.endsWith('.prisma'))
    .flatMap((f) => [...readFileSync(join(dir, f), 'utf8').matchAll(/^model\s+(\w+)\s*\{/gm)])
    .map((m) => m[1]!)

  it('스키마의 모든 표를 지우거나, 남기는 이유가 적혀 있다', () => {
    const missing = models.filter(
      (m) => !KEEP[m] && !source.includes(`prisma.${prop(m)}.deleteMany()`),
    )
    expect(missing, `cleanDb 에 없는 표: ${missing.join(', ')}`).toEqual([])
  })

  it('남기기로 한 표는 지우지 않는다', () => {
    const wrong = Object.keys(KEEP).filter((m) =>
      source.includes(`prisma.${prop(m)}.deleteMany()`),
    )
    expect(wrong, `남겨야 하는데 지우는 표: ${wrong.join(', ')}`).toEqual([])
  })

  it('표마다 한 번만, 지울 때 막힌 표 이름이 오류에 드러나게 wipe 로 감싼다 (R-286)', () => {
    const calls = [...source.matchAll(/prisma\.(\w+)\.deleteMany\(\)/g)].map((m) => m[1]!)
    const twice = calls.filter((c, i) => calls.indexOf(c) !== i)
    expect(twice, `두 번 지우는 표: ${twice.join(', ')}`).toEqual([])
    const bare = calls.filter((c) => !source.includes(`await wipe('${c}', () => prisma.${c}.deleteMany())`))
    expect(bare, `표 이름 없이 지우는 줄: ${bare.join(', ')}`).toEqual([])
    // TRUNCATE CASCADE 는 쓰지 않는다 — 원시 SQL 자체를 두지 않는 것으로 본다
    expect(source).not.toMatch(/\$executeRaw|\$queryRaw/)
  })

  it('KEEP 에 스키마에 없는 이름이 남아 있지 않다', () => {
    const stale = Object.keys(KEEP).filter((m) => !models.includes(m))
    expect(stale, `스키마에 없는 이름: ${stale.join(', ')}`).toEqual([])
  })
})
