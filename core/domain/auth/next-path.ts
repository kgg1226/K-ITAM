// 로그인한 뒤 표시할 화면(`?next=`)의 허용 판정 — 07-permissions-session "로그인한 뒤 표시할 화면"(03-decisions 13-403 · 리뷰 R-356).
// 전달할 때(proxy.ts)와 사용할 때(로그인 화면 · 로그인 입력) 같은 함수를 쓴다. 순수 함수 — 라이브러리를 쓰지 않는다(절대 규칙 5).
import { isLocale } from './locale-path'

/** 허용하는 값의 최대 길이. 넘으면 거부한다(07-permissions-session 표) */
export const NEXT_PATH_MAX = 2000

/** 로그인 · 기기 등록 · 비밀번호 변경 화면 — 로그인 뒤 다시 열면 같은 화면을 반복하므로 거부한다 */
const AUTH_SCREENS = new Set(['login', 'device-register', 'password'])

/** 경로 정리용 기준 주소 — 호스트가 없는 스킴이라, 해석한 뒤 호스트가 생기면 다른 출처를 가리키는 값이다 */
const BASE = 'x:/'

/**
 * 같은 사이트의 화면 경로(`/{언어}/…`)면 그 경로 · 질의 · 조각을 정규화해 돌려주고, 허용하지 않으면 null.
 * 거부: 문자열이 아님 · 2,000자 초과 · `/` 로 시작하지 않음 · `//` 로 시작 · 역슬래시 · 제어 문자 · 경로의 `%2f` · `%5c` ·
 * 다른 출처로 해석되는 값 · 지원하지 않는 언어 · `/api/` · 로그인 · 기기 등록 · 비밀번호 변경 화면.
 * 거부한 값은 호출한 쪽이 오류 없이 대시보드(`/ko`)로 처리한다.
 */
export function safeNextPath(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > NEXT_PATH_MAX) return null
  if (!raw.startsWith('/') || raw.startsWith('//')) return null
  // 역슬래시는 브라우저가 `/` 로 읽는다(`/\evil.example` → `//evil.example`). 제어 문자(탭 · 줄 바꿈 포함)는 URL 해석이 지워 버린다
  // eslint-disable-next-line no-control-regex -- 제어 문자를 찾는 것이 목적이다
  if (/[\\\u0000-\u001f\u007f]/.test(raw)) return null
  const path = raw.split(/[?#]/, 1)[0]
  // 경로에 인코딩한 `/` · `\` — 서버 · 프록시마다 해석이 달라 경로 판정을 우회할 수 있다
  if (/%(2f|5c)/i.test(path)) return null
  let url: URL
  try {
    url = new URL(raw, BASE)
  } catch {
    return null
  }
  if (url.protocol !== 'x:' || url.host !== '') return null
  // `..` · `.` 를 정리한 뒤의 경로로 판정한다(`/ko/../api/x` → `/api/x`)
  const parts = url.pathname.split('/')
  if (!isLocale(parts[1])) return null
  if (AUTH_SCREENS.has(parts[2] ?? '') && parts.length === 3) return null
  const out = url.pathname + url.search + url.hash
  return out.length > NEXT_PATH_MAX ? null : out
}
