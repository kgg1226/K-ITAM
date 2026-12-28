// DB 테스트가 권한 그룹을 만드는 자리. cleanDb 가 그룹 표를 비우므로 필요한 테스트가 스스로 만든다(tests/db/clean.ts).
import { prisma } from '@/core/infra/db'
import { AREAS, type Perms } from '@/core/domain/auth/ctx'

/**
 * 이름이 `name` 인 그룹을 `perms` 로 만들고(있으면 그대로 쓰고) 계정들을 넣는다. 없음(0)은 줄을 두지 않는다.
 * 계정은 `user` 표에 이미 있어야 하는 것이 아니다 — 소속 표는 user 에 외래 키를 걸지 않는다(02-data-model).
 */
export async function giveGroup(userIds: string[], perms: Perms, name = '자산 담당자'): Promise<string> {
  const g = await prisma.permGroup.upsert({ where: { name }, create: { name }, update: {}, select: { id: true } })
  await prisma.permGroupGrant.deleteMany({ where: { groupId: g.id } })
  const rows = AREAS.filter((a) => perms[a] > 0).map((area) => ({ groupId: g.id, area, level: perms[area] }))
  if (rows.length) await prisma.permGroupGrant.createMany({ data: rows })
  await prisma.userPermGroup.createMany({
    data: userIds.map((userId) => ({ userId, groupId: g.id, assignedBy: 'test' })),
    skipDuplicates: true,
  })
  return g.id
}

/** 계정을 모든 그룹에서 뺀다 — "권한이 줄어 받을 수 없게 된 계정" 을 만들 때. */
export async function dropGroups(userId: string): Promise<void> {
  await prisma.userPermGroup.deleteMany({ where: { userId } })
}
