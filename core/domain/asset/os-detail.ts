// OS 상세 버전과 기록일(docs/flows/eol.md "OS 상세 버전과 기록일", 03-decisions 13-444 · 리뷰 R-414).
// 화면 · API · CSV · 매일 수집이 같은 함수로 값을 통일하고 기록일을 정한다. 종료일 판정에는 쓰지 않는다.

/** 저장 상한 — 그 밖의 OS · 장비는 형식을 검사하지 않고 60자까지 */
export const OS_DETAIL_MAX = 60

/**
 * 입력 · 수집한 상세 버전 → 저장할 값. Windows 는 앞부분의 `10.0.` 을 제외해 수집한 값과 형식을 통일한다
 * (`10.0.26100.10253` → `26100.10253`). 그 밖의 OS 는 받은 값 그대로다. 빈 값은 null.
 */
export function normalizeOsDetail(osProduct: string | null | undefined, raw: string | null | undefined): string | null {
  const v = (raw ?? '').trim()
  if (!v) return null
  const product = (osProduct ?? '').trim().toLowerCase()
  if (product === 'windows') return v.replace(/^10\.0\.(?=\d)/, '')
  return v
}

/**
 * PC 관리 프로그램이 준 OS 이름 · 버전 · 빌드 → 상세 버전. Windows 와 macOS 만 반영한다. 모르면 null(기존 값 유지).
 * Windows 는 `10.0.` 을 제외하고(업데이트 번호가 없는 값은 `26100`), macOS 는 받은 값 그대로이며 Jamf 의 `build` 는 괄호로 결합한다
 * (`10.15.3 (19D2064)`).
 */
export function osDetailOfDevice(osName: string | null, osVersion: string | null, osBuild?: string | null): string | null {
  const name = (osName ?? '').trim().toLowerCase()
  const ver = (osVersion ?? '').trim()
  if (!ver) return null
  if (name.startsWith('windows')) {
    const m = /^10\.0\.(\d+(?:\.\d+)?)$/.exec(ver)
    const v = m ? m[1]! : /^\d+(?:\.\d+)?$/.test(ver) ? ver : null
    return v && v.length <= OS_DETAIL_MAX ? v : null
  }
  if (name.startsWith('mac')) {
    const build = (osBuild ?? '').trim()
    const v = build && !ver.includes('(') ? `${ver} (${build})` : ver
    return v.length <= OS_DETAIL_MAX ? v : null
  }
  return null
}

export type OsDetailFields = { osDetail: string | null; osDetailAt: string | null }

/**
 * 새 값을 받은 뒤의 두 칸 — 값이 변경되면 기록일을 오늘(한국 날짜)로, 같은 값이면 기록일을 유지, 값을 지우면 함께 비운다.
 * 기록일은 화면 · API · CSV 로 받지 않는다.
 */
export function nextOsDetail(before: OsDetailFields, next: string | null, today: string): OsDetailFields {
  if (next === null) return { osDetail: null, osDetailAt: null }
  if (next === before.osDetail) return { osDetail: before.osDetail, osDetailAt: before.osDetailAt ?? today }
  return { osDetail: next, osDetailAt: today }
}

/**
 * "자동" 태그 — 자산의 값이 마지막으로 수집한 값과 같은가(docs/screens/lifecycle.md "OS 상세 버전"). 수집 상태에는 Jamf 의 빌드가
 * 남지 않으므로 macOS 는 괄호 앞의 버전만 비교한다.
 */
export function isCollectedOsDetail(osDetail: string | null, collected: string | null): boolean {
  if (!osDetail || !collected) return false
  if (osDetail === collected) return true
  return osDetail.replace(/\s*\(.*\)$/, '') === collected.replace(/\s*\(.*\)$/, '') && collected.indexOf('(') < 0
}
