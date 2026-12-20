// 자동 확인 켜고 끄기 창구(03-flows 33 "켜고 끄기" · 리뷰 R-237) — 자산 등록 · 수정이 자기 트랜잭션 안에서 부른다(절대 규칙 6).
// `domain_check` 는 core 의 표라 모듈이 직접 쓰지 않는다(tests/arch/layer CORE_TABLE).
import type { Prisma } from '@prisma/client'

export async function saveDomainAutoIn(tx: Prisma.TransactionClient, assetId: string, auto: boolean): Promise<void> {
  await tx.domainCheck.upsert({ where: { assetId }, create: { assetId, auto }, update: { auto } })
}
