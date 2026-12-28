/**
 * 멀티 디바이스를 끈다. 등록 기기를 모두 잃었거나 최고 관리자 모두가 기기 확인에 막혀 들어올 수 없을 때
 * SSH 로 접속해 돌린다(05-operations 복구 표 "최고 관리자가 모두 기기 확인에 막힘", 13-348). 사유를 꼭 적는다 — 변경 이력에 "서버 명령" 으로 남는다.
 *
 *   npm run multi-device:off -- "<사유>"
 *
 * 끈 뒤에는 비밀번호만으로 로그인하고, 로그인하면 그 사람의 다른 세션은 끝난다(한 사람 한 세션).
 */
import { prisma } from '@/core/infra/db'
import { turnOffMultiDeviceBySystem } from '@/core/app/access/multi-device'

async function main() {
  const reason = process.argv.slice(2).join(' ').trim()
  if (!reason) {
    console.error('사유를 적어야 합니다: npm run multi-device:off -- "<사유>"')
    process.exitCode = 2
    return
  }
  const { changed } = await turnOffMultiDeviceBySystem(reason)
  console.log(changed ? '멀티 디바이스를 껐습니다. 변경 이력에 남겼습니다.' : '멀티 디바이스는 이미 꺼져 있습니다. 바꾼 것이 없습니다.')
}

main()
  .catch((e) => { console.error(e); process.exitCode = 1 })
  .finally(() => prisma.$disconnect())
