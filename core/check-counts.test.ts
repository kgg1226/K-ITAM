import { describe, expect, it } from 'vitest'
import type { Prisma } from '@prisma/client'
import { runCheckCountsOf, type CheckCounter } from './slots'
import { slots } from '@/modules'

// 정기 점검 완료 때 함께 남길 건수(04-architecture `checkCounts`, 03-decisions 13-259 · 리뷰 R-197). DB 없이 가짜 등록으로 부르기만 본다.
describe('runCheckCounts — 건수를 남기는 업무만, 건 모듈은 하나', () => {
  const tx = {} as Prisma.TransactionClient
  const counter = (n: number): (() => Promise<CheckCounter>) => async () => async () => ({ accounts: n, adminOnly: 1, needsCheck: 0 })

  it('계정 검토는 건 모듈의 건수를, 다른 업무는 null 을 돌려준다(모듈을 부르지 않는다)', async () => {
    const all = [{ id: 'account', checkCounts: { ACCOUNT_REVIEW: counter(12) } }, { id: 'cost' }]
    expect(await runCheckCountsOf(all, 'ACCOUNT_REVIEW', tx)).toEqual({ accounts: 12, adminOnly: 1, needsCheck: 0 })
    expect(await runCheckCountsOf(all, 'CARRY_REVIEW', tx)).toBeNull()
  })

  it('건 모듈이 없거나 둘이면 막는다 — 건수가 비거나 두 벌이 되지 않게', async () => {
    await expect(runCheckCountsOf([{ id: 'cost' }], 'ACCOUNT_REVIEW', tx)).rejects.toThrow('0개')
    const two = [{ id: 'account', checkCounts: { ACCOUNT_REVIEW: counter(1) } }, { id: 'cost', checkCounts: { ACCOUNT_REVIEW: counter(2) } }]
    await expect(runCheckCountsOf(two, 'ACCOUNT_REVIEW', tx)).rejects.toThrow('2개')
  })

  it('실제 등록 — 계정 검토는 account 하나가 센다', () => {
    expect(slots.filter((s) => s.checkCounts?.ACCOUNT_REVIEW).map((s) => s.id)).toEqual(['account'])
    expect(slots.filter((s) => s.checkCounts?.TRAINING_REVIEW).map((s) => s.id)).toEqual(['directory'])
    expect(slots.filter((s) => s.checkCounts?.SOFTWARE_REVIEW).map((s) => s.id)).toEqual(['account'])
    expect(slots.filter((s) => s.checkCounts?.KEY_ROLE_REVIEW).map((s) => s.id)).toEqual(['directory'])
  })
})
