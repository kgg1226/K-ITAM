import { describe, expect, it } from 'vitest'
import type { Prisma } from '@prisma/client'
import { Invalid } from '@/core/domain/errors'
import { runHooksOf, type CreateHook } from './slots'
import { asSuper } from '@/tests/ctx'

// 만든 뒤 같은 트랜잭션에서 잇는 일(04-architecture `onCreate`, 03-service, 03-decisions 13-93). DB 없이 가짜 등록으로 부르기만 본다.
describe('runCreateHooks — core 는 등록과 부르기만 한다', () => {
  const tx = {} as Prisma.TransactionClient
  const ctx = asSuper('u-super')
  const recorder = () => {
    const calls: [string, string, unknown][] = []
    const hook = (who: string): (() => Promise<CreateHook>) => async () => async (_tx, _ctx, id, extra) => { calls.push([who, id, extra]) }
    return { calls, hook }
  }

  it('모듈마다 제 몫(`extra.<모듈 id>`)만 받는다 — 몫이 없으면 undefined', async () => {
    const { calls, hook } = recorder()
    const all = [{ id: 'account', onCreate: { job_role: hook('account') } }, { id: 'cost', onCreate: { job_role: hook('cost') } }, { id: 'eol' }]
    await runHooksOf(all, 'job_role', tx, ctx, 'r1', { account: [1] })
    expect(calls).toEqual([['account', 'r1', [1]], ['cost', 'r1', undefined]])
  })

  it('값이 없어도 갈고리는 불린다(몫 undefined) — 권한 검사가 건너뛰어지지 않게', async () => {
    const { calls, hook } = recorder()
    await runHooksOf([{ id: 'account', onCreate: { job_role: hook('account') } }], 'job_role', tx, ctx, 'r1', undefined)
    expect(calls).toEqual([['account', 'r1', undefined]])
  })

  it('받을 곳이 없는 모듈 몫 · 객체가 아닌 값은 막는다 — 모르는 값을 말없이 버리지 않는다', async () => {
    const { calls, hook } = recorder()
    const all = [{ id: 'account', onCreate: { job_role: hook('account') } }]
    await expect(runHooksOf(all, 'job_role', tx, ctx, 'r1', { cost: 1 })).rejects.toBeInstanceOf(Invalid)
    await expect(runHooksOf(all, 'job_role', tx, ctx, 'r1', ['account'])).rejects.toBeInstanceOf(Invalid)
    await expect(runHooksOf(all, 'job_role', tx, ctx, 'r1', 'account')).rejects.toBeInstanceOf(Invalid)
    await expect(runHooksOf([], 'job_role', tx, ctx, 'r1', { account: [] })).rejects.toBeInstanceOf(Invalid)
    expect(calls).toEqual([])
  })

  it('갈고리가 던지면 그대로 던진다 — 만드는 쪽의 트랜잭션이 되돌린다', async () => {
    const boom: () => Promise<CreateHook> = async () => async () => { throw new Invalid('막힘') }
    await expect(runHooksOf([{ id: 'account', onCreate: { job_role: boom } }], 'job_role', tx, ctx, 'r1', {})).rejects.toThrow('막힘')
  })
})
