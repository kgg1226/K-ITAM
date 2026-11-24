// Next.js 16 — 이 파일이 과거의 middleware.ts 다. 함수 이름도 proxy 여야 한다.
// 런타임은 nodejs 로 고정이며 바꿀 수 없다. 덕분에 Prisma 를 쓸 수 있다.
import { NextResponse, type NextRequest } from 'next/server'
import { auth } from '@/lib/auth'
import { clientIp } from '@/core/http/client-ip'
import { DENIED_CODE, DENIED_MESSAGE, isAllowlisted, isBlockedIp, isOutsideAllowlist } from '@/core/app/access/guard'
import { createAutoBlock, isBurst, noteSignInAttempt } from '@/core/app/access/burst'

// /api/health 는 배포가 로그인 없이 부른다(step-9). 본문은 ok/down 한 마디다.
const PUBLIC = [/^\/api\/auth\//, /^\/[a-z]{2}\/login$/, /^\/api\/health$/]
const SIGN_IN = /^\/api\/auth\/sign-in\//

// 강제 변경 중에도 지나갈 수 있어야 하는 경로.
// 플래그를 내리는 api 를 여기서 막으면 변경을 마쳐도 계속 변경 화면으로 끌려온다.
const PASSWORD_FLOW = [/\/password$/, /^\/api\/me\/password-changed$/]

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

export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl
  const ip = clientIp(req.headers)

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

  // 2 · 세션. 공개 경로에서도 본다 — 시스템 운영자 IP 검사는 /api/auth/* 에도 걸려야 한다.
  //     그러지 않으면 목록 밖에서 훔친 세션으로 비밀번호 변경 같은 인증 api 를 부를 수 있다.
  const session = await auth.api.getSession({ headers: req.headers })

  // 3 · IP 제한 — 제한 대상(최고 관리자 · 지정한 사람)의 세션만(03-flows 2 · 03-decisions 7-8). 로그인 전에는
  //     누구인지 모르므로 세션 뒤에 둔다. 목록 밖 로그인 자체는 lib/auth.ts 의 훅이 비밀번호를 확인한 뒤 거부한다.
  if (session && (await isOutsideAllowlist({ userId: session.user.id, role: (session.user as { role?: string }).role }, ip))) {
    return denied(pathname)
  }

  if (PUBLIC.some((p) => p.test(pathname))) return NextResponse.next()

  if (!session) {
    return NextResponse.redirect(new URL('/ko/login', req.url))
  }

  // 4 · 비밀번호 강제 변경
  const mustChange = (session.user as { mustChangePassword?: boolean }).mustChangePassword
  if (mustChange && !PASSWORD_FLOW.some((p) => p.test(pathname))) {
    return NextResponse.redirect(new URL('/ko/password', req.url))
  }

  return NextResponse.next()
}

export const config = {
  // _next 전체를 뺀다. static·image 만 빼면 dev 의 /_next/hmr 웹소켓까지 이 함수를 타고,
  // 업그레이드 요청에 리다이렉트가 돌아가 핸드셰이크가 깨진다.
  matcher: ['/((?!_next/|favicon.ico|.*\\.).*)'],
}
