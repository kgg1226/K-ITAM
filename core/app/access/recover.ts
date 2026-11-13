// SSH 복구 — 화면에 들어올 수 없을 때 서버에서 직접 푼다(03-flows 2·3).
// scripts/ 의 두 파일이 부른다. 사람이 화면에서 누른 것이 아니므로 수행자 없이 source=system 으로
// 남긴다 — 누가 언제 보호를 풀었는지 모르는 상태를 남기지 않는다.

import { prisma } from '@/core/infra/db'
import { writeSystemChangeLog } from '@/core/app/record/change-log'

/** IP 제한을 끈다. 허용 목록은 그대로 둔다 — 회선이 바뀐 뒤 목록만 고쳐 다시 켤 수 있게. */
export async function disableIpGuardFromShell(): Promise<{ wasEnabled: boolean }> {
  return prisma.$transaction(async (tx) => {
    const before = await tx.ipSetting.findUnique({ where: { id: 1 } })
    if (!before?.enabled) return { wasEnabled: false }
    const after = await tx.ipSetting.update({
      where: { id: 1 },
      data: { enabled: false, pendingUntil: null, confirmedAt: null, version: { increment: 1 } },
    })
    await writeSystemChangeLog(tx, {
      entity: 'ip_setting', entityId: '1',
      type: 'IP_GUARD_UPDATE', label: 'IP 제한 꺼짐 — SSH 복구 스크립트',
      action: 'UPDATE', before, after,
    })
    return { wasEnabled: true }
  })
}

/** 이 IP 의 살아 있는 차단을 푼다. 사무실 NAT 로 시스템 운영자까지 막힌 경우를 위한 길이다. */
export async function releaseBlockFromShell(ip: string): Promise<{ released: boolean }> {
  return prisma.$transaction(async (tx) => {
    const before = await tx.block.findFirst({ where: { ip, releasedAt: null } })
    if (!before) return { released: false }
    const after = await tx.block.update({
      where: { id: before.id },
      data: { releasedAt: new Date(), releasedBy: null, version: { increment: 1 } },
    })
    await writeSystemChangeLog(tx, {
      entity: 'block', entityId: before.id,
      type: 'BLOCK_RELEASE', label: `${ip} — SSH 복구 스크립트`,
      action: 'UPDATE', before, after,
    })
    return { released: true }
  })
}
