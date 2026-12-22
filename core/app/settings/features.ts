// 기능 켜고 끄기(03-flows 37, 02-data-model `app_setting.featuresOn`, 03-decisions 13-339 · 13-341 · 리뷰 R-287).
// 설치처 전체에 걸리므로 **최고 관리자만** 바꾼다(07-permissions — 권한 항목을 두지 않는다). 다른 사람에게는 404.
// 바꿀 때마다 변경 사유와 함께 `SETTING_UPDATE` 한 줄(이전 → 이후)을 같은 트랜잭션에 남긴다. 데이터는 지우지 않는다.

import { prisma } from '@/core/infra/db'
import type { Ctx } from '@/core/domain/auth/ctx'
import { isSuperadmin } from '@/core/domain/auth/policy'
import { Invalid, NotFound } from '@/core/domain/errors'
import { isFeatureId, isToggleable, nextFeaturesOn, parseFeaturesOn, type FeatureId } from '@/core/domain/features'
import { common } from '@/core/locales/ko'
import { writeChangeLog } from '@/core/app/record/change-log'

const W = common.features
const ENTITY_ID = 'featuresOn'
/** 변경 사유 최대 길이 — 다른 설정 변경 사유와 같다 */
const REASON_MAX = 200

/**
 * 지금 켠 기능 — **권한 판정 없이** 읽는 창구. 요청 입구(proxy) · 예약 작업이 쓴다(로그인 전 · 사람 없음).
 * 행이 없으면(설치 직후) 처음 설치 값.
 */
export async function featuresNow(): Promise<ReadonlySet<FeatureId>> {
  const row = await prisma.appSetting.findUnique({ where: { id: 1 }, select: { featuresOn: true } })
  return parseFeaturesOn(row?.featuresOn)
}

/**
 * 기능 하나를 켜거나 끈다. 최고 관리자가 아니면 404, 모르는 기능 · 기본 기능 끄기 · 다른 켜진 기능이 쓰는 기능 끄기 · 사유 없음은 400.
 * 이미 그 상태면 아무것도 남기지 않는다.
 */
export async function saveFeature(
  ctx: Ctx, input: { id: unknown; on: unknown; reason: string },
): Promise<{ changed: number }> {
  if (!isSuperadmin(ctx)) throw new NotFound()
  if (!isFeatureId(input.id) || typeof input.on !== 'boolean') throw new Invalid(W.unknown)
  const id = input.id
  if (!isToggleable(id)) throw new Invalid(W.basic)
  const want = input.on
  const reason = input.reason.trim()
  if (!reason) throw new Invalid(W.reasonMissing)
  if (reason.length > REASON_MAX) throw new Invalid(W.reasonTooLong(REASON_MAX))
  return prisma.$transaction(async (tx) => {
    const row = await tx.appSetting.upsert({ where: { id: 1 }, create: {}, update: {}, select: { featuresOn: true } })
    const before = parseFeaturesOn(row.featuresOn)
    if (before.has(id) === want) return { changed: 0 }
    const r = nextFeaturesOn(before, id, want)
    if (!r.ok) throw new Invalid(r.why === 'basic' ? W.basic : W.used)
    await tx.appSetting.update({ where: { id: 1 }, data: { featuresOn: r.next } })
    await writeChangeLog(tx, ctx, {
      entity: 'app_setting', entityId: ENTITY_ID, type: 'SETTING_UPDATE', label: W.label, action: 'UPDATE',
      before: { featuresOn: [...before] }, after: { featuresOn: r.next, reason },
    })
    return { changed: 1 }
  })
}
