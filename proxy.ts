// Next.js 16 — 이 파일이 과거의 middleware.ts 다. 함수 이름도 proxy 여야 한다.
// 런타임은 nodejs 로 고정이며 바꿀 수 없다. 덕분에 Prisma 를 쓸 수 있다.
import { NextResponse, type NextRequest } from 'next/server'
import { auth } from '@/lib/auth'
import { isAllowed } from '@/core/domain/ip/cidr'
import { loadGuard } from '@/core/infra/ip-setting'
import { clientIp } from '@/core/http/client-ip'

const PUBLIC = [/^\/api\/auth\//, /^\/[a-z]{2}\/login$/]

// 강제 변경 중에도 지나갈 수 있어야 하는 경로.
// 플래그를 내리는 api 를 여기서 막으면 변경을 마쳐도 계속 변경 화면으로 끌려온다.
const PASSWORD_FLOW = [/\/password$/, /^\/api\/me\/password-changed$/]


export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl

  // 1 · IP 검사 — 인증보다 앞에 둔다. 막히면 로그인 화면조차 보이지 않는다.
  const guard = await loadGuard()
  if (guard.enabled && !isAllowed(clientIp(req.headers), guard.cidrs)) {
    return new NextResponse('접속이 허용되지 않은 네트워크입니다.', {
      status: 403,
      headers: { 'content-type': 'text/plain; charset=utf-8' },
    })
  }

  if (PUBLIC.some((p) => p.test(pathname))) return NextResponse.next()

  // 2 · 세션
  const session = await auth.api.getSession({ headers: req.headers })
  if (!session) {
    return NextResponse.redirect(new URL('/ko/login', req.url))
  }

  // 3 · 비밀번호 강제 변경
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
