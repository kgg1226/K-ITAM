// IP 제한 설정 권유(03-flows 2 "설정 권유"). 꺼져 있으면 시스템 운영자에게 화면 위 띠로 권하고,
// "30일 동안 보지 않기" 를 누르면 30일 뒤 다시 뜬다. ip_setting 이 core 표라 core 에 둔다.

import { prisma } from '@/core/infra/db'
import type { Ctx } from '@/core/domain/auth/ctx'
import { canManageIpGuard } from '@/core/domain/auth/policy'
import { NotFound } from '@/core/domain/errors'
import { writeChangeLog } from '@/core/app/record/change-log'

export const NOTICE_QUIET_MS = 30 * 24 * 60 * 60_000

export async function shouldSuggestIpGuard(ctx: Ctx | null, now = new Date()): Promise<boolean> {
  if (!ctx || !canManageIpGuard(ctx)) return false
  const s = await prisma.ipSetting.findUnique({ where: { id: 1 } })
  if (s?.enabled) return false
  return !s?.noticeMutedAt || now.getTime() - s.noticeMutedAt.getTime() >= NOTICE_QUIET_MS
}

/** 30일 동안 권하지 않는다. 설정 행을 고치므로 이력을 남긴다(절대 규칙 6). */
export async function updateIpGuardNotice(ctx: Ctx): Promise<void> {
  if (!canManageIpGuard(ctx)) throw new NotFound()
  await prisma.$transaction(async (tx) => {
    const before = await tx.ipSetting.upsert({ where: { id: 1 }, create: { id: 1 }, update: {} })
    const after = await tx.ipSetting.update({
      where: { id: 1 },
      data: { noticeMutedAt: new Date(), version: { increment: 1 } },
    })
    await writeChangeLog(tx, ctx, {
      entity: 'ip_setting', entityId: '1',
      type: 'IP_GUARD_UPDATE', label: 'IP 제한 설정 권유 — 30일 동안 보지 않기',
      action: 'UPDATE', before, after,
    })
  })
}
