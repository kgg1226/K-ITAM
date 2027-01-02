// 만료 알림. **자기 테이블이 없다** — 층 1·2 의 창구를 모아 하루치를 센다.
//
// 종류마다 할 일이 다르므로 한 덩어리로 섞지 않는다(03-flows 10).
// 보증 만료는 교체·연장, 계약 갱신은 갱신·해지, 회수 대기는 계정 해제다.

import type { Ctx } from '@/core/domain/auth/ctx'
import { canSeeCost } from '@/core/domain/auth/policy'
import { RENEW_SOON_DAYS, TODAY_DUE_DAYS, daysLeftText, kstToday } from '@/core/domain/day'
import { showDate } from '@/core/ui/date'
import { notify } from '@/core/app/notify'
import { listReclaimPending } from '@/modules/account/reads'
import { listExternalDue, sameNameSubsAll } from '@/modules/directory/reads'
import { withPersonSub } from '@/core/domain/person-sub'
import { listRenewals } from '@/modules/cost/reads'
import { listEolDue } from '@/modules/eol/reads'
import { listCarryDue, listLoanDue, listWarrantyDue } from '@/modules/lifecycle/reads'
import { listDomainDue } from '@/core/app/domain-check/read'
import type { DueSoonDto, ExpiryDigestDto, ExpiryItemDto } from './dto'
import { ko } from './locales/ko'

/**
 * 보증 만료를 며칠 앞까지 보나. 화면의 D-day 첫 단계와 같은 60일이다(design-system). 계약 갱신은 이 창이 아니라
 * 90일 안 갱신 `RENEW_SOON_DAYS`(90일)다 — 종류마다 할 일이 달라 창도 따로 둔다(03-decisions 13-103, 03-flows 13 "90일 안 갱신의 창").
 */
export const WINDOW_DAYS = 60

/**
 * 하루치를 모은다. **비용 권한이 없으면 계약은 비워서 돌려준다** —
 * 던지면 보증·회수까지 함께 사라진다. 알림은 볼 수 있는 것만 담는다.
 */
export async function getExpiryDigest(
  ctx: Ctx,
  withinDays = WINDOW_DAYS,
  renewWithinDays = RENEW_SOON_DAYS,
): Promise<ExpiryDigestDto> {
  const on = kstToday()

  const [warrantyRows, renewalRows, reclaimRows, eolRows] = await Promise.all([
    listWarrantyDue(ctx, withinDays).catch(() => []),
    listRenewals(ctx, renewWithinDays).catch(() => []),
    listReclaimPending(ctx).catch(() => []),
    listEolDue(ctx).catch(() => []),
  ])

  const warranty: ExpiryItemDto[] = warrantyRows.map((r) => ({
    id: r.assetId, label: `${r.assetNo} ${r.name}`, on: r.on, days: r.days,
  }))
  const renewal: ExpiryItemDto[] = renewalRows.map((r) => ({
    id: r.contractId, label: r.name, on: r.on, days: r.days,
  }))
  // 회수 대기 사람 — 같은 이름이면 "이름 (조직 · 직책)"(03-flows 17 "본문의 사람 이름", 리뷰 R-57). 매일 작업이라 보는 사람이 없다 —
  // 원장 전체에서 센다. 알림 본문은 보낸 글 그대로 남는다
  const subs = await sameNameSubsAll(reclaimRows.map((r) => r.personId))
  const reclaim: ExpiryItemDto[] = reclaimRows.map((r) => ({
    id: r.accountId,
    label: `${withPersonSub(r.personName, r.personId ? subs.get(r.personId) : null)} · ${r.softwareName}`,
    on: null,
    days: null,
  }))

  // 지원 종료는 날짜가 지난 것만 온다 — `days` 는 항상 음수이거나 0 이다.
  const eol: ExpiryItemDto[] = eolRows.map((r) => ({
    id: r.assetId,
    label: `${r.assetNo} ${r.name} · ${r.osLabel} · ${ko.eolVerdict[r.verdict]}`,
    on: r.on,
    days: null,
  }))

  return {
    on,
    warranty,
    renewal,
    reclaim,
    eol,
    total: warranty.length + renewal.length + reclaim.length + eol.length,
  }
}

/** 대시보드의 무상 수리 · 반입 · 반납 · 도메인 · 인증서 · 외부 인력 기간(03-flows 13 "90일 안 갱신의 창"). 계약 갱신은 `RENEW_SOON_DAYS` */
const TODAY_DAYS = TODAY_DUE_DAYS

/**
 * 오늘 할 일의 "계약 갱신" · "무상 수리 만료"(screens/lifecycle-dashboard "계약 갱신과 무상 수리 만료", 13-446 · 리뷰 R-416).
 * 계약은 90일(`RENEW_SOON_DAYS`) 안에 갱신하거나 갱신일이 지난 것(`past` 는 지난 것의 수 — 03-flows 13 "갱신이 지난 계약"), 무상 수리는
 * 오늘부터 30일(`TODAY_DUE_DAYS`) 안에 끝나는 것이다(이미 만료된 것 제외, 13-451). 숫자는 클릭해 여는 목록(계약 목록 `?state=renew` ·
 * 자산 목록 `?due=warranty`)과 같은 창구 · 같은 기간에서 센다.
 * **비용 조회 권한이 없으면 계약은 `null`** — 0 이 아니다. "계약 0" 은 "계약이 없다" 로 읽히고,
 * 권한 없는 사람에게 계약의 있고 없음을 알리는 값이 된다(리뷰 R-63 가). 계약 창구를 부르지도 않는다 — 아래 `listDueSoon` 과 같다.
 */
export async function countDueSoon(ctx: Ctx): Promise<{ contracts: { total: number; past: number } | null; warranty: number }> {
  const [renewals, warranty] = await Promise.all([
    canSeeCost(ctx) ? listRenewals(ctx, RENEW_SOON_DAYS).catch(() => []) : Promise.resolve(null),
    listWarrantyDue(ctx, TODAY_DAYS).catch(() => []),
  ])
  return {
    contracts: renewals === null ? null : { total: renewals.length, past: renewals.filter((r) => r.days < 0).length },
    warranty: warranty.length,
  }
}

/** 대시보드 "곧 만료" 의 줄 수(screens.md "대시보드") */
const SOON_ROWS = 5

/**
 * 대시보드 "곧 만료"(screens.md "대시보드", 단계 U-7b) — 90일 안에 갱신할 계약(13-446 · 리뷰 R-416)과 30일 안에 끝나는 무상 수리 · 보조저장매체 반납(R-193) ·
 * 반출 기기 반입(R-194) · 도메인 · 인증서(R-237) · 외부 인력 종료(R-254)를 가까운 순 5건. 지난 것이 맨 위다(03-flows 13 "갱신이 지난 계약" — 이미 만료된
 * 무상 수리는 창구가 넣지 않는다, 13-451). 계약 · 무상 수리의 창은 오늘 할 일의 두 항목과 같다. **계약은 `cost` 조회 권한이 있을 때만 읽는다** —
 * 권한이 없으면 계약 창구를 부르지도 않는다(요청에 담기지 않음).
 */
export async function listDueSoon(ctx: Ctx): Promise<DueSoonDto[]> {
  const [warranty, contracts, loans, carries, domains, externals] = await Promise.all([
    listWarrantyDue(ctx, TODAY_DAYS),
    canSeeCost(ctx) ? listRenewals(ctx, RENEW_SOON_DAYS) : Promise.resolve([]),
    listLoanDue(ctx, TODAY_DAYS),
    listCarryDue(ctx, TODAY_DAYS),
    listDomainDue(ctx, TODAY_DAYS),
    // 외부 인력 종료 예정(03-flows 39, 리뷰 R-254) — `directory` 수정이 아니면 창구가 빈 목록을 돌려준다
    listExternalDue(ctx, TODAY_DAYS),
  ])
  const rows: DueSoonDto[] = [
    ...warranty.map((w) => ({ kind: 'WARRANTY' as const, id: w.assetId, label: `${w.assetNo} ${w.name}`, on: w.on, days: w.days })),
    // 보조저장매체 반납 예정일이 30일 안이거나 지난 것(03-flows 28, 13-255)
    ...loans.map((l) => ({ kind: 'LOAN' as const, id: l.assetId, label: `${l.assetNo} ${l.name}`, on: l.on, days: l.days })),
    // 반출 기기 반입 예정일이 30일 안이거나 지난 것(03-flows 29, 13-256)
    ...carries.map((c) => ({ kind: 'CARRY' as const, id: c.assetId, label: `${c.assetNo} ${c.name}`, on: c.on, days: c.days })),
    ...contracts.map((c) => ({ kind: 'CONTRACT' as const, id: c.contractId, label: c.name, on: c.on, days: c.days })),
    // 도메인 · 인증서 만료(03-flows 33, 13-283) — 대상 칸은 자산 이름, 한 자산의 두 날짜가 모두 가까우면 두 줄
    ...domains.map((d) => ({ kind: d.kind, id: d.assetId, label: d.name, on: d.on, days: d.days, ...(d.autoRenew ? { autoRenew: true } : {}) })),
    // 대상 "이름 · 소속 업체" — 업체가 비면 이름만
    ...externals.map((x) => ({ kind: 'EXTERNAL' as const, id: x.personId, label: x.vendor ? `${x.name} · ${x.vendor}` : x.name, on: x.on, days: x.days })),
  ]
  return rows.sort((a, b) => a.days - b.days || a.label.localeCompare(b.label, 'ko')).slice(0, SOON_ROWS)
}

/**
 * 하루치를 **한 통으로** 남긴다. 건마다 보내면 아침마다 수십 통이 와서
 * 결국 아무도 읽지 않는다.
 *
 * `dedupeKey` 가 날짜를 담으므로 하루에 한 번만 만들어진다 — 스케줄러가 두 번
 * 돌거나 배포 중 두 컨테이너가 겹쳐도 DB 가 막는다.
 */
export async function runDailyExpiry(ctx: Ctx): Promise<{ total: number; notified: boolean }> {
  const digest = await getExpiryDigest(ctx)
  if (digest.total === 0) return { total: 0, notified: false }

  const id = await notify({
    kind: 'EXPIRY_DAILY',
    href: '/',
    dedupeKey: `EXPIRY_DAILY:${digest.on}`,
    title: ko.digestTitle(digest.total),
    body: digestBody(digest),
  })
  return { total: digest.total, notified: id !== null }
}

/** 알림 본문. 보낸 글 그대로 남으므로 여기서 완성한다(02-data-model). */
function digestBody(d: ExpiryDigestDto): string {
  const lines: string[] = [ko.digestHead(showDate(d.on))]
  // 남은 날은 사건의 말을 앞에 — "갱신 31일 전" · "만료 3일 지남"(03-decisions 13-104)
  const block = (title: string, items: ExpiryItemDto[], empty: string, event: string) => {
    lines.push('', title)
    if (items.length === 0) {
      lines.push(`  ${empty}`)
      return
    }
    for (const i of items.slice(0, 20)) {
      const when = i.days === null ? '' : ` (${daysLeftText(event, i.days)})`
      lines.push(`  · ${i.label}${i.on ? ` — ${showDate(i.on)}` : ''}${when}`)
    }
    if (items.length > 20) lines.push(`  … 외 ${items.length - 20}건`)
  }
  block(ko.warrantyBlock, d.warranty, ko.none, ko.dayEvent.expire)
  block(ko.renewalBlock, d.renewal, ko.none, ko.dayEvent.renew)
  block(ko.reclaimBlock, d.reclaim, ko.none, ko.dayEvent.expire)
  block(ko.eolBlock, d.eol, ko.none, ko.dayEvent.expire)
  return lines.join('\n')
}
