/**
 * 변경 api 는 같은 출처만(07-permissions "세션 정책", 03-decisions 13-46 · 05-questions SA-2 (가)).
 *
 * 세션 쿠키는 `SameSite=Lax` 라 다른 **사이트**의 요청에는 실리지 않지만, 같은 사이트의 다른 **출처**(같은 등록 도메인의
 * 다른 서비스 · 같은 서버의 다른 포트)는 막지 못한다. 그래서 `proxy.ts` 가 세션을 읽기 전에 이 함수로 한 겹 더 거른다.
 * 외부 라이브러리를 쓰지 않는다(절대 규칙 5) — `URL` 은 런타임 내장이다.
 */

/** 막을 때 api 응답의 코드 — 화면이 까닭을 고를 때 쓴다 */
export const CROSS_ORIGIN_CODE = 'CROSS_ORIGIN'

/** 상태를 바꾸는 메서드. `GET` · `HEAD` · `OPTIONS` 는 보지 않는다 */
const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

/** 통과시키는 `Sec-Fetch-Site` — 같은 출처, 또는 사람이 주소창 · 북마크로 연 요청. `same-site` 는 막는다(막으려는 것이 그것이다) */
const SAME_SITE_FETCH = new Set(['same-origin', 'none'])

export type OriginCheck = {
  method: string
  pathname: string
  /** `Sec-Fetch-Site` 머리글 — 없으면 null */
  secFetchSite: string | null
  /** `Origin` 머리글 — 없으면 null */
  origin: string | null
  /** 원장 주소(`BETTER_AUTH_URL`) — 없으면 null 이고, 그때는 `Sec-Fetch-Site` 로만 통과한다 */
  appOrigin: string | null
}

/** 두 주소가 같은 출처인가. 끝 `/` · 대소문자 · 기본 포트는 `URL` 이 맞춘다. 읽을 수 없거나 `null` 이면 아니다 */
function sameOrigin(a: string | null, b: string | null): boolean {
  if (!a || !b || a === 'null') return false
  try {
    return new URL(a).origin === new URL(b).origin
  } catch {
    return false
  }
}

/**
 * 이 요청을 출처 때문에 막아야 하는가. `/api/*` 의 `POST` · `PUT` · `PATCH` · `DELETE` 만 본다 — `/api/auth/*` 는 Better Auth 가
 * 자기 경로의 변경 요청에 `Origin` 을 이미 본다. 통과는 `Sec-Fetch-Site` 가 `same-origin` · `none` 이거나 `Origin` 이 원장 출처와
 * 같을 때. 둘 다 없는 요청(브라우저가 아닌 호출)도 막는다 — 원장의 변경 api 를 브라우저 밖에서 부르는 곳은 없다.
 */
export function isCrossOriginWrite(req: OriginCheck): boolean {
  if (!WRITE_METHODS.has(req.method.toUpperCase())) return false
  if (!req.pathname.startsWith('/api/') || req.pathname.startsWith('/api/auth/')) return false
  const site = req.secFetchSite?.trim().toLowerCase()
  if (site && SAME_SITE_FETCH.has(site)) return false
  return !sameOrigin(req.origin, req.appOrigin)
}
