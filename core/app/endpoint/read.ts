// PC 보안 상태 읽기 — 자산 상세 "보안 상태" 줄 · 오늘 할 일 · 설정 › 외부 연동 줄(03-decisions 13-278 ④ · 리뷰 R-231).
// 연동하지 않은 설치처(공급자 없음)는 모두 null · 0 — 화면이 그리지 않는다.
import type { Prisma } from '@prisma/client'
import { prisma } from '@/core/infra/db'
import type { Ctx } from '@/core/domain/auth/ctx'
import { isSuperadmin } from '@/core/domain/auth/policy'
import { daysBetween, kstToday } from '@/core/domain/day'
import { NOT_LOST_WHERE } from '@/core/domain/asset/rules'
import {
  ENDPOINT_STALE_DAYS, UPGRADE_CHECKS, UPGRADE_ELIGIBILITIES, isNoncompliant, providerOf,
  type EndpointProvider, type UpgradeCheck, type UpgradeEligibility,
} from '@/core/domain/endpoint/parse'
import { integrationWarn } from '@/core/domain/integration'
import { osDetailOfDevice } from '@/core/domain/asset/os-detail'

const provider = (): EndpointProvider | null => providerOf(process.env.ENDPOINT_PROVIDER)

/** 연동했는가 — 자산 목록 태그 · `security=fail` 거르기 · `disk_enc` 칸 내림이 본다 */
export const endpointConfigured = (): boolean => provider() !== null

/**
 * 화면에서 내리는 속성(13-278 ④) — 연동하면 보안 상태 줄이 `disk_enc`(디스크 암호화 체크 칸)를 대신한다. 값은 남긴다(지우지 않는다).
 * 같은 정보를 두 곳에 보이지 않는다는 디자인 조건
 */
export const endpointHiddenAttrKeys = (): readonly string[] => (provider() ? ['disk_enc'] : [])

/**
 * 보안 미준수 자산의 조건 — 목록 거르기와 오늘 할 일 건수가 같은 것을 쓴다(04-ui "같은 조건"). 분실로 확정한 자산은 조치할 기기가 없어
 * 제외한다(03-flows loss "분실로 확정한 자산", 13-461 · 리뷰 R-428).
 */
export const ENDPOINT_FAIL_WHERE: Prisma.AssetWhereInput = { endpoint: { OR: [{ encrypted: false }, { compliant: false }] }, ...NOT_LOST_WHERE }

/** 자산 상세 "보안 상태" 한 줄의 값 */
export type EndpointStatusDto = {
  encrypted: boolean | null
  compliant: boolean | null
  /** 마지막 확인(기기 보고) 한국 날짜 — 없으면 null */
  lastSeenDay: string | null
  /** 마지막 확인이 90일 넘음(또는 보고한 적 없음) */
  stale: boolean
  /** 마지막 수집 시각(ISO) — 화면은 title 로만 */
  collectedAt: string
  /** 마지막으로 수집한 OS 상세 버전(13-444 · R-414) — 자산 상세 "자동" 태그의 비교 기준. Windows · macOS 가 아니면 null */
  osDetail: string | null
}

/** 자산 하나의 보안 상태 — 연동 안 함이거나 기록이 없으면 null(줄을 그리지 않는다) */
export async function endpointStatusOf(assetId: string, now = new Date()): Promise<EndpointStatusDto | null> {
  if (!provider()) return null
  const r = await prisma.endpointStatus.findUnique({ where: { assetId } })
  if (!r) return null
  const lastSeenDay = r.lastSeenAt ? kstToday(r.lastSeenAt) : null
  return {
    encrypted: r.encrypted, compliant: r.compliant, lastSeenDay,
    stale: lastSeenDay === null || daysBetween(lastSeenDay, kstToday(now)) > ENDPOINT_STALE_DAYS,
    collectedAt: r.collectedAt.toISOString(),
    osDetail: osDetailOfDevice(r.osName, r.osVersion),
  }
}

/** 어긴 항목 — 화면이 주황으로 적는다. 모름은 넣지 않는다 */
export const endpointBreaches = (s: Pick<EndpointStatusDto, 'encrypted' | 'compliant'>): ('encryption' | 'compliance')[] => [
  ...(s.encrypted === false ? ['encryption' as const] : []),
  ...(s.compliant === false ? ['compliance' as const] : []),
]
export { isNoncompliant }

/** 오늘 할 일 "보안 미준수 n대" — 폐기하지 않은 자산만 */
export async function countNoncompliant(): Promise<number> {
  if (!provider()) return 0
  return prisma.asset.count({ where: { ...ENDPOINT_FAIL_WHERE, opStatus: { not: 'DISPOSED' } } })
}

/** 설정 › 외부 연동 줄 "PC 관리 프로그램" */
export type EndpointIntegrationDto =
  | { state: 'NONE' }
  | { state: 'NO_RUN'; provider: EndpointProvider }
  | { state: 'OK'; provider: EndpointProvider; lastOkAt: string }
  /** 마지막 성공 뒤 실패가 이어짐 — `days` 는 첫 실패부터 오늘까지(한국 날짜), 2일 넘으면 주황 */
  | { state: 'FAILING'; provider: EndpointProvider; lastOkAt: string | null; days: number; warn: boolean }

/** 최고 관리자만(연동 설정 권한 — `.env` 를 넣는 사람) */
export const canSeeEndpointIntegration = (ctx: Ctx): boolean => isSuperadmin(ctx)

export async function endpointIntegration(now = new Date()): Promise<EndpointIntegrationDto> {
  const p = provider()
  if (!p) return { state: 'NONE' }
  const [lastOk, last] = await Promise.all([
    prisma.endpointCollectRun.findFirst({ where: { provider: p, ok: true }, orderBy: { startedAt: 'desc' }, select: { startedAt: true } }),
    prisma.endpointCollectRun.findFirst({ where: { provider: p }, orderBy: { startedAt: 'desc' }, select: { ok: true, startedAt: true } }),
  ])
  if (!last) return { state: 'NO_RUN', provider: p }
  if (last.ok) return { state: 'OK', provider: p, lastOkAt: last.startedAt.toISOString() }
  const firstFail = await prisma.endpointCollectRun.findFirst({
    where: { provider: p, ok: false, ...(lastOk ? { startedAt: { gt: lastOk.startedAt } } : {}) },
    orderBy: { startedAt: 'asc' }, select: { startedAt: true },
  })
  const days = daysBetween(kstToday(firstFail?.startedAt ?? last.startedAt), kstToday(now))
  return { state: 'FAILING', provider: p, lastOkAt: lastOk?.startedAt.toISOString() ?? null, days, warn: integrationWarn(days) }
}

/** 자산 하나의 업그레이드 가능 여부 — 보안 지원 종료 판정이 본다(03-flows 7 "판정 순서", 13-366 · 리뷰 R-302) */
export type EndpointUpgradeDto = {
  eligibility: UpgradeEligibility | null
  failed: UpgradeCheck[]
  /** 받은 날(한국 날짜) — 출처 title "PC 관리 프로그램 · yyyy/mm/dd" */
  day: string | null
}

/**
 * Intune 연동일 때만 판정에 기기 값을 쓴다 — 연동하지 않거나 Jamf Pro 면 false(판정 · 화면이 예전과 같다, 13-366 ①).
 * 공급자를 바꿔도 남은 Intune 값으로 판정하지 않게 공급자를 본다
 */
export const endpointUpgradeOn = (): boolean => provider() === 'INTUNE'

/** 자산 id → 업그레이드 가능 여부. 연동이 Intune 이 아니면 빈 표 */
export async function endpointUpgradeMap(assetIds: string[]): Promise<Map<string, EndpointUpgradeDto>> {
  const out = new Map<string, EndpointUpgradeDto>()
  if (!endpointUpgradeOn() || assetIds.length === 0) return out
  const rows = await prisma.endpointStatus.findMany({
    where: { assetId: { in: assetIds }, provider: 'INTUNE', upgradeAt: { not: null } },
    select: { assetId: true, upgradeEligibility: true, upgradeFailed: true, upgradeAt: true },
  })
  for (const r of rows) {
    const e = (UPGRADE_ELIGIBILITIES as readonly string[]).includes(r.upgradeEligibility ?? '') ? (r.upgradeEligibility as UpgradeEligibility) : null
    out.set(r.assetId, {
      eligibility: e,
      failed: r.upgradeFailed.filter((k): k is UpgradeCheck => (UPGRADE_CHECKS as readonly string[]).includes(k)),
      day: r.upgradeAt ? kstToday(r.upgradeAt) : null,
    })
  }
  return out
}

/** 실사 자동 확인의 기준 — 회차를 시작한 시각의 7일 전 이후에 접속한 기기(docs/flows/inventory-audit "자동 확인", 13-469 · 리뷰 R-435) */
export const AUDIT_SEEN_DAYS = 7

export type EndpointSeen = { provider: EndpointProvider; lastSeenAt: Date }

/**
 * 받은 자산 중 `since` 이후에 지금 공급자의 PC 관리 프로그램에 접속한 것과 그 공급자 · 마지막 접속 시각 — 실사 자동 확인이 본다.
 * 공급자를 설정하지 않았으면 빈 결과다(설치처의 화면과 동작이 이전과 같다). 공급자를 바꾼 뒤 남은 예전 공급자의 기록은 쓰지 않는다.
 * 받은 `tx`(회차 시작 트랜잭션 · 매일 작업)로 읽고 권한 판정이 없다 — 자산 id 와 시각만 돌려준다.
 */
export async function endpointSeenSinceIn(tx: Prisma.TransactionClient, assetIds: readonly string[], since: Date): Promise<Map<string, EndpointSeen>> {
  const p = provider()
  const out = new Map<string, EndpointSeen>()
  if (!p || assetIds.length === 0) return out
  const ids = [...new Set(assetIds)]
  for (let i = 0; i < ids.length; i += SEEN_CHUNK) {
    const rows = await tx.endpointStatus.findMany({
      where: { assetId: { in: ids.slice(i, i + SEEN_CHUNK) }, provider: p, lastSeenAt: { gte: since } },
      select: { assetId: true, lastSeenAt: true },
    })
    for (const r of rows) if (r.lastSeenAt) out.set(r.assetId, { provider: p, lastSeenAt: r.lastSeenAt })
  }
  return out
}

/** 한 번에 조회할 자산 id 수 — 질의 변수 상한 안 */
const SEEN_CHUNK = 5000
