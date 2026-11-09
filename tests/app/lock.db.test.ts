// 작업 잠금. 배포 중 구·신 컨테이너가 겹치는 60초를 막는 장치라
// **실제로 겹쳐 봐야** 증명된다.
import { afterAll, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { withJobLock } from '@/core/app/scheduler/lock'

afterAll(async () => { await prisma.$disconnect() })

describe('withJobLock', () => {
  it('잠금을 잡으면 돌고 값을 돌려준다', async () => {
    const r = await withJobLock('test-a', async () => 42)
    expect(r).toEqual({ ran: true, value: 42 })
  })

  it('겹치면 뒤에 온 쪽이 건너뛴다', async () => {
    let release: (() => void) | null = null
    const held = new Promise<void>((res) => { release = res })

    // 첫 작업이 잠금을 잡은 채 기다린다.
    const first = withJobLock('test-b', async () => {
      await held
      return 'first'
    })
    // 첫 작업이 잠금을 잡을 틈을 준다.
    await new Promise((r) => setTimeout(r, 300))

    const second = await withJobLock('test-b', async () => 'second')
    expect(second).toEqual({ ran: false })

    release!()
    expect(await first).toEqual({ ran: true, value: 'first' })
  })

  it('작업이 던져도 잠금이 남지 않는다', async () => {
    await expect(
      withJobLock('test-c', async () => {
        throw new Error('터짐')
      }),
    ).rejects.toThrow('터짐')

    // 트랜잭션이 끝나며 저절로 풀렸어야 한다.
    const after = await withJobLock('test-c', async () => 'ok')
    expect(after).toEqual({ ran: true, value: 'ok' })
  })

  it('다른 이름끼리는 서로 막지 않는다', async () => {
    let release: (() => void) | null = null
    const held = new Promise<void>((res) => { release = res })
    const a = withJobLock('test-d', async () => { await held; return 'a' })
    await new Promise((r) => setTimeout(r, 300))

    const b = await withJobLock('test-e', async () => 'b')
    expect(b).toEqual({ ran: true, value: 'b' })
    release!()
    await a
  })

  it('상한을 넘긴 작업은 끝난 값을 돌려주고 overran 을 붙인다 — 실패가 아니다(step-9 Q7)', async () => {
    const r = await withJobLock('test-f', async () => {
      await new Promise((res) => setTimeout(res, 1_500))
      return 'done'
    }, { limitMs: 1_000 })
    expect(r).toEqual({ ran: true, value: 'done', overran: true })
  })

  it('상한을 넘기면 그동안 잠금이 풀려 다음 실행이 돈다 — 그래서 작업은 멱등해야 한다', async () => {
    const first = withJobLock('test-g', async () => {
      await new Promise((res) => setTimeout(res, 2_000))
      return 'first'
    }, { limitMs: 1_000 })
    await new Promise((res) => setTimeout(res, 1_300))
    const second = await withJobLock('test-g', async () => 'second')
    expect(second).toEqual({ ran: true, value: 'second' })
    expect(await first).toEqual({ ran: true, value: 'first', overran: true })
  })
})
