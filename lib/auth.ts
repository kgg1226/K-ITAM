import { betterAuth } from 'better-auth'
import { prismaAdapter } from 'better-auth/adapters/prisma'
import { prisma } from '@/core/infra/db'
import { CLIENT_IP_HEADER } from '@/core/http/client-ip'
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
})

export type Session = typeof auth.$Infer.Session
