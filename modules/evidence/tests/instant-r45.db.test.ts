// 즉시 내보내기 — 소프트웨어 · K-ITAM 사용자 · 비용(03-decisions 13-62 · 13-107 ~ 13-110, 리뷰 R-45). DB 를 쓰는 테스트다.
// 테스트는 층 검사의 예외라 모듈의 service 와 표를 직접 써서 밑자료를 만든다.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { Forbidden, Invalid } from '@/core/domain/errors'
import { parseCsv } from '@/core/domain/csv/parse'
import { kstToday } from '@/core/domain/day'
import { registerAsset } from '@/modules/lifecycle/service'
import { changePersonStatus, createPerson, disposePerson, listPeople } from '@/modules/directory/service'
import { adjustAccrual, createContract, getHardwareCard, getSoftwareCard, listAccruals } from '@/modules/cost/service'
import { createInstantExport, getInstantExport } from '../service'
import { AREAS } from '@/core/domain/auth/ctx'
import { AREA_LABEL } from '@/core/locales/ko'
import { giveGroup } from '@/tests/db/perm'
import { OLD_ADMIN, asCtx, asSuper } from '@/tests/ctx'

const tag = `r45-${Date.now().toString(36)}`
const admin: Ctx = asCtx(`${tag}-ad`, OLD_ADMIN)
const su: Ctx = asSuper(`${tag}-su`)
const base = { vendor: null, renewDate: null, currency: 'KRW', cycle: 'ANNUAL' as const, autoRenew: false }

beforeEach(async () => {
  await cleanDb()
  await prisma.user.deleteMany({ where: { id: { startsWith: tag } } })
})
afterAll(async () => {
  await cleanDb()
  await prisma.user.deleteMany({ where: { id: { startsWith: tag } } })
  await prisma.$disconnect()
})

/** zip 을 끝머리에서 거꾸로 읽는다(instant.db.test.ts 와 같은 방법 — 쓰는 코드와 다른 길) */
function unzip(z: Uint8Array): Map<string, string> {
  const v = new DataView(z.buffer, z.byteOffset, z.byteLength)
  const end = z.length - 22
  let p = v.getUint32(end + 16, true)
  const out = new Map<string, string>()
  for (let i = 0; i < v.getUint16(end + 10, true); i++) {
    const size = v.getUint32(p + 24, true)
    const nameLen = v.getUint16(p + 28, true)
    const local = v.getUint32(p + 42, true)
    const name = new TextDecoder().decode(z.subarray(p + 46, p + 46 + nameLen))
    const at = local + 30 + v.getUint16(local + 26, true)
    out.set(name, new TextDecoder('utf-8', { ignoreBOM: true }).decode(z.subarray(at, at + size)))
    p += 46 + nameLen
  }
  return out
}
function rowsOf(text: string): { head: string[]; rows: Record<string, string>[] } {
  const [head, ...rest] = parseCsv(text)
  return { head: head!, rows: rest.map((r) => Object.fromEntries(head!.map((h, i) => [h, r[i] ?? '']))) }
}
const thisMonth = () => ({ from: `${kstToday().slice(0, 8)}01`, to: kstToday() })
const file = async (ctx: Ctx, target: string, name: string, extra: Record<string, unknown> = {}) =>
  rowsOf(unzip((await createInstantExport(ctx, { targets: [target], mask: false, reason: 'AUDIT', ...extra })).bytes).get(name)!)

describe('소프트웨어 — 플랜마다 한 줄(13-109)', () => {
  async function world() {
    const manager = await createPerson(admin, { email: 'jiwon@example.com', name: '김지원', orgId: null, jobRoleId: null })
    const talkbase = await prisma.software.create({ data: { name: 'Talkbase', type: 'SAAS', managerId: manager.id } })
    const pro = await prisma.licensePlan.create({ data: { softwareId: talkbase.id, name: 'Pro', seatTotal: 5, order: 0 } })
    const viewer = await prisma.licensePlan.create({ data: { softwareId: talkbase.id, name: 'Viewer', seatTotal: null, order: 1 } })
    const people = await Promise.all(['a', 'b', 'c'].map((x) =>
      createPerson(admin, { email: `user-${x}@example.com`, name: `사람 ${x}`, orgId: null, jobRoleId: null })))
    for (const [i, [planId, seat]] of ([[pro.id, true], [pro.id, true], [viewer.id, false]] as const).entries()) {
      await prisma.softwareAccount.create({ data: { softwareId: talkbase.id, planId, personId: people[i]!.id, consumesSeat: seat } })
    }
    await prisma.software.create({ data: { name: '사내 위키', type: 'INTERNAL' } })
    // Pro 플랜만 덮는 계약 — 플랜별 갱신일(03-flows 13). 소프트웨어 전체 계약이 없으니 Viewer 는 비어 있다
    await createContract(admin, {
      ...base, name: 'Talkbase Pro 연간', amount: '1200000', startDate: '2026-01-01', endDate: '2026-12-31', softwareIds: [talkbase.id],
      planIds: { [talkbase.id]: pro.id },
    } as Parameters<typeof createContract>[1])
    return { talkbase, pro, viewer }
  }

  it('플랜마다 한 줄 · 플랜 없는 소프트웨어는 플랜 칸이 빈 한 줄 · 시트 "사용 / 상한"(상한 없으면 무제한) · 관리 책임자', async () => {
    await world()
    const { head, rows } = await file(admin, 'software', '소프트웨어.csv')
    expect(head).toEqual(['소프트웨어', '종류', '플랜', '시트', '이용자', '갱신일', '관리 책임자'])
    expect(rows.map((r) => [r['소프트웨어'], r['종류'], r['플랜'], r['시트'], r['이용자'], r['관리 책임자']])).toEqual([
      ['Talkbase', 'SaaS', 'Pro', '2 / 5', '2', '김지원'],
      ['Talkbase', 'SaaS', 'Viewer', '0 / 무제한', '1', '김지원'],
      ['사내 위키', '내부 시스템', '', '', '', ''],
    ])
  })

  it('갱신일은 비용의 칸 — cost 조회가 없으면 칸째 빠진다 · 가림을 켜면 관리 책임자 이름을 가린다', async () => {
    await world()
    const noCost = asCtx(`${tag}-nocost`, { ...OLD_ADMIN, cost: 0 })
    const { head } = await file(noCost, 'software', '소프트웨어.csv')
    expect(head).not.toContain('갱신일')
    const masked = rowsOf(unzip((await createInstantExport(admin, { targets: ['software'], mask: true })).bytes).get('소프트웨어.csv')!)
    expect(masked.rows[0]!['관리 책임자']).toBe('김*원')
  })

  it('소프트웨어가 하나도 없어도 칸 머리는 같다 — 갱신일 칸은 권한만 보고 정한다', async () => {
    const { head, rows } = await file(admin, 'software', '소프트웨어.csv')
    expect(rows).toEqual([])
    expect(head).toContain('갱신일')
  })

  it('software 조회가 없으면 잠기고 api 로도 막힌다', async () => {
    const noSoftware = asCtx(`${tag}-nosw`, { ...OLD_ADMIN, software: 0 })
    expect((await getInstantExport(noSoftware)).targets.find((t) => t.key === 'software')).toMatchObject({ available: false })
    await expect(createInstantExport(noSoftware, { targets: ['software'], mask: true })).rejects.toThrow(Forbidden)
  })
})

describe('K-ITAM 사용자 — 최고 관리자만(13-110)', () => {
  async function users() {
    await prisma.user.create({ data: { id: `${tag}-su`, name: '최고관', email: 'root@example.com', role: 'SUPERADMIN' } })
    // 박관리는 임직원과 이어져 있고 직책이 있다(13-134 · 리뷰 R-54)
    const parkPerson = await prisma.person.create({ data: { email: 'park-person@example.com', name: '박관리', title: '선임' } })
    await prisma.user.create({ data: { id: `${tag}-a`, name: '박관리', email: 'park@example.com', role: 'USER', personId: parkPerson.id } })
    await prisma.user.create({ data: { id: `${tag}-b`, name: '이산', email: 'san@example.com', role: 'USER' } })
    const g = await prisma.permGroup.create({ data: { name: '자산 담당' } })
    await prisma.userPermGroup.create({ data: { userId: `${tag}-a`, groupId: g.id } })
    await prisma.loginLock.create({ data: { userId: `${tag}-b`, reason: 'PERSON_LEFT' } })
    await prisma.loginLog.create({ data: { userId: `${tag}-a`, ip: '10.0.0.1', result: 'SUCCESS', at: new Date('2026-11-20T01:00:00Z') } })
    await prisma.loginLog.create({ data: { userId: `${tag}-a`, ip: '10.0.0.1', result: 'FAIL', at: new Date('2026-11-25T01:00:00Z') } })
  }

  it('최고 관리자가 아니면 "최고 관리자만" 으로 잠기고 api 로도 막힌다 — 기록도 없다', async () => {
    const form = await getInstantExport(admin)
    expect(form.targets.find((t) => t.key === 'users')).toMatchObject({ available: false, note: '최고 관리자만' })
    await expect(createInstantExport(admin, { targets: ['users'], mask: true })).rejects.toThrow(Forbidden)
    expect(await prisma.changeLog.count({ where: { type: 'EXPORT_GENERATED' } })).toBe(0)
  })

  it('최고 관리자가 먼저 · 권한 그룹 · 상태 · 마지막 로그인은 성공한 로그인만(KST) · 가림을 켜면 이메일 · 이름을 가린다', async () => {
    await users()
    const total = await prisma.user.count()
    expect((await getInstantExport(su)).targets.find((t) => t.key === 'users')).toMatchObject({ available: true, note: `${total}명` })
    const { head, rows: all } = await file(su, 'users', 'K-ITAM 사용자.csv')
    expect(head).toEqual([
      '로그인 계정', '이름', '직책', '사용자 종류', '권한 그룹', '상태', '마지막 로그인', '만든 날', '소속', 'IP 제한 대상',
      ...AREAS.map((a) => AREA_LABEL[a]), '근거',
    ])
    expect(all).toHaveLength(total)
    // 최고 관리자가 먼저 — 다른 테스트 · 시드가 남긴 계정은 빼고 이 테스트의 셋을 본다
    const supersFirst = all.findIndex((r) => r['사용자 종류'] !== '최고 관리자')
    expect(all.slice(supersFirst).every((r) => r['사용자 종류'] === '일반 사용자')).toBe(true)
    // 이 테스트가 만든 계정만(id 가 tag 로 시작) — e2e 가 같은 로컬 DB 에 남긴 @example.com 계정은 빼고 본다(리뷰 R-307)
    const mine = new Set((await prisma.user.findMany({ where: { id: { startsWith: tag } }, select: { email: true } })).map((u) => u.email))
    const rows = all.filter((r) => mine.has(r['로그인 계정']))
    expect(rows.map((r) => [r['로그인 계정'], r['직책'], r['사용자 종류'], r['권한 그룹'], r['상태'], r['마지막 로그인']])).toEqual([
      ['root@example.com', '', '최고 관리자', '', '사용 중', ''],
      ['park@example.com', '선임', '일반 사용자', '자산 담당', '사용 중', '2026-11-20 10:00'],
      ['san@example.com', '', '일반 사용자', '', '퇴사 · 로그인 막음', ''],
    ])
    const masked = rowsOf(unzip((await createInstantExport(su, { targets: ['users'], mask: true })).bytes).get('K-ITAM 사용자.csv')!)
    // 가림을 켜도 직책은 남는다 — 조직과 같은 쪽(13-134)
    expect(masked.rows.find((r) => r['로그인 계정'] === 'par***@example.com')).toMatchObject({ '이름': '박*리', '직책': '선임' })
    expect(masked.rows.some((r) => r['로그인 계정'] === 'park@example.com' || r['이름'] === '박관리')).toBe(false)
  })

  it('실제 권한 · 근거(13-390 ③ · 리뷰 R-329) — 그룹 + 개별 권한 합산 · 최고 관리자는 전부 최고 단계 · 관리 권한 없는 계정은 모두 없음 · 소속과 근거는 가리지 않는다', async () => {
    await users()
    const org = await prisma.org.create({ data: { name: '정보보호팀' } })
    await prisma.person.update({ where: { email: 'park-person@example.com' }, data: { orgId: org.id } })
    // 박관리 — "자산 담당" 그룹(자산 조회) + 같은 그룹을 giveGroup 으로 자산 삭제 · 비용 조회로 바꾸고 개별 권한 보안 사고 수정, IP 제한 대상
    await giveGroup([`${tag}-a`], { ...Object.fromEntries(AREAS.map((a) => [a, 0])), asset: 3, cost: 1 } as never, '자산 담당')
    await prisma.userPermGrant.create({ data: { userId: `${tag}-a`, area: 'loss', level: 2, grantedBy: 'test' } })
    await prisma.ipRestrictedUser.create({ data: { userId: `${tag}-a`, addedBy: 'test' } })
    const pick = (rows: Record<string, string>[], email: string) => rows.find((r) => r['로그인 계정'] === email)!
    const { rows } = await file(su, 'users', 'K-ITAM 사용자.csv')
    const park = pick(rows, 'park@example.com')
    expect([park['소속'], park['IP 제한 대상'], park[AREA_LABEL.asset], park[AREA_LABEL.cost], park[AREA_LABEL.loss], park[AREA_LABEL.directory], park['근거']])
      .toEqual(['정보보호팀', '예', '삭제', '조회', '수정', '없음', '그룹: 자산 담당 · 개별 추가'])
    const root = pick(rows, 'root@example.com')
    expect([root['소속'], root['IP 제한 대상'], root[AREA_LABEL.asset], root['근거']]).toEqual(['', '예', '삭제', '최고 관리자'])
    // 퇴사로 막힌 · 임직원과 이어지지 않은 · 관리 권한 없는 계정도 한 줄 — 항목은 모두 "없음", 근거는 빈칸
    const san = pick(rows, 'san@example.com')
    expect(san['상태']).toBe('퇴사 · 로그인 막음')
    expect(AREAS.map((a) => san[AREA_LABEL[a]])).toEqual(AREAS.map(() => '없음'))
    expect([san['소속'], san['IP 제한 대상'], san['근거']]).toEqual(['', '', ''])
    // 가림을 켜도 소속 · 근거 · 권한은 남는다
    const masked = rowsOf(unzip((await createInstantExport(su, { targets: ['users'], mask: true })).bytes).get('K-ITAM 사용자.csv')!)
    expect(masked.rows.find((r) => r['로그인 계정'] === 'par***@example.com')).toMatchObject({ '소속': '정보보호팀', '근거': '그룹: 자산 담당 · 개별 추가', [AREA_LABEL.asset]: '삭제' })
  })

  it('기록(13-390 ③) — 내려받을 때마다 변경 이력 한 줄, 가림을 끄면 개인정보 접속기록 한 줄이 같은 변경 이력 줄을 가리킨다', async () => {
    await users()
    await createInstantExport(su, { targets: ['users'], mask: true })
    expect(await prisma.changeLog.count({ where: { type: 'EXPORT_GENERATED' } })).toBe(1)
    expect(await prisma.piAccessLog.count()).toBe(0)
    await file(su, 'users', 'K-ITAM 사용자.csv')
    const logs = await prisma.changeLog.findMany({ where: { type: 'EXPORT_GENERATED' }, orderBy: { at: 'asc' } })
    expect(logs).toHaveLength(2)
    const pi = await prisma.piAccessLog.findMany()
    expect(pi).toHaveLength(1)
    expect(pi[0]).toMatchObject({ userId: su.userId, reason: 'AUDIT', changeLogId: logs[1]!.id })
  })

  it('파기한 사람은 직책이 비어 임직원 목록 · 원장 사용자의 직책 칸이 빈 칸이다 — 조직은 그대로(13-136 · 리뷰 91)', async () => {
    await users()
    const org = await prisma.org.create({ data: { name: '개발팀' } })
    const p = await createPerson(su, { email: 'gone@example.com', name: '최퇴사', orgId: org.id, jobRoleId: null, title: '팀장' })
    // 파기는 같은 이메일의 로그인 계정도 가린다 — K-ITAM 사용자 줄은 그 계정이 이어진 임직원(user.personId)의 직책을 읽는다
    await prisma.user.create({ data: { id: `${tag}-gone`, name: '최퇴사', email: 'gone@example.com', role: 'USER', personId: p.id } })
    const version = async () => (await prisma.person.findUniqueOrThrow({ where: { id: p.id } })).version
    // 지난 파기 예정일은 퇴사 처리가 받지 않는다(13-172 ②) — 퇴사한 뒤 보유기간이 지난 것으로 날을 당긴다
    await changePersonStatus(su, { id: p.id, version: await version(), status: 'LEFT' })
    await prisma.person.update({ where: { id: p.id }, data: { retainUntil: new Date('2020-01-01T00:00:00Z') } })
    expect((await file(su, 'users', 'K-ITAM 사용자.csv')).rows.find((r) => r['로그인 계정'] === 'gone@example.com')?.['직책']).toBe('팀장')

    await disposePerson(su, { id: p.id, version: await version() })
    const row = await prisma.person.findUniqueOrThrow({ where: { id: p.id } })
    expect([row.name, row.title, row.orgId]).toEqual(['파기됨', null, org.id])
    expect((await listPeople(su, { status: 'LEFT' })).find((x) => x.id === p.id)).toMatchObject({ title: null, orgId: org.id })
    const { rows } = await file(su, 'users', 'K-ITAM 사용자.csv')
    expect(rows.find((r) => r['로그인 계정'] === `disposed-${tag}-gone@disposed.invalid`)).toMatchObject({ '이름': '파기됨', '직책': '' })
    expect(rows.some((r) => r['직책'] === '팀장')).toBe(false)
    // 파기 이력에도 직책이 없다(이름 · 이메일과 같다)
    const log = await prisma.changeLog.findFirstOrThrow({ where: { type: 'PERSON_DISPOSE', entityId: p.id } })
    expect(JSON.stringify(log)).not.toContain('팀장')
  })
})

describe('비용 — 계약마다 한 줄 · 기간 합(13-108)', () => {
  it('기간이 이번 달 하나면 기간 합의 합계 = 소프트웨어 월 환산 + 월 임대 · 유지보수 · 일회성은 월 환산 · 기간 합이 빈 칸', async () => {
    const start = `${kstToday().slice(0, 8)}01`
    const sw = await prisma.software.create({ data: { name: 'Notewell', type: 'SAAS' } })
    await createContract(admin, { ...base, name: 'Notewell 연간', amount: '3360000', startDate: start, endDate: '2099-12-31', months: 12, softwareIds: [sw.id] } as Parameters<typeof createContract>[1])
    const a = await registerAsset(admin, {
      name: '복합기', serial: null, classId: null, attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null,
    })
    await createContract(admin, { ...base, cycle: 'MONTHLY', name: '복합기 임대', amount: '50000', startDate: start, endDate: '2099-12-31', months: 12, assetIds: [a.id] } as Parameters<typeof createContract>[1])
    await createContract(admin, { ...base, cycle: 'ONETIME', name: '설치비', amount: '900000', startDate: start, endDate: kstToday(), softwareIds: [sw.id] } as Parameters<typeof createContract>[1])

    const { head, rows } = await file(admin, 'costs', '비용.csv', { period: thisMonth() })
    // 비고 칸(13-124) · 칸 이름 맞춤(13-242) · 계약 통화 · 계약 금액(계약 통화) · 달 칸(13-165). 칸 순서는 그대로다
    const month = start.slice(0, 7).replace('-', '/')
    expect(head).toEqual([
      '계약', '대상', '계약 기간', '계약 금액(원화)', '계약 개월 수', '월간 비용', '기간 합계', '일회성', '비고', '계약 통화', '계약 금액(계약 통화)', month,
    ])
    expect(rows.map((r) => [r['계약'], r['월간 비용'], r['기간 합계'], r['일회성'], r[month]])).toEqual([
      ['Notewell 연간', '280000', '280000', '아니오', '280000'],
      ['복합기 임대', '50000', '50000', '아니오', '50000'],
      ['설치비', '', '', '예', ''],
    ])
    // 기간이 이번 달 하나면 달 칸 하나 = 대시보드 월 환산(13-165)
    const sum = rows.reduce((s, r) => s + Number(r['기간 합계'] || 0), 0)
    expect(rows.reduce((s, r) => s + Number(r[month] || 0), 0)).toBe(sum)
    const card = await getSoftwareCard(admin, kstToday())
    const hw = await getHardwareCard(admin, kstToday())
    expect(sum).toBe(Number(card.totalKrw) + Number(hw.leaseKrw))
  })

  it('손 보정한 달은 보정값 · 여러 달이면 기간 합은 달마다의 합 · 기간 밖에만 걸친 계약은 없다', async () => {
    const sw = await prisma.software.create({ data: { name: 'Meetly', type: 'SAAS' } })
    const { id } = await createContract(admin, { ...base, name: 'Meetly 연간', amount: '1200000', startDate: '2026-01-01', endDate: '2026-12-31', softwareIds: [sw.id] })
    const row = (await listAccruals(admin, { contractId: id })).find((x) => x.period === '2026-03')!
    await adjustAccrual(admin, { id: row.id, amountKrw: '0', note: '무상 달' })
    const old = await prisma.software.create({ data: { name: '옛 도구', type: 'SAAS' } })
    await createContract(admin, { ...base, name: '지난해 계약', amount: '1200000', startDate: '2025-01-01', endDate: '2025-12-31', softwareIds: [old.id] })
    const { rows } = await file(admin, 'costs', '비용.csv', { period: { from: '2026-02-01', to: '2026-04-30' } })
    expect(rows.map((r) => [r['계약'], r['기간 합계']])).toEqual([['Meetly 연간', '200000']])
    // 손 보정한 달은 달 칸에도 보정값(같은 읽기)
    expect(rows.map((r) => [r['2026/02'], r['2026/03'], r['2026/04']])).toEqual([['100000', '0', '100000']])
  })

  it('달 칸 — 기간 3달에 걸친 계약 · 중간에 시작한 계약 · 일회성 · 외화 계약. 걸치지 않은 달은 빈 칸, 달 칸의 합 = 기간 합계(13-165)', async () => {
    const sw = await prisma.software.create({ data: { name: 'Docuworks', type: 'SAAS' } })
    await createContract(admin, { ...base, name: '가 연간', amount: '1200000', startDate: '2026-01-01', endDate: '2026-12-31', softwareIds: [sw.id] } as Parameters<typeof createContract>[1])
    await createContract(admin, { ...base, name: '나 중간 시작', amount: '600000', startDate: '2026-03-01', endDate: '2027-02-28', softwareIds: [sw.id] } as Parameters<typeof createContract>[1])
    await createContract(admin, { ...base, cycle: 'ONETIME', name: '다 설치비', amount: '300000', startDate: '2026-03-10', endDate: '2026-03-10', softwareIds: [sw.id] } as Parameters<typeof createContract>[1])
    await createContract(admin, {
      ...base, cycle: 'MONTHLY', name: '라 외화', amount: '100.50', currency: 'USD', fxAuto: false, fxRate: '1400', fxSource: '테스트',
      startDate: '2026-02-01', endDate: '2026-12-31', softwareIds: [sw.id],
    } as Parameters<typeof createContract>[1])
    const { head, rows } = await file(admin, 'costs', '비용.csv', { period: { from: '2026-02-01', to: '2026-04-30' } })
    expect(head.slice(9)).toEqual(['계약 통화', '계약 금액(계약 통화)', '2026/02', '2026/03', '2026/04'])
    const pick = (r: Record<string, string>) => [r['계약'], r['계약 통화'], r['계약 금액(계약 통화)'], r['2026/02'], r['2026/03'], r['2026/04'], r['기간 합계']]
    expect(rows.map(pick)).toEqual([
      ['가 연간', 'KRW', '1200000', '100000', '100000', '100000', '300000'],
      ['나 중간 시작', 'KRW', '600000', '', '50000', '50000', '100000'],
      ['다 설치비', 'KRW', '300000', '', '', '', ''],
      ['라 외화', 'USD', '100.5', '140700', '140700', '140700', '422100'],
    ])
    for (const r of rows) {
      const months = ['2026/02', '2026/03', '2026/04'].reduce((s, m) => s + Number(r[m] || 0), 0)
      expect(months).toBe(Number(r['기간 합계'] || 0))
    }
  })

  it('cost 조회가 없으면 잠기고 api 로도 막힌다 · 기간이 없으면 만들지 않는다', async () => {
    const noCost = asCtx(`${tag}-nc`, { ...OLD_ADMIN, cost: 0 })
    expect((await getInstantExport(noCost)).targets.find((t) => t.key === 'costs')).toMatchObject({ available: false, note: '볼 권한 없음' })
    await expect(createInstantExport(noCost, { targets: ['costs'], period: thisMonth(), mask: true })).rejects.toThrow(Forbidden)
    await expect(createInstantExport(admin, { targets: ['costs'], mask: true })).rejects.toThrow(Invalid)
  })
})
