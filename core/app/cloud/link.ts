// 기존 클라우드 자산 연결 후보(03-flows 31 "연결 후보" · "연결" · 03-decisions 13-313 · 리뷰 R-265).
//
// 결과 화면의 새로 생김 자원마다 자원 ID 가 빈 기존 클라우드 자산 중 짝을 찾는다(판정은 core/domain/cloud/link). 자동으로 잇지 않는다 —
// lifecycle 의 연결 저장이 자기 트랜잭션 안에서 `cloudLinkFits` 로 다시 보고 자산 속성을 채운다. "다른 자원" 으로 뺀 짝은 `cloud_link_dismiss`.
//
// 분류(층 0)와 자산(층 1)을 함께 읽으므로 core 창구에 둔다(core/app/asset/by-class 와 같은 이유).
import type { Prisma } from '@prisma/client'
import { prisma } from '@/core/infra/db'
import { CLOUD_PROVIDER_LABEL, type CloudProvider } from '@/core/domain/cloud/parse'
import { ledgerCloudIn } from './index'
import { dismissKey, linkCandidates, type LinkAsset, type LinkCandidate, type LinkResource } from '@/core/domain/cloud/link'

type Db = Prisma.TransactionClient

const RESOURCE_ID_KEY = 'resource_id'

const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')

/** 자원 ID 속성이 있는 분류 — 그 속성을 직접 가진 분류와 그 아래 모든 분류(속성은 물려받는다, 03-flows 23) */
async function cloudClassIds(db: Db): Promise<string[]> {
  const own = await db.attrDef.findMany({ where: { key: RESOURCE_ID_KEY }, select: { classId: true } })
  if (own.length === 0) return []
  const all = await db.classification.findMany({ select: { id: true, parentId: true } })
  const kids = new Map<string, string[]>()
  for (const c of all) if (c.parentId) kids.set(c.parentId, [...(kids.get(c.parentId) ?? []), c.id])
  const out = new Set<string>()
  const stack = own.map((o) => o.classId)
  while (stack.length > 0) {
    const id = stack.pop()!
    if (out.has(id)) continue
    out.add(id)
    stack.push(...(kids.get(id) ?? []))
  }
  return [...out]
}

/** 연결 후보가 될 수 있는 자산 — 자원 ID 속성이 있는 분류의 폐기하지 않은 자산 중 자원 ID 가 빈 것 */
export async function linkableAssets(db: Db): Promise<(LinkAsset & { assetNo: string })[]> {
  const classIds = await cloudClassIds(db)
  if (classIds.length === 0) return []
  const rows = await db.asset.findMany({
    where: { classId: { in: classIds }, opStatus: { not: 'DISPOSED' } },
    select: { id: true, assetNo: true, name: true, attrs: true },
  })
  return rows.flatMap((r) => {
    const a = (r.attrs ?? {}) as Record<string, unknown>
    if (text(a[RESOURCE_ID_KEY])) return []
    return [{ assetId: r.id, assetNo: r.assetNo, name: r.name, region: text(a.region), account: text(a.cloud_account), provider: text(a.provider) }]
  })
}

/** 자원의 이름 — `Name` 태그(없으면 빈 글자: 후보를 찾지 않는다) */
export const linkNameOf = (tags: unknown): string => text(((tags ?? {}) as Record<string, unknown>).Name)

async function dismissedSet(db: Db): Promise<Set<string>> {
  const rows = await db.cloudLinkDismiss.findMany({ select: { resourceId: true, assetId: true } })
  return new Set(rows.map((r) => dismissKey(r.resourceId, r.assetId)))
}

export type CloudLinkView = {
  /** 자원마다 후보 — 결과에 없는 자원은 후보가 없다 */
  byResource: Map<string, LinkCandidate>
  /** 후보 자산의 확인 창 재료 */
  assets: Map<string, LinkAsset & { assetNo: string }>
}

/** 결과 화면이 쓰는 후보 — 새로 생김 자원(원장에 짝이 없는 것)만 넘긴다 */
export async function cloudLinkView(provider: CloudProvider, resources: readonly LinkResource[]): Promise<CloudLinkView> {
  if (resources.length === 0) return { byResource: new Map(), assets: new Map() }
  const [assets, dismissed] = await Promise.all([linkableAssets(prisma), dismissedSet(prisma)])
  return {
    byResource: linkCandidates(resources, assets, CLOUD_PROVIDER_LABEL[provider], dismissed),
    assets: new Map(assets.map((a) => [a.assetId, a])),
  }
}

/**
 * 저장 때 다시 본다 — 그 자원의 후보가 지금도 이 자산 하나인가. lifecycle 의 연결 저장이 자기 트랜잭션(`tx`) 안에서 부른다.
 * 결과 화면과 같은 계산 — 마지막 목록(`cloud_resource`)에서 원장에 짝이 없는 자원 전체로 후보를 다시 정한다(그 사이 등록 · 연결되면 빠진다,
 * 한 자산이 두 자원의 후보가 되는 경우도 같은 셈)
 */
export async function cloudLinkFits(tx: Db, provider: CloudProvider, resourceId: string, assetId: string): Promise<boolean> {
  const [rows, held, assets, dismissed] = await Promise.all([
    tx.cloudResource.findMany({ where: { provider }, select: { resourceId: true, tags: true, region: true, accountId: true } }),
    ledgerCloudIn(tx, provider).then((l) => new Set(l.map((x) => x.resourceId))),
    linkableAssets(tx),
    dismissedSet(tx),
  ])
  const open = rows.filter((r) => !held.has(r.resourceId))
    .map((r) => ({ resourceId: r.resourceId, name: linkNameOf(r.tags), region: r.region, accountId: r.accountId }))
  const one = linkCandidates(open, assets, CLOUD_PROVIDER_LABEL[provider], dismissed).get(resourceId)
  return one?.kind === 'one' && one.assetId === assetId
}

/** "다른 자원" — 이 짝을 다시 후보로 보이지 않는다. 이미 있으면 그대로(이력 없음, 03-flows 31) */
export async function dismissCloudLink(resourceId: string, assetId: string): Promise<void> {
  await prisma.cloudLinkDismiss.upsert({
    where: { resourceId_assetId: { resourceId, assetId } },
    create: { resourceId, assetId },
    update: {},
  })
}
