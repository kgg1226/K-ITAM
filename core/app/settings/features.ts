// 기능 켜고 끄기(03-flows 37, 02-data-model `app_setting.featuresOn`, 03-decisions 13-339 · 13-341 · 리뷰 R-287).
// 설치처 전체에 걸리므로 **최고 관리자만** 바꾼다(07-permissions — 권한 항목을 두지 않는다). 다른 사람에게는 404.
// 바꿀 때마다 변경 사유와 함께 `SETTING_UPDATE` 한 줄(이전 → 이후)을 같은 트랜잭션에 남긴다. 데이터는 지우지 않는다.

import { prisma } from '@/core/infra/db'
import type { Ctx } from '@/core/domain/auth/ctx'
import { isSuperadmin } from '@/core/domain/auth/policy'
import { Invalid, NotFound } from '@/core/domain/errors'
import { FEATURES, FEATURE_GROUPS, blockersOf, isFeatureId, isToggleable, nextFeaturesOn, parseFeaturesOn, type FeatureGroup, type FeatureId } from '@/core/domain/features'
import { featureFootprint, type FeatureFootprint } from '@/core/slots'
import { common } from '@/core/locales/ko'
import { writeChangeLog } from '@/core/app/record/change-log'
import { kstToday } from '@/core/domain/day'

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

/** 기능 탭 한 줄(screens "관리자 설정" 기능). 이름 · 설명은 화면이 locales 에서 붙인다 */
export type FeatureRowDto = {
  id: FeatureId
  on: boolean
  /** 끌 수 없는 이유 — 기본 묶음 · 다른 켜진 기능이 씀. 없으면 null */
  locked: 'basic' | 'used' | null
  usedBy: FeatureId[]
  /** 끌 때 확인 창의 숫자 */
  footprint: FeatureFootprint
}
export type FeaturesDto = { groups: { group: FeatureGroup; rows: FeatureRowDto[] }[] }

/** 기능 탭 — 최고 관리자만. 아니면 404. 기능이 하나도 없는 묶음은 보내지 않는다 */
export async function listFeatures(ctx: Ctx): Promise<FeaturesDto> {
  if (!isSuperadmin(ctx)) throw new NotFound()
  const on = await featuresNow()
  const groups = FEATURE_GROUPS.map((group) => ({
    group,
    rows: FEATURES.filter((f) => f.group === group).map((f): FeatureRowDto => {
      const usedBy = isToggleable(f.id) ? blockersOf(on, f.id) : []
      return {
        id: f.id,
        on: !isToggleable(f.id) || on.has(f.id),
        locked: !isToggleable(f.id) ? 'basic' : usedBy.length > 0 ? 'used' : null,
        usedBy,
        footprint: featureFootprint(f.id),
      }
    }),
  }))
  return { groups: groups.filter((g) => g.rows.length > 0) }
}

/**
 * 기능마다 **마지막으로 켠 날**(한국 날짜) — 변경 이력에서 그 기능이 이전에 없고 이후에 있는 가장 늦은 줄. 켠 기록이 없으면(처음부터 켜짐) 없음.
 * 정기 점검이 "꺼져 있던 동안의 줄은 만들지 않는다"(03-flows 37)에 쓴다 — 권한 판정 없이 읽는 창구(부르는 쪽이 이미 판정함).
 */
export async function featureOnSince(ids: readonly FeatureId[]): Promise<Map<FeatureId, string>> {
  const out = new Map<FeatureId, string>()
  if (ids.length === 0) return out
  const rows = await prisma.changeLog.findMany({
    where: { entity: 'app_setting', entityId: ENTITY_ID }, orderBy: { at: 'desc' }, take: 500, select: { at: true, before: true, after: true },
  })
  const listOf = (v: unknown): string[] => {
    const l = (v as { featuresOn?: unknown } | null)?.featuresOn
    return Array.isArray(l) ? l.filter((x): x is string => typeof x === 'string') : []
  }
  for (const id of ids) {
    const hit = rows.find((r) => listOf(r.after).includes(id) && !listOf(r.before).includes(id))
    if (hit) out.set(id, kstToday(hit.at))
  }
  return out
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
