// 이슈 본문 거름에 맞댈 원장 값(03-decisions 13-111, 03-flows 24 "거름", 리뷰 R-46).
// 임직원(directory) · 자산(lifecycle) · 로그인 계정(core)을 core/app 이 읽는다 — core 는 어느 표든 읽는다(tests/arch/layer.test.ts).
// 그래서 feedback(층 1)이 같은 층의 lifecycle 을 부르지 않는다(절대 규칙 3).
// **이 값은 화면으로 보내지 않는다**(절대 규칙 2) — 부르는 service 가 거른 글과 가린 곳의 수만 돌려준다. 로그에도 남기지 않는다(절대 규칙 9).
import { prisma } from '@/core/infra/db'
import type { RedactWords } from '@/core/domain/redact'

/**
 * 재직 · 퇴사 · 폐기를 가리지 않고 모두 읽는다(13-111). 파기한 사람의 이름은 이미 가려져 있다(03-flows 18).
 * 부르는 쪽이 먼저 인가를 확인한다 — 이 함수는 판정을 하지 않는다.
 */
export async function loadRedactWords(): Promise<RedactWords> {
  const [people, users, assets] = await Promise.all([
    prisma.person.findMany({ select: { name: true } }),
    prisma.user.findMany({ select: { name: true } }),
    prisma.asset.findMany({ select: { assetNo: true, serial: true } }),
  ])
  return {
    names: [...people.map((p) => p.name), ...users.map((u) => u.name)],
    assetNos: assets.map((a) => a.assetNo),
    serials: assets.flatMap((a) => (a.serial ? [a.serial] : [])),
  }
}
