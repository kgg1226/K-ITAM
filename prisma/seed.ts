// 최초 설치용 계정을 만든다.
// 운영 정책(12자)을 시드에서 우회하기 위해, 길이 제한만 낮춘 별도 인스턴스를 쓴다.
// 해시 함수는 운영과 같은 것을 쓰므로 로그인 검증은 정상 동작한다.
import { betterAuth } from 'better-auth'
import { prismaAdapter } from 'better-auth/adapters/prisma'
import { prisma } from '../core/infra/db'
import { hashPassword, verifyPassword } from '../lib/password'

// **비밀번호를 코드에 적지 않는다.** `.env` 의 값을 읽고, 없으면 멈춘다 —
// 기본값을 두면 그 값이 운영까지 따라간다.
const ADMIN_EMAIL = process.env.SEED_ADMIN_EMAIL ?? 'admin@asset-ledger.local'
function mustEnv(name: string): string {
  const v = process.env[name]
  if (!v) throw new Error(`${name} 가 없습니다. .env 에 적은 뒤 다시 돌립니다.`)
  return v
}

const ADMIN_PASSWORD = mustEnv('SEED_ADMIN_PASSWORD')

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
  console.log('  비밀번호  .env 의 SEED_ADMIN_PASSWORD 를 보십시오')
  console.log('  최초 로그인 후 비밀번호 변경이 강제됩니다.')
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (e) => {
    console.error(e)
    await prisma.$disconnect()
    process.exit(1)
  })
