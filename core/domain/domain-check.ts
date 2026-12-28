// 도메인 · 인증서 만료일 자동 확인의 순수 판단(03-flows 33 · 03-decisions 13-283 · 리뷰 R-237). 외부 라이브러리를 쓰지 않는다.
//
// 네트워크(DNS · TLS · RDAP)는 core/app/domain-check 가 한다. 여기는 이름 검사 · 공인 주소 판정 · RDAP 응답 읽기 · 실패 태그 규칙만.
import { daysBetween, isRealDay, kstDayStart, kstToday, shiftDays } from './day'

/** 자동으로 읽는 두 속성 — 분류 "도메인" 템플릿(modules/classification/templates.ts)의 키 */
export const DOMAIN_EXPIRES_KEY = 'domain_expires'
export const SSL_EXPIRES_KEY = 'ssl_expires'
export const AUTO_RENEW_KEY = 'auto_renew'
export const DOMAIN_KEYS = [SSL_EXPIRES_KEY, DOMAIN_EXPIRES_KEY] as const

/** 자산 이력 종류 — 자동 확인이 만료일을 바꿨다(03-flows 6) */
export const DOMAIN_EVENT = 'DOMAIN_CHECK'

/** 수정 이력 스냅숏에 넣는 켜고 끄기 칸 이름(03-flows 33 "켜고 끄기") — 표시 말은 change-words `domainAuto` */
export const DOMAIN_AUTO_FIELD = 'domainAuto'

/** 실패 사유 코드 — 주소 · 응답은 남기지 않는다(절대 규칙 9) */
export const DOMAIN_FAIL_REASONS = ['NAME', 'PRIVATE', 'DNS', 'TLS', 'RDAP', 'PARSE'] as const
export type DomainFailReason = (typeof DOMAIN_FAIL_REASONS)[number]

/** 실패가 이어진 날이 이 수 이상이면 태그 · 오늘 할 일(03-flows 33 "사흘 이상") */
export const DOMAIN_FAIL_SHOW_DAYS = 3
/** 이 수를 넘으면 태그가 주황 */
export const DOMAIN_FAIL_WARN_DAYS = 7

/** IANA RDAP 부트스트랩(RFC 9224) */
export const RDAP_BOOTSTRAP_URL = 'https://data.iana.org/rdap/dns.json'
/** 하위 도메인이면 왼쪽부터 떼어 다시 조회하는 횟수 상한 */
export const RDAP_MAX_TRIES = 3

const LABEL_RE = /^(?!-)[a-z0-9-]{1,63}(?<!-)$/

/**
 * 자산 이름 → 확인할 호스트 이름(소문자, 끝 점 뺌). 도메인 꼴이 아니면 null(`NAME`).
 * IP 주소 그대로는 받지 않는다 — 인증서 · 등록 정보를 이름으로 확인하는 기능이다. 한글 도메인은 퓨니코드(xn--)로 적은 것만 받는다.
 */
export function hostnameOf(name: string | null | undefined): string | null {
  const v = (name ?? '').trim().toLowerCase().replace(/\.$/, '')
  if (!v || v.length > 253) return null
  const labels = v.split('.')
  if (labels.length < 2) return null
  if (!labels.every((l) => LABEL_RE.test(l))) return null
  // 최상위 도메인은 숫자만일 수 없다 — 1.2.3.4 같은 IP 꼴을 막는다
  if (/^\d+$/.test(labels[labels.length - 1]!)) return null
  return v
}

/** 왼쪽부터 한 칸씩 뗀 이름들 — 자기 자신부터, 최상위 바로 아래(등록 이름 후보)까지, `RDAP_MAX_TRIES` 개까지 */
export function parentNames(host: string): string[] {
  const labels = host.split('.')
  const out: string[] = []
  for (let i = 0; i <= labels.length - 2 && out.length < RDAP_MAX_TRIES; i++) out.push(labels.slice(i).join('.'))
  return out
}

function ipv4Parts(ip: string): number[] | null {
  const p = ip.split('.')
  if (p.length !== 4) return null
  const n = p.map((x) => (/^\d{1,3}$/.test(x) ? Number(x) : NaN))
  return n.every((x) => x >= 0 && x <= 255) ? n : null
}

function isPublicV4(n: number[]): boolean {
  const [a, b, c] = n as [number, number, number, number]
  if (a === 0 || a === 10 || a === 127) return false // 이 망 · 사설 · 루프백
  if (a === 100 && b >= 64 && b <= 127) return false // CGNAT
  if (a === 169 && b === 254) return false // 링크 로컬
  if (a === 172 && b >= 16 && b <= 31) return false // 사설
  if (a === 192 && b === 168) return false // 사설
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return false // IETF 예약 · 문서용 TEST-NET-1
  if (a === 192 && b === 88 && c === 99) return false // 6to4 중계(폐지)
  if (a === 198 && (b === 18 || b === 19)) return false // 성능 테스트용
  if (a === 198 && b === 51 && c === 100) return false // 문서용 TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return false // 문서용 TEST-NET-3
  if (a >= 224) return false // 멀티캐스트 · 예약 · 브로드캐스트
  return true
}

/** IPv6 문자열 → 16비트 여덟 칸. 끝에 IPv4 가 붙은 꼴(::ffff:1.2.3.4)도 푼다. 틀린 꼴이면 null */
function ipv6Words(ip: string): number[] | null {
  let s = ip.toLowerCase()
  const zone = s.indexOf('%')
  if (zone >= 0) return null // 영역 표시가 붙은 주소는 링크 로컬뿐 — 받지 않는다
  let tail: number[] = []
  const lastColon = s.lastIndexOf(':')
  if (s.slice(lastColon + 1).includes('.')) {
    const v4 = ipv4Parts(s.slice(lastColon + 1))
    if (!v4) return null
    tail = [(v4[0]! << 8) | v4[1]!, (v4[2]! << 8) | v4[3]!]
    s = s.slice(0, lastColon + 1) + '0:0'
  }
  const halves = s.split('::')
  if (halves.length > 2) return null
  const part = (h: string) => (h === '' ? [] : h.split(':'))
  const head = part(halves[0]!)
  const back = halves.length === 2 ? part(halves[1]!) : []
  const fill = 8 - head.length - back.length
  if (halves.length === 1 ? head.length !== 8 : fill < 0) return null
  const words = [...head, ...Array(halves.length === 2 ? fill : 0).fill('0'), ...back]
  if (words.length !== 8 || !words.every((w) => /^[0-9a-f]{1,4}$/.test(w))) return null
  const out = words.map((w) => parseInt(w, 16))
  if (tail.length) { out[6] = tail[0]!; out[7] = tail[1]! }
  return out
}

/**
 * 공인 주소인가(03-flows 33 ① — 서버 내부 요청 위조 방지). 사설 · 루프백 · 링크 로컬 · CGNAT · 문서용 · 멀티캐스트 · 예약은 false.
 * IPv6 는 전역 유니캐스트(2000::/3)만 공인으로 보고, 문서용(2001:db8::/32) · IPv4 를 품은 꼴(::ffff:0:0/96 · 6to4 2002::/16)은 품은 IPv4 로 본다.
 * 꼴을 모르면 false(접속하지 않는 쪽).
 */
export function isPublicIp(ip: string): boolean {
  const v4 = ipv4Parts(ip)
  if (v4) return isPublicV4(v4)
  const w = ipv6Words(ip)
  if (!w) return false
  // ::ffff:a.b.c.d — IPv4 대응 주소
  if (w.slice(0, 5).every((x) => x === 0) && w[5] === 0xffff) return isPublicV4([w[6]! >> 8, w[6]! & 255, w[7]! >> 8, w[7]! & 255])
  if ((w[0]! & 0xe000) !== 0x2000) return false // 2000::/3 밖(루프백 · 링크 로컬 fe80 · 고유 로컬 fc00 · 멀티캐스트 ff00 · ::)
  if (w[0] === 0x2001 && w[1] === 0x0db8) return false // 문서용
  if (w[0] === 0x2001 && w[1]! < 0x0200) return false // 2001::/23 IETF 프로토콜 할당(Teredo 등)
  if (w[0] === 0x2002) return isPublicV4([w[1]! >> 8, w[1]! & 255, w[2]! >> 8, w[2]! & 255]) // 6to4
  return true
}

/** 모든 주소가 공인일 때만 true. 주소가 없으면 false */
export const allPublic = (ips: readonly string[]): boolean => ips.length > 0 && ips.every(isPublicIp)

/**
 * 부트스트랩 JSON(RFC 9224 `services: [[tld...], [url...]]`)에서 이름의 최상위 도메인을 맡은 RDAP 서버 주소(https, 끝 `/`).
 * 가장 긴 접미사가 이긴다. 없으면 null(= RDAP 없음 → 도메인 만료일은 직접 입력). 형식이 틀리면 throw(`PARSE`).
 */
export function rdapServerFor(bootstrap: unknown, host: string): string | null {
  const services = (bootstrap as { services?: unknown } | null)?.services
  if (!Array.isArray(services)) throw new DomainParseError()
  let best: { len: number; url: string } | null = null
  for (const s of services) {
    if (!Array.isArray(s) || !Array.isArray(s[0]) || !Array.isArray(s[1])) continue
    const url = (s[1] as unknown[]).find((u): u is string => typeof u === 'string' && u.startsWith('https://'))
    if (!url) continue
    for (const t of s[0] as unknown[]) {
      if (typeof t !== 'string' || !t) continue
      const suffix = t.toLowerCase()
      if ((host === suffix || host.endsWith(`.${suffix}`)) && (!best || suffix.length > best.len)) {
        best = { len: suffix.length, url: url.endsWith('/') ? url : `${url}/` }
      }
    }
  }
  return best?.url ?? null
}

/** RDAP 도메인 응답(RFC 9083)의 `events` 중 `expiration` → 한국 날짜. 없거나 틀리면 null */
export function rdapExpiration(json: unknown): string | null {
  const events = (json as { events?: unknown } | null)?.events
  if (!Array.isArray(events)) return null
  for (const e of events) {
    const ev = e as { eventAction?: unknown; eventDate?: unknown }
    if (ev?.eventAction !== 'expiration' || typeof ev.eventDate !== 'string') continue
    const t = Date.parse(ev.eventDate)
    if (Number.isNaN(t)) return null
    return kstToday(new Date(t))
  }
  return null
}

/** 인증서의 `valid_to`(예 "Mar  1 12:00:00 2027 GMT") → 한국 날짜. 틀리면 null */
export function certDay(validTo: string | null | undefined): string | null {
  if (!validTo) return null
  const t = Date.parse(validTo)
  return Number.isNaN(t) ? null : kstToday(new Date(t))
}

/** 자동으로 채우는 키 — 켜짐일 때 저장이 사람 값을 받지 않는다. RDAP 없는 도메인 만료일은 사람이 적는다 */
export function autoKeysOf(s: { keys: readonly string[]; auto: boolean; rdap: boolean | null }): string[] {
  if (!s.auto) return []
  return s.keys.filter((k) => k === SSL_EXPIRES_KEY || (k === DOMAIN_EXPIRES_KEY && s.rdap !== false))
}

/** 원장에 적힌 날짜 값 — 'YYYY-MM-DD' 만 */
export const dayValue = (v: unknown): string | null => (typeof v === 'string' && isRealDay(v) ? v : null)

/** "확인 실패 · n일" 태그 — 첫 실패일부터 오늘까지(첫날 1일). 사흘 미만이면 null, 7일 넘으면 warn */
export function failTagOf(failSince: Date | null, now: Date): { days: number; warn: boolean } | null {
  if (!failSince) return null
  const days = daysBetween(kstToday(failSince), kstToday(now)) + 1
  if (days < DOMAIN_FAIL_SHOW_DAYS) return null
  return { days, warn: days > DOMAIN_FAIL_WARN_DAYS }
}

/**
 * 실패 시각이 이보다 앞이면 오늘 사흘째 이상이다 — 목록 거르기 · 오늘 할 일 건수가 `failSince < 이 값` 하나를 쓴다.
 * 첫 실패일(한국 날짜) <= 오늘 - 2 ⇔ failSince < (오늘 - 1) 00:00 KST
 */
export function failShowCutoff(now: Date): Date {
  return kstDayStart(shiftDays(kstToday(now), -(DOMAIN_FAIL_SHOW_DAYS - 2)))
}

export class DomainParseError extends Error {
  constructor() { super('응답 형식이 맞지 않는다') }
}
