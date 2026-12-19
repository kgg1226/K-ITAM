import { betterAuth } from 'better-auth'
import { prismaAdapter } from 'better-auth/adapters/prisma'
import { APIError, createAuthMiddleware, isAPIError } from 'better-auth/api'
import { deleteSessionCookie } from 'better-auth/cookies'
import { prisma } from '@/core/infra/db'
import { CLIENT_IP_HEADER, clientIp } from '@/core/http/client-ip'
import { AUTH_DEFAULT_LIMIT, CHANGE_PASSWORD_LIMIT, SIGN_IN_LIMIT } from '@/core/domain/access/limits'
import { SESSION_IDLE_SEC, SESSION_TOUCH_SEC } from '@/core/domain/auth/session'
import { DENIED_CODE, DENIED_MESSAGE } from '@/core/app/access/guard'
import { authText } from '@/core/locales/ko'
import { DEVICE_COOKIE, onSignIn } from '@/core/app/access/sign-in'
import { rehashOnSignIn } from '@/core/app/access/rehash'
import { errFields, log } from '@/core/infra/log'
import { PASSWORD_MIN_LENGTH, isShortPassword, skipsLengthCheck } from '@/core/domain/access/password'
import { demoEmail } from '@/core/infra/demo'
import { hashPassword, verifyPassword } from './password'

export const auth = betterAuth({
  database: prismaAdapter(prisma, { provider: 'postgresql' }),
  secret: process.env.BETTER_AUTH_SECRET!,
  baseURL: process.env.BETTER_AUTH_URL!,

  emailAndPassword: {
    enabled: true,
    // **가입을 끈다**(2026-11-19, 03-decisions S-1). 켜 두면 서버에 닿는 누구나 일반 임직원 계정을 만들어
    // 임직원 이름 · 이메일과 자산 목록을 읽는다. 계정은 시드(별도 인스턴스)와 나중의 SSO · 계정 만들기로만 생긴다
    // (07-permissions "계정은 어디서 생기나"). e2e/access.spec.ts 가 실제 주소로 거절되는지 본다.
    disableSignUp: true,
    // 지시값 12자(core/domain/access/password.ts 한 곳). 비밀번호 변경 · 계정 만들기가 이 값을 본다.
    // **로그인은 이 값을 보지 않는다**(1.7.16 — 07-pitfalls 49 바로잡음) — 아래 before 훅이 같은 값으로 막는다.
    // 시연 계정 하나의 예외(03-decisions 13-76) 때문에 이 값을 낮추지 않는다 — 낮추면 모든 계정이 풀린다.
    minPasswordLength: PASSWORD_MIN_LENGTH,
    autoSignIn: false,
    password: { hash: hashPassword, verify: verifyPassword },
  },

  // 세션 정책 — 유휴 30분(07-permissions "세션 정책", 05-questions U6-4 (가)). 만료를 30분으로 두고 쓰는 동안 5분에 한 번만
  // 민다(DB 쓰기도 5분에 한 번) — 실제로는 25 ~ 30분 사이에 끊긴다. 로그인 뒤 8시간은 여기서 지킬 수 없다(쓰는 동안 계속 밀린다).
  // proxy.ts 가 요청마다 createdAt 으로 판정한다. 값을 적지 않으면 라이브러리 기본값(7일, 하루마다 연장)이 조용히 이긴다.
  session: {
    expiresIn: SESSION_IDLE_SEC,
    updateAge: SESSION_TOUCH_SEC,
  },

  user: {
    additionalFields: {
      role: { type: 'string', defaultValue: 'USER', input: false },
      mustChangePassword: { type: 'boolean', defaultValue: false, input: false },
      personId: { type: 'string', required: false, input: false },
    },
  },

  // 값의 정본은 03-flows 1절 "로그인 속도"(R-9). **경로마다 명시한다** — 최상위 값만 두면
  // 라이브러리의 경로 기본값(로그인 10초 3회)이 조용히 이겨, 코드만 읽어서는 실제 값을 알 수 없었다.
  rateLimit: {
    enabled: true,
    window: AUTH_DEFAULT_LIMIT.window,
    max: AUTH_DEFAULT_LIMIT.max,
    customRules: {
      '/sign-in/email': SIGN_IN_LIMIT,
      '/change-password': CHANGE_PASSWORD_LIMIT,
    },
  },

  // 속도 제한의 열쇠와 세션에 적히는 IP. **설정하지 않으면 X-Forwarded-For 를 읽는다** —
  // 헤더 한 줄로 매번 새 버킷을 받아 속도 제한을 피할 수 있었다(07-pitfalls 53, 절대 규칙 8).
  advanced: {
    ipAddress: { ipAddressHeaders: [CLIENT_IP_HEADER] },
  },

  // 로그인 한 번의 뒤처리 — 로그인 이력·시스템 운영자 IP 거부·기기 등록(03-flows 1·2).
  // after 훅은 비밀번호가 틀려 엔드포인트가 오류를 던져도 불린다. 그 오류가 context.returned 에 있다.
  hooks: {
    // 로그인 길이 검사(03-flows 1 "비밀번호 길이"). 라이브러리의 로그인은 최소 길이를 보지 않으므로 여기서 본다 — 비밀번호를
    // 맞춰 보기 전에, 세션을 만들기 전에 막는다. 답은 틀린 비밀번호와 같다(401 INVALID_EMAIL_OR_PASSWORD) — 길이 규칙에 걸렸다는 것을
    // 밝히지 않는다. 예외는 검증 환경의 시연 계정 하나(DEMO_MODE 이고 이메일이 DEMO_ADMIN_EMAIL 과 같을 때, core/infra/demo.ts).
    before: createAuthMiddleware(async (ctx) => {
      if (ctx.path !== '/sign-in/email') return
      const body = ctx.body as { email?: unknown; password?: unknown } | undefined
      const password = typeof body?.password === 'string' ? body.password : ''
      const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : null
      if (!isShortPassword(password) || skipsLengthCheck(email, demoEmail())) return
      const headers = ctx.headers ?? new Headers()
      await onSignIn({ ip: clientIp(headers), userAgent: headers.get('user-agent'), email, ok: false, reason: 'INVALID_EMAIL_OR_PASSWORD' })
      throw new APIError('UNAUTHORIZED', { message: 'Invalid email or password', code: 'INVALID_EMAIL_OR_PASSWORD' })
    }),

    after: createAuthMiddleware(async (ctx) => {
      if (ctx.path !== '/sign-in/email') return
      const headers = ctx.headers ?? new Headers()
      const ip = clientIp(headers)
      const userAgent = headers.get('user-agent')
      const raw = (ctx.body as { email?: unknown } | undefined)?.email
      const email = typeof raw === 'string' ? raw.trim().toLowerCase() : null
      const returned = (ctx.context as { returned?: unknown }).returned
      const fresh = ctx.context.newSession

      if (isAPIError(returned) || !fresh) {
        const code = isAPIError(returned) ? (returned.body as { code?: string } | undefined)?.code : undefined
        const reason = code ?? (isAPIError(returned) ? String(returned.statusCode) : 'NO_SESSION')
        await onSignIn({ ip, userAgent, email, ok: false, reason })
        return
      }

      const verdict = await onSignIn({
        ip, userAgent, email, ok: true,
        userId: fresh.user.id,
        role: (fresh.user as { role?: string }).role,
        sessionToken: fresh.session.token,
        deviceToken: ctx.getCookie(DEVICE_COOKIE),
      })

      if (verdict.deny) {
        // 비밀번호는 맞았지만 들이지 않는다 — 목록 밖의 시스템 운영자, 또는 퇴사로 막힌 계정(03-flows 18).
        // 방금 만든 세션을 지우고 쿠키도 거둔다.
        await ctx.context.internalAdapter.deleteSession(fresh.session.token)
        deleteSessionCookie(ctx)
        // 코드를 단다 — 로그인 화면은 IP_NOT_ALLOWED 일 때만 "허용되지 않은 네트워크" 로 보이고,
        // 그 밖의 403 은 "로그인할 수 없습니다." 다(R-21). 막힌 계정이라는 사실은 밝히지 않는다.
        if (verdict.code === DENIED_CODE) throw new APIError('FORBIDDEN', { message: DENIED_MESSAGE, code: DENIED_CODE })
        throw new APIError('FORBIDDEN', { message: authText.cannotSignIn, code: verdict.code })
      }
      // 해시를 목표 매개변수로 다시 저장한다(13-271, R-221) — 맞춰 본 비밀번호는 이 요청의 본문에만 있다. 들이기로 한 뒤에만,
      // 실패해도 로그인은 그대로 둔다(다음 로그인 때 다시 한다). 로그에는 오류 종류만 남긴다(절대 규칙 9)
      const pw = (ctx.body as { password?: unknown } | undefined)?.password
      if (typeof pw === 'string') {
        await rehashOnSignIn(fresh.user.id, pw).catch((e: unknown) => log.warn({ ...errFields(e) }, '로그인 뒤 해시 재저장 실패'))
      }

      if (verdict.setDeviceToken) {
        ctx.setCookie(DEVICE_COOKIE, verdict.setDeviceToken, {
          httpOnly: true,
          sameSite: 'lax',
          secure: process.env.NODE_ENV === 'production',
          path: '/',
          maxAge: 60 * 60 * 24 * 400, // 브라우저가 허용하는 최대(400일)
        })
      }
    }),
  },
})

export type Session = typeof auth.$Infer.Session
