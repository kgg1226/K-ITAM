// 최초 설치용 계정을 만든다.
//
// **길이 제한을 낮춘 별도 인스턴스를 쓰지만, 그것이 짧은 비밀번호를 허용한다는
// 뜻은 아니다.** 로그인은 `lib/auth.ts` 의 운영 인스턴스를 타고, 거기서
// 로그인 길이가 12자다(새로 정할 때는 15, 13-306). 12자 미만으로 시드하면 **계정은 만들어지는데 로그인에서 막히는**
// 상태가 된다 — 검증 환경에 `1234` 를 넣어 실제로 그랬다(07-pitfalls 49).
//
// 그래서 계정을 만들기 전에 길이를 먼저 본다. 별도 인스턴스는 해시 함수를 운영과 맞추기
// 위한 것이고, 길이 우회는 쓰지 않는다.
import { betterAuth } from 'better-auth'
import { prismaAdapter } from 'better-auth/adapters/prisma'
import { prisma } from '../core/infra/db'
import { writeSeedChangeLog } from '../core/app/record/change-log'
import { resetDemoAccountTx } from '../core/app/access/demo'
import { PASSWORD_MIN_DEFAULT } from '../core/domain/access/password'
import { assertDemoPlace, demoAccount, demoOn, onVercel } from '../core/infra/demo'
import { SYSTEM_CTX } from '../core/domain/auth/ctx'
import { listStaleMonthContracts, rebuildStaleMonths } from '../modules/cost/service'
import { hashPassword, verifyPassword } from '../lib/password'
import { seedDemoData } from '../scripts/demo-data'

// **비밀번호를 코드에 적지 않는다.** `.env` 의 값을 읽고, 없으면 멈춘다 —
// 기본값을 두면 그 값이 운영까지 따라간다.
const ADMIN_EMAIL = process.env.SEED_ADMIN_EMAIL ?? 'admin@asset-ledger.local'
function mustEnv(name: string): string {
  const v = process.env[name]
  if (!v) throw new Error(`${name} 가 없습니다. .env 에 적은 뒤 다시 돌립니다.`)
  return v
}

/**
 * 시드 최고 관리자 비밀번호의 최소 길이 — 최소 길이 설정의 기본값(15자, 03-decisions 13-338)을 `core/domain/access/password.ts` 한 곳에서 읽는다
 * (07-pitfalls 49). 설치 직후에는 설정이 기본값이고, 관리자가 아직 낮출 수 없는 때라 기본값으로 본다. 시드 계정은 첫 로그인 때
 * 비밀번호 변경이 강제되어 그때 설정값 · 흔한 비밀번호 거절을 다시 거친다.
 */
const SEED_MIN_LENGTH = PASSWORD_MIN_DEFAULT

/**
 * 기본 계정을 **새로 만들 때만** 부른다. 이미 있으면 이 값을 쓰지 않으므로 검사하지도 않는다 — 검증 환경은 배포마다 시드를
 * 돌려, 먼저 검사하면 예전에 정한 짧은 값 하나가 이후 배포를 모두 멈춘다(07-pitfalls 49).
 */
function newAdminPassword(): string {
  const password = mustEnv('SEED_ADMIN_PASSWORD')
  if (password.length < SEED_MIN_LENGTH) {
    throw new Error(`SEED_ADMIN_PASSWORD 가 ${SEED_MIN_LENGTH}자보다 짧습니다. 최소 길이 설정의 기본값(${SEED_MIN_LENGTH}자) 이상으로 적습니다.`)
  }
  return password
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
  // 시연 모드를 Vercel 밖에서 켰으면 아무것도 만들지 않고 멈춘다(05-operations "검증 환경 — 예외 시연 계정")
  assertDemoPlace()
  await seedDefaultAccount()
  await seedDemoAccount()
  await rebuildContractMonthsOnVercel()
  await seedDemoDataOnVercel()
}

async function seedDefaultAccount() {
  const existing = await prisma.user.findUnique({ where: { email: ADMIN_EMAIL } })
  if (existing) {
    console.log('기본 계정이 이미 있습니다. 건너뜁니다.')
    return
  }

  const password = newAdminPassword()
  await seedAuth.api.signUpEmail({
    body: { email: ADMIN_EMAIL, password, name: 'admin' },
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

/**
 * 검증 환경의 시연 계정(03-decisions 13-76) — `DEMO_MODE` 일 때만. **배포마다** 만들거나, 이미 있으면 비밀번호를 환경변수 값으로
 * 되돌리고 막음 · 차단을 푼다. 계정 바꾸기와 이력(시드 기록)이 한 트랜잭션이다. 이메일 · 비밀번호는 출력에도 이력에도 적지 않는다.
 * 12자 예외는 이 계정 하나이므로 위의 길이 검사를 하지 않는다 — 로그인 경로가 이 이메일만 건너뛴다(lib/auth.ts).
 */
async function seedDemoAccount() {
  if (!demoOn()) return
  const demo = demoAccount()
  if (!demo) {
    console.log('시연 모드이지만 DEMO_ADMIN_EMAIL · DEMO_ADMIN_PASSWORD 가 모두 있지 않습니다. 시연 계정 단계를 건너뜁니다.')
    return
  }
  const passwordHash = await hashPassword(demo.password)
  const r = await prisma.$transaction(async (tx) => {
    const r = await resetDemoAccountTx(tx, { email: demo.email, passwordHash })
    // 대상 글에 id 조각 · 로그인 아이디를 적지 않는다 — 시연 계정의 아이디는 저장소 · 기록 어디에도 남기지 않는다(R-51 · 03-decisions 13-159 ④)
    const who = '시연 계정'
    if (r.created) {
      await writeSeedChangeLog(tx, {
        entity: 'user', entityId: r.userId, type: 'USER_CREATE', label: `${who} — 검증 환경 배포`,
        action: 'CREATE', after: { role: 'SUPERADMIN', mustChangePassword: false },
      })
      return r
    }
    await writeSeedChangeLog(tx, {
      entity: 'user', entityId: r.userId, type: 'PASSWORD_RESET', label: `${who} 비밀번호를 환경변수 값으로 되돌림 — 검증 환경 배포`,
      action: 'UPDATE', before: r.before, after: { role: 'SUPERADMIN', mustChangePassword: false },
    })
    if (r.unlocked) {
      await writeSeedChangeLog(tx, {
        entity: 'user', entityId: r.userId, type: 'LOGIN_UNLOCK', label: `${who} 로그인 막음 풀기 — 검증 환경 배포`,
        action: 'UPDATE', before: { reason: r.unlocked }, after: null,
      })
    }
    for (const id of r.releasedBlocks) {
      await writeSeedChangeLog(tx, {
        entity: 'block', entityId: id, type: 'BLOCK_RELEASE', label: `${who}으로 걸린 IP 차단 풀기 — 검증 환경 배포`,
        action: 'UPDATE', before: { releasedAt: null }, after: { released: true },
      })
    }
    return r
  })
  console.log(r.created ? '시연 계정을 만들었습니다.' : `시연 계정의 비밀번호를 되돌렸습니다. 막음 풀기 ${r.unlocked ? 1 : 0}건 · 차단 풀기 ${r.releasedBlocks.length}건.`)
}

/**
 * 검증 환경(`VERCEL=1`)에서만 — R-34 이전 규칙으로 만든 채 남은 월 환산을 계약 개월 수로 다시 만든다(03-decisions 13-79).
 * `npm run contract:months-rebuild -- --apply` 와 같은 함수다. 이미 맞춘 계약은 다시 걸리지 않아 배포마다 돌아도 된다(리뷰 48).
 * 결제가 붙은 달은 남기고 이력은 `source=system` 이다 — 시드 기록이 아니다. EC2 · 로컬은 건너뛴다(운영은 명령으로 한 번).
 */
async function rebuildContractMonthsOnVercel() {
  if (!onVercel()) return
  const stale = await listStaleMonthContracts(SYSTEM_CTX)
  let done = 0
  for (const c of stale) if (await rebuildStaleMonths(SYSTEM_CTX, c.id)) done += 1
  console.log(`월 환산의 달이 계약 개월 수와 어긋난 계약 ${stale.length}건 가운데 ${done}건을 다시 만들었습니다(검증 환경).`)
}

/**
 * 검증 환경(`VERCEL=1`)이고 `DEMO_DATA=1` 일 때만 — 화면 확인용 예시 데이터를 넣는다(05-operations "검증 환경 — 예시 데이터").
 * 가짜 이름 · `example.com` 뿐이고, 이미 있는 것은 건너뛰어 배포마다 돌아도 된다. EC2 · 로컬은 값이 있어도 건너뛴다 — 운영 DB 에 가짜가 섞이지 않게.
 * 실패해도 배포는 막지 않는다 — 예시 데이터가 없을 뿐 앱은 돈다. 이유는 빌드 로그에 남긴다.
 */
async function seedDemoDataOnVercel() {
  if (!onVercel() || (process.env.DEMO_DATA ?? '').trim() !== '1') return
  try {
    await seedDemoData()
  } catch (e) {
    console.error('예시 데이터를 넣다가 멈췄습니다. 앞에서 넣은 것은 남고 배포는 이어집니다.', e)
  }
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (e) => {
    console.error(e)
    await prisma.$disconnect()
    process.exit(1)
  })
