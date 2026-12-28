import { describe, expect, it } from 'vitest'
import { integrationEntriesOf, integrationLinesFrom, type IntegrationProbe } from './slots'
import type { IntegrationStatus } from '@/core/domain/integration'
import type { Ctx } from '@/core/domain/auth/ctx'
import { FEATURES } from '@/core/domain/features'

// 외부 연동 상태 한 틀(04-architecture `integrations`, 03-decisions 13-383 ⑤ · 리뷰 R-314). DB 없이 가짜 등록으로 모으기만 본다.
const ctx = { features: undefined } as unknown as Ctx
const st = (key: string, failDays: number): IntegrationStatus => ({ key, state: failDays > 0 ? 'FAILING' : 'CONNECTED', lastOkAt: null, failDays })
const entry = (key: string, probe: IntegrationProbe) => ({ key, name: key.toUpperCase(), load: async () => probe })

describe('integrationsOf — 연결마다 읽기 함수 하나', () => {
  it('등록 순서대로 모으고, 볼 수 없는 연결(null)은 뺀다', async () => {
    const lines = await integrationLinesFrom([
      entry('a', async () => st('a', 3)),
      entry('b', async () => null),
      entry('c', async () => st('c', 0)),
    ], ctx)
    expect(lines.map((l) => [l.key, l.name, l.status.failDays])).toEqual([['a', 'A', 3], ['c', 'C', 0]])
  })

  it('하나를 읽지 못해도 나머지는 그대로 — 다른 연결의 실패가 가려지지 않게', async () => {
    const lines = await integrationLinesFrom([
      entry('a', async () => { throw new Error('읽기 실패') }),
      entry('b', async () => st('b', 5)),
    ], ctx)
    expect(lines.map((l) => l.key)).toEqual(['b'])
  })

  it('실제 등록 — 열쇠가 겹치지 않고, 꺼진 기능의 연결은 뺀다', () => {
    const on = new Set(FEATURES.map((f) => f.id))
    const all = integrationEntriesOf({ features: on } as unknown as Ctx)
    const keys = all.map((e) => e.key)
    expect(new Set(keys).size).toBe(keys.length)
    expect(keys).toEqual(['endpoint', 'cloud', 'seat', 'training', 'pledge', 'people', 'messenger', 'release'])
    // 업무 도구 · 교육 · 서약 · 임직원은 기능이 꺼지면 묻지 않는다
    const off = integrationEntriesOf({ features: new Set() } as unknown as Ctx).map((e) => e.key)
    expect(off).toEqual(['endpoint', 'cloud', 'messenger', 'release'])
  })
})
