// 로그인 시도 몰림 감지와 자동 차단(03-flows 3 "1초 3회 이상 → IP 자동 차단").
//
// **proxy 에서 메모리로 센다.** Better Auth 의 속도 제한(로그인 10초 1회, 넘으면 429)에 걸린
// 요청은 훅까지 오지 않는다. 로그인 이력으로 세면 버스트를 볼 수 없어 자동 차단이 영영 걸리지
// 않는다(07-pitfalls 54). proxy 는 라이브러리보다 앞에서 모든 시도를 본다.
//
// 요청마다 DB 에 쓰지 않는다 — 막으려는 쪽이 요청을 퍼부을수록 쓰기가 늘면 차단이 부하 통로가 된다.

import { prisma } from '@/core/infra/db'
import { notify } from '@/core/app/notify'
import { BURST_WINDOW_MS } from '@/core/domain/access/limits'
import { invalidateBlocks } from './guard'

// 값은 core/domain/access/limits.ts — 정본은 03-flows 1절 "로그인 속도".
export { BURST_LIMIT, isBurst } from '@/core/domain/access/limits'
/** IP 를 무한정 들고 있지 않는다. 넘으면 오래된 것부터 버린다. */
const MAX_IPS = 10_000

const seen = new Map<string, number[]>()

/** 이 IP 의 시도를 하나 적고, 마지막 1초 안의 건수를 돌려준다. */
export function noteSignInAttempt(ip: string, now = Date.now()): number {
  const recent = (seen.get(ip) ?? []).filter((t) => now - t < BURST_WINDOW_MS)
  recent.push(now)
  seen.delete(ip)
  seen.set(ip, recent)
  if (seen.size > MAX_IPS) seen.delete(seen.keys().next().value!)
  return recent.length
}

/** 테스트용. 메모리 계수기를 비운다. */
export function resetBurst() {
  seen.clear()
}

/**
 * IP 를 막는다. **계정은 막지 않는다**(03-flows 3) — `userId` 는 시도가 겨눈 계정을 적어 둘 뿐이다.
 * 살아 있는 차단은 IP 당 하나라 동시에 둘이 걸려도 부분 유니크가 하나만 남긴다.
 *
 * @returns 새로 막았으면 차단 id, 이미 막혀 있었으면 `null`
 */
export async function createAutoBlock(ip: string, count: number, email: string | null): Promise<string | null> {
  const target = email
    ? await prisma.user.findFirst({ where: { email: email.toLowerCase() }, select: { id: true } })
    : null
  let id: string
  try {
    const row = await prisma.block.create({
      data: { ip, userId: target?.id ?? null, reason: `로그인 시도 1초에 ${count}회` },
      select: { id: true },
    })
    id = row.id
  } catch (e) {
    if ((e as { code?: string }).code === 'P2002') return null
    throw e
  }
  invalidateBlocks()
  await notify({
    kind: 'IP_BLOCKED',
    href: '/settings/ip',
    title: `로그인 시도가 몰린 IP(${ip})를 차단했습니다`,
    body: `${ip} 에서 1초에 로그인 시도 ${count}회가 왔습니다. 저절로 풀리지 않습니다. 관리자 설정 › 접속 보안에서 해제하거나 영구 차단으로 전환하십시오.`,
    targetId: id,
    dedupeKey: `ip-block:${id}`,
  })
  return id
}
