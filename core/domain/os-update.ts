/**
 * 운영 서버 OS 업데이트 적용 기록의 순수 규칙(02-data-model "os_update_record", 03-flows 26 "서버 OS 업데이트 줄",
 * 05-operations "서버 OS 업데이트", 03-decisions 13-312 · 리뷰 R-264). 서버 명령의 인자 읽기와 정기 점검 줄이 볼 기간을 한곳에 둔다.
 * 외부 라이브러리를 쓰지 않는다(절대 규칙 5).
 */
import { kstDayStart, shiftDays } from './day'
import { periodDeadline } from './periodic-check'

export const OS_UPDATE_RESULTS = ['OK', 'FAIL'] as const
export type OsUpdateResult = (typeof OS_UPDATE_RESULTS)[number]

/** 서버 OS 판 — 영숫자로 시작하고 영숫자 · 점 · 하이픈 · 밑줄 1 ~ 64자(예 `2023.9.20261201`). 셸 · 글에 그대로 넣어도 안전한 꼴만 받는다 */
export const OS_VERSION = /^[0-9A-Za-z][0-9A-Za-z._-]{0,63}$/

export type OsUpdateInput = { result: OsUpdateResult; from: string; to: string }

/** 서버 명령의 인자(`--result OK --from <판> --to <판>`)를 읽는다. 틀리면 이유 한 줄 */
export function parseOsUpdateArgs(argv: readonly string[]): OsUpdateInput | { error: string } {
  const v: Record<string, string> = {}
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!
    if (!/^--(result|from|to)$/.test(a)) return { error: `모르는 인자입니다: ${a}` }
    const next = argv[i + 1]
    if (next === undefined || next.startsWith('--')) return { error: `${a} 의 값이 없습니다` }
    v[a.slice(2)] = next
    i++
  }
  const result = (v.result ?? '').toUpperCase()
  if (!(OS_UPDATE_RESULTS as readonly string[]).includes(result)) return { error: '--result 는 OK 또는 FAIL 입니다' }
  const from = v.from ?? ''
  const to = v.to ?? ''
  if (!OS_VERSION.test(from)) return { error: '--from 은 영숫자 · 점 · 하이픈 · 밑줄 64자까지입니다' }
  if (!OS_VERSION.test(to)) return { error: '--to 는 영숫자 · 점 · 하이픈 · 밑줄 64자까지입니다' }
  return { result: result as OsUpdateResult, from, to }
}

/**
 * 매월 대상 기간(`YYYY-MM`)의 적용 기록을 찾을 범위 `[gte, lt)`. 그 달 1일 00:00 부터 기한일(다음 달 10일) 23:59(한국 시각)까지 —
 * 정기 점검 때(다음 달 1 ~ 10일) 적용해도 그 달 기록으로 본다(03-flows 26 "서버 OS 업데이트 줄").
 */
export function osUpdateWindow(period: string): { gte: Date; lt: Date } {
  return { gte: kstDayStart(`${period}-01`), lt: kstDayStart(shiftDays(periodDeadline('MONTHLY', period), 1)) }
}
