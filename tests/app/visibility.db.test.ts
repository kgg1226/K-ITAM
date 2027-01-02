// 정보 공개 범위(단계 U-4, 07-permissions "정보 공개 범위", 05-questions X-1 · U4-2 ~ U4-5). DB 를 쓰는 테스트다.
// npm run test:db 로 돌린다. 완료 조건 셋 — 일반 사용자 dto 에 사용자 이름 · 이메일이 없다, 비용 일곱 줄은 기본 숨김이고
// 공개하면 보인다, 사용자로 거르는 주소는 무시된다 — 을 실제 질의로 본다.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { Conflict, Invalid, NotFound } from '@/core/domain/errors'
import { ctxOfUser } from '@/core/app/access/perms'
import { getVisibility, saveVisibility } from '@/core/app/access/visibility'
import { ASSET_MANAGER, asCtx, asSuper, asUser } from '@/tests/ctx'
import { getAsset, listAssets } from '@/modules/lifecycle/service'
import { listOsAssets } from '@/modules/lifecycle/reads'
import { listPeople } from '@/modules/directory/service'
import { listAccounts, listSeatHolders, listSoftware } from '@/modules/account/service'
import { getTargetCosts } from '@/modules/cost/service'
import { getReportTarget } from '@/modules/loss/service'

const tag = `vis-${Date.now().toString(36)}`
const ACTOR = `${tag}-actor`
const su: Ctx = asSuper(`${tag}-su`)
const manager: Ctx = asCtx(`${tag}-am`, ASSET_MANAGER)

let me: { id: string }
let other: { id: string }
let org: { id: string }
let mine: { id: string }
let theirs: { id: string }
let general: Ctx

/** 일반 사용자의 ctx 를 다시 읽는다 — 저장한 공개 범위가 requireCtx 처럼 실린다. */
const reload = () => ctxOfUser(prisma, { id: `${tag}-gen`, role: 'USER', personId: me.id, email: `${tag}-gen@example.com` })

const open = (changes: Record<string, { general: boolean; manager: boolean }>, confirmPii = false) =>
  saveVisibility(su, { changes, reason: '테스트 — 공개', confirmPii })

beforeEach(async () => {
  await cleanDb()
  await prisma.user.deleteMany({ where: { id: ACTOR } })
  await prisma.user.create({ data: { id: ACTOR, name: '수행자', email: `${tag}-actor@example.com` } })
  org = await prisma.org.create({ data: { name: '개발팀' }, select: { id: true } })
  const job = await prisma.jobRole.create({ data: { name: '개발자', ciaC: 2, ciaI: 2, ciaA: 2 }, select: { id: true } })
  me = await prisma.person.create({ data: { email: `${tag}-me@example.com`, name: '나본인' }, select: { id: true } })
  other = await prisma.person.create({
    data: { email: `${tag}-other@example.com`, name: '남의사람', orgId: org.id, jobRoleId: job.id }, select: { id: true },
  })
  mine = await prisma.asset.create({
    data: { assetNo: 'V-0001', name: '내 노트북', opStatus: 'IN_USE', holderId: me.id, serial: 'SN-MINE', osProduct: 'windows', osRelease: '11' },
    select: { id: true },
  })
  theirs = await prisma.asset.create({
    data: {
      assetNo: 'V-0002', name: '남의 노트북', opStatus: 'IN_USE', holderId: other.id, serial: 'SN-OTHER',
      attrs: { cpu: 'i7' }, osProduct: 'windows', osRelease: '11',
    },
    select: { id: true },
  })
  await prisma.assetEvent.create({ data: { assetId: theirs.id, type: 'ASSIGN', actorId: ACTOR, source: 'ui' } })
  general = asUser(`${tag}-gen`, me.id)
})

afterAll(async () => {
  await cleanDb()
  await prisma.user.deleteMany({ where: { id: ACTOR } })
  await prisma.$disconnect()
})

describe('자산 — 사용자 · 일련번호(asset.holder · asset.serial)', () => {
  it('일반 사용자 dto 에 남의 사용자 이름 · id · 일련번호가 없다 — 본인 자산은 사용자가 보인다(U4-3)', async () => {
    const rows = await listAssets(general)
    const row = (no: string) => rows.find((r) => r.assetNo === no)!
    expect('holderName' in row('V-0002')).toBe(false)
    expect(row('V-0001').holderName).toBe('나본인')
    expect(JSON.stringify(rows)).not.toContain('남의사람')

    const a = await getAsset(general, theirs.id)
    expect(['holderId', 'holderName', 'serial'].filter((k) => k in a)).toEqual([])
    expect(a.attrs).toEqual({ cpu: 'i7' }) // 상세 정보는 기본 보임
    expect((await getAsset(general, mine.id)).holderId).toBe(me.id)

    const m = await getAsset(manager, theirs.id)
    expect([m.holderName, m.serial]).toEqual(['남의사람', 'SN-OTHER'])
  })

  it('사용자 · 조직으로 거르는 주소는 무시되고, 일련번호는 검색 대상에서 빠진다(U4-5) — 공개하면 다시 걸린다', async () => {
    expect(await listAssets(general, { holderId: other.id })).toHaveLength(2)
    expect(await listAssets(general, { orgId: org.id })).toHaveLength(2)
    expect(await listAssets(general, { q: 'SN-OTHER' })).toHaveLength(0)
    expect(await listAssets(general, { q: 'V-0002' })).toHaveLength(1) // 자산번호 검색은 그대로

    expect(await listAssets(manager, { holderId: other.id })).toHaveLength(1)
    expect(await listAssets(manager, { orgId: org.id })).toHaveLength(1)
    expect(await listAssets(manager, { q: 'SN-OTHER' })).toHaveLength(1)

    await open({ 'asset.holder': { general: true, manager: true }, 'asset.serial': { general: true, manager: true } })
    const after = await reload()
    expect(await listAssets(after, { holderId: other.id })).toHaveLength(1)
    expect(await listAssets(after, { q: 'SN-OTHER' })).toHaveLength(1)
    expect((await getAsset(after, theirs.id)).holderName).toBe('남의사람')
  })

  it('최근 이력의 수행자 — 이메일이 숨김이면 이름만 적는다(07-permissions "바뀌는 앞선 규칙")', async () => {
    const [g] = (await getAsset(general, theirs.id)).events
    expect(g!.actor).toBe('수행자')
    const [m] = (await getAsset(manager, theirs.id)).events
    expect(m!.actor).toBe(`수행자 (${tag}-actor@example.com)`)
  })

  it('지원 종료 목록 · 분실 신고처럼 자산을 받아 쓰는 모듈에도 lifecycle 이 걸러서 낸다(U4-4)', async () => {
    const { rows } = await listOsAssets(general)
    expect(rows.find((r) => r.assetNo === 'V-0002')).not.toHaveProperty('holderName')
    expect(rows.find((r) => r.assetNo === 'V-0001')!.holderName).toBe('나본인')
    // 본인 자산은 신고할 수 있고, 남의 자산은 여전히 404 — id 를 빼도 판정이 같다
    expect((await getReportTarget(general, mine.id)).holderName).toBe('나본인')
    await expect(getReportTarget(general, theirs.id)).rejects.toBeInstanceOf(NotFound)
  })
})

describe('임직원 — 보유 자산 수는 asset.holder 를 따른다(U4-3 · U4-7)', () => {
  it('일반 사용자에게는 본인 줄의 수만 오고, asset.holder 를 공개하면 모두 온다', async () => {
    const before = await listPeople(general)
    expect(before.find((p) => p.id === me.id)!.assetCount).toBe(1)
    expect(before.find((p) => p.id === other.id)).not.toHaveProperty('assetCount')
    expect((await listPeople(manager)).find((p) => p.id === other.id)!.assetCount).toBe(1)

    await open({ 'asset.holder': { general: true, manager: true } })
    expect((await listPeople(await reload())).find((p) => p.id === other.id)!.assetCount).toBe(1)
  })
})

describe('임직원 — 이메일 · 직무(person.email · person.job)', () => {
  it('일반 사용자 dto 에 이메일 · 직무가 없다 — 공개하면 온다. 이메일은 개인정보라 확인이 있어야 저장된다', async () => {
    const people = await listPeople(general)
    expect(people.filter((p) => 'email' in p || 'jobRoleId' in p || 'jobRoleName' in p)).toEqual([])
    expect(JSON.stringify(people)).not.toContain('@example.com')

    await expect(open({ 'person.email': { general: true, manager: true } })).rejects.toBeInstanceOf(Conflict)
    await open({ 'person.email': { general: true, manager: true }, 'person.job': { general: true, manager: true } }, true)
    const after = await listPeople(await reload())
    expect(after.find((p) => p.id === other.id)).toMatchObject({ email: `${tag}-other@example.com`, jobRoleName: '개발자' })
  })
})

describe('비용 정보 일곱 줄 — 기본 숨김, 공개하면 cost 권한 없이도 보인다(05-questions X-1, 03-decisions 7-6)', () => {
  it('저장값이 없으면 일곱 줄 모두 일반 사용자 · 관리 책임자에게 숨김이다', async () => {
    const rows = await getVisibility(su)
    expect(rows).toHaveLength(18)
    const cost = rows.filter((r) => r.areaLabel === rows.find((x) => x.key === 'cost.amount')!.areaLabel)
    expect(cost.map((r) => [r.key, r.general, r.manager]).sort()).toEqual([
      ['cost.amount', false, false], ['cost.dashHardware', false, false], ['cost.dashSoftware', false, false],
      ['cost.forecast', false, false], ['cost.purchase', false, false], ['cost.replacement', false, false], ['software.planPrice', false, false],
    ])
    // 조회 권한이 있는 사람에게도 숨길 수 있는 줄은 하나이고 기본은 보임이다 — 나머지는 "항상 보임"(리뷰 R-427)
    expect(rows.filter((r) => r.reader !== null).map((r) => [r.key, r.reader, r.managed])).toEqual([['cost.forecast', true, false]])
  })

  it('플랜 단가 · 월 환산 — 숨김이면 칸이 없고 비용 읽기는 404, 공개하면 읽힌다', async () => {
    const sw = await prisma.software.create({
      data: { name: `${tag}-sw`, type: 'SAAS', plans: { create: [{ name: '비즈니스', seatTotal: 10, unitPrice: 12000, unitPriceMonths: 1, currency: 'KRW' }] } },
      select: { id: true },
    })
    const plan = (await listSoftware(general)).find((s) => s.id === sw.id)!.plans[0]!
    expect(plan).not.toHaveProperty('unitPrice')
    expect(plan).toMatchObject({ name: '비즈니스', seatTotal: 10, used: 0 }) // 좌석 · 플랜 이름은 기본 보임
    await expect(getTargetCosts(general, [sw.id])).rejects.toBeInstanceOf(NotFound)

    await open({ 'software.planPrice': { general: true, manager: false }, 'cost.amount': { general: true, manager: false } })
    const after = await reload()
    expect((await listSoftware(after)).find((s) => s.id === sw.id)!.plans[0]!.unitPrice).toBe('12000')
    await expect(getTargetCosts(after, [sw.id])).resolves.toBeInstanceOf(Map)
  })
})

describe('라이선스 사용자 이름(software.holder) — 공개하면 이름만, 로그인 아이디 없이(U4-2 (나))', () => {
  it('숨김이면 빈 목록, 공개하면 좌석 사용자 이름이 온다 — 계정 목록은 여전히 자기 것만', async () => {
    const sw = await prisma.software.create({
      data: { name: `${tag}-seat`, type: 'SAAS', plans: { create: [{ name: '표준', seatTotal: 5 }] } },
      select: { id: true, plans: { select: { id: true } } },
    })
    await prisma.softwareAccount.create({
      data: { softwareId: sw.id, planId: sw.plans[0]!.id, personId: other.id, loginId: `${tag}-other-login` },
    })
    expect(await listSeatHolders(general, sw.id)).toEqual([])

    await open({ 'software.holder': { general: true, manager: true } })
    const after = await reload()
    const holders = await listSeatHolders(after, sw.id)
    // 이름 링크의 id 는 이름과 함께 온다(step-U U-12k) — 숨김이면 위처럼 목록째 비어 id 도 없다
    expect(holders).toEqual([{ planId: sw.plans[0]!.id, planName: '표준', personId: other.id, personName: '남의사람' }])
    expect(JSON.stringify(holders)).not.toContain('login')
    expect(await listAccounts(after, { softwareId: sw.id })).toEqual([])
  })
})

describe('저장 — 최고 관리자만, 사유 필수, 바뀐 줄만 permission_change(VISIBILITY) 한 행에', () => {
  it('막는 것 — 일반 사용자 · 빈 사유 · 없는 열쇠 · 바뀐 것 없음', async () => {
    const one = { 'asset.serial': { general: true, manager: true } }
    await expect(saveVisibility(general, { changes: one, reason: '사유' })).rejects.toBeInstanceOf(NotFound)
    await expect(saveVisibility(su, { changes: one, reason: '  ' })).rejects.toBeInstanceOf(Invalid)
    await expect(saveVisibility(su, { changes: { 'asset.nope': { general: true, manager: true } }, reason: '사유' })).rejects.toBeInstanceOf(Invalid)
    await expect(saveVisibility(su, { changes: { 'asset.serial': { general: false, manager: true } }, reason: '사유' })).rejects.toBeInstanceOf(Invalid)
    expect(await prisma.permissionChange.count()).toBe(0)
  })

  it('바뀐 줄의 전 · 후만 남기고, 사람 · 대시보드 줄의 관리 책임자 칸은 받지 않는다(X-7)', async () => {
    await saveVisibility(su, {
      reason: '감사 대응 — 일련번호 공개',
      changes: {
        'asset.serial': { general: true, manager: true },
        'asset.attrs': { general: true, manager: true }, // 기본값과 같다 — 남지 않는다
        'cost.dashSoftware': { general: false, manager: true }, // 대시보드 — 관리 책임자 칸은 무시된다
      },
    })
    const rows = await prisma.permissionChange.findMany()
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      kind: 'VISIBILITY', changedBy: su.userId, source: 'USER', reason: '감사 대응 — 일련번호 공개',
      before: { 'asset.serial': { general: false, manager: true } },
      after: { 'asset.serial': { general: true, manager: true } },
    })
    const stored = (await prisma.appSetting.findUniqueOrThrow({ where: { id: 1 } })).visibility
    expect(stored).toEqual({ 'asset.serial': { general: true, manager: true } })
    expect((await reload()).visibility).toEqual(stored)
  })
  it('조회 권한이 있는 사람에게도 숨기는 줄 — 그 칸만 저장하고 전 · 후에 보임 · 숨김이 남는다. 다른 줄이 보낸 `reader` 는 저장하지 않는다(리뷰 R-427)', async () => {
    const shut = { general: false, manager: false }
    await saveVisibility(su, {
      reason: '예상 금액 공개 대상 변경',
      changes: {
        'cost.forecast': { general: true, manager: true, reader: false }, // 일반 사용자 · 관리 책임자 칸은 없는 줄이다
        'cost.amount': { ...shut, reader: false }, // "항상 보임" 인 줄 — 바뀐 것이 없다
      },
    })
    const [row] = await prisma.permissionChange.findMany()
    expect([row!.before, row!.after]).toEqual([{ 'cost.forecast': { ...shut, reader: true } }, { 'cost.forecast': { ...shut, reader: false } }])
    expect((await reload()).visibility).toEqual({ 'cost.forecast': { ...shut, reader: false } })
    expect((await getVisibility(su)).find((r) => r.key === 'cost.forecast')).toMatchObject({ ...shut, reader: false })

    // 같은 값은 바뀐 것이 아니고, 칸을 빠뜨린 요청은 지금 값을 유지한다
    for (const same of [{ ...shut, reader: false }, shut]) {
      await expect(saveVisibility(su, { reason: '사유', changes: { 'cost.forecast': same } })).rejects.toBeInstanceOf(Invalid)
    }
    await saveVisibility(su, { reason: '다시 공개', changes: { 'cost.forecast': { ...shut, reader: true } } })
    expect((await reload()).visibility).toEqual({ 'cost.forecast': { ...shut, reader: true } })
  })
})
