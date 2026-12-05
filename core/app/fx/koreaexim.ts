// 한국수출입은행 공시 환율 수집. **매매기준율**을 쓴다 — 전신환 매도·매입과 다르다.
//
// 보내는 값은 **통화 코드와 날짜뿐**이라 개인정보가 나가지 않는다(05-operations).
// 인증키는 `.env` 로만 읽는다. 코드·문서·로그에 넣지 않는다.

import { prisma } from '@/core/infra/db'
import { dayToDate, kstToday } from '@/core/domain/day'
import { FX_CURRENCIES } from '@/core/domain/price-currency'
import { log } from '@/core/infra/log'
import { RESULT_MESSAGE, parseRate, parseUnit } from './parse'

/**
 * 우리가 쓰는 통화만 저장한다. 전부 받으면 쓰지 않는 행이 날마다 쌓인다. 목록은 단가 칸이 받는 통화와 한 곳이다
 * (core/domain/price-currency, 03-decisions 13-176 ③) — 여기서 받아오지 않는 통화를 단가 칸이 받으면 비용에서 빠진다.
 */
const WANTED: ReadonlySet<string> = new Set(FX_CURRENCIES)

const SOURCE = '한국수출입은행 매매기준율'
const BASE = 'https://oapi.koreaexim.go.kr/site/program/financial/exchangeJSON'

/**
 * 응답 한 줄. 파라미터(`authkey` `searchdate` `data=AP01`)와 필드 이름을
 * 실제 응답으로 확인했다(2026-11-06).
 */
type Row = {
  /** 통화 단위. `JPY(100)` 처럼 괄호가 붙어 온다. */
  cur_unit?: string | null
  /** 매매기준율. `1,466.67` 처럼 쉼표가 들어 있다. */
  deal_bas_r?: string | null
  /** 1 성공 / 2 DATA 코드 오류 / 3 인증키 오류 / 4 일일 한도 초과 */
  result?: number | null
}

/**
 * 그 날짜의 고시를 긁어 저장한다.
 *
 * **주말·공휴일에는 고시가 없다.** 빈 응답이면 그 날짜 행을 만들지 않는다 —
 * 쓸 때 직전 영업일 행을 찾으므로 빈 행을 만들면 오히려 방해가 된다.
 *
 * 이미 있는 날짜는 덮지 않는다. 한 번 적용한 환율이 나중에 바뀌면
 * 그 환율로 계산한 금액을 소명할 수 없다.
 */
export async function collectFxRates(day = kstToday()): Promise<{
  saved: number
  skipped: 'no-key' | 'holiday' | null
}> {
  const key = process.env.KOREAEXIM_API_KEY
  if (!key) {
    log.warn({ day }, '환율 인증키가 없어 수집을 건너뛴다')
    return { saved: 0, skipped: 'no-key' }
  }

  const url = `${BASE}?authkey=${encodeURIComponent(key)}&searchdate=${day.replace(/-/g, '')}&data=AP01`
  const res = await fetch(url, { signal: AbortSignal.timeout(20_000) })
  if (!res.ok) throw new Error(`환율 수집 응답 ${res.status}`)

  const rows = (await res.json()) as Row[]
  if (!Array.isArray(rows) || rows.length === 0) {
    // 고시가 없는 날이다. 오류가 아니다.
    return { saved: 0, skipped: 'holiday' }
  }

  // 오류를 먼저 가른다. 키가 틀려도 0건 수집으로 끝나면 며칠째 환율이 없는 것을 모른다.
  const bad = rows.find((r) => typeof r.result === 'number' && r.result !== 1)
  if (bad) {
    const why = RESULT_MESSAGE[bad.result!] ?? `알 수 없는 응답 코드 ${bad.result}`
    // 인증키는 로그에 남기지 않는다(규칙 9).
    throw new Error(`환율 수집 실패: ${why}`)
  }

  let saved = 0
  for (const r of rows) {
    if (!r.cur_unit || !r.deal_bas_r) continue
    const { currency, per } = parseUnit(r.cur_unit)
    if (!WANTED.has(currency)) continue

    const raw = parseRate(r.deal_bas_r)
    if (raw === null) {
      log.warn({ day, currency }, '환율 값을 읽지 못했다')
      continue
    }
    // 100 단위 고시는 1 단위로 맞춘다. 계약 금액은 늘 1 단위다.
    const rate = (Number(raw) / per).toFixed(6)

    const created = await prisma.fxRate.createMany({
      data: [{
        date: dayToDate(day), currency,
        rate: rate as unknown as never, source: SOURCE,
      }],
      // 이미 있으면 그대로 둔다. 적용한 환율이 나중에 바뀌면 소명할 수 없다.
      skipDuplicates: true,
    })
    saved += created.count
  }

  log.info({ day, saved, got: rows.length }, '환율 수집')
  return { saved, skipped: null }
}
