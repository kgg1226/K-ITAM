// 인터넷 접속 통제 대상 기준(02-data-model `app_setting.internetControlKeyRoles` · `internetControlExporters`, 03-decisions 13-322 · 리뷰 R-274).
// 값은 권한 판정 없이 읽는다 — 자산 목록 태그 · 필터 · 정기 점검 줄이 쓴다(개인정보 없음). 바꾸는 것은 접속 보안 수정 권한(`access_security`)만이고
// 기능 `internet-control` 이 켜져 있어야 한다. 바꿀 때마다 변경 사유와 함께 `SETTING_UPDATE` 한 줄을 같은 트랜잭션에 남긴다.

import type { Prisma } from '@prisma/client'
import { prisma } from '@/core/infra/db'
import type { Ctx } from '@/core/domain/auth/ctx'
import { canSetPasswordLength } from '@/core/domain/auth/policy'
import { Invalid, NotFound } from '@/core/domain/errors'
import { isFeatureOn } from '@/core/domain/features'
import { common } from '@/core/locales/ko'
import { writeChangeLog } from '@/core/app/record/change-log'

const W = common.internetControl
const ENTITY_ID = 'internetControl'
/** 변경 사유 최대 길이 — 다른 설정 변경 사유와 같다 */
const REASON_MAX = 200

/** 대상 기준 — `keyRoles` 1등급 직무, `exporters` 가림 없는 내보내기 권한자 */
export type InternetControlBasis = { keyRoles: boolean; exporters: boolean }

/** 기준이 하나라도 켜졌는가 — 둘 다 꺼지면 기능이 꺼진 것과 같다(13-322 ②) */
export const isInternetControlActive = (b: InternetControlBasis) => b.keyRoles || b.exporters

/** 지금의 대상 기준 — **권한 판정 없이** 읽는 창구. 행이 없으면(설치 직후) 둘 다 꺼짐. `db` 를 주면 그 트랜잭션에서 읽는다 */
export async function internetControlBasis(db: Pick<Prisma.TransactionClient, 'appSetting'> = prisma): Promise<InternetControlBasis> {
  const row = await db.appSetting.findUnique({ where: { id: 1 }, select: { internetControlKeyRoles: true, internetControlExporters: true } })
  return { keyRoles: row?.internetControlKeyRoles ?? false, exporters: row?.internetControlExporters ?? false }
}

/**
 * 대상 기준을 바꾼다(03-flows 26 "인터넷 접속 통제 확인 줄"). 권한이 없거나 기능이 꺼졌으면 404, 사유 없음은 400. 같은 값이면 아무것도 남기지 않는다.
 */
export async function updateInternetControl(ctx: Ctx, input: { keyRoles: boolean; exporters: boolean; reason: string }): Promise<{ changed: number }> {
  if (!canSetPasswordLength(ctx) || !isFeatureOn(ctx.features, 'internet-control')) throw new NotFound()
  const reason = input.reason.trim()
  if (!reason) throw new Invalid(W.reasonMissing)
  if (reason.length > REASON_MAX) throw new Invalid(W.reasonTooLong(REASON_MAX))
  return prisma.$transaction(async (tx) => {
    const row = await tx.appSetting.upsert({
      where: { id: 1 }, create: {}, update: {}, select: { internetControlKeyRoles: true, internetControlExporters: true },
    })
    const before: InternetControlBasis = { keyRoles: row.internetControlKeyRoles, exporters: row.internetControlExporters }
    if (before.keyRoles === input.keyRoles && before.exporters === input.exporters) return { changed: 0 }
    await tx.appSetting.update({ where: { id: 1 }, data: { internetControlKeyRoles: input.keyRoles, internetControlExporters: input.exporters } })
    await writeChangeLog(tx, ctx, {
      entity: 'app_setting', entityId: ENTITY_ID, type: 'SETTING_UPDATE', label: W.label, action: 'UPDATE',
      before: { internetControlKeyRoles: before.keyRoles, internetControlExporters: before.exporters },
      after: { internetControlKeyRoles: input.keyRoles, internetControlExporters: input.exporters, reason },
    })
    return { changed: 1 }
  })
}
