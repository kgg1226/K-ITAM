// 자산 지도(층 3) — 여러 원장을 모아 본다. 지금은 대시보드 "최근 변경" 하나다(04-architecture, 05-questions U7-7, 단계 U-7b).
// 자산 이력은 lifecycle.reads, 소프트웨어 할당 · 해제는 account.reads 로 받는다 — 두 모듈은 같은 층 1 이라 서로 읽지 못하므로
// 위 층이 모은다. 사용자 이름은 그 이력을 가진 모듈이 공개 범위로 거른 값을 그대로 쓴다. 자기 표가 없다.
import type { Ctx } from '@/core/domain/auth/ctx'
import { relativeTime } from '@/core/domain/day'
import { listRecentAssetChanges } from '@/modules/lifecycle/reads'
import { listRecentSeatChanges } from '@/modules/account/reads'
import { sameNameSubs } from '@/modules/directory/reads'
import { mergeRecent, type RecentEvent } from './rules'
import type { RecentChangeDto } from './dto'

/** 화면에 보이는 줄 수(screens.md "대시보드") */
const ROWS = 5
/** 묶기 전에 넉넉히 읽는 수 — 한 사람이 여러 명에게 할당하면 묶여서 줄이 줄어든다 */
const READ = 40

/** 대시보드 "최근 변경" — 자산 할당 · 반납 · 분실 신고와 소프트웨어 할당 · 해제를 시각 순으로 섞어 5줄. */
export async function listRecentChanges(ctx: Ctx, now = new Date()): Promise<RecentChangeDto[]> {
  const [assets, seats] = await Promise.all([listRecentAssetChanges(ctx, READ), listRecentSeatChanges(ctx, READ)])
  const events: RecentEvent[] = [
    ...assets.map((a) => ({
      id: a.id, at: a.at, kind: a.kind, targetId: a.assetId, target: a.assetNo, actorId: a.actorId,
      ...('holderName' in a ? { user: a.holderName ?? null, userId: a.holderId ?? null } : {}),
    })),
    ...seats.map((s) => ({
      id: s.id, at: s.at, kind: s.kind === 'ASSIGN' ? 'SEAT_ASSIGN' as const : 'SEAT_RELEASE' as const,
      targetId: s.softwareId, target: s.planName ? `${s.softwareName} ${s.planName}` : s.softwareName, actorId: s.actorId,
      ...(s.shared ? { user: null } : 'personName' in s ? { user: s.personName ?? null, userId: s.personId ?? null } : {}),
    })),
  ]
  const lines = mergeRecent(events, ROWS)
  // 사람 이름이 하나인 줄만 — 같은 이름일 때만 "조직 · 직책"(screens "대시보드 최근 변경", 리뷰 R-57). "n명" 으로 묶인 줄 · 이름이 가려진 줄은 없다
  const one = (l: (typeof lines)[number]) => (l.count === 1 && l.user ? l.userId ?? null : null)
  const subs = await sameNameSubs(ctx, lines.map(one))
  return lines.map((l) => {
    const uid = one(l)
    return {
      id: l.id,
      kind: l.kind,
      target: l.target,
      href: l.targetId ? (l.kind.startsWith('SEAT') ? `/software/${l.targetId}` : `/assets/${l.targetId}`) : null,
      ...(l.count > 1 ? {} : 'user' in l ? { user: l.user ?? null } : {}),
      ...(uid && subs.has(uid) ? { userSub: subs.get(uid)! } : {}),
      count: l.count,
      when: relativeTime(l.at, now),
    }
  })
}
