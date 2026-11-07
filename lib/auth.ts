import { betterAuth } from 'better-auth'
import { prismaAdapter } from 'better-auth/adapters/prisma'
import { APIError, createAuthMiddleware, isAPIError } from 'better-auth/api'
import { deleteSessionCookie } from 'better-auth/cookies'
import { prisma } from '@/core/infra/db'
import { CLIENT_IP_HEADER, clientIp } from '@/core/http/client-ip'
import { DENIED_MESSAGE } from '@/core/app/access/guard'
import { DEVICE_COOKIE, onSignIn } from '@/core/app/access/sign-in'
import { hashPassword, verifyPassword } from './password'

export const auth = betterAuth({
  database: prismaAdapter(prisma, { provider: 'postgresql' }),
  secret: process.env.BETTER_AUTH_SECRET!,
  baseURL: process.env.BETTER_AUTH_URL!,

  emailAndPassword: {
    enabled: true,
    // 지시값 12자. NIST SP 800-63B Rev.4 는 15자 이상을 권장함.
    minPasswordLength: 12,
    autoSignIn: false,
    password: { hash: hashPassword, verify: verifyPassword },
  },

  user: {
    additionalFields: {
      role: { type: 'string', defaultValue: 'USER', input: false },
      mustChangePassword: { type: 'boolean', defaultValue: false, input: false },
      personId: { type: 'string', required: false, input: false },
    },
  },

  rateLimit: {
    enabled: true,
    window: 10,
    max: 20,
  },

  // 속도 제한의 열쇠와 세션에 적히는 IP. **설정하지 않으면 X-Forwarded-For 를 읽는다** —
  // 헤더 한 줄로 매번 새 버킷을 받아 속도 제한을 피할 수 있었다(07-pitfalls 53, 절대 규칙 8).
  advanced: {
    ipAddress: { ipAddressHeaders: [CLIENT_IP_HEADER] },
  },

  // 로그인 한 번의 뒤처리 — 접속 기록·최고관리자 IP 거부·기기 등록(03-flows 1·2).
  // after 훅은 비밀번호가 틀려 엔드포인트가 오류를 던져도 불린다. 그 오류가 context.returned 에 있다.
  hooks: {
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
        // 비밀번호는 맞았지만 목록 밖의 최고관리자다. 방금 만든 세션을 지우고 쿠키도 거둔다.
        await ctx.context.internalAdapter.deleteSession(fresh.session.token)
        deleteSessionCookie(ctx)
        throw new APIError('FORBIDDEN', { message: DENIED_MESSAGE })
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
