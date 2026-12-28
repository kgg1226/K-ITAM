// 환율 수집기(05-operations "환율 수집", 03-decisions 13-248, 리뷰 R-187). DB 를 쓰는 테스트다.
// 이 컨테이너에서는 고시 기관으로 나갈 수 없으므로 응답을 고정한다. 응답 모양은 실제로 받아 본 것(2026-11-06)과 같다 —
// 배열 한 줄마다 `result` · `cur_unit` · `deal_bas_r`(쉼표 있음). 인증키는 테스트용 가짜 값이다.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { prisma } from '@/core/infra/db'
import { collectFxRates, fillFxRates, FX_FILL_DAYS } from '@/core/app/fx/koreaexim'
import { cleanDb } from '../db/clean'

const KEY = 'test-key-not-real'
const TODAY = '2026-12-17'

/** 그 날의 고시 — 평일이면 세 줄(우리가 쓰지 않는 AED 포함), `holidays` 에 든 날은 빈 배열 */
function exim(holidays: readonly string[] = []) {
  const asked: string[] = []
  const fetchJson = vi.fn(async (url: string) => {
    const d = new URL(url).searchParams.get('searchdate')!
    const day = `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`
    asked.push(day)
    if (holidays.includes(day)) return []
    return [
      { result: 1, cur_unit: 'USD', deal_bas_r: '1,345.2' },
      { result: 1, cur_unit: 'JPY(100)', deal_bas_r: '868.5' },
      { result: 1, cur_unit: 'AED', deal_bas_r: '366.27' },
    ]
  })
  return { fetchJson, asked }
}

const rows = async () => (await prisma.fxRate.findMany({ orderBy: [{ date: 'asc' }, { currency: 'asc' }] }))
  .map((r) => [r.date.toISOString().slice(0, 10), r.currency, r.rate.toString(), r.source])

beforeEach(async () => {
  await cleanDb()
  process.env.KOREAEXIM_API_KEY = KEY
})
afterEach(() => { delete process.env.KOREAEXIM_API_KEY })

describe('collectFxRates — 그 날 하루', () => {
  it('쓰는 통화만 매매기준율로 저장한다 — JPY 는 1 단위로 나눈다', async () => {
    const { fetchJson } = exim()
    expect(await collectFxRates('2026-12-16', fetchJson)).toEqual({ saved: 2, skipped: null })
    expect(await rows()).toEqual([
      ['2026-12-16', 'JPY', '8.685', '한국수출입은행 매매기준율'],
      ['2026-12-16', 'USD', '1345.2', '한국수출입은행 매매기준율'],
    ])
  })

  it('이미 있는 날짜는 덮지 않는다', async () => {
    await prisma.fxRate.create({ data: { date: new Date('2026-12-16T00:00:00.000Z'), currency: 'USD', rate: '1350' as never, source: '한국수출입은행 매매기준율' } })
    const { fetchJson } = exim()
    expect((await collectFxRates('2026-12-16', fetchJson)).saved).toBe(1)
    expect((await rows()).find((r) => r[1] === 'USD')![2]).toBe('1350')
  })

  it('인증키 오류(result 3)는 던진다 — 0건 수집으로 묻히지 않게', async () => {
    const fetchJson = vi.fn(async () => [{ result: 3, cur_unit: null, deal_bas_r: null }])
    await expect(collectFxRates('2026-12-16', fetchJson)).rejects.toThrow('인증키가 올바르지 않습니다')
  })

  it('받지 못하면 던지되 오류 문구에 요청 주소(인증키)를 넣지 않는다', async () => {
    const fetchJson = vi.fn(async (url: string) => { throw new TypeError(`fetch failed ${url}`) })
    const err = await collectFxRates('2026-12-16', fetchJson).catch((e: Error) => e)
    expect(err).toBeInstanceOf(Error)
    expect((err as Error).message).toBe('환율 수집 실패: 응답을 받지 못했습니다(TypeError)')
    expect((err as Error).message).not.toContain(KEY)
  })
})

describe('fillFxRates — 지난 7일의 빈 날 채우기', () => {
  it('행이 없는 날만 묻고, 빠졌던 날(예: 12월 2일 같은 날)을 다음 실행이 채운다', async () => {
    // 12-12 · 12-15 는 이미 받았다. 12-13 · 12-14 는 주말이라 고시가 없다.
    for (const d of ['2026-12-12', '2026-12-15']) {
      await prisma.fxRate.create({ data: { date: new Date(`${d}T00:00:00.000Z`), currency: 'USD', rate: '1340' as never, source: '한국수출입은행 매매기준율' } })
    }
    const { fetchJson, asked } = exim(['2026-12-13', '2026-12-14'])
    const r = await fillFxRates(TODAY, fetchJson)

    expect(FX_FILL_DAYS).toBe(7)
    expect(asked).toEqual(['2026-12-11', '2026-12-13', '2026-12-14', '2026-12-16', '2026-12-17'])
    expect(r).toEqual({ saved: 6, filled: ['2026-12-11', '2026-12-16', '2026-12-17'], skipped: null })
    const usd = (await rows()).filter((x) => x[1] === 'USD').map((x) => x[0])
    expect(usd).toEqual(['2026-12-11', '2026-12-12', '2026-12-15', '2026-12-16', '2026-12-17'])
  })

  it('한 날이라도 오류면 던진다', async () => {
    const fetchJson = vi.fn(async () => [{ result: 4, cur_unit: null, deal_bas_r: null }])
    await expect(fillFxRates(TODAY, fetchJson)).rejects.toThrow('일일 조회 한도를 넘겼습니다')
  })

  it('인증키가 없으면 묻지 않고 건너뛴다', async () => {
    delete process.env.KOREAEXIM_API_KEY
    const { fetchJson } = exim()
    expect(await fillFxRates(TODAY, fetchJson)).toEqual({ saved: 0, filled: [], skipped: 'no-key' })
    expect(fetchJson).not.toHaveBeenCalled()
  })
})
