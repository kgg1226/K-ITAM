// 임직원 상세의 보유 자산 조각(screens.md "임직원 상세", 05-questions U8-4 (가), 단계 U-8)과 [자산 할당] 후보(03-decisions 13-394 ① · 리뷰 R-339).
// DB 를 쓰는 테스트다.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb as clean } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { kstToday } from '@/core/domain/day'
import { panelsOf } from '@/core/slots'
import { createClass, updateClass } from '@/modules/classification/service'
import { countPersonAssets, getPersonAssets, listAssignableAssets, registerAsset, runAction } from '../service'
import { OLD_ADMIN, asCtx, asUser } from '@/tests/ctx'

/** 보유 자산 표의 줄만 — 조각이 없으면 null */
const listPersonAssets = async (ctx: Ctx, personId: string) => (await getPersonAssets(ctx, personId))?.rows ?? null

const admin: Ctx = asCtx('u-admin', OLD_ADMIN)

beforeEach(clean)
afterAll(async () => { await clean(); await prisma.$disconnect() })

async function asset(name: string, classId: string | null = null) {
  return registerAsset(admin, {
    name, serial: null, classId, attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null,
    warrantyUntil: null, eolUntil: null,
  })
}

describe('임직원 상세 — 보유 자산', () => {
  it('관리 권한이면 다 보이고 할당일이 붙는다 · 일반 사용자에게는 조각이 없다 · 본인은 보인다 · 관리 책임자는 맡은 자산만', async () => {
    const p = await prisma.person.create({ data: { name: '김지원', email: 'kim@pa.test' } })
    const mgr = await prisma.person.create({ data: { name: '관리', email: 'mgr@pa.test' } })
    const nb = await asset('노트북')
    const ph = await asset('휴대폰')
    await asset('남는 자산')
    for (const a of [nb, ph]) await runAction(admin, { id: a.id, action: 'ASSIGN', holderId: p.id })
    await prisma.asset.update({ where: { id: ph.id }, data: { managerId: mgr.id } })

    const all = (await listPersonAssets(admin, p.id))!
    expect(all.map((r) => r.name).sort()).toEqual(['노트북', '휴대폰'])
    expect(all.every((r) => r.assignedOn === kstToday())).toBe(true)

    expect(await listPersonAssets(asUser('u-user'), p.id)).toBeNull()
    expect((await listPersonAssets(asUser('u-kim', p.id), p.id))!.map((r) => r.name).sort()).toEqual(['노트북', '휴대폰'])
    expect((await listPersonAssets(asUser('u-mgr', mgr.id), p.id))!.map((r) => r.name)).toEqual(['휴대폰'])
    // 자산이 없는 본인도 조각은 보인다(빈 목록)
    expect(await listPersonAssets(asUser('u-mgr', mgr.id), mgr.id)).toEqual([])

    // 탭 "보유 자산 n" 의 건수는 조각과 같은 판정이다(03-decisions 13-22) — 조각이 없을 사람에게는 null(탭째 없음)
    expect(await countPersonAssets(admin, p.id)).toBe(2)
    expect(await countPersonAssets(asUser('u-user'), p.id)).toBeNull()
    expect(await countPersonAssets(asUser('u-kim', p.id), p.id)).toBe(2)
    expect(await countPersonAssets(asUser('u-mgr', mgr.id), p.id)).toBe(1)
    expect(await countPersonAssets(asUser('u-mgr', mgr.id), mgr.id)).toBe(0)
    // 등록된 탭이 같은 함수를 부른다
    const tab = panelsOf(admin, 'person.detail')[0]!.tab!
    expect(await tab.count({ ctx: asUser('u-mgr', mgr.id), locale: 'ko', subjectId: p.id })).toBe(1)
    expect(await tab.count({ ctx: asUser('u-user'), locale: 'ko', subjectId: p.id })).toBeNull()
  })

  it('임직원 상세의 조각은 보유 자산(lifecycle) · 라이선스(account) 순서이고, 직무 화면에는 기본 라이선스(account)가 놓인다', () => {
    expect(panelsOf(asUser('u-user'), 'person.detail').map((p) => p.order)).toEqual([10, 20])
    // 두 조각은 탭이다(03-decisions 13-22) — 주소 ?tab= 의 열쇠
    expect(panelsOf(asUser('u-user'), 'person.detail').map((p) => [p.tab?.key, p.tab?.label])).toEqual([['assets', '보유 자산'], ['licenses', '계정 · 라이선스']])
    expect(panelsOf(asCtx('u-job', { job_grade: 1 }), 'job.detail').map((p) => p.order)).toEqual([10])
    // 직무 화면이 `job_grade` 조회 뒤라 그 안의 조각도 따라 닫힌다(03-decisions 13-171 ①, 리뷰 R-75)
    expect(panelsOf(asUser('u-user'), 'job.detail')).toEqual([])
  })

  it('줄의 운영 상태와 [회수 접수] — 사용 중이고 그 자산을 수정할 수 있을 때만 returnable, 회수 접수한 자산은 초기화 필요로 남는다', async () => {
    const p = await prisma.person.create({ data: { name: '정우진', email: 'jung@pa.test' } })
    const mgr = await prisma.person.create({ data: { name: '관리', email: 'mgr2@pa.test' } })
    const nb = await asset('노트북')
    const ph = await asset('휴대폰')
    const pc = await asset('데스크톱')
    for (const a of [nb, ph, pc]) await runAction(admin, { id: a.id, action: 'ASSIGN', holderId: p.id })
    await runAction(admin, { id: ph.id, action: 'RETURN' })
    await runAction(admin, { id: pc.id, action: 'REPAIR_IN' })
    await prisma.asset.update({ where: { id: nb.id }, data: { managerId: mgr.id } })

    const rows = (await listPersonAssets(admin, p.id))!
    const by = Object.fromEntries(rows.map((r) => [r.name, r]))
    expect(by['노트북']).toMatchObject({ opStatus: 'IN_USE', returnable: true })
    expect(by['휴대폰']).toMatchObject({ opStatus: 'WIPE_REQUIRED' })
    expect(by['휴대폰']!.returnable).toBeUndefined()
    expect(by['데스크톱']!.opStatus).toBe('REPAIR')
    expect(by['데스크톱']!.returnable).toBeUndefined()
    // 관리 책임자는 맡은 자산만 보고 그 자산을 회수할 수 있다
    expect((await listPersonAssets(asUser('u-mgr2', mgr.id), p.id))!.map((r) => [r.name, r.returnable])).toEqual([['노트북', true]])
    // 본인은 보이지만 수정 권한이 없어 버튼이 없다
    expect((await listPersonAssets(asUser('u-jung', p.id), p.id))!.every((r) => r.returnable === undefined)).toBe(true)
    // dto 에 선언하지 않은 필드가 없다(절대 규칙 2)
    for (const r of rows) expect(Object.keys(r).every((k) => ['id', 'assetNo', 'name', 'assignedOn', 'opStatus', 'returnable'].includes(k))).toBe(true)
  })

  it('[자산 할당] 후보 — 재고 · 사고 없음 · 보조저장매체 제외만, 관리 책임자는 맡은 것만, 권한이 없으면 0건 · 퇴사자는 0건 · 구획 표시 판정', async () => {
    const p = await prisma.person.create({ data: { name: '신입', email: 'new@pa.test' } })
    const other = await prisma.person.create({ data: { name: '다른', email: 'other@pa.test' } })
    const mgr = await prisma.person.create({ data: { name: '관리', email: 'mgr3@pa.test' } })
    const media = await createClass(admin, { parentId: null, name: '저장매체', code: 'SM' })
    await updateClass(admin, { id: media.id, version: media.version, removableMedia: true })
    const usb = await createClass(admin, { parentId: media.id, name: 'USB 메모리', code: 'USB' })
    const mon = await createClass(admin, { parentId: null, name: '모니터', code: 'MON' })

    const stock = await asset('예비 노트북')
    const monitor = await asset('27인치 모니터', mon.id)
    const inUse = await asset('사용 노트북')
    const wipe = await asset('회수 노트북')
    const repair = await asset('수리 노트북')
    const disposed = await asset('폐기 노트북')
    const lost = await asset('분실 노트북')
    await asset('보안 USB', usb.id)
    await runAction(admin, { id: inUse.id, action: 'ASSIGN', holderId: other.id })
    await runAction(admin, { id: wipe.id, action: 'ASSIGN', holderId: other.id })
    await runAction(admin, { id: wipe.id, action: 'RETURN' })
    await runAction(admin, { id: repair.id, action: 'REPAIR_IN' })
    await prisma.asset.update({ where: { id: disposed.id }, data: { opStatus: 'DISPOSED' } })
    await prisma.asset.update({ where: { id: lost.id }, data: { incidentStatus: 'SUSPECT_LOST' } })
    await prisma.asset.update({ where: { id: monitor.id }, data: { managerId: mgr.id } })

    const got = await listAssignableAssets(admin, p.id, null)
    expect(got.rows.map((r) => r.name).sort()).toEqual(['27인치 모니터', '예비 노트북'])
    expect(got.total).toBe(2)
    // 자산번호 순 · dto 는 네 칸만
    expect(got.rows.map((r) => r.assetNo)).toEqual([...got.rows.map((r) => r.assetNo)].sort())
    for (const r of got.rows) expect(Object.keys(r).sort()).toEqual(['assetNo', 'className', 'id', 'name'])
    expect(got.rows.find((r) => r.id === monitor.id)!.className).toBe('모니터')
    expect(got.rows.find((r) => r.id === stock.id)!.className).toBeNull()
    // 검색 — 자산번호 · 이름 · 분류 이름
    expect((await listAssignableAssets(admin, p.id, '모니')).rows.map((r) => r.id)).toEqual([monitor.id])
    expect((await listAssignableAssets(admin, p.id, '예비')).rows.map((r) => r.id)).toEqual([stock.id])
    expect((await listAssignableAssets(admin, p.id, got.rows.find((r) => r.id === monitor.id)!.assetNo.toLowerCase())).rows.map((r) => r.id)).toEqual([monitor.id])
    expect(await listAssignableAssets(admin, p.id, '없는 이름')).toEqual({ rows: [], total: 0 })

    // 관리 책임자는 맡은 자산만, 권한이 없는 사용자는 0건
    expect((await listAssignableAssets(asUser('u-mgr3', mgr.id), p.id, null)).rows.map((r) => r.id)).toEqual([monitor.id])
    expect(await listAssignableAssets(asUser('u-user'), p.id, null)).toEqual({ rows: [], total: 0 })
    expect(await listAssignableAssets(asUser('u-new', p.id), p.id, null)).toEqual({ rows: [], total: 0 })

    // 구획 표시 — 수정 권한이면 보이고, 관리 책임자는 맡은 재고가 있을 때만, 권한이 없으면 없다
    expect((await getPersonAssets(admin, p.id))!.canAssign).toBe(true)
    expect((await getPersonAssets(asUser('u-mgr3', mgr.id), mgr.id))!.canAssign).toBe(true)
    expect((await getPersonAssets(asUser('u-new', p.id), p.id))!.canAssign).toBe(false)
    await prisma.asset.update({ where: { id: monitor.id }, data: { managerId: null } })
    expect((await getPersonAssets(asUser('u-mgr3', mgr.id), mgr.id))!.canAssign).toBe(false)

    // 퇴사한 사람에게는 후보도 구획도 없다
    await prisma.person.update({ where: { id: p.id }, data: { status: 'LEFT' } })
    expect(await listAssignableAssets(admin, p.id, null)).toEqual({ rows: [], total: 0 })
    expect((await getPersonAssets(admin, p.id))!.canAssign).toBe(false)
  })

  it('[자산 할당] 후보가 20건을 넘으면 20줄과 전체 건수', async () => {
    const p = await prisma.person.create({ data: { name: '신입', email: 'many@pa.test' } })
    for (let i = 0; i < 23; i++) await asset(`예비 ${i}`)
    const got = await listAssignableAssets(admin, p.id, null)
    expect(got.rows).toHaveLength(20)
    expect(got.total).toBe(23)
    expect((await listAssignableAssets(admin, p.id, '예비 2')).total).toBe(4)
  })
})

describe('임직원 상세 — 본인 보유 자산 줄의 [사고 신고](03-decisions 13-408 · 리뷰 R-361)', () => {
  it('본인에게만, 회수 접수가 없는 줄에, 신고한 · 판정 중인 자산은 빼고 — 수리 중이면 태그와 함께, 끌 수 없는 기본 기능이라 켠 기능 목록과 무관', async () => {
    const me = await prisma.person.create({ data: { name: '한서윤', email: 'han@pa.test' } })
    const other = await prisma.person.create({ data: { name: '오민재', email: 'oh@pa.test' } })
    const nb = await asset('노트북')
    const ph = await asset('휴대폰')
    const pc = await asset('데스크톱')
    const tb = await asset('태블릿')
    for (const a of [nb, ph, pc]) await runAction(admin, { id: a.id, action: 'ASSIGN', holderId: me.id })
    await runAction(admin, { id: tb.id, action: 'ASSIGN', holderId: other.id })
    await runAction(admin, { id: pc.id, action: 'REPAIR_IN' })
    // 이미 신고해 판정 중인 자산
    await prisma.asset.update({ where: { id: ph.id }, data: { incidentStatus: 'SUSPECT_LOST' } })

    const user = asUser('u-han', me.id)
    const mine = (await listPersonAssets(user, me.id))!
    const by = (id: string) => mine.find((r) => r.id === id)!
    // 화면에 가는 것은 이름과 주소뿐
    expect(by(nb.id).act).toEqual({ label: '사고 신고', href: `/incidents/report?asset=${nb.id}` })
    expect(by(nb.id).returnable).toBeUndefined()
    expect(by(ph.id).act).toBeUndefined()
    // 수리 중 — 상태 태그(opStatus)와 버튼이 함께
    expect(by(pc.id).opStatus).toBe('REPAIR')
    expect(by(pc.id).act?.label).toBe('사고 신고')

    // 담당자(자산 수정 권한)가 남의 상세를 보면 [회수 접수] 만, 수리 중 줄에도 신고 버튼이 없다
    const theirs = (await listPersonAssets(admin, me.id))!
    expect(theirs.every((r) => r.act === undefined)).toBe(true)
    expect(theirs.find((r) => r.id === nb.id)!.returnable).toBe(true)

    // 담당자 본인의 상세 — 사용 중 줄은 [회수 접수] 하나(한 줄에 버튼 하나), 사용 중이 아닌 줄에는 신고 버튼
    const mo = await asset('모니터')
    await runAction(admin, { id: mo.id, action: 'ASSIGN', holderId: other.id })
    await runAction(admin, { id: mo.id, action: 'REPAIR_IN' })
    const adminMe = asCtx('u-oh', OLD_ADMIN, other.id)
    const own = (await listPersonAssets(adminMe, other.id))!
    expect(own.map((r) => [r.name, r.returnable ?? false, r.act?.label ?? null]).sort()).toEqual([
      ['모니터', false, '사고 신고'],
      ['태블릿', true, null],
    ])

    // "보안 사고"(incident)는 기본 묶음이라 끌 수 없다(03-flows 37) — 켠 기능 목록이 비어도 버튼은 그대로다
    const none = { ...user, features: new Set<never>() }
    expect((await listPersonAssets(none, me.id))!.find((r) => r.id === nb.id)!.act?.label).toBe('사고 신고')
  })
})
