// 한국은행 경제통계시스템(ECOS) 소비자물가지수 받기(05-operations "소비자물가 수집", 03-decisions 13-189, 리뷰 R-101).
//
// 보내는 값은 **통계표 · 기간 · 인증키뿐**이라 개인정보가 나가지 않는다. 인증키는 환경 변수 `ECOS_API_KEY` 로만 읽고, **요청 주소의 한 칸**
// 이라 오류 문구 · 로그에 주소를 남기지 않는다(절대 규칙 9 의 정신 — 환율 수집과 같다). 저장은 `service.ts` 의 `runCpiCollect` 가 한다.

import type { CpiIndexRow } from './rules'

const BASE = 'https://ecos.bok.or.kr/api/StatisticSearch'
/** 통계표 4.2.1. 소비자물가지수 · 월 · 총지수 — 실제 응답으로 확인했다(2026-12-08) */
const TABLE = '901Y009/M'
const ITEM = '0'
/** 받아 오는 달 수 — 12개월 앞 지수가 있어야 상승률을 셀 수 있다 */
export const ECOS_MONTHS = 24
/** 응답 코드 — 데이터 없음은 오류가 아니다. 그 밖의 코드(예: `INFO-100` 인증키 오류)는 던진다 */
const NO_DATA = 'INFO-200'

/** 주소를 받아 JSON 을 돌려준다 — 테스트가 응답을 흉내 낼 때 바꾼다 */
export type EcosFetch = (url: string) => Promise<unknown>

const realFetch: EcosFetch = async (url) => {
  const res = await fetch(url, { signal: AbortSignal.timeout(20_000) })
  if (!res.ok) throw new Error(`소비자물가 수집 응답 ${res.status}`)
  return res.json()
}

/**
 * `from` ~ `to`(YYYY-MM) 의 월별 지수 줄. 데이터가 없으면 null. 키가 틀렸거나(`INFO-100`) 받지 못하면 던진다 — 키가 틀려도 0건 수집으로
 * 끝나면 몇 달째 소비자물가가 없는 것을 모른다(환율 수집과 같은 함정, 05-operations).
 */
export async function fetchCpiIndex(key: string, from: string, to: string, fetchJson: EcosFetch = realFetch): Promise<CpiIndexRow[] | null> {
  const url = `${BASE}/${encodeURIComponent(key)}/json/kr/1/${ECOS_MONTHS + 12}/${TABLE}/${from.replace('-', '')}/${to.replace('-', '')}/${ITEM}`
  let body: unknown
  try {
    body = await fetchJson(url)
  } catch (e) {
    // 오류 본문 · 원인에 요청 주소(키)가 들어갈 수 있다 — 받은 오류를 넘기지 않고 이름만 담아 새로 만든다(로그는 작업을 돌린 쪽이 남긴다)
    throw new Error(`소비자물가 수집 실패: 응답을 받지 못했습니다(${e instanceof Error ? e.name : 'unknown'})`)
  }
  const b = body as { RESULT?: { CODE?: unknown }; StatisticSearch?: { row?: unknown } }
  const code = typeof b?.RESULT?.CODE === 'string' ? b.RESULT.CODE : null
  if (code === NO_DATA) return null
  if (code !== null) throw new Error(`소비자물가 수집 실패: 응답 코드 ${code}`)
  const rows = b?.StatisticSearch?.row
  return Array.isArray(rows) ? (rows as CpiIndexRow[]) : null
}
