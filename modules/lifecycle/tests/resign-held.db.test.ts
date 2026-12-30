// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
//
// 퇴사를 막는 "보유 자산" 은 사용 중 · 수리 중만이다(03-decisions 13-155, 리뷰 R-65 바). 회수 접수한 자산(초기화 필요)은 받은 기기라
// 세지 않는다 — 사용자 · 등급은 초기화 완료까지 남고(03-flows 6), 초기화 완료는 퇴사 뒤에도 그대로 된다.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { kstToday, shiftDays } from '@/core/domain/day'
import { cleanDb as clean } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { Conflict } from '@/core/domain/errors'
import { changePersonStatus, createJobRole, createPerson, listJobRoles } from '@/modules/directory/service'
import { registerAsset, runAction } from '../service'
import { OLD_ADMIN, asCtx, asSuper } from '@/tests/ctx'

/** 파기 예정일 — 실행하는 날부터 1년 뒤(05-test "날짜", 리뷰 R-350) */
const RETAIN = shiftDays(kstToday(), 365)

const su: Ctx = asSuper('u-super')
const admin: Ctx = asCtx('u-admin', OLD_ADMIN)

beforeEach(clean)
afterAll(async () => { await clean(); await prisma.$disconnect() })

const blank = {
  serial: null, classId: null, attrs: {}, model: null, osProduct: null,
  osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null,
}

/** 직무(등급 3 · 2 · 3)가 있는 사람 하나와 그 사람에게 할당한 자산 하나 */
async function heldAsset() {
  await createJobRole(admin, { name: '개발', cia: { c: 3, i: 2, a: 3 } })
  const role = (await listJobRoles(admin))[0]!
  const person = await createPerson(admin, { email: 'resign@example.com', name: '한지우', orgId: null, jobRoleId: role.id })
  const { id } = await registerAsset(admin, { name: '개발용 노트북', ...blank })
  await runAction(admin, { id, action: 'ASSIGN', holderId: person.id })
  return { person, id }
}

const leave = (personId: string) =>
  changePersonStatus(su, { id: personId, version: 0, status: 'LEFT', retainUntil: RETAIN })

describe('퇴사를 막는 보유 자산 (13-155)', () => {
  it('사용 중인 자산이 있으면 막고, 안내는 "회수 접수" 를 말한다', async () => {
    const { person } = await heldAsset()
    const err = await leave(person.id).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(Conflict)
    expect((err as Conflict).message).toBe('회수 접수하지 않은 자산이 1건 남아 있어 퇴사 처리할 수 없습니다. 회수 접수를 먼저 하십시오.')
  })

  it('수리 중인 자산도 막는다 — 수리 중에도 그 사람의 자산이다', async () => {
    const { person, id } = await heldAsset()
    await runAction(admin, { id, action: 'REPAIR_IN' })
    await expect(leave(person.id)).rejects.toThrow(Conflict)
  })

  it('회수 접수만 한 자산은 막지 않는다 — 사용자 · 등급은 남고, 초기화 완료가 그대로 된다', async () => {
    const { person, id } = await heldAsset()
    await runAction(admin, { id, action: 'RETURN' })
    await leave(person.id)

    const p = await prisma.person.findUniqueOrThrow({ where: { id: person.id } })
    expect(p.status).toBe('LEFT')
    // 초기화 필요 — 사용자 · 등급이 그대로다(그 기기를 찾을 실마리)
    const kept = await prisma.asset.findUniqueOrThrow({ where: { id } })
    expect(kept).toMatchObject({ opStatus: 'WIPE_REQUIRED', holderId: person.id, ciaC: 3, ciaI: 2, ciaA: 3 })

    await runAction(admin, { id, action: 'WIPE_DONE' })
    const wiped = await prisma.asset.findUniqueOrThrow({ where: { id } })
    expect(wiped).toMatchObject({ opStatus: 'IN_STOCK', holderId: null })
  })
})
