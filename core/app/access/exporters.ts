// 가림 없는 내보내기 권한자(03-flows 26 "인터넷 접속 통제 확인 줄", 03-decisions 13-322 · 리뷰 R-274).
// 즉시 내보내기를 가림 없이 만들 수 있는 계정 = `export` 수정 또는 최고 관리자(07-permissions `canExport`). 로그인이 막힌 계정은 뺀다.
// 계정에 이어진 임직원(`user.personId`, 비었으면 같은 이메일의 재직 · 휴직자 — 03-flows 22)의 id 만 돌려준다. 판정 근거는 policy 의 `canExport` 하나다.

import { canExport } from '@/core/domain/auth/policy'
import { LINKABLE_STATUS, permsOf, type Db } from './perms'
import { sameText } from '@/core/infra/text-match'

/**
 * 가림 없는 내보내기를 할 수 있는 계정에 이어진 **재직 · 휴직** 임직원 id(중복 없음). 권한 판정은 하지 않는다 — 부르는 쪽이 정한다.
 * `db` 로만 읽는다(정기 점검 완료 트랜잭션 안에서도 부른다).
 */
export async function listUnmaskedExporterPersonIds(db: Db): Promise<string[]> {
  const [supers, members, own, locks] = await Promise.all([
    db.user.findMany({ where: { role: 'SUPERADMIN' }, select: { id: true } }),
    db.userPermGroup.findMany({ select: { userId: true }, distinct: ['userId'] }),
    db.userPermGrant.findMany({ where: { area: 'export' }, select: { userId: true }, distinct: ['userId'] }),
    db.loginLock.findMany({ select: { userId: true } }),
  ])
  const locked = new Set(locks.map((l) => l.userId))
  const ids = [...new Set([...supers.map((u) => u.id), ...members.map((m) => m.userId), ...own.map((g) => g.userId)])].filter((id) => !locked.has(id))
  const ctxs = await permsOf(db, ids)
  const able = [...ctxs.values()].filter((c) => canExport(c)).map((c) => c.userId)
  if (able.length === 0) return []
  const users = await db.user.findMany({ where: { id: { in: able } }, select: { personId: true, email: true } })
  const byId = users.flatMap((u) => (u.personId ? [u.personId] : []))
  const byEmail = users.flatMap((u) => (u.personId ? [] : [u.email.trim().toLowerCase()]))
  const people = await db.person.findMany({
    where: {
      status: { in: [...LINKABLE_STATUS] },
      OR: [{ id: { in: byId } }, ...(byEmail.length ? [{ email: sameText(byEmail) }] : [])],
    },
    select: { id: true },
  })
  return [...new Set(people.map((p) => p.id))]
}
