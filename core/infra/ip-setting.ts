import { prisma } from './db'

export type Guard = { enabled: boolean; scope: string; cidrs: string[] }

let cache: { at: number; value: Guard } | null = null
const TTL_MS = 30_000

export function invalidateIpCache() {
  cache = null
}

export async function loadGuard(): Promise<Guard> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.value

  const [setting, list] = await Promise.all([
    prisma.ipSetting.findUnique({ where: { id: 1 } }),
    prisma.ipAllowlist.findMany({ select: { cidr: true } }),
  ])

  let enabled = setting?.enabled ?? false

  // 15분 안에 확인하지 않았으면 자동으로 원복한다.
  // 잘못 설정해 스스로 잠긴 경우를 여기서 푼다.
  if (
    enabled &&
    setting?.pendingUntil &&
    !setting.confirmedAt &&
    setting.pendingUntil < new Date()
  ) {
    await prisma.ipSetting.update({
      where: { id: 1 },
      data: { enabled: false, pendingUntil: null },
    })
    enabled = false
  }

  const value: Guard = {
    enabled,
    scope: setting?.scope ?? 'SUPERADMIN',
    cidrs: list.map((x) => x.cidr),
  }
  cache = { at: Date.now(), value }
  return value
}
