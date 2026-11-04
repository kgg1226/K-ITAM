// 최초 설치용 계정을 만든다.
// 운영 정책(12자)을 시드에서 우회하기 위해, 길이 제한만 낮춘 별도 인스턴스를 쓴다.
// 해시 함수는 운영과 같은 것을 쓰므로 로그인 검증은 정상 동작한다.
import { betterAuth } from 'better-auth'
import { prismaAdapter } from 'better-auth/adapters/prisma'
import { prisma } from '../core/infra/db'
import { hashPassword, verifyPassword } from '../lib/password'

const ADMIN_EMAIL = 'admin@asset-ledger.local'
const ADMIN_PASSWORD = '1234'

const seedAuth = betterAuth({
  database: prismaAdapter(prisma, { provider: 'postgresql' }),
  secret: process.env.BETTER_AUTH_SECRET!,
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 4,
    password: { hash: hashPassword, verify: verifyPassword },
  },
})

async function main() {
  const existing = await prisma.user.findUnique({ where: { email: ADMIN_EMAIL } })
  if (existing) {
    console.log('기본 계정이 이미 있습니다. 건너뜁니다.')
    return
  }

  await seedAuth.api.signUpEmail({
    body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD, name: 'admin' },
  })

  await prisma.user.update({
    where: { email: ADMIN_EMAIL },
    data: { role: 'SUPERADMIN', mustChangePassword: true },
  })

  console.log('기본 계정 생성 완료')
  console.log(`  ID       ${ADMIN_EMAIL}`)
  console.log(`  비밀번호 ${ADMIN_PASSWORD}`)
  console.log('  최초 로그인 후 비밀번호 변경이 강제됩니다.')
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (e) => {
    console.error(e)
    await prisma.$disconnect()
    process.exit(1)
  })
