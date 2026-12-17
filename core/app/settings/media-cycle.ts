// 보조저장매체 실태 점검 주기(02-data-model `app_setting.mediaReviewCycle`, 03-decisions 13-255, 리뷰 R-193).
// 최고 관리자만 보고 바꾼다 — 정기 점검의 그 줄을 보는 사람과 같다(`canCheckTask`). 바꾸면 `SETTING_UPDATE` 한 줄(같은 트랜잭션).

import { prisma } from '@/core/infra/db'
import type { Ctx } from '@/core/domain/auth/ctx'
import { canCheckTask } from '@/core/domain/auth/policy'
import { NotFound } from '@/core/domain/errors'
import type { MediaReviewCycle } from '@/core/domain/periodic-check'
import { common } from '@/core/locales/ko'
import { writeChangeLog } from '@/core/app/record/change-log'

function requireMediaCycle(ctx: Ctx) {
  if (!canCheckTask(ctx, 'REMOVABLE_MEDIA_REVIEW')) throw new NotFound()
}

export async function getMediaReviewCycle(ctx: Ctx): Promise<MediaReviewCycle> {
  requireMediaCycle(ctx)
  const row = await prisma.appSetting.findUnique({ where: { id: 1 }, select: { mediaReviewCycle: true } })
  return row?.mediaReviewCycle ?? 'HALF'
}

/** 주기를 바꾼다. 같은 값이면 아무것도 남기지 않는다. 지난 꼴의 점검 기록은 그대로 둔다(03-flows 26) */
export async function updateMediaReviewCycle(ctx: Ctx, cycle: MediaReviewCycle): Promise<{ changed: number }> {
  requireMediaCycle(ctx)
  return prisma.$transaction(async (tx) => {
    const before = await tx.appSetting.upsert({ where: { id: 1 }, create: {}, update: {}, select: { mediaReviewCycle: true } })
    if (before.mediaReviewCycle === cycle) return { changed: 0 }
    await tx.appSetting.update({ where: { id: 1 }, data: { mediaReviewCycle: cycle } })
    await writeChangeLog(tx, ctx, {
      entity: 'app_setting', entityId: 'mediaReviewCycle', type: 'SETTING_UPDATE', label: common.mediaCycleLabel, action: 'UPDATE',
      before: { mediaReviewCycle: before.mediaReviewCycle }, after: { mediaReviewCycle: cycle },
    })
    return { changed: 1 }
  })
}
