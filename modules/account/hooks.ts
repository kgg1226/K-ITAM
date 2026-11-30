// 만든 뒤 같은 트랜잭션에서 잇는 일(04-architecture `onCreate`, 03-service, 03-decisions 13-93).
// **받은 tx 로만 쓴다** — 이 파일은 prisma 를 부르지 않고, 부르는 service 함수는 `…Tx` 로 끝나며 tx 로만 쓴다(tests/arch/hooks.test.ts).
import type { CreateHook } from '@/core/slots'
import { Invalid } from '@/core/domain/errors'
import { parseJobDefaultItems } from './rules'
import { createJobDefaultsTx } from './service'

/**
 * 직무를 만들면 직무 추가 칸에서 고른 기본 라이선스를 같은 트랜잭션에서 쓴다(screens "직무 추가 칸의 기본 라이선스").
 * 모양이 틀리면 `Invalid`, 권한 · 전사 공통 · 다른 소프트웨어의 플랜은 `updateJobDefaults` 와 같은 규칙이 막는다 — 던지면 직무도 남지 않는다.
 */
export const onJobRoleCreate: CreateHook = async (tx, ctx, id, extra) => {
  const items = parseJobDefaultItems(extra)
  if (items === null) throw new Invalid('기본 라이선스의 모양이 맞지 않습니다.')
  await createJobDefaultsTx(tx, ctx, { jobRoleId: id, items })
}
