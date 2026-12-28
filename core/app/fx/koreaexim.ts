// 한국수출입은행 공시 환율 수집. **매매기준율**을 쓴다 — 전신환 매도·매입과 다르다.
//
// 보내는 값은 **통화 코드와 날짜뿐**이라 개인정보가 나가지 않는다(05-operations).
// 인증키는 `.env` 로만 읽는다. 코드·문서·로그에 넣지 않는다.

import { prisma } from '@/core/infra/db'
import { dayOf, dayToDate, kstToday, shiftDays } from '@/core/domain/day'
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
 * 빠진 날을 다시 받는 폭 — 오늘을 넣어 7일(05-operations "환율 수집" 빠진 날, 03-decisions 13-248). 자동 적용이 거슬러 쓰는
 * 한도(`FX_MAX_AGE_DAYS` 7일)와 같다 — 그보다 오래된 날은 채워도 자동 적용이 쓰지 않는다.
 */
export const FX_FILL_DAYS = 7

/** 주소를 받아 JSON 을 돌려준다 — 테스트가 응답을 흉내 낼 때 바꾼다(소비자물가 수집 `EcosFetch` 와 같은 모양) */
export type FxFetch = (url: string) => Promise<unknown>

const realFetch: FxFetch = async (url) => {
  const res = await fetch(url, { signal: AbortSignal.timeout(20_000) })
  if (!res.ok) throw new Error(`환율 수집 응답 ${res.status}`)
  return res.json()
}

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
export async function collectFxRates(day = kstToday(), fetchJson: FxFetch = realFetch): Promise<{
  saved: number
  skipped: 'no-key' | 'holiday' | null
}> {
  const key = process.env.KOREAEXIM_API_KEY
  if (!key) {
    log.warn({ day }, '환율 인증키가 없어 수집을 건너뛴다')
    return { saved: 0, skipped: 'no-key' }
  }

  const url = `${BASE}?authkey=${encodeURIComponent(key)}&searchdate=${day.replace(/-/g, '')}&data=AP01`
  let body: unknown
  try {
    body = await fetchJson(url)
  } catch (e) {
    // 오류 본문 · 원인에 요청 주소(인증키)가 들어갈 수 있다 — 받은 오류를 넘기지 않고 새로 만든다(규칙 9, 소비자물가 수집과 같다)
    const why = e instanceof Error && /^환율 수집 응답 \d+$/.test(e.message) ? e.message : `응답을 받지 못했습니다(${e instanceof Error ? e.name : 'unknown'})`
    throw new Error(`환율 수집 실패: ${why}`)
  }

  const rows = body as Row[]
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

/**
 * 지난 `FX_FILL_DAYS` 일(오늘 포함) 가운데 **고시 행이 하나도 없는 날**을 다시 받는다 — 매일 11:00 작업(`fx-collect`)이 부른다
 * (05-operations "환율 수집" 빠진 날, 03-decisions 13-248, 리뷰 R-187).
 *
 * 오늘만 받으면 그날 서버가 멈췄거나 고시 기관이 응답하지 않은 날은 **영영 빈다** — 그 날을 기준일로 저장하는 외화 계약이
 * "이전의 고시 환율이 없습니다" 로 막히거나 7일 앞 고시로 물러난다. 다음 날 작업이 빈 날을 채우면 하루 늦게라도 메워진다.
 *
 * 주말 · 공휴일은 고시가 없어 행이 생기지 않으므로 폭 안에 있는 동안 날마다 다시 묻는다 — 많아야 하루 7번이라 일일 한도(1,000번)에
 * 걸리지 않는다. 이미 행이 있는 날은 묻지 않는다(있는 날짜는 덮지 않는다 — `collectFxRates`). 한 날이라도 오류면 던진다 —
 * 인증키 오류가 "0건" 으로 묻히지 않게.
 */
export async function fillFxRates(today = kstToday(), fetchJson: FxFetch = realFetch): Promise<{
  saved: number
  filled: string[]
  skipped: 'no-key' | null
}> {
  if (!process.env.KOREAEXIM_API_KEY) {
    log.warn({ today }, '환율 인증키가 없어 수집을 건너뛴다')
    return { saved: 0, filled: [], skipped: 'no-key' }
  }
  const from = shiftDays(today, -(FX_FILL_DAYS - 1))
  const have = new Set(
    (await prisma.fxRate.findMany({
      where: { date: { gte: dayToDate(from), lte: dayToDate(today) } },
      select: { date: true },
      distinct: ['date'],
    })).map((r) => dayOf(r.date)!),
  )

  let saved = 0
  const filled: string[] = []
  for (let day = from; day <= today; day = shiftDays(day, 1)) {
    if (have.has(day)) continue
    const r = await collectFxRates(day, fetchJson)
    saved += r.saved
    if (r.saved > 0) filled.push(day)
  }
  log.info({ from, today, saved, filled }, '환율 빈 날 채우기')
  return { saved, filled, skipped: null }
}
