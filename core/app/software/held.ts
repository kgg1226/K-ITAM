// 사람별 활성 계정 수 — 조직 구성원 표의 "계정" 열(screens "조직 관리", 03-decisions 13-18).
//
// software_account 는 account(층 1)의 표이고 조직 화면은 directory(층 0)라 위층의 reads 를 부를 수 없다.
// 임직원 목록의 보유 자산 수(05-questions U4-7)와 같은 길로 공통 창구(core/app)를 거친다(rulebook 01-structure "층 규칙").
// 읽기만 한다. 공개 범위(`software.holder`)는 부르는 쪽이 판정한다 — 이 창구는 ctx 를 받지 않는다.

import { prisma } from '@/core/infra/db'

/**
 * 이 사람들이 사용자인 **활성**(`ACTIVE`) 계정 수. 공용 계정은 사람의 계정이 아니라 넣지 않는다(사용자 칸이 비어 있다).
 * 비활성 · 해제된 계정은 세지 않는다(06-glossary "상태값" — 활성은 쓰고 있는 계정). 계정이 없는 사람은 0 이다.
 */
export async function countActiveAccountsOf(personIds: string[]): Promise<Map<string, number>> {
  const want = [...new Set(personIds)]
  const out = new Map(want.map((id) => [id, 0]))
  if (want.length === 0) return out
  const rows = await prisma.softwareAccount.groupBy({
    by: ['personId'],
    where: { personId: { in: want }, isShared: false, status: 'ACTIVE' },
    _count: { _all: true },
  })
  for (const r of rows) if (r.personId) out.set(r.personId, r._count._all)
  return out
}
