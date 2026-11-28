// 최초 설치용 계정을 만든다.
//
// **길이 제한을 낮춘 별도 인스턴스를 쓰지만, 그것이 짧은 비밀번호를 허용한다는
// 뜻은 아니다.** 로그인은 `lib/auth.ts` 의 운영 인스턴스를 타고 거기 `minPasswordLength`
// 가 12 다. 12자 미만으로 시드하면 **계정은 만들어지는데 로그인에서 막히는**
// 상태가 된다 — 검증 환경에 `1234` 를 넣어 실제로 그랬다(07-pitfalls 49).
//
// 그래서 아래에서 길이를 먼저 본다. 별도 인스턴스는 해시 함수를 운영과 맞추기
// 위한 것이고, 길이 우회는 쓰지 않는다.
import { betterAuth } from 'better-auth'
import { prismaAdapter } from 'better-auth/adapters/prisma'
import { prisma } from '../core/infra/db'
import { writeSeedChangeLog } from '../core/app/record/change-log'
import { hashPassword, verifyPassword } from '../lib/password'

// **비밀번호를 코드에 적지 않는다.** `.env` 의 값을 읽고, 없으면 멈춘다 —
// 기본값을 두면 그 값이 운영까지 따라간다.
const ADMIN_EMAIL = process.env.SEED_ADMIN_EMAIL ?? 'admin@asset-ledger.local'
function mustEnv(name: string): string {
  const v = process.env[name]
  if (!v) throw new Error(`${name} 가 없습니다. .env 에 적은 뒤 다시 돌립니다.`)
  return v
}

/** 로그인이 요구하는 최소 길이. `lib/auth.ts` 의 `minPasswordLength` 와 같아야 한다. */
const LOGIN_MIN_LENGTH = 12

const ADMIN_PASSWORD = mustEnv('SEED_ADMIN_PASSWORD')
if (ADMIN_PASSWORD.length < LOGIN_MIN_LENGTH) {
  throw new Error(
    `SEED_ADMIN_PASSWORD 가 ${LOGIN_MIN_LENGTH}자보다 짧습니다. ` +
      '계정은 만들어지지만 로그인에서 막혀 아무도 들어갈 수 없습니다.',
  )
}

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

  // 역할 지정과 "기본 계정을 만들었다" 기록을 한 트랜잭션에(03-decisions 13-26, 03-flows 6 `USER_CREATE`).
  // 수행자는 없고 source 는 seed — 화면은 "시스템(초기 자료)". 이름 · 이메일 · 비밀번호는 적지 않는다.
  await prisma.$transaction(async (tx) => {
    const user = await tx.user.update({
      where: { email: ADMIN_EMAIL },
      data: { role: 'SUPERADMIN', mustChangePassword: true },
      select: { id: true },
    })
    await writeSeedChangeLog(tx, {
      entity: 'user', entityId: user.id, type: 'USER_CREATE', label: '기본 계정 (최초 설치)',
      action: 'CREATE', after: { role: 'SUPERADMIN', mustChangePassword: true },
    })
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
