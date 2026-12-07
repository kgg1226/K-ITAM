// 퇴사 정리 상자(03-decisions 13-161 · 리뷰 R-68) — 네 모듈의 조각과 퇴사 처리의 셈이 같은 것을 보는지. DB 를 쓰는 테스트다.
// 회수할 자산(lifecycle) · 해제할 계정(cost — 줄 · 판정은 account 의 것, 리뷰 R-94) · 맡은 것(account) · "퇴사 확정" 을 켤 셈(directory)이 한 사람을 두고 서로 맞아야 한다 —
// 상자가 비었는데 퇴사가 막히거나, 그 반대가 되면 상자가 거짓말을 한다. 실제 개인정보를 쓰지 않는다(example.com · 지어낸 이름).
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb } from '@/tests/db/clean'
import { panelsOf } from '@/core/slots'
import { asCtx, asSuper, asUser, OLD_ADMIN } from '@/tests/ctx'
import { changePersonStatus, countLeaveBlockingAssets } from '@/modules/directory/service'
import { listLeaveAssets, registerAsset, runAction } from '@/modules/lifecycle/service'
import { getLeaveAccounts, listReclaimPending, listSoftware } from '@/modules/account/service'
import { getLeaveAccountCosts } from '@/modules/cost/service'

const tag = `lb-${Date.now().toString(36)}`
const dropMine = () => prisma.user.deleteMany({ where: { id: { startsWith: tag } } })
beforeEach(async () => { await cleanDb(); await dropMine() })
afterAll(async () => { await cleanDb(); await dropMine(); await prisma.$disconnect() })

const su = asSuper(`${tag}-su`)
const assetAdmin = asCtx(`${tag}-admin`, OLD_ADMIN)

async function asset(name: string) {
  return registerAsset(assetAdmin, {
    name, serial: null, classId: null, attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null,
    warrantyUntil: null, eolUntil: null,
  })
}

/** 떠나는 사람 · 넘겨받을 사람(로그인 계정이 이어진 재직자) 둘과, 자산 넷 · 계정 넷 · 맡은 것 둘 */
async function world() {
  const person = (n: string) => prisma.person.create({ data: { name: n, email: `${tag}-${n}@example.com` } })
  const [leaver, heir] = await Promise.all([person('떠나는사람'), person('받는사람')])
  // 지정할 수 있는 사람은 로그인 계정이 이어진 재직 · 휴직자다(05-questions U5-1 (다)) — 둘 다 잇는다
  for (const p of [leaver, heir]) {
    await prisma.user.create({ data: { id: `${tag}-${p.id.slice(0, 8)}`, name: p.name, email: p.email!, role: 'USER' } })
  }

  // 자산 — 사용 중 · 수리 중(막는다), 회수 접수(초기화 필요) · 재고(막지 않는다)
  const inUse = await asset('노트북')
  const repair = await asset('모니터')
  const returned = await asset('태블릿')
  await asset('재고 키보드')
  for (const a of [inUse, repair, returned]) await runAction(assetAdmin, { id: a.id, action: 'ASSIGN', holderId: leaver.id })
  await runAction(assetAdmin, { id: repair.id, action: 'REPAIR_IN' })
  await runAction(assetAdmin, { id: returned.id, action: 'RETURN' })

  // 계정 — 활성 · 비활성(든다), 해제됨(빠진다). 공용 계정의 책임자 · 소프트웨어 관리 책임자(맡은 것)
  const sw = await prisma.software.create({ data: { name: `${tag} 디자인도구`, type: 'SAAS', managerId: leaver.id } })
  const sw2 = await prisma.software.create({ data: { name: `${tag} 메신저`, type: 'SAAS' } })
  const sw3 = await prisma.software.create({ data: { name: `${tag} 문서도구`, type: 'SAAS' } })
  const active = await prisma.softwareAccount.create({ data: { softwareId: sw2.id, personId: leaver.id, consumesSeat: false } })
  const suspended = await prisma.softwareAccount.create({ data: { softwareId: sw3.id, personId: leaver.id, consumesSeat: false, status: 'SUSPENDED' } })
  await prisma.softwareAccount.create({ data: { softwareId: sw.id, personId: leaver.id, consumesSeat: false, status: 'RELEASED' } })
  const shared = await prisma.softwareAccount.create({
    data: { softwareId: sw2.id, isShared: true, consumesSeat: false, personId: null, sharedAccountResponsibleId: leaver.id },
  })
  // 해제된 공용 계정은 맡을 것이 아니다
  await prisma.softwareAccount.create({
    data: { softwareId: sw3.id, isShared: true, consumesSeat: false, personId: null, sharedAccountResponsibleId: leaver.id, status: 'RELEASED' },
  })
  return { leaver, heir, inUse, repair, returned, sw, active, suspended, shared }
}

describe('퇴사 정리 상자 — 세 묶음을 고르는 셈(리뷰 R-68)', () => {
  it('회수할 자산은 사용 중 · 수리 중뿐이고, "퇴사 확정" 을 켤 셈(directory)과 수가 같다 — 하나씩 처리하면 둘이 함께 준다', async () => {
    const w = await world()
    const rows = (await listLeaveAssets(su, w.leaver.id))!
    const byName = [...rows].sort((a, b) => a.name.localeCompare(b.name, 'ko'))
    expect(byName.map((r) => [r.name, r.opStatus, r.send])).toEqual([
      ['노트북', 'IN_USE', { action: 'RETURN' }],
      ['모니터', 'REPAIR', { action: 'REPAIR_OUT', repairTo: 'WIPE_REQUIRED' }],
    ])
    expect(await countLeaveBlockingAssets(su, w.leaver.id)).toBe(2)

    // 줄의 단추가 보내는 동작을 그대로 보낸다 — 둘 다 받아들여지고 둘 다 빠진다
    for (const r of rows) await runAction(su, { id: r.id, ...r.send! })
    expect(await listLeaveAssets(su, w.leaver.id)).toEqual([])
    expect(await countLeaveBlockingAssets(su, w.leaver.id)).toBe(0)
  })

  it('남은 자산이 있으면 서버가 퇴사를 막는다 — 상자는 막는 것을 바꾸지 않는다(13-155 그대로)', async () => {
    const w = await world()
    const p = await prisma.person.findUniqueOrThrow({ where: { id: w.leaver.id } })
    await expect(changePersonStatus(su, { id: p.id, version: p.version, status: 'LEFT', retainUntil: '2999-01-01' }))
      .rejects.toThrow('회수 접수하지 않은 자산이 2건')
  })

  it('해제할 계정은 해제 전(비활성 포함), 맡은 것은 관리 책임자인 소프트웨어 · 해제 전 공용 계정 — 인수자 후보에 떠나는 사람은 없다', async () => {
    const w = await world()
    const d = (await getLeaveAccounts(su, w.leaver.id))!
    expect(d.accounts.map((a) => [a.id, a.suspended, a.canRelease]).sort()).toEqual(
      [[w.active.id, false, true], [w.suspended.id, true, true]].sort(),
    )
    expect(d.handovers.map((h) => [h.kind, h.id])).toEqual([['software', w.sw.id], ['shared', w.shared.id]])
    expect(d.candidates?.map((c) => c.id)).toEqual([w.heir.id])
  })

  it('권한 — 인수자 지정은 최고 관리자만(후보 없음 → 단추 없음), 계정 사용자가 보이지 않는 사람에게는 계정 줄이 없다', async () => {
    const w = await world()
    // 일반 사용자: 라이선스 사용자 이름(`software.holder`)이 일반에게 숨김(기본) — 계정 줄이 없고, 공용 계정도 보이지 않는다.
    // 관리 책임자 이름(`software.manager`)은 일반에게 공개(기본)라 맡은 소프트웨어는 보이지만 지정 단추(후보)는 없다
    const d = (await getLeaveAccounts(asUser(`${tag}-user`), w.leaver.id))!
    expect(d.accounts).toEqual([])
    expect(d.handovers.map((h) => h.kind)).toEqual(['software'])
    expect(d.candidates).toBeNull()
    // 회수 권한이 없는 사람에게는 줄만(단추 없음) — 본인은 자기 자산이 보인다
    const own = (await listLeaveAssets(asUser(`${tag}-self`, w.leaver.id), w.leaver.id))!
    expect(own).toHaveLength(2)
    expect(own.every((r) => r.send === undefined)).toBe(true)
    // "퇴사 확정" 을 켤 셈은 퇴사 처리를 할 수 있는 사람만 읽는다
    await expect(countLeaveBlockingAssets(asUser(`${tag}-user`), w.leaver.id)).rejects.toThrow()
  })

  it('자산을 모두 회수 접수하면 퇴사되고, 남은 계정 · 맡은 것은 지금처럼 올라간다 — 계정 · 공용 계정은 회수 대기, 소프트웨어는 관리 책임자 재지정 필요', async () => {
    const w = await world()
    for (const r of (await listLeaveAssets(su, w.leaver.id))!) await runAction(su, { id: r.id, ...r.send! })
    const p = await prisma.person.findUniqueOrThrow({ where: { id: w.leaver.id } })
    await changePersonStatus(su, { id: p.id, version: p.version, status: 'LEFT', retainUntil: '2999-01-01' })

    const pending = await listReclaimPending(su)
    expect(pending.map((r) => [r.accountId, r.reason]).sort()).toEqual(
      [[w.active.id, 'HOLDER_LEFT'], [w.suspended.id, 'HOLDER_LEFT'], [w.shared.id, 'RESPONSIBLE_LEFT']].sort(),
    )
    expect((await listSoftware(su, { managerLeft: true })).map((s) => s.id)).toEqual([w.sw.id])
  })

  it('정리할 것이 없으면 세 조각 모두 null — 화면은 "정리할 것이 없습니다." 한 줄을 둔다. 자리의 조각은 회수할 자산 · 해제할 계정(cost) · 맡은 것 순서', async () => {
    const lone = await prisma.person.create({ data: { name: '빈사람', email: `${tag}-lone@example.com` } })
    expect(await listLeaveAssets(su, lone.id)).toEqual([])
    expect(await getLeaveAccounts(su, lone.id)).toBeNull()
    expect(await getLeaveAccountCosts(su, lone.id)).toBeNull()
    // 해제할 계정은 줄마다 월 비용을 붙이려고 cost(층 2)가 그린다(03-decisions 13-179 · 리뷰 R-94)
    expect(panelsOf(su, 'person.leave').map((p) => p.order)).toEqual([10, 15, 20])
  })
})
