// Next.js 16 — 이 파일이 과거의 middleware.ts 다. 함수 이름도 proxy 여야 한다.
// 런타임은 nodejs 로 고정이며 바꿀 수 없다. 덕분에 Prisma 를 쓸 수 있다.
import { NextResponse, type NextRequest } from 'next/server'
import { auth } from '@/lib/auth'
import { clientIp } from '@/core/http/client-ip'
import { DENIED_CODE, DENIED_MESSAGE, isAllowlisted, isBlockedIp, isOutsideAllowlist } from '@/core/app/access/guard'
import { createAutoBlock, isBurst, noteSignInAttempt } from '@/core/app/access/burst'
import { endTooOldSession } from '@/core/app/access/session'
import { isSessionTooOld } from '@/core/domain/auth/session'
import { CROSS_ORIGIN_CODE, isCrossOriginWrite } from '@/core/domain/auth/origin'
import { authText, errorText } from '@/core/locales/ko'
import { errFields, log } from '@/core/infra/log'
import { featureOfPath, isFeatureOn } from '@/core/domain/features'
import { featuresNow } from '@/core/app/settings/features'
import { endedOfToken } from '@/core/app/access/multi-device'
import { endedParam } from '@/core/domain/access/multi-device'
import { isUnknownLocalePath } from '@/core/domain/auth/locale-path'
import { safeNextPath } from '@/core/domain/auth/next-path'

// /api/health 는 배포가 로그인 없이 부른다(step-9). 본문은 ok/down 한 마디다.
// 기기 등록 화면 · 기기 확인 상태는 비밀번호 단계를 지난 사람(세션 없음, 쿠키 `ledger_step`)이 연다 — 그 판정은 각자 한다(13-348)
const PUBLIC = [/^\/api\/auth\//, /^\/[a-z]{2}\/login$/, /^\/api\/health$/, /^\/[a-z]{2}\/device-register$/, /^\/api\/access\/device-step$/]
const SIGN_IN = /^\/api\/auth\/sign-in\//

// 강제 변경 중에도 지나갈 수 있어야 하는 경로.
// 플래그를 내리는 api 를 여기서 막으면 변경을 마쳐도 계속 변경 화면으로 끌려온다.
const PASSWORD_FLOW = [/\/password$/, /^\/api\/me\/password-changed$/]

/** 원장 주소의 출처 — 변경 api 의 `Origin` 과 맞춘다(07-permissions "변경 api 는 같은 출처만"). 없으면 `Sec-Fetch-Site` 로만 통과 */
const APP_ORIGIN = process.env.BETTER_AUTH_URL ?? null

/**
 * 403. 화면 요청에는 글자 한 줄(screens.md "접속 차단 안내"), api 요청에는 **코드를 단 JSON** 을 준다 —
 * 로그인 화면은 상태 코드가 아니라 이 코드로 문구를 고른다(R-21). 코드가 없으면 IP 문구를 쓰지 않는다.
 */
function denied(pathname: string) {
  if (pathname.startsWith('/api/')) {
    return NextResponse.json({ code: DENIED_CODE, message: DENIED_MESSAGE }, { status: 403 })
  }
  return new NextResponse(DENIED_MESSAGE, {
    status: 403,
    headers: { 'content-type': 'text/plain; charset=utf-8' },
  })
}

/** 404. api 는 toResponse 의 NotFound 와 같은 본문, 화면은 글자 한 줄 — 어느 쪽도 화면의 자료를 싣지 않는다 */
function notFound(pathname: string) {
  if (pathname.startsWith('/api/')) return NextResponse.json({ message: '찾을 수 없습니다.' }, { status: 404 })
  return new NextResponse('찾을 수 없습니다.', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } })
}

/**
 * 401 — 로그인하지 않았거나 세션이 끝났다. 화면 요청은 로그인 화면으로 보내고, api 요청은 코드를 단 JSON 을 준다.
 * 앱이 끝낸 세션(다른 곳 로그인 · 기기 해제, 13-348)이면 로그인 화면에 `?ended=` 와 끝난 시각 `?at=` 을 붙인다 — band 한 줄.
 * 요청한 화면의 경로와 질의는 `?next=` 로 전달한다(13-403 · 리뷰 R-356) — 대시보드(`/ko`)는 붙이지 않고, 화면 조각 요청 표시
 * `_rsc` 는 뺀다. 허용 판정은 로그인 화면이 다시 한다
 */
async function signInRequired(req: NextRequest) {
  if (req.nextUrl.pathname.startsWith('/api/')) {
    return NextResponse.json({ code: 'SIGN_IN_REQUIRED', message: authText.signInRequired }, { status: 401 })
  }
  const to = new URL('/ko/login', req.url)
  const next = nextOf(req.nextUrl)
  if (next) to.searchParams.set('next', next)
  const token = sessionTokenOf(req)
  const ended = token ? await endedOfToken(token) : null
  const param = ended ? endedParam(ended.reason) : null
  if (ended && param) {
    to.searchParams.set('ended', param)
    to.searchParams.set('at', ended.at.toISOString())
  }
  return NextResponse.redirect(to)
}

/** 로그인한 뒤 열 화면 — 요청한 경로와 질의(`_rsc` 제외). 대시보드 · 허용하지 않는 값이면 null(07-permissions-session "로그인한 뒤 표시할 화면") */
function nextOf(url: URL): string | null {
  const search = new URLSearchParams(url.search)
  search.delete('_rsc')
  const q = search.toString()
  const path = safeNextPath(url.pathname + (q ? `?${q}` : ''))
  return path === null || path === '/ko' || path === '/ko/' ? null : path
}

/** 세션 쿠키의 토큰 — 값은 `토큰.서명` 을 URL 인코딩한 것. 서명은 보지 않는다(끝난 줄을 찾는 열쇠로만 쓴다) */
function sessionTokenOf(req: NextRequest): string | null {
  const raw = req.cookies.getAll().find((c) => /session_token$/.test(c.name))?.value
  if (!raw) return null
  const v = decodeURIComponent(raw)
  const dot = v.lastIndexOf('.')
  return dot > 0 ? v.slice(0, dot) : v
}

/**
 * Better Auth 가 세션을 밀며 다시 쓴 쿠키(Set-Cookie)를 응답에 싣는다. 세션을 5분마다 밀어도 브라우저의 쿠키가
 * 처음 만료(30분)에 사라지면 쓰는 중에 로그아웃된다 — 쿠키도 함께 밀려야 한다(07-permissions "세션 정책").
 */
function withAuthCookies(res: NextResponse, authHeaders: Headers | null): NextResponse {
  for (const c of authHeaders?.getSetCookie() ?? []) res.headers.append('set-cookie', c)
  return res
}

/** 끊은 세션의 쿠키를 지운다. 행을 지웠으므로 남아도 쓸 수 없지만, 브라우저에 죽은 쿠키를 남기지 않는다. */
function dropSessionCookies(req: NextRequest, res: NextResponse): NextResponse {
  for (const { name } of req.cookies.getAll()) {
    if (/session_(token|data)$/.test(name)) {
      res.cookies.set(name, '', { maxAge: 0, path: '/', httpOnly: true, secure: name.startsWith('__Secure-') })
    }
  }
  return res
}

/** 503 의 api 본문 코드(screens/core-login "오류 화면") */
const SERVER_UNAVAILABLE_CODE = 'SERVER_UNAVAILABLE'

/**
 * 503 — 입구 검사의 조회(차단 IP · 세션 · 허용 목록 · 기능 설정)가 실패했다(13-404 · 리뷰 R-357). 요청을 통과시키지 않는다 —
 * 검사하지 못한 요청을 화면으로 넘기면 차단 · 세션 8시간 · 꺼진 기능을 우회한다. 화면은 텍스트 한 줄(접속 차단 안내와 같은 형식),
 * api 는 코드를 단 JSON. 오류 내용은 응답에 싣지 않고 로그에만 남긴다
 */
function unavailable(pathname: string) {
  if (pathname.startsWith('/api/')) {
    return NextResponse.json({ code: SERVER_UNAVAILABLE_CODE, message: errorText.unavailableApi }, { status: 503 })
  }
  return new NextResponse(errorText.unavailable, {
    status: 503,
    headers: { 'content-type': 'text/plain; charset=utf-8' },
  })
}

export async function proxy(req: NextRequest) {
  try {
    return await guard(req)
  } catch (e) {
    log.error({ path: req.nextUrl.pathname, ...errFields(e) }, '요청 입구 검사의 조회 실패')
    return unavailable(req.nextUrl.pathname)
  }
}

async function guard(req: NextRequest) {
  const { pathname } = req.nextUrl
  const ip = clientIp(req.headers)

  // 0 · 지원하지 않는 언어의 화면 주소는 404 — 화면을 그리지 않으므로 자료를 조회하지 않는다. 적용 범위(아래 config)에
  //     빈틈이 생겨도 화면이 열리지 않게 하는 두 번째 확인이다(07-permissions-session "요청 입구 검사의 적용 범위", 13-420)
  if (isUnknownLocalePath(pathname, { dev: process.env.NODE_ENV === 'development' })) return notFound(pathname)

  // 1 · 자동 차단된 IP — 인증보다 앞, 모든 경로. 막히면 로그인 화면조차 보이지 않는다(03-flows 3).
  if (await isBlockedIp(ip)) return denied(pathname)

  // 1-1 · 로그인 시도 몰림 — 1초에 3회 이상이면 그 IP 를 막는다(03-flows 1·3). 여기서 세는 이유는
  //       Better Auth 의 속도 제한(10초 1회)에 걸린 시도가 훅까지 오지 않기 때문이다(07-pitfalls 54).
  //       허용 목록 IP 는 세지 않는다 — 사무실 NAT 로 사무실 전체가 막히지 않게(R-9).
  if (ip && req.method === 'POST' && SIGN_IN.test(pathname) && !(await isAllowlisted(ip))) {
    const n = noteSignInAttempt(ip)
    if (isBurst(n)) {
      // 겨눈 계정을 적어 두려고 본문을 한 번 읽는다. 막을 때만 읽는다.
      const body = (await req.clone().json().catch(() => null)) as { email?: unknown } | null
      await createAutoBlock(ip, n, typeof body?.email === 'string' ? body.email : null)
      return denied(pathname)
    }
  }

  // 1-2 · 변경 api 는 같은 출처만(07-permissions "세션 정책", 03-decisions 13-46). 세션을 읽기 전에 — 막을 요청으로 세션을 밀지 않는다.
  //       `SameSite=Lax` 쿠키는 같은 사이트의 다른 출처(같은 등록 도메인의 다른 서비스 · 다른 포트)를 막지 못한다. /api/auth/* 는 Better Auth 가 본다
  if (isCrossOriginWrite({
    method: req.method, pathname,
    secFetchSite: req.headers.get('sec-fetch-site'), origin: req.headers.get('origin'), appOrigin: APP_ORIGIN,
  })) {
    return NextResponse.json({ code: CROSS_ORIGIN_CODE, message: authText.crossOrigin }, { status: 403 })
  }

  // 2 · 세션. 공개 경로에서도 본다 — 시스템 운영자 IP 검사는 /api/auth/* 에도 걸려야 한다.
  //     그러지 않으면 목록 밖에서 훔친 세션으로 비밀번호 변경 같은 인증 api 를 부를 수 있다.
  //     유휴 30분이 지난 세션은 Better Auth 가 null 로 답하며 그 줄을 지운다. 5분이 지났으면 만료를 밀고 쿠키를 다시 쓴다.
  const got = await auth.api.getSession({ headers: req.headers, returnHeaders: true })
  let session = got.response
  const authHeaders = got.headers ?? null
  const pass = (res: NextResponse) => withAuthCookies(res, authHeaders)

  // 2-1 · 로그인 뒤 8시간(07-permissions "세션 정책", 05-questions U6-4 (가)). Better Auth 의 만료는 쓰는 동안 밀리므로 여기서
  //       로그인한 시각(createdAt)으로 판정한다 — 밀어도 createdAt 은 그대로다. 넘었으면 그 세션을 지우고 세션이 없는 것처럼 다룬다.
  //       배포 전에 만든 7일짜리 세션도 이 판정이 끊는다 — 따로 지우지 않는다.
  let ended = false
  if (session && isSessionTooOld(new Date(session.session.createdAt), new Date())) {
    await endTooOldSession(session.session.token, session.user.id)
    session = null
    ended = true
  }
  const finish = (res: NextResponse) => (ended ? dropSessionCookies(req, res) : pass(res))

  // 3 · IP 제한 — 제한 대상(최고 관리자 · 지정한 사람)의 세션만(03-flows 2 · 03-decisions 7-8). 로그인 전에는
  //     누구인지 모르므로 세션 뒤에 둔다. 목록 밖 로그인 자체는 lib/auth.ts 의 훅이 비밀번호를 확인한 뒤 거부한다.
  if (session && (await isOutsideAllowlist({ userId: session.user.id, role: (session.user as { role?: string }).role }, ip))) {
    return denied(pathname)
  }

  if (PUBLIC.some((p) => p.test(pathname))) return finish(NextResponse.next())

  // 화면 요청은 끝난 이유를 읽은 뒤 죽은 쿠키를 지운다. api 요청은 쿠키를 두어(원래대로) 다음 화면 요청이 이유를 읽게 한다
  if (!session) {
    const res = await signInRequired(req)
    return pathname.startsWith('/api/') ? finish(res) : dropSessionCookies(req, res)
  }

  // 4 · 비밀번호 강제 변경
  const mustChange = (session.user as { mustChangePassword?: boolean }).mustChangePassword
  if (mustChange && !PASSWORD_FLOW.some((p) => p.test(pathname))) {
    return finish(NextResponse.redirect(new URL('/ko/password', req.url)))
  }

  // 5 · 꺼진 기능(03-flows 37) — 그 기능의 화면 · api 는 누구에게나 404. 주소 꼴은 core/domain/features.ts 한 곳.
  //     기능에 속한 주소일 때만 설정을 읽는다. api 는 toResponse 의 NotFound 와 같은 본문, 화면은 없는 주소로 돌려 404 화면을 그린다
  const feature = featureOfPath(pathname)
  if (feature && !isFeatureOn(await featuresNow(), feature)) {
    if (pathname.startsWith('/api/')) return finish(NextResponse.json({ message: '찾을 수 없습니다.' }, { status: 404 }))
    const locale = pathname.split('/')[1] ?? 'ko'
    return finish(NextResponse.rewrite(new URL(`/${locale}/__feature-off`, req.url)))
  }

  return finish(NextResponse.next())
}

export const config = {
  // 제외는 이름으로만 지정한다(07-permissions-session "요청 입구 검사의 적용 범위", 13-420) — Next.js 의 정적 파일(static ·
  // image), 개발 서버의 자동 새로 고침 웹소켓(hmr · webpack-hmr — 이 함수를 타면 업그레이드 요청에 리다이렉트가 돌아가 핸드셰이크가
  // 깨진다), favicon.ico. 점이 든 주소나 `_next/` 의 다른 주소를 통째로 빼면 그 주소의 화면이 검사 없이 열린다.
  // 새로 뺄 파일은 설계 문서의 표를 먼저 고친다. 구조 테스트 tests/arch/proxy-matcher.test.ts 가 범위를 확인한다.
  matcher: ['/((?!_next/static/|_next/image$|_next/hmr$|_next/webpack-hmr$|favicon\\.ico$).*)'],
}
