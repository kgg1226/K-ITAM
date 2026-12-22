// 클라우드 사용료 수집(03-flows 38 "수집" · "실패", 03-decisions 13-342 ① · 리뷰 R-288). 계정별 달 금액(`cloud_bill`) · 계정(`cloud_account`) ·
// 실행 기록(`cloud_sync_run` kind BILL)은 core 가 쓰고, 계약의 달별 금액에 넣는 일은 cost 모듈이 이 파일의 읽기 창구로 한다
// (core 는 모듈을 import 하지 않는다 — 절대 규칙 4).
//
// 실패는 까닭 코드만 남긴다 — 자격 · 응답 본문은 남기지 않는다(절대 규칙 9). 실패해도 이전 금액은 그대로 둔다.

import { prisma } from '@/core/infra/db'
import { log } from '@/core/infra/log'
import { kstToday } from '@/core/domain/day'
import type { CloudFailReason, CloudProvider } from '@/core/domain/cloud/parse'
import { billRange, lastBillPeriod, type CloudBillRow } from '@/core/domain/cloud/bill'
import { getAwsCostAndUsage, listAwsAccountNames, realCloudFetch, resolveCreds, type CloudFetch } from './aws'
import { storedCreds } from './credential'
import { cloudProvider, reasonOf } from './index'

export type CloudBillCollect =
  | { skipped: 'no-provider' }
  | { ok: true; accounts: number; months: number }
  | { ok: false; reason: CloudFailReason }

/**
 * 하루 한 번. 받은 13개월로 그 범위의 금액을 바꿔 쓰고(한 트랜잭션), 계정 목록 · 실행 기록을 함께 남긴다. 실패하면 실행 기록 · 경보 한 줄뿐
 */
export async function collectCloudBills(
  fetchFn: CloudFetch = realCloudFetch, alert: (text: string) => Promise<void> = defaultAlert, now = new Date(),
): Promise<CloudBillCollect> {
  const provider = cloudProvider()
  if (!provider) return { skipped: 'no-provider' }

  let rows: CloudBillRow[]
  let names: Map<string, string>
  try {
    const creds = await resolveCreds(fetchFn, await storedCreds())
    rows = await getAwsCostAndUsage(fetchFn, creds, now)
    names = await listAwsAccountNames(fetchFn, creds)
  } catch (e) {
    const reason = reasonOf(e)
    await prisma.cloudSyncRun.create({ data: { provider, kind: 'BILL', startedAt: now, ok: false, failReason: reason } })
    log.warn({ provider, reason }, '클라우드 사용료 수집 실패')
    try {
      await alert(`[K-ITAM] 클라우드 사용료 수집 실패 — ${provider} · ${reason} · ${kstToday(now)}`)
    } catch {
      log.warn({ provider }, '클라우드 사용료 수집 실패 경보를 보내지 못했다')
    }
    return { ok: false, reason }
  }

  const range = billRange(now)
  const fromPeriod = range.start.slice(0, 7)
  const accounts = [...new Set(rows.map((r) => r.accountId))]
  await prisma.$transaction(async (tx) => {
    // 읽은 범위만 바꿔 쓴다 — 13개월보다 오래된 달은 남긴다(계약 상세의 지난 "자동" 표시 근거)
    await tx.cloudBill.deleteMany({ where: { provider, period: { gte: fromPeriod } } })
    if (rows.length > 0) {
      await tx.cloudBill.createMany({
        data: rows.map((r) => ({ provider, accountId: r.accountId, period: r.period, amount: r.amount, currency: r.currency, estimated: r.estimated, fetchedAt: now })),
      })
    }
    for (const accountId of accounts) {
      const alias = names.get(accountId) ?? null
      await tx.cloudAccount.upsert({
        where: { provider_accountId: { provider, accountId } },
        create: { provider, accountId, alias, firstSeenAt: now, lastSeenAt: now },
        // 별칭을 읽지 못한 날은 전에 읽은 별칭을 남긴다
        update: { lastSeenAt: now, ...(alias ? { alias } : {}) },
      })
    }
    await tx.cloudSyncRun.create({ data: { provider, kind: 'BILL', startedAt: now, ok: true, resources: rows.length, added: accounts.length } })
  }, { timeout: 60_000 })
  return { ok: true, accounts: accounts.length, months: new Set(rows.map((r) => r.period)).size }
}

async function defaultAlert(text: string): Promise<void> {
  const { postMessenger } = await import('@/core/app/notify')
  await postMessenger(text)
}

// ── 읽기 창구(cost 모듈 · 화면) ─────────────────────────────

/** 한 계정의 달 금액(오래된 달부터) — 계약 반영 · 계약 상세 달별 표 */
export async function cloudBillsOf(accountId: string): Promise<CloudBillRow[]> {
  const p = cloudProvider()
  if (!p) return []
  const rows = await prisma.cloudBill.findMany({ where: { provider: p, accountId }, orderBy: { period: 'asc' } })
  return rows.map((r) => ({ accountId: r.accountId, period: r.period, amount: r.amount.toFixed(2), currency: r.currency, estimated: r.estimated }))
}

/** 계정 목록 — 계약의 "연동 계정" 선택 칸 */
export type CloudAccountDto = { accountId: string; alias: string | null }
export async function cloudAccounts(): Promise<CloudAccountDto[]> {
  const p = cloudProvider()
  if (!p) return []
  const rows = await prisma.cloudAccount.findMany({ where: { provider: p }, orderBy: { accountId: 'asc' }, select: { accountId: true, alias: true } })
  return rows
}

/** 청구액 수집의 상태 — 마지막 성공 시각, 마지막 실행이 실패인가, 지난달 확정분이 없는 계정(주황 "수집 실패" 판정의 재료) */
export type CloudBillState = { provider: CloudProvider; lastOkAt: string | null; lastFailed: boolean; lastPeriod: string; confirmedLast: Set<string> }

export async function cloudBillState(now = new Date()): Promise<CloudBillState | null> {
  const p = cloudProvider()
  if (!p) return null
  const lastPeriod = lastBillPeriod(now)
  const [lastOk, last, confirmed] = await Promise.all([
    prisma.cloudSyncRun.findFirst({ where: { provider: p, kind: 'BILL', ok: true }, orderBy: { startedAt: 'desc' }, select: { startedAt: true } }),
    prisma.cloudSyncRun.findFirst({ where: { provider: p, kind: 'BILL' }, orderBy: { startedAt: 'desc' }, select: { ok: true } }),
    prisma.cloudBill.findMany({ where: { provider: p, period: lastPeriod, estimated: false }, select: { accountId: true } }),
  ])
  return {
    provider: p, lastOkAt: lastOk?.startedAt.toISOString() ?? null, lastFailed: last ? !last.ok : false,
    lastPeriod, confirmedLast: new Set(confirmed.map((c) => c.accountId)),
  }
}

/** 지난달 확정분을 읽지 못한 계정인가 — 마지막 수집이 실패했고 그 계정의 지난달 확정 금액이 없을 때만(13-342 ②) */
export const billFailedFor = (s: CloudBillState | null, accountId: string): boolean =>
  !!s && s.lastFailed && !s.confirmedLast.has(accountId)

/**
 * 외부 연동 "AWS 읽기 연결" 줄의 청구액 수집 상태(screens 외부 연동, 리뷰 R-288) — 마지막 성공 시각과, 마지막 실행이 실패인가.
 * 실패 이유는 코드만(`AUTH` 면 권한 없음 — 화면이 동작 이름을 title 로)
 */
export type CloudBillLineDto = { lastOkAt: string | null; failing: boolean; reason: string | null } | null
export async function cloudBillLine(): Promise<CloudBillLineDto> {
  const p = cloudProvider()
  if (!p) return null
  const [lastOk, last] = await Promise.all([
    prisma.cloudSyncRun.findFirst({ where: { provider: p, kind: 'BILL', ok: true }, orderBy: { startedAt: 'desc' }, select: { startedAt: true } }),
    prisma.cloudSyncRun.findFirst({ where: { provider: p, kind: 'BILL' }, orderBy: { startedAt: 'desc' }, select: { ok: true, failReason: true } }),
  ])
  return { lastOkAt: lastOk?.startedAt.toISOString() ?? null, failing: !!last && !last.ok, reason: last && !last.ok ? last.failReason : null }
}

/** 계정의 이번 달 추정 금액(가장 최근 `estimated` 달) — 계약 상세 달별 표의 회색 "추정"(03-flows 38). 합계 · 내보내기에 넣지 않는다 */
export async function cloudEstimateOf(accountId: string): Promise<{ period: string; amount: string; currency: string } | null> {
  const p = cloudProvider()
  if (!p) return null
  const r = await prisma.cloudBill.findFirst({
    where: { provider: p, accountId, estimated: true }, orderBy: { period: 'desc' }, select: { period: true, amount: true, currency: true },
  })
  return r ? { period: r.period, amount: r.amount.toFixed(2), currency: r.currency } : null
}

/** 여러 계정의 이번 달 추정 금액(각 계정의 가장 최근 `estimated` 달) — 대시보드 월간 비용 카드의 회색 한 줄(03-flows 38) */
export async function cloudEstimatesOf(accountIds: readonly string[]): Promise<{ accountId: string; period: string; amount: string; currency: string }[]> {
  const p = cloudProvider()
  if (!p || accountIds.length === 0) return []
  const rows = await prisma.cloudBill.findMany({
    where: { provider: p, accountId: { in: [...accountIds] }, estimated: true },
    orderBy: [{ accountId: 'asc' }, { period: 'desc' }], select: { accountId: true, period: true, amount: true, currency: true },
  })
  const seen = new Set<string>()
  return rows.filter((r) => !seen.has(r.accountId) && seen.add(r.accountId))
    .map((r) => ({ accountId: r.accountId, period: r.period, amount: r.amount.toFixed(2), currency: r.currency }))
}
