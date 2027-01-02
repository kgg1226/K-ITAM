// 퇴사한 사람의 할당 요청 · 자동 취소 뒤 알림 · 소프트웨어 삭제 거절 이유(03-decisions 13-428 ⑤ ⑥ · 리뷰 R-386, 03-flows 21).
// DB 를 쓰는 테스트다. npm run test:db 로 돌린다. 테스트는 층 검사의 예외라 밑자료를 prisma 로 직접 만든다.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { Prisma } from '@prisma/client'
import { prisma } from '@/core/infra/db'
import { cleanDb } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { Conflict } from '@/core/domain/errors'
import { ctxOfUser } from '@/core/app/access/perms'
import { OLD_ADMIN, asCtx } from '@/tests/ctx'
import { assignAccount, createAccountRequest, deleteSoftware, runAccountManagerPendingCleanup } from '../service'

const tag = `left-${Date.now().toString(36)}`
const US = `${tag}-us`
const admin: Ctx = asCtx('u-admin', OLD_ADMIN)

let person: { id: string }
let usCtx: Ctx

const dropMine = () => prisma.user.deleteMany({ where: { id: { startsWith: tag } } })

async function software(name: string) {
  return prisma.software.create({
    data: { name: `${tag}-${name}`, type: 'SAAS', plans: { create: [{ name: '표준', seatTotal: 5 }] } },
    select: { id: true, plans: { select: { id: true } } },
  })
}

/** 그 종류 · 대상 알림의 처리 완료 여부 — 만든 순서대로 */
const resolvedOf = async (targetId: string) =>
  (await prisma.notificationLog.findMany({ where: { kind: 'ACCOUNT_REQUEST', targetId }, orderBy: { createdAt: 'asc' }, select: { resolvedAt: true } }))
    .map((n) => n.resolvedAt !== null)

const statusOf = async (id: string) => (await prisma.accountRequest.findUniqueOrThrow({ where: { id } })).status

beforeEach(async () => {
  await cleanDb()
  await dropMine()
  person = await prisma.person.create({ data: { email: `${tag}-p@example.com`, name: '한지우' }, select: { id: true } })
  await prisma.user.create({ data: { id: US, name: US, email: `${tag}-us@example.com`, role: 'USER', personId: person.id } })
  usCtx = await ctxOfUser(prisma, { id: US, role: 'USER', personId: person.id, email: `${tag}-us@example.com` })
  // 직무 기본 자동 요청은 꺼져 있다 — 꺼진 설치처에서도 퇴사자의 요청을 거둬야 한다
  await prisma.appSetting.upsert({ where: { id: 1 }, create: { jobDefaultRequestsFrom: null }, update: { jobDefaultRequestsFrom: null } })
})

afterAll(async () => {
  await cleanDb()
  await dropMine()
  await prisma.$disconnect()
})

describe('퇴사한 사람의 대기 할당 요청(13-428 ⑤)', () => {
  it('자동 요청이 꺼져 있어도 본인 요청과 직무 기본 요청을 거두고, 해제 요청은 남긴다 · 열린 요청이 0건이면 알림은 처리 완료', async () => {
    const self = await software('self')
    const job = await software('job')
    const rel = await software('rel')
    const { id: selfReq } = await createAccountRequest(usCtx, { softwareId: self.id, kind: 'ASSIGN', planId: self.plans[0]!.id })
    const role = await prisma.jobRole.create({ data: { name: `${tag}-직무` } })
    const jobReq = await prisma.accountRequest.create({
      data: { softwareId: job.id, planId: job.plans[0]!.id, personId: person.id, kind: 'ASSIGN', source: 'JOB_DEFAULT', jobRoleId: role.id, requestedBy: null },
    })
    const acc = await assignAccount(admin, {
      softwareId: rel.id, planId: rel.plans[0]!.id, personId: person.id, isAdmin: false, consumesSeat: true,
      isShared: false, sharedAccountResponsibleId: null, loginId: null,
    })
    const { id: relReq } = await createAccountRequest(usCtx, { softwareId: rel.id, kind: 'RELEASE', accountId: acc.id })
    expect(await resolvedOf(self.id)).toEqual([false])

    // 재직 중이면 거두지 않는다
    expect((await runAccountManagerPendingCleanup()).requests).toBe(0)
    expect(await statusOf(selfReq)).toBe('PENDING')

    await prisma.person.update({ where: { id: person.id }, data: { status: 'LEFT' } })
    expect((await runAccountManagerPendingCleanup()).requests).toBe(2)
    expect([await statusOf(selfReq), await statusOf(jobReq.id), await statusOf(relReq)]).toEqual(['CANCELLED', 'CANCELLED', 'PENDING'])
    const logs = await prisma.changeLog.findMany({ where: { entityId: { in: [selfReq, jobReq.id] }, type: 'ACCOUNT_REQUEST_CANCEL' } })
    expect(logs.map((l) => [l.source, (l.after as { reason: string }).reason]).sort()).toEqual([['system', '퇴사'], ['system', '퇴사']])
    expect(await resolvedOf(self.id)).toEqual([true])
    expect(await resolvedOf(rel.id)).toEqual([false])

    // 두 번 돌려도 늘지 않는다
    expect((await runAccountManagerPendingCleanup()).requests).toBe(0)
  })

  it('다른 길로 계정이 생겨 요청을 거두면, 열린 요청이 0건일 때 알림도 처리 완료', async () => {
    const sw = await software('fulfil')
    const { id } = await createAccountRequest(usCtx, { softwareId: sw.id, kind: 'ASSIGN' })
    expect(await resolvedOf(sw.id)).toEqual([false])
    await assignAccount(admin, {
      softwareId: sw.id, planId: sw.plans[0]!.id, personId: person.id, isAdmin: false, consumesSeat: true,
      isShared: false, sharedAccountResponsibleId: null, loginId: null,
    })
    expect(await statusOf(id)).toBe('CANCELLED')
    expect(await resolvedOf(sw.id)).toEqual([true])
  })
})

/** 소프트웨어 삭제를 DB 가 막는 외래 키마다 service 가 하는 일 — 거절 이유에 넣거나, 함께 지운다(13-428 ⑥) */
const DELETE_HANDLING: Record<string, 'reason' | 'deleted' | 'reason-or-deleted'> = {
  license_plan: 'reason-or-deleted', // 이름 있는 플랜은 이유, 기본 플랜은 함께 지움(13-123)
  software_account: 'reason',
  account_request: 'reason',
  job_default_plan: 'reason',
  contract_target: 'reason',
  plan_seat_month: 'reason-or-deleted', // 지난 달은 이유, 이 달은 함께 지움(13-121 ③)
  software_review: 'deleted',
}

describe('소프트웨어 삭제의 거절 이유(13-428 ⑥)', () => {
  it('software 를 참조하고 삭제를 막는 외래 키는 모두 거절 이유나 함께 지우는 목록에 있다', async () => {
    const rows = await prisma.$queryRaw<{ table: string }[]>(Prisma.sql`
      select conrelid::regclass::text as "table" from pg_constraint
      where contype = 'f' and confrelid = 'software'::regclass and confdeltype in ('r', 'a')`)
    expect(rows.map((r) => r.table).sort()).toEqual(Object.keys(DELETE_HANDLING).sort())
  })

  it('처리가 끝난 요청과 직무 기본 라이선스가 있으면 이유를 모두 보이고 거절한다', async () => {
    const sw = await software('del')
    await prisma.licensePlan.updateMany({ where: { softwareId: sw.id }, data: { isDefault: true } })
    const role = await prisma.jobRole.create({ data: { name: `${tag}-삭제 직무` } })
    await prisma.jobDefaultPlan.create({ data: { jobRoleId: role.id, softwareId: sw.id, planId: null } })
    await prisma.accountRequest.create({
      data: { softwareId: sw.id, planId: null, personId: person.id, kind: 'ASSIGN', source: 'SELF', status: 'REJECTED', requestedBy: US, handledBy: 'u-admin', handledAt: new Date() },
    })
    const err = await deleteSoftware(admin, sw.id).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(Conflict)
    expect((err as Error).message).toBe('삭제할 수 없습니다 — 요청 1건 · 직무 기본 1개')
  })
})
