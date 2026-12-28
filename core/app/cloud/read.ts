// 클라우드 목록 대조 읽기 — 결과 화면 · 자산 목록 태그 · 상세 머리 · 오늘 할 일 · 설정 › 외부 연동 줄(03-decisions 13-280 ④ · 리뷰 R-233).
// 연동하지 않은 설치처(공급자 없음)는 모두 null · 0 — 화면이 메뉴 · 태그 · 원을 그리지 않는다.
import type { Prisma } from '@prisma/client'
import { prisma } from '@/core/infra/db'
import type { Ctx } from '@/core/domain/auth/ctx'
import { canRegisterAsset, isSuperadmin } from '@/core/domain/auth/policy'
import { daysBetween, kstToday } from '@/core/domain/day'
import { cloudAssetName, cloudProviderOf, cloudTypeWord, type CloudProvider } from '@/core/domain/cloud/parse'
import { ledgerCloudIn } from './index'
import { cloudLinkView, linkNameOf } from './link'
import { integrationWarn } from '@/core/domain/integration'

const provider = (): CloudProvider | null => cloudProviderOf(process.env.CLOUD_PROVIDER)

/** 연동했는가 — 자산 ⋯ 메뉴 · 목록 태그 · `cloud=missing` 거르기 · 오늘 할 일이 본다 */
export const cloudConfigured = (): boolean => provider() !== null

/**
 * 결과 화면 · 오늘 할 일을 보는 사람 — 자산을 등록할 수 있는 사람(일괄 등록이 자산 등록이다). 태그는 자산을 보는 사람 모두에게
 * 보인다(자산 목록 · 상세의 한 칸)
 */
export const canSeeCloudCheck = (ctx: Ctx): boolean => cloudConfigured() && canRegisterAsset(ctx)

/** 목록에 없음 자산의 조건 — 목록 거르기와 오늘 할 일 건수가 같은 것을 쓴다(04-ui "같은 조건") */
export const CLOUD_MISSING_WHERE: Prisma.AssetWhereInput = { cloudMissing: { isNot: null } }

/** 자산 하나가 목록에 없음인가 — 상세 머리 태그 */
export async function cloudMissingOf(assetId: string): Promise<boolean> {
  if (!provider()) return false
  return (await prisma.cloudMissing.count({ where: { assetId, asset: { opStatus: { not: 'DISPOSED' } } } })) > 0
}

/**
 * 연결 후보(03-flows 31 · 13-313 · 리뷰 R-265) — 하나면 그 자산과 확인 창 재료(원장 값 · 자원 값), 둘 이상이면 수만.
 * 확인 창의 세 줄은 원장 값이 비었으면 빈 글자(화면이 "—")
 */
export type CloudLinkDto =
  | {
    kind: 'one'; assetId: string; assetNo: string; assetName: string
    ledger: { name: string; region: string; account: string }
    resource: { name: string; region: string; account: string }
  }
  | { kind: 'many'; count: number }

/** 결과 표 "새로 생김" 한 줄 */
export type CloudAddedDto = { resourceId: string; type: string; region: string; tags: string; firstSeenAt: string; link: CloudLinkDto | null }

/** 결과 화면 */
export type CloudResultDto = {
  provider: CloudProvider
  /** 마지막 성공 대조 — 없으면 아직 대조 전 */
  last: { at: string; added: number; missing: number; same: number; errors: number } | null
  /** 마지막 실행이 실패면 그 까닭 코드 · 시각 */
  failed: { at: string; reason: string } | null
  /** 지금 원장에 짝이 없는 자원(일괄 등록 · 연결 뒤 줄어든다). 연결 후보 줄도 들어 있다 */
  added: CloudAddedDto[]
  /** 연결 후보 수(하나짜리만) — 건수 줄 "연결 후보 n", 새로 생김은 이 수를 뺀다 */
  linkCount: number
}

/** 태그 칸 — 값만 " · " 로, `Name` 먼저 · 나머지는 키 순(DB 가 키 순서를 바꾸므로 정한다). 없으면 빈 글자(화면이 "태그 없음") */
const tagsText = (t: unknown): string => {
  const entries = Object.entries((t ?? {}) as Record<string, unknown>)
    .filter((e): e is [string, string] => typeof e[1] === 'string' && e[1].trim() !== '')
    .sort(([a], [b]) => (a === 'Name' ? -1 : b === 'Name' ? 1 : a.localeCompare(b)))
  return entries.slice(0, 4).map(([, v]) => v).join(' · ')
}

/** 지금 원장에 짝이 없는 자원 — 마지막 성공 목록에서 원장(폐기 제외) 자원 ID 를 뺀 것 */
async function unregistered(p: CloudProvider) {
  const [rows, ledger] = await Promise.all([
    prisma.cloudResource.findMany({ where: { provider: p }, orderBy: [{ firstSeenAt: 'desc' }, { resourceId: 'asc' }] }),
    ledgerCloudIn(prisma, p),
  ])
  const have = new Set(ledger.map((l) => l.resourceId))
  return rows.filter((r) => !have.has(r.resourceId))
}

export async function cloudResult(): Promise<CloudResultDto | null> {
  const p = provider()
  if (!p) return null
  const [lastOk, last, rows] = await Promise.all([
    prisma.cloudSyncRun.findFirst({ where: { provider: p, kind: 'RESOURCES', ok: true }, orderBy: { startedAt: 'desc' } }),
    prisma.cloudSyncRun.findFirst({ where: { provider: p, kind: 'RESOURCES' }, orderBy: { startedAt: 'desc' } }),
    unregistered(p),
  ])
  const links = await cloudLinkView(p, rows.map((r) => ({ resourceId: r.resourceId, name: linkNameOf(r.tags), region: r.region, accountId: r.accountId })))
  const linkOf = (r: (typeof rows)[number]): CloudLinkDto | null => {
    const c = links.byResource.get(r.resourceId)
    if (!c) return null
    if (c.kind === 'many') return c
    const a = links.assets.get(c.assetId)!
    return {
      kind: 'one', assetId: a.assetId, assetNo: a.assetNo, assetName: a.name,
      ledger: { name: a.name, region: a.region, account: a.account },
      resource: { name: linkNameOf(r.tags), region: r.region, account: r.accountId },
    }
  }
  const added = rows.map((r) => ({
    resourceId: r.resourceId, type: cloudTypeWord(r.resourceType), region: r.region, tags: tagsText(r.tags), firstSeenAt: r.firstSeenAt.toISOString(),
    link: linkOf(r),
  }))
  return {
    provider: p,
    last: lastOk ? { at: lastOk.startedAt.toISOString(), added: lastOk.added, missing: lastOk.missing, same: lastOk.same, errors: lastOk.errors } : null,
    failed: last && !last.ok ? { at: last.startedAt.toISOString(), reason: last.failReason ?? 'NETWORK' } : null,
    added,
    linkCount: added.filter((a) => a.link?.kind === 'one').length,
  }
}

/** 일괄 등록이 쓰는 자원 값 — 고른 자원 ID 중 아직 원장에 없는 것만 */
export type CloudRegisterItem = { resourceId: string; resourceType: string; region: string; accountId: string; name: string }

export async function cloudRegisterItems(ids: readonly string[]): Promise<CloudRegisterItem[]> {
  const p = provider()
  if (!p || ids.length === 0) return []
  const want = new Set(ids)
  const open = await unregistered(p)
  const picked = open.filter((r) => want.has(r.resourceId))
  // 연결 후보가 있는 자원은 등록하지 않는다 — 화면이 체크를 막지만 서버도 같은 판정(새로 생김 전체로 셈)으로 뺀다(13-313 ②, 같은 서버가 둘이 되지 않게)
  const links = await cloudLinkView(p, open.map((r) => ({ resourceId: r.resourceId, name: linkNameOf(r.tags), region: r.region, accountId: r.accountId })))
  return picked.filter((r) => links.byResource.get(r.resourceId)?.kind !== 'one').map((r) => {
    const tags = (r.tags ?? {}) as Record<string, unknown>
    return {
      resourceId: r.resourceId, resourceType: r.resourceType, region: r.region, accountId: r.accountId,
      name: cloudAssetName({ resourceId: r.resourceId, tags: Object.fromEntries(Object.entries(tags).filter((e): e is [string, string] => typeof e[1] === 'string')) }),
    }
  })
}

/** 오늘 할 일 "클라우드 목록 확인 n건" — 원장에 짝이 없는 자원 + 목록에 없음 자산(폐기 제외) */
export async function countCloudTodo(): Promise<number> {
  const p = provider()
  if (!p) return 0
  const [added, missing] = await Promise.all([
    unregistered(p),
    prisma.asset.count({ where: { ...CLOUD_MISSING_WHERE, opStatus: { not: 'DISPOSED' } } }),
  ])
  return added.length + missing
}

/** 설정 › 외부 연동 줄 "클라우드" — PC 관리 프로그램 줄과 같은 꼴 */
export type CloudIntegrationDto =
  | { state: 'NONE' }
  | { state: 'NO_RUN'; provider: CloudProvider }
  | { state: 'OK'; provider: CloudProvider; lastOkAt: string }
  | { state: 'FAILING'; provider: CloudProvider; lastOkAt: string | null; days: number; warn: boolean }

/** 최고 관리자만(연동 설정 권한 — `.env` 를 넣는 사람) */
export const canSeeCloudIntegration = (ctx: Ctx): boolean => isSuperadmin(ctx)

export async function cloudIntegration(now = new Date()): Promise<CloudIntegrationDto> {
  const p = provider()
  if (!p) return { state: 'NONE' }
  const [lastOk, last] = await Promise.all([
    prisma.cloudSyncRun.findFirst({ where: { provider: p, kind: 'RESOURCES', ok: true }, orderBy: { startedAt: 'desc' }, select: { startedAt: true } }),
    prisma.cloudSyncRun.findFirst({ where: { provider: p, kind: 'RESOURCES' }, orderBy: { startedAt: 'desc' }, select: { ok: true, startedAt: true } }),
  ])
  if (!last) return { state: 'NO_RUN', provider: p }
  if (last.ok) return { state: 'OK', provider: p, lastOkAt: last.startedAt.toISOString() }
  const firstFail = await prisma.cloudSyncRun.findFirst({
    where: { provider: p, kind: 'RESOURCES', ok: false, ...(lastOk ? { startedAt: { gt: lastOk.startedAt } } : {}) },
    orderBy: { startedAt: 'asc' }, select: { startedAt: true },
  })
  const days = daysBetween(kstToday(firstFail?.startedAt ?? last.startedAt), kstToday(now))
  return { state: 'FAILING', provider: p, lastOkAt: lastOk?.startedAt.toISOString() ?? null, days, warn: integrationWarn(days) }
}
