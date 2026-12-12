// 알림 본문의 사람 이름 — 같은 이름이면 "(조직 · 직책)"(03-flows 17 "본문의 사람 이름", 03-decisions 13-135, 리뷰 R-57). 관리 책임자
// 처리 · 거절의 수행자 · 할당 · 해제 요청의 사람 · 만료 묶음의 회수 대기 사람. 보낸 사람이 있는 알림은 그 사람의 눈으로, 매일 작업처럼
// 보낸 사람이 없는 알림은 원장 전체에서 센다. 수행자가 임직원과 이어지지 않은 계정이면 붙이지 않는다.
import { randomUUID } from 'node:crypto'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb } from '@/tests/db/clean'
import { SYSTEM_CTX } from '@/core/domain/auth/ctx'
import { OLD_ADMIN, asCtx, asUser } from '@/tests/ctx'
import { reportManagerAction, reportManagerReject } from '@/core/app/access/manager'
import { createOrg, createPerson } from '@/modules/directory/service'
import { handleAccountRequest } from '@/modules/account/service'
import { getExpiryDigest, runDailyExpiry } from '@/modules/expiry/service'

const tag = `same57n-${Date.now().toString(36)}`
const admin = asCtx(`${tag}-admin`, OLD_ADMIN)

beforeEach(async () => {
  await cleanDb()
  await prisma.user.deleteMany({ where: { id: { startsWith: tag } } })
})
afterAll(async () => {
  await cleanDb()
  await prisma.user.deleteMany({ where: { id: { startsWith: tag } } })
  await prisma.$disconnect()
})

/** 김지원 둘(개발팀 · 선임 / 운영팀 · 직책 없음)과 한 명뿐인 박서연. 로그인 계정 — 김지원(개발팀) · 박서연 · 이어지지 않은 김지원 */
async function people() {
  const dev = await createOrg(admin, { name: '개발팀', parentId: null })
  const ops = await createOrg(admin, { name: '운영팀', parentId: null })
  const a = await createPerson(admin, { email: 'a@example.com', name: '김지원', orgId: dev.id, jobRoleId: null, title: '선임' })
  const b = await createPerson(admin, { email: 'b@example.com', name: '김지원', orgId: ops.id, jobRoleId: null, title: null })
  const c = await createPerson(admin, { email: 'c@example.com', name: '박서연', orgId: dev.id, jobRoleId: null, title: '팀장' })
  await prisma.user.create({ data: { id: `${tag}-ja`, name: '김지원', email: `${tag}-ja@example.com`, role: 'USER', personId: a.id } })
  await prisma.user.create({ data: { id: `${tag}-pc`, name: '박서연', email: `${tag}-pc@example.com`, role: 'USER', personId: c.id } })
  await prisma.user.create({ data: { id: `${tag}-jx`, name: '김지원', email: `${tag}-jx@example.com`, role: 'USER', personId: null } })
  return { dev, ops, a, b, c }
}

/** 보낸 알림의 본문 — 보낸 순서대로 */
const bodies = async (kind: string) =>
  (await prisma.notificationLog.findMany({ where: { kind }, orderBy: { createdAt: 'asc' }, select: { body: true } })).map((n) => n.body)

const target = () => ({ id: randomUUID(), label: '노트북', href: '/assets' })

describe('관리 책임자 처리 · 거절의 수행자(리뷰 R-57)', () => {
  it('이어진 임직원이 같은 이름일 때만 "이름 (조직 · 직책)" — 한 명뿐인 이름 · 이어지지 않은 계정은 이름만', async () => {
    const { a, c } = await people()
    await reportManagerReject(asUser(`${tag}-ja`, a.id), target(), '담당 아님')
    await reportManagerReject(asUser(`${tag}-pc`, c.id), target(), '담당 아님')
    await reportManagerReject(asUser(`${tag}-jx`), target(), '담당 아님')
    const [ja, pc, jx] = await bodies('MANAGER_ACTION')
    expect(ja).toMatch(/^김지원 \(개발팀 · 선임\) 님이 노트북 의 관리 책임 이관을 거절했습니다\. /)
    expect(pc).toMatch(/^박서연 님이 /)
    expect(jx).toMatch(/^김지원 님이 /)

    await reportManagerAction(asUser(`${tag}-ja`, a.id), target(), '계정을 해제했습니다', '소프트웨어 상세')
    expect((await bodies('MANAGER_ACTION'))[3]).toMatch(/^김지원 \(개발팀 · 선임\) 님이 관리 책임자로서 계정을 해제했습니다\./)
  })

  it('보낸 글은 고치지 않는다 — 나중에 같은 이름이 없어져도 지난 알림은 그대로', async () => {
    const { a, b } = await people()
    await reportManagerReject(asUser(`${tag}-ja`, a.id), target(), '담당 아님')
    await prisma.person.update({ where: { id: b.id }, data: { name: '김지훈' } })
    await reportManagerReject(asUser(`${tag}-ja`, a.id), target(), '담당 아님')
    const [before, after] = await bodies('MANAGER_ACTION')
    expect(before).toMatch(/^김지원 \(개발팀 · 선임\) 님이 /)
    expect(after).toMatch(/^김지원 님이 /)
  })
})

describe('할당 · 해제 요청의 사람 — 관리 책임자가 처리했을 때의 보고(리뷰 R-57)', () => {
  it('요청한 사람이 같은 이름일 때만 "이름 (조직 · 직책)"', async () => {
    const { a, c } = await people()
    const m = await createPerson(admin, { email: 'm@example.com', name: '한소윤', orgId: null, jobRoleId: null })
    await prisma.user.create({ data: { id: `${tag}-m`, name: '한소윤', email: `${tag}-m@example.com`, role: 'USER', personId: m.id } })
    const sw = await prisma.software.create({ data: { name: 'Sketchline', type: 'SAAS', managerId: m.id } })
    const ra = await prisma.accountRequest.create({ data: { softwareId: sw.id, personId: a.id, kind: 'ASSIGN', requestedBy: `${tag}-ja` } })
    const acc = await prisma.softwareAccount.create({ data: { softwareId: sw.id, personId: c.id, loginId: 'c-sketchline', consumesSeat: false } })
    const rc = await prisma.accountRequest.create({
      data: { softwareId: sw.id, personId: c.id, kind: 'RELEASE', accountId: acc.id, requestedBy: `${tag}-pc` },
    })
    const mg = asUser(`${tag}-m`, m.id)
    await handleAccountRequest(mg, { id: ra.id, action: 'REJECT' })
    await handleAccountRequest(mg, { id: rc.id, action: 'REJECT' })
    const [first, second] = await bodies('MANAGER_ACTION')
    expect(first!.split('\n')[0]).toBe('한소윤 님이 관리 책임자로서 김지원 (개발팀 · 선임) 님의 할당 요청을 거절했습니다.')
    expect(second!.split('\n')[0]).toBe('한소윤 님이 관리 책임자로서 박서연 님의 해제 요청을 거절했습니다.')
  })
})

describe('만료 묶음의 회수 대기 사람 — 매일 작업(리뷰 R-57)', () => {
  it('원장 전체에서 세어(퇴사자도) 같은 이름일 때만 "이름 (조직 · 직책)"', async () => {
    const { a, c } = await people()
    // 퇴사한 김지원(개발팀) · 박서연이 아직 계정을 들고 있다 — 다른 김지원(운영팀)은 재직 중
    await prisma.person.updateMany({ where: { id: { in: [a.id, c.id] } }, data: { status: 'LEFT' } })
    const sw = await prisma.software.create({ data: { name: 'Sketchline', type: 'SAAS' } })
    await prisma.softwareAccount.createMany({
      data: [a.id, c.id].map((personId, i) => ({ softwareId: sw.id, personId, loginId: `left-${i}`, consumesSeat: false })),
    })
    const labels = (await getExpiryDigest(SYSTEM_CTX)).reclaim.map((r) => r.label).sort()
    expect(labels).toEqual(['김지원 (개발팀 · 선임) · Sketchline', '박서연 · Sketchline'])

    await runDailyExpiry(SYSTEM_CTX)
    const [body] = await bodies('EXPIRY_DAILY')
    expect(body).toContain('· 김지원 (개발팀 · 선임) · Sketchline')
    expect(body).toContain('· 박서연 · Sketchline')
  })
})
