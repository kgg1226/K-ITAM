// 도메인 · 인증서 자동 확인 읽기 — 대상 분류 · 자산 상세 머리 줄 · 실패 태그 · 오늘 할 일 · 곧 만료(03-flows 33 · 리뷰 R-237).
// 대상은 속성 `ssl_expires` · `domain_expires` 를 정의한(물려받은 것 포함) 분류다. 그런 분류가 없는 설치처는 모두 비어 있다.
import type { Prisma } from '@prisma/client'
import { prisma } from '@/core/infra/db'
import type { Ctx } from '@/core/domain/auth/ctx'
import { canReadAsset } from '@/core/domain/auth/policy'
import { daysBetween, kstToday, shiftDays } from '@/core/domain/day'
import {
  AUTO_RENEW_KEY, DOMAIN_EXPIRES_KEY, DOMAIN_KEYS, SSL_EXPIRES_KEY, dayValue, failShowCutoff, failTagOf,
} from '@/core/domain/domain-check'
export { autoKeysOf } from '@/core/domain/domain-check'

/** 분류 id → 그 분류가 쓰는 자동 확인 속성 키(두 날짜 중 정의된 것). 물려받은 정의를 함께 본다 */
export async function domainClassKeys(): Promise<Map<string, Set<string>>> {
  const [classes, defs] = await Promise.all([
    prisma.classification.findMany({ select: { id: true, parentId: true } }),
    prisma.attrDef.findMany({ where: { key: { in: [...DOMAIN_KEYS] } }, select: { classId: true, key: true } }),
  ])
  const own = new Map<string, Set<string>>()
  for (const d of defs) own.set(d.classId, (own.get(d.classId) ?? new Set()).add(d.key))
  const parent = new Map(classes.map((c) => [c.id, c.parentId]))
  const out = new Map<string, Set<string>>()
  for (const c of classes) {
    const keys = new Set<string>()
    // 3단계 트리 — 조상을 따라 올라간다(고리 방지로 10단계까지)
    for (let id: string | null | undefined = c.id, i = 0; id && i < 10; id = parent.get(id), i++) {
      for (const k of own.get(id) ?? []) keys.add(k)
    }
    if (keys.size > 0) out.set(c.id, keys)
  }
  return out
}

/** 이 분류가 자동 확인 대상인가 — 양식이 체크 칸을 그릴지 */
export async function domainKeysOf(classId: string | null): Promise<string[]> {
  if (!classId) return []
  return [...((await domainClassKeys()).get(classId) ?? [])]
}

/** 자산 상세 · 양식이 쓰는 자동 확인 상태 */
export type DomainCheckDto = {
  /** 이 분류가 쓰는 자동 확인 속성 키 */
  keys: string[]
  /** 켜짐(기록이 없으면 기본 켜짐) */
  auto: boolean
  /** RDAP 이 없는 최상위 도메인 — 도메인 만료일은 직접 입력. 모름(아직 확인 전)은 null */
  rdap: boolean | null
  /** 마지막 확인 한국 날짜 — 확인 전이면 null */
  checkedDay: string | null
  /** 마지막 확인 시각(ISO) — 화면은 title 로만 */
  checkedAt: string | null
  /** 사흘 이상 실패하면 "확인 실패 · n일" — 아니면 null */
  fail: { days: number; warn: boolean; lastOkDay: string | null } | null
}

/** 자산 하나의 자동 확인 상태 — 대상 분류가 아니면 null(화면이 그리지 않는다) */
export async function domainCheckOf(assetId: string, classId: string | null, now = new Date()): Promise<DomainCheckDto | null> {
  const keys = await domainKeysOf(classId)
  if (keys.length === 0) return null
  const r = await prisma.domainCheck.findUnique({ where: { assetId } })
  const tag = failTagOf(r?.failSince ?? null, now)
  return {
    keys, auto: r?.auto ?? true, rdap: r?.rdap ?? null,
    checkedDay: r?.checkedAt ? kstToday(r.checkedAt) : null,
    checkedAt: r?.checkedAt?.toISOString() ?? null,
    fail: tag ? { ...tag, lastOkDay: r?.okAt ? kstToday(r.okAt) : null } : null,
  }
}

/** 사흘 이상 실패한 자산의 조건 — 목록 거르기와 오늘 할 일 건수가 같은 것을 쓴다(04-ui "같은 조건") */
export const domainFailWhere = (now = new Date()): Prisma.AssetWhereInput => ({
  domainCheck: { auto: true, failSince: { lt: failShowCutoff(now) } },
  opStatus: { not: 'DISPOSED' },
})

/**
 * 오늘 할 일 "자동 확인 실패 n건" — 건수와 7일 넘은 것이 있는가(숫자만 주황). 자동 확인을 한 번도 하지 않은 설치처(확인 기록이 있는
 * 자산이 없음)는 null — 쓰지 않는 기능이라 0건 칸도 그리지 않는다(13-377 ② · 리뷰 430)
 */
export async function countDomainFailed(now = new Date()): Promise<{ count: number; warn: boolean } | null> {
  const inUse = await prisma.domainCheck.count({ where: { auto: true, asset: { opStatus: { not: 'DISPOSED' } } } })
  if (inUse === 0) return null
  const where = domainFailWhere(now)
  const [count, warn] = await Promise.all([
    prisma.asset.count({ where }),
    prisma.asset.count({ where: { ...where, domainCheck: { auto: true, failSince: { lt: shiftCutoff(now) } } } }),
  ])
  return { count, warn: warn > 0 }
}
/** 7일 넘은 실패의 경계 — 첫 실패일 <= 오늘 - 7 */
const shiftCutoff = (now: Date): Date => new Date(`${shiftDays(kstToday(now), -6)}T00:00:00+09:00`)

/** 곧 만료 한 줄 — 도메인 · 인증서(03-flows 33 "곧 만료") */
export type DomainDueDto = { assetId: string; name: string; kind: 'DOMAIN' | 'CERT'; on: string; days: number; autoRenew: boolean }

/** 만료일이 `withinDays` 안이거나 지난 도메인 · 인증서 — 자산을 볼 수 있는 사람만(폐기 자산 제외). 한 자산의 두 날짜가 모두 가까우면 두 줄 */
export async function listDomainDue(ctx: Ctx, withinDays = 30, now = new Date()): Promise<DomainDueDto[]> {
  if (!canReadAsset(ctx)) return []
  const classes = await domainClassKeys()
  if (classes.size === 0) return []
  const today = kstToday(now)
  const until = shiftDays(today, withinDays)
  const rows = await prisma.asset.findMany({
    where: { classId: { in: [...classes.keys()] }, opStatus: { not: 'DISPOSED' } },
    select: { id: true, name: true, classId: true, attrs: true },
    take: 2000,
  })
  const out: DomainDueDto[] = []
  for (const r of rows) {
    const attrs = (r.attrs ?? {}) as Record<string, unknown>
    const keys = classes.get(r.classId ?? '')
    if (!keys) continue
    for (const [key, kind] of [[DOMAIN_EXPIRES_KEY, 'DOMAIN'], [SSL_EXPIRES_KEY, 'CERT']] as const) {
      const on = keys.has(key) ? dayValue(attrs[key]) : null
      if (!on || on > until) continue
      out.push({ assetId: r.id, name: r.name, kind, on, days: daysBetween(today, on), autoRenew: kind === 'DOMAIN' && attrs[AUTO_RENEW_KEY] === true })
    }
  }
  return out.sort((a, b) => a.days - b.days)
}
