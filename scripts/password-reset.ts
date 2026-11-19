/**
 * 시스템 운영자가 비밀번호를 잊었을 때 서버에서 임시 비밀번호를 낸다(03-flows 19, 01-structure R-22).
 * 22번 포트로 들어와 요청을 받는 벌 컨테이너에서 돌린다(deploy/README "잠겼을 때").
 *
 *   npm run password:reset -- <이메일>
 *
 * 임시 비밀번호는 **이 터미널에 한 번만** 보인다. 비밀번호를 인자로 받지 않는다 — 셸 기록에 남는다.
 * 애플리케이션 로그(pino)를 쓰지 않는다 — 비밀번호가 로그로 새지 않게(절대 규칙 9).
 */
import { prisma } from '@/core/infra/db'
import { resetPasswordFromShell } from '@/core/app/access/recover'

const MESSAGE = {
  NO_USER: '그 이메일의 계정이 없습니다. 바꾼 것이 없습니다.',
  LOCKED: '퇴사로 로그인이 막힌 계정입니다. 비밀번호를 바꿔도 로그인할 수 없으므로 바꾸지 않았습니다.',
  NO_PASSWORD: '비밀번호로 로그인하는 계정이 아닙니다. 바꾼 것이 없습니다.',
} as const

async function main() {
  const email = process.argv[2]
  if (!email) {
    console.error('이메일을 주십시오: npm run password:reset -- <이메일>')
    process.exitCode = 2
    return
  }
  const r = await resetPasswordFromShell(email)
  if (r.result !== 'RESET') {
    console.error(MESSAGE[r.result])
    process.exitCode = 1
    return
  }
  console.log('임시 비밀번호를 냈습니다. 지금 한 번만 보입니다 — 받아 적으십시오.')
  console.log(`  ${r.password}`)
  console.log('로그인하면 비밀번호를 바꾸게 됩니다. 이 계정의 열린 세션은 모두 끊었고, 변경 이력에 남겼습니다.')
}

main()
  .catch((e) => { console.error(e); process.exitCode = 1 })
  .finally(() => prisma.$disconnect())
