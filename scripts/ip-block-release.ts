/**
 * 자동 차단된 IP 를 푼다. 사무실이 공인 IP 하나를 나눠 쓰면 시스템 운영자까지 함께 막혀 해제 화면에
 * 들어올 수 없다 — 그때 SSH 로 접속해 돌린다(03-flows 3).
 *
 *   npm run ip-block:release -- 203.0.113.7
 */
import { prisma } from '@/core/infra/db'
import { releaseBlockFromShell } from '@/core/app/access/recover'

async function main() {
  const ip = process.argv[2]?.trim()
  if (!ip) {
    console.error('풀 IP 를 적어 주십시오. 예: npm run ip-block:release -- 203.0.113.7')
    process.exitCode = 2
    return
  }
  const { released } = await releaseBlockFromShell(ip)
  console.log(released ? `${ip} 의 차단을 풀었습니다. 변경 이력에 남겼습니다.` : `${ip} 에 살아 있는 차단이 없습니다. 바꾼 것이 없습니다.`)
}

main()
  .catch((e) => { console.error(e); process.exitCode = 1 })
  .finally(() => prisma.$disconnect())
