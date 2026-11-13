/**
 * IP 제한을 끈다. 회선이 바뀌어 허용 목록이 전부 무효해져 시스템 운영자가 들어올 수 없을 때
 * SSH 로 접속해 돌린다(03-flows 2). 22번 포트는 애플리케이션 IP 목록과 따로 묶여 있다(05-operations).
 *
 *   npm run ip-allowlist:disable
 *
 * 앱이 떠 있으면 캐시 때문에 최대 5초 뒤에 풀린다.
 */
import { prisma } from '@/core/infra/db'
import { disableIpGuardFromShell } from '@/core/app/access/recover'

async function main() {
  const { wasEnabled } = await disableIpGuardFromShell()
  console.log(wasEnabled ? 'IP 제한을 껐습니다. 변경 이력에 남겼습니다.' : 'IP 제한은 이미 꺼져 있습니다. 바꾼 것이 없습니다.')
}

main()
  .catch((e) => { console.error(e); process.exitCode = 1 })
  .finally(() => prisma.$disconnect())
