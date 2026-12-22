// 이상 행위 알림 셋의 판정(03-decisions 13-311 · 03-flows 17 "이상 행위 알림 셋", 리뷰 R-263). 순수 함수만 둔다 —
// 외부 라이브러리를 import 하지 않는다(절대 규칙 5). 알림을 만드는 일은 core/app/notify/anomaly.ts 가 한다.

import { AREAS, type Area, type Level, type Perms } from '../auth/ctx'

/** 권한 상승 판정에 쓰는 한 계정의 모습 — 최고 관리자인지(policy 의 `isSuperadmin` 으로 읽은 값)와 실제 권한(그룹과 개별 추가를 합친 것). */
export type PermSnapshot = { superadmin: boolean; perms: Perms }

/** 한 계정에서 올라간 것. 최고 관리자가 되었으면 항목은 적지 않는다(모든 항목이 최고 단계다). */
export type Raised = { superadmin: true } | { superadmin: false; areas: { area: Area; from: Level; to: Level }[] }

/**
 * 저장 전후의 모습을 맞대어 **올라간 것**을 돌려준다. 올라간 것이 없으면(같거나 낮아짐) null.
 * - 최고 관리자가 아니었는데 되었다 → `superadmin`
 * - 이미 최고 관리자였으면 항목이 바뀌어도 실제 권한은 그대로다 → null
 * - 그 밖 → 단계가 올라간 항목(07-permissions 의 항목 순서)
 * 전이 없으면(새로 생긴 계정이 아니라 판정 밖) 0 단계에서 올라간 것으로 본다.
 */
export function raisedOf(before: PermSnapshot | undefined, after: PermSnapshot): Raised | null {
  const wasSuper = before?.superadmin === true
  if (after.superadmin) return wasSuper ? null : { superadmin: true }
  if (wasSuper) return null
  const areas = AREAS
    .map((area) => ({ area, from: (before?.perms[area] ?? 0) as Level, to: after.perms[area] }))
    .filter((x) => x.to > x.from)
  return areas.length > 0 ? { superadmin: false, areas } : null
}

/** 분산 대입 의심 기준값(05-operations "설치처 설정값"). 기본은 서로 다른 IP 5곳 · 실패 10회, 최근 1시간. */
export const SPRAY_DEFAULTS = { minIps: 5, minFails: 10 } as const
export const SPRAY_WINDOW_MS = 60 * 60_000

export type SprayThresholds = { minIps: number; minFails: number }

/**
 * 설치처 설정값을 읽는다. 2 이상 정수만 받고, 비었거나 1 이하 · 숫자가 아니면 기본값이다 — 잘못 적은 값 때문에
 * 실패 한 번마다 알림이 가거나(1) 알림이 아예 꺼지는(0) 일을 막는다.
 */
export function sprayThresholds(env: { LOGIN_SPRAY_MIN_IPS?: string; LOGIN_SPRAY_MIN_FAILS?: string }): SprayThresholds {
  const read = (v: string | undefined, d: number) => {
    const t = v?.trim() ?? ''
    if (!/^\d+$/.test(t)) return d
    const n = Number(t)
    return Number.isSafeInteger(n) && n >= 2 ? n : d
  }
  return { minIps: read(env.LOGIN_SPRAY_MIN_IPS, SPRAY_DEFAULTS.minIps), minFails: read(env.LOGIN_SPRAY_MIN_FAILS, SPRAY_DEFAULTS.minFails) }
}

/** 최근 1시간 한 아이디의 실패가 분산 대입 의심인가 — 서로 다른 IP 수와 실패 수가 모두 기준 이상. */
export function isSpray(seen: { ips: number; fails: number }, t: SprayThresholds): boolean {
  return seen.ips >= t.minIps && seen.fails >= t.minFails
}

/**
 * 알림함 제목에 남길 아이디 — 앞 두 글자만 남기고 가린다(`ad***`). 이메일이면 @ 앞에서 자른다. 두 글자 이하면 첫 글자만.
 * 아이디 원문을 알림 제목 · 본문에 넣지 않는다(13-311 ③).
 */
export function maskAttemptedId(id: string): string {
  const head = id.trim().split('@')[0] ?? ''
  const keep = head.length > 2 ? head.slice(0, 2) : head.slice(0, 1)
  return `${keep}***`
}
