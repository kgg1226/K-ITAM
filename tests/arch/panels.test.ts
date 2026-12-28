import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { PANEL_PLACES, type Slot } from '@/core/slots'
import { AREAS } from '@/core/domain/auth/ctx'
import { VISIBILITY_GROUPS } from '@/core/domain/auth/visibility'
import { slots } from '@/modules'

/**
 * core 의 새 창구(step-U U-2, 04-architecture "모듈이 core 에 맡기는 것").
 *
 * 모듈이 `Slot` 에 적는 것은 core 가 모아 다른 모듈 화면에 끼운다. 이름이 어긋나면 **조용히 사라진다** —
 * 목록에 없는 자리(`place`)에 적은 조각은 어느 화면도 그리지 않고, 두 모듈이 같은 열쇠로 정보를 선언하면
 * 한쪽의 공개 설정이 다른 페이지 정보까지 바꾼다. 그래서 등록을 읽어 그 둘을 막는다.
 *
 * 검사 함수는 지금 등록(아직 비어 있다)과 일부러 틀린 등록 둘 다에 돌린다 — 빈 등록만 보면 초록이어도
 * 검사가 일하는지 알 수 없다.
 */

/** 목록에 없는 자리에 적은 조각. */
function unknownPlaces(all: readonly Pick<Slot, 'id' | 'panels'>[]): string[] {
  const known: readonly string[] = PANEL_PLACES
  return all.flatMap((s) =>
    (s.panels ?? []).filter((p) => !known.includes(p.place)).map((p) => `${s.id}: 자리 "${p.place}" 는 PANEL_PLACES 에 없다`),
  )
}

/** 두 번 이상 선언된 정보 열쇠 — 모듈끼리든 한 모듈 안이든. */
function duplicateKeys(all: readonly Pick<Slot, 'id' | 'visibility'>[]): string[] {
  const owner = new Map<string, string>()
  const bad: string[] = []
  for (const s of all) {
    for (const f of s.visibility ?? []) {
      const prev = owner.get(f.key)
      if (prev !== undefined) bad.push(`"${f.key}" 를 ${prev} 와 ${s.id} 가 함께 선언했다`)
      else owner.set(f.key, s.id)
    }
  }
  return bad
}

/** 정보 선언의 묶음 · 항목이 core 의 목록 안에 있는가. 타입이 막지만 `as` 로 넘긴 값까지 본다. */
function badFieldRefs(all: readonly Pick<Slot, 'id' | 'visibility'>[]): string[] {
  const groups: readonly string[] = VISIBILITY_GROUPS
  const areas: readonly string[] = AREAS
  return all.flatMap((s) =>
    (s.visibility ?? []).flatMap((f) => [
      ...(groups.includes(f.group) ? [] : [`${s.id} ${f.key}: 묶음 "${f.group}" 는 VISIBILITY_GROUPS 에 없다`]),
      ...(areas.includes(f.area) ? [] : [`${s.id} ${f.key}: 항목 "${f.area}" 는 AREAS 에 없다`]),
    ]),
  )
}

const spec = (key: string) =>
  ({ key, area: 'asset', label: key, group: '하드웨어 자산', order: 1, defaults: { general: false, manager: true } }) as const
const noop = async () => ({ default: () => null })

describe('조각의 자리와 정보 공개 범위 선언 — core 가 정한 이름만, 열쇠는 하나씩', () => {
  it('등록된 조각은 모두 core 의 자리 이름을 쓴다', () => {
    expect(slots.length, 'modules/index.ts 를 못 읽었다').toBeGreaterThan(8)
    expect(unknownPlaces(slots)).toEqual([])
  })

  it('정보 열쇠가 두 모듈에서 겹치지 않고, 묶음 · 항목이 core 의 목록 안에 있다', () => {
    expect(duplicateKeys(slots)).toEqual([])
    expect(badFieldRefs(slots)).toEqual([])
  })

  it('검사가 일한다 — 목록 밖의 자리와 겹친 열쇠를 잡는다', () => {
    const fake = [
      { id: 'a', panels: [{ place: 'dashboard.main' as const, order: 1, load: noop }] },
      { id: 'b', panels: [{ place: 'dashboard.side' as never, order: 1, load: noop }] },
    ]
    expect(unknownPlaces(fake)).toEqual(['b: 자리 "dashboard.side" 는 PANEL_PLACES 에 없다'])

    const dup = [
      { id: 'lifecycle', visibility: [spec('asset.holder')] },
      { id: 'cost', visibility: [spec('asset.holder'), spec('cost.purchase')] },
    ]
    expect(duplicateKeys(dup)).toEqual(['"asset.holder" 를 lifecycle 와 cost 가 함께 선언했다'])
    expect(badFieldRefs([{ id: 'x', visibility: [{ ...spec('x.y'), group: '기타' as never }] }])).toHaveLength(1)
  })
})

describe('slot.ts 는 조각 · service 를 정적으로 끌어오지 않는다 (05-questions U2-1)', () => {
  /**
   * `slot.ts` 는 아키텍처 검사 · 스케줄러 · 레이아웃이 모두 읽는다. 여기서 조각이나 service 를 정적으로
   * import 하면 조각 → service → db 로 끌려 들어가, DB 없이 도는 이 검사부터 `DATABASE_URL` 을 요구하게 된다.
   * 조각은 `load: () => import('./pages/…')`, 작업은 `run: async () => (await import('./service'))…` 로 적는다.
   */
  const dir = join(process.cwd(), 'modules')
  const files = readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => join(dir, d.name, 'slot.ts'))
    .filter((f) => { try { readFileSync(f); return true } catch { return false } })

  it('slot.ts 를 읽었다', () => {
    expect(files.length).toBeGreaterThan(8)
  })

  it('정적 import 는 core 의 타입 · 정책과 같은 모듈의 순수 파일(visibility · rules)만', () => {
    const bad = files.flatMap((f) =>
      readFileSync(f, 'utf8')
        .split('\n')
        .map((line, i) => ({ line, n: i + 1 }))
        .filter(({ line }) => /^\s*import\s/.test(line) && !/^\s*import\s+type\s/.test(line))
        .filter(({ line }) => /from\s+['"]\.\/(pages|service|api)\b|from\s+['"]\.\/(dto|reads|ui)['"]/.test(line))
        .map(({ line, n }) => `${f.replace(process.cwd() + '/', '')}:${n} ${line.trim()}`),
    )
    expect(bad, '조각 · service 는 load · run 안에서 import() 로 불러온다').toEqual([])
  })
})
