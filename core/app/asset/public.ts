// 외부 공개 서버 — 자산 단위 판정 창구(03-flows 42 · 03-decisions 13-319 · 리뷰 R-271).
//
// 두 출처를 자산 하나의 "외부 공개" 로 합친다.
//   1. 클라우드 — 매일 `cloud-exposure` 가 쓴 `cloud_exposure` 를 속성 `resource_id` 로 자산과 맞춘다(31 의 대조 열쇠)
//   2. 클라우드 밖 — 도메인 확인이 올린 `public_candidate` 가운데 사람이 확인한 줄
// 표는 core 의 것이다. lifecycle 모듈(목록 · 상세 · 정기 점검 건수)은 이 창구로만 읽고, 확인 · 아님 저장은 `decideCandidateIn` 을 자기 트랜잭션에서 부른다.

import type { Prisma } from '@prisma/client'
import { prisma } from '@/core/infra/db'
import { reposIn } from '@/core/infra/prisma/asset-repo'
import { cloudProvider, ledgerCloudIn } from '@/core/app/cloud'

/** 관리 IP 속성(템플릿 "서버 · 네트워크") — 클라우드 밖 후보를 맞추는 열쇠 */
export const MGMT_IP_KEY = 'mgmt_ip'

export const PUBLIC_EXPOSURE_EVENT = 'PUBLIC_EXPOSURE'
export const PUBLIC_CANDIDATE_EVENT = 'PUBLIC_CANDIDATE'

/** 자산 하나의 판정 — 태그 · 근거 줄 · 완료 창이 같은 값을 본다 */
export type PublicMark = {
  /** 외부 공개(태그). 거짓이면 근거 줄 "공인 IP" 만 */
  exposed: boolean
  source: 'CLOUD' | 'CONFIRMED'
  kind: 'EC2' | 'LB' | 'RDS' | null
  address: string | null
  ports: string[]
  /** 관리 · DB 포트가 모든 주소에 열림(주황) */
  wide: boolean
  /** 판정한 시각(클라우드) · 확인한 시각(클라우드 밖) */
  at: Date
}

type Db = Pick<Prisma.TransactionClient, 'asset' | 'cloudExposure' | 'publicCandidate'>

/** 클라우드 판정을 자산에 맞춘 것 — 자산 id → 판정 */
async function cloudMarksIn(db: Db): Promise<Map<string, PublicMark>> {
  const out = new Map<string, PublicMark>()
  const provider = cloudProvider()
  if (!provider) return out
  const [ledger, rows] = await Promise.all([
    ledgerCloudIn(db as Prisma.TransactionClient, provider),
    db.cloudExposure.findMany({ where: { provider } }),
  ])
  const byId = new Map(rows.map((r) => [r.resourceId, r]))
  for (const l of ledger) {
    const r = byId.get(l.resourceId)
    if (!r) continue
    out.set(l.assetId, {
      exposed: r.exposed, source: 'CLOUD', kind: r.kind as PublicMark['kind'], address: r.address, ports: r.openPorts, wide: r.wide, at: r.checkedAt,
    })
  }
  return out
}

/** 모든 자산의 판정(클라우드 + 확인한 클라우드 밖) — 클라우드 판정이 있으면 그것이 앞선다 */
export async function publicMarksIn(db: Db = prisma): Promise<Map<string, PublicMark>> {
  const out = await cloudMarksIn(db)
  const confirmed = await db.publicCandidate.findMany({
    where: { state: 'CONFIRMED', asset: { opStatus: { not: 'DISPOSED' } } }, orderBy: [{ assetId: 'asc' }, { ip: 'asc' }],
  })
  for (const c of confirmed) {
    if (out.get(c.assetId)?.exposed) continue
    out.set(c.assetId, { exposed: true, source: 'CONFIRMED', kind: null, address: c.ip, ports: [], wide: false, at: c.decidedAt ?? c.foundAt })
  }
  return out
}

/** 외부 공개 자산 id(목록 "표시: 외부 공개" · 정기 점검 대상) */
export async function publicAssetIds(db: Db = prisma): Promise<string[]> {
  return [...(await publicMarksIn(db))].filter(([, m]) => m.exposed).map(([id]) => id)
}

/** 후보가 대기 중인 자산 → IP 목록(폐기 자산 제외) */
export async function pendingCandidatesOf(assetIds?: readonly string[]): Promise<Map<string, string[]>> {
  const rows = await prisma.publicCandidate.findMany({
    where: { state: 'PENDING', asset: { opStatus: { not: 'DISPOSED' } }, ...(assetIds ? { assetId: { in: [...assetIds] } } : {}) },
    select: { assetId: true, ip: true }, orderBy: [{ assetId: 'asc' }, { ip: 'asc' }],
  })
  const out = new Map<string, string[]>()
  for (const r of rows) out.set(r.assetId, [...(out.get(r.assetId) ?? []), r.ip])
  return out
}

/** 클라우드 연동이 있거나 후보 · 확인 줄이 하나라도 있는가 — 목록 "표시" 칸을 그릴지 */
export async function publicFilterShown(): Promise<boolean> {
  if (cloudProvider()) return true
  return (await prisma.publicCandidate.count({ where: { state: { in: ['PENDING', 'CONFIRMED'] } } })) > 0
}

/** 정기 점검 건수(13-319 ④) — 외부 공개 자산 수 · 관리 포트 열림 수 */
export async function publicServerCountsIn(db: Db): Promise<{ servers: number; wide: number }> {
  const marks = [...(await publicMarksIn(db)).values()].filter((m) => m.exposed)
  return { servers: marks.length, wide: marks.filter((m) => m.wide).length }
}

/**
 * 확인 · 아님 저장(03-flows 42 "확인 · 아님") — 부르는 쪽(lifecycle)의 트랜잭션에서. 권한은 부르는 쪽이 먼저 본다.
 * 대기 줄이 아니면 false(다른 사람이 먼저 답했다)
 */
export async function decideCandidateIn(
  tx: Prisma.TransactionClient, input: { assetId: string; ip: string; confirm: boolean; userId: string; now?: Date },
): Promise<boolean> {
  const now = input.now ?? new Date()
  const state = input.confirm ? 'CONFIRMED' : 'DISMISSED'
  const r = await tx.publicCandidate.updateMany({
    where: { assetId: input.assetId, ip: input.ip, state: 'PENDING' }, data: { state, decidedAt: now, decidedBy: input.userId },
  })
  if (r.count === 0) return false
  await reposIn(tx).event.append({
    assetId: input.assetId, type: PUBLIC_CANDIDATE_EVENT, before: null, after: { ip: input.ip, state }, actorId: input.userId, source: 'ui', note: null,
  })
  return true
}

const IPV4 = /^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)$/

/**
 * 도메인 확인이 이름을 풀어 얻은 공인 IP 로 후보를 올린다(03-flows 42 "후보"). 관리 IP 가 같고 `resource_id` 가 없는 폐기 아닌 자산만.
 * 같은 자산 · IP 줄이 이미 있으면(아님 포함) 다시 올리지 않는다. 확인한 줄의 자산 관리 IP 가 바뀌었으면 풀고 이력을 남긴다.
 * 한 트랜잭션 — 후보와 이력이 같은 경계다.
 */
export async function proposePublicCandidates(ips: ReadonlySet<string>, now = new Date()): Promise<{ added: number; released: number }> {
  return prisma.$transaction(async (tx) => {
    const servers = await tx.asset.findMany({
      where: { opStatus: { not: 'DISPOSED' }, attrs: { path: [MGMT_IP_KEY], string_contains: '' } },
      select: { id: true, attrs: true },
    })
    const ipOf = new Map<string, string>()
    for (const s of servers) {
      const a = (s.attrs ?? {}) as Record<string, unknown>
      if (typeof a.resource_id === 'string' && a.resource_id.trim()) continue
      const ip = typeof a[MGMT_IP_KEY] === 'string' ? a[MGMT_IP_KEY].trim() : ''
      if (IPV4.test(ip)) ipOf.set(s.id, ip)
    }
    const existing = await tx.publicCandidate.findMany({ select: { assetId: true, ip: true, state: true } })
    const has = new Set(existing.map((e) => `${e.assetId}|${e.ip}`))
    const fresh = [...ipOf].filter(([id, ip]) => ips.has(ip) && !has.has(`${id}|${ip}`))
    if (fresh.length > 0) {
      await tx.publicCandidate.createMany({ data: fresh.map(([assetId, ip]) => ({ assetId, ip, state: 'PENDING', foundAt: now })) })
    }
    // 관리 IP 가 바뀌었거나 지워진 자산의 대기 · 확인 줄 — 대기는 조용히 지우고, 확인은 풀며 이력을 남긴다
    const stale = existing.filter((e) => e.state !== 'DISMISSED' && ipOf.get(e.assetId) !== e.ip)
    const live = new Set((await tx.asset.findMany({ where: { id: { in: stale.map((s) => s.assetId) }, opStatus: { not: 'DISPOSED' } }, select: { id: true } })).map((a) => a.id))
    let released = 0
    for (const e of stale) {
      if (!live.has(e.assetId)) continue
      await tx.publicCandidate.delete({ where: { assetId_ip: { assetId: e.assetId, ip: e.ip } } })
      if (e.state === 'CONFIRMED') {
        released++
        await reposIn(tx).event.append({
          assetId: e.assetId, type: PUBLIC_EXPOSURE_EVENT,
          before: { exposed: true, address: e.ip, ports: [] }, after: { exposed: false, address: null, ports: [] }, actorId: null, source: 'system', note: null,
        })
      }
    }
    return { added: fresh.length, released }
  })
}

/** 완료 창 표에 싣는 줄 수(03-flows 26 "공개 서버 점검 줄") — 넘으면 "외 n대" */
export const PUBLIC_TABLE_MAX = 20

export type PublicServerTable = {
  rows: { asset: string; address: string | null; ports: string[]; wide: boolean; at: string }[]
  more: number
}

/** 공개 서버 점검 완료 창 표 — 외부 공개 자산을 자산번호 순으로. 판정 시각은 한국 날짜 `YYYY-MM-DD` 가 아니라 ISO(화면이 날짜로) */
export async function publicServerTable(): Promise<PublicServerTable> {
  const marks = [...(await publicMarksIn())].filter(([, m]) => m.exposed)
  if (marks.length === 0) return { rows: [], more: 0 }
  const assets = await prisma.asset.findMany({ where: { id: { in: marks.map(([id]) => id) } }, select: { id: true, assetNo: true, name: true } })
  const label = new Map(assets.map((a) => [a.id, { no: a.assetNo, text: a.name ? `${a.assetNo} · ${a.name}` : a.assetNo }]))
  const rows = marks
    .filter(([id]) => label.has(id))
    .sort(([a], [b]) => label.get(a)!.no.localeCompare(label.get(b)!.no))
    .map(([id, m]) => ({ asset: label.get(id)!.text, address: m.address, ports: m.ports, wide: m.wide, at: m.at.toISOString() }))
  return { rows: rows.slice(0, PUBLIC_TABLE_MAX), more: Math.max(0, rows.length - PUBLIC_TABLE_MAX) }
}
