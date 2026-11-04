import { betterAuth } from 'better-auth'
import { prismaAdapter } from 'better-auth/adapters/prisma'
import { prisma } from '@/core/infra/db'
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
})

export type Session = typeof auth.$Infer.Session
