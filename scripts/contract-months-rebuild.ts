/**
 * 계약 개월 수로 월 환산을 다시 만든다 — **한 번 돌린다**(리뷰 R-34, 03-decisions 13-1).
 *
 * 마이그레이션 `20261127040000_contract_months` 가 이미 있는 계약의 계약 개월 수를 날짜로 센 자동값으로 채웠다. 월 환산은
 * 예전 규칙(시작 달 ~ 종료일이 속한 달)으로 만든 채 남아 있어, 1년 계약이 13개월로 나뉜 것은 그대로다. 이 명령이 달이 어긋나는
 * 계약만 골라 service 함수로 다시 만든다 — 결제가 붙은 달은 남긴다(03-flows 12). DB 에 SQL 을 직접 치지 않는다(절대 규칙 10).
 *
 *   npm run contract:months-rebuild            # 다시 만들 계약만 보여 준다(바꾸지 않음)
 *   npm run contract:months-rebuild -- --apply # 다시 만든다. 계약마다 트랜잭션 하나 · 이력은 source=system
 *
 * 두 번 돌려도 된다 — 이미 맞춘 계약은 다시 걸리지 않는다. 다시 만들면 그 계약의 손 보정은 규칙값으로 돌아간다(03-flows 12).
 */
import { prisma } from '@/core/infra/db'
import { SYSTEM_CTX } from '@/core/domain/auth/ctx'
import { listStaleMonthContracts, rebuildStaleMonths } from '@/modules/cost/service'

async function main() {
  const apply = process.argv.includes('--apply')
  const stale = await listStaleMonthContracts(SYSTEM_CTX)
  if (stale.length === 0) {
    console.log('월 환산의 달이 계약 개월 수와 어긋나는 계약이 없습니다. 바꾼 것이 없습니다.')
    return
  }
  console.log(`월 환산의 달이 계약 개월 수와 어긋나는 계약 ${stale.length}건:`)
  for (const c of stale) console.log(`  ${c.id}  ${c.from}달 → ${c.to}달  ${c.name}`)
  if (!apply) {
    console.log('다시 만들려면 --apply 를 붙여 돌리십시오. 손으로 보정한 달은 규칙값으로 돌아갑니다.')
    return
  }
  let done = 0
  for (const c of stale) if (await rebuildStaleMonths(SYSTEM_CTX, c.id)) done += 1
  console.log(`${done}건을 다시 만들었습니다. 변경 이력에 남겼습니다(source=system).`)
}

main()
  .catch((e) => { console.error(e); process.exitCode = 1 })
  .finally(() => prisma.$disconnect())
