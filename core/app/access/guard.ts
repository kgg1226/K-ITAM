// 접근 통제의 집행 — 차단 IP 검사와 시스템 운영자 IP 검사, 유예 만료 자동 원복.
// proxy.ts 와 로그인 훅이 부른다. 표가 core 에 있는 이유와 같다(02-data-model "접근 통제 표는 core 에 둔다").
// 설정을 바꾸는 화면과 service 는 ip-guard 모듈이 갖는다.

import { prisma } from '@/core/infra/db'
import { isAllowed } from '@/core/domain/ip/cidr'
import type { Ctx, Role } from '@/core/domain/auth/ctx'
import { isIpRestricted } from '@/core/domain/auth/policy'
import { writeSystemChangeLog } from '@/core/app/record/change-log'
import { authText } from '@/core/locales/ko'

export type Guard = { enabled: boolean; scope: string; cidrs: string[] }

/**
 * 요청마다 DB 를 읽지 않으려고 잠깐 들고 있는다. **짧게 둔다** — proxy 와 api 가 다른 묶음으로
 * 올라가면 서로의 캐시를 비울 수 없어, 켜거나 끈 것이 이 시간만큼 늦게 먹는다.
 */
const TTL_MS = 5_000

/** 유예 중이면 만료 시각에 캐시도 끝낸다. 그러지 않으면 원복이 TTL 만큼 늦는다. */
let guardCache: { until: number; value: Guard } | null = null
let blockCache: { until: number; ips: Set<string> } | null = null

export function invalidateGuard() {
  guardCache = null
}

export function invalidateBlocks() {
  blockCache = null
}

export async function loadGuard(now = new Date()): Promise<Guard> {
  if (guardCache && now.getTime() < guardCache.until) return guardCache.value

  let setting = await prisma.ipSetting.findUnique({ where: { id: 1 } })

  // 15분 안에 확인하지 않았으면 끈다. 잘못 설정해 스스로 잠긴 경우를 여기서 푼다.
  // 스케줄러가 아니라 요청 경로에서 하므로 스케줄러가 멈춰도 잠기지 않는다(05-operations).
  if (setting?.enabled && setting.pendingUntil && !setting.confirmedAt && setting.pendingUntil < now) {
    await revertExpired(now)
    setting = await prisma.ipSetting.findUnique({ where: { id: 1 } })
  }

  // 목록은 꺼져 있어도 읽는다 — 허용 목록 IP 는 IP 제한과 별개로 자동 차단에서 빠진다(03-flows 3, R-9).
  const list = await prisma.ipAllowlist.findMany({ select: { cidr: true } })
  const value: Guard = {
    enabled: setting?.enabled ?? false,
    scope: setting?.scope ?? 'SUPERADMIN',
    cidrs: list.map((x) => x.cidr),
  }
  const pending = setting?.enabled && !setting.confirmedAt && setting.pendingUntil
  const until = Math.min(now.getTime() + TTL_MS, pending ? setting!.pendingUntil!.getTime() : Infinity)
  guardCache = { until, value }
  return value
}

/**
 * 유예 만료 원복. **조건을 where 에 건다** — 두 요청이 동시에 와도 한쪽만 끄고 한 번만 남긴다.
 * 그 사이 확인을 눌렀으면 0건이 갱신되고 아무것도 하지 않는다.
 */
async function revertExpired(now: Date): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const before = await tx.ipSetting.findUnique({ where: { id: 1 } })
    const r = await tx.ipSetting.updateMany({
      where: { id: 1, enabled: true, confirmedAt: null, pendingUntil: { lt: now } },
      data: { enabled: false, pendingUntil: null, version: { increment: 1 } },
    })
    if (r.count === 0) return
    const after = await tx.ipSetting.findUnique({ where: { id: 1 } })
    await writeSystemChangeLog(tx, {
      entity: 'ip_setting', entityId: '1',
      type: 'IP_GUARD_UPDATE', label: 'IP 제한 꺼짐 — 15분 안에 확인하지 않음',
      action: 'UPDATE', before, after,
    })
  })
}

/**
 * 세션의 역할만으로 정책 판단에 넘길 값을 만든다. 역할을 여기서 읽지 않고 `policy.ts` 에 묻는다.
 * `scope` 는 `SUPERADMIN` 하나다(02-data-model) — 정책 함수가 그 뜻을 갖는다.
 */
export const roleCtx = (userId: string, role: string | undefined): Ctx => ({
  userId, role: (role ?? 'USER') as Role, personId: null,
})

/** 시스템 운영자가 허용 목록 밖에서 왔는가(03-flows 2). 로그인 전에는 역할을 모르므로 세션 뒤에 부른다. */
export async function isOutsideAllowlist(ctx: Ctx, ip: string | null): Promise<boolean> {
  if (!isIpRestricted(ctx)) return false
  const g = await loadGuard()
  if (!g.enabled) return false
  return !isAllowed(ip, g.cidrs)
}

/**
 * 허용 목록 안의 IP 인가. **IP 제한이 꺼져 있어도 본다** — 버스트 자동 차단에서 빼는 데 쓴다.
 * 사무실이 공인 IP 하나를 나눠 쓰면 셋이 같은 초에 로그인하는 것만으로 사무실 전체가 막히기
 * 때문이다(R-9). 속도 제한(10초 1회)은 그대로 받으므로 대입 속도는 묶인다.
 */
export async function isAllowlisted(ip: string | null): Promise<boolean> {
  if (!ip) return false
  const g = await loadGuard()
  return isAllowed(ip, g.cidrs)
}

/** 자동 차단된 IP 인가. 풀리지 않은 차단(`releasedAt` 없음)만 본다(03-flows 3). */
export async function isBlockedIp(ip: string | null, now = new Date()): Promise<boolean> {
  if (!ip) return false
  if (!blockCache || now.getTime() >= blockCache.until) {
    const rows = await prisma.block.findMany({ where: { releasedAt: null }, select: { ip: true } })
    blockCache = { until: now.getTime() + TTL_MS, ips: new Set(rows.map((r) => r.ip)) }
  }
  return blockCache.ips.has(ip)
}

/** 403 본문. 어느 쪽에 걸렸는지 말하지 않는다 — 차단인지 목록 밖인지가 공격자에게 단서가 된다. */
export const DENIED_MESSAGE = authText.denied
/**
 * 403 본문의 코드. **IP 이유로 막은 것만 이 코드를 단다** — 로그인 화면이 이 코드일 때만
 * "허용되지 않은 네트워크" 로 보인다(screens.md 로그인, R-21). 차단·몰림·목록 밖을 가르지 않는 것은 그대로다.
 */
export { IP_DENIED_CODE as DENIED_CODE } from '@/core/domain/access/sign-in-error'
