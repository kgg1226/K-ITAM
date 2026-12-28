// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
// 인터넷 접속 통제 대상 · 태그 · 필터 · 분기 확인 줄(03-flows 26 "인터넷 접속 통제 확인 줄", 03-decisions 13-322 · 리뷰 R-274)
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { createPeriodicCheck, listPeriodicChecks } from '@/core/app/record/periodic-check'
import { internetControlBasis, updateInternetControl } from '@/core/app/settings/internet-control'
import { listUnmaskedExporterPersonIds } from '@/core/app/access/exporters'
import { DEFAULT_ON, type FeatureId } from '@/core/domain/features'
import { Conflict, Invalid, NotFound } from '@/core/domain/errors'
import { NO_PERMS, type Ctx } from '@/core/domain/auth/ctx'
import { getAsset, getInternetControlSummary, listAssetPage, listAssetQueryChoices } from '@/modules/lifecycle/service'
import { asSuper, asUser } from '@/tests/ctx'
import { cleanDb } from '../db/clean'

const ON = new Set<FeatureId>([...DEFAULT_ON, 'internet-control'])
const su: Ctx = { ...asSuper('u-super'), features: ON }
const off: Ctx = { ...asSuper('u-super'), features: new Set<FeatureId>(DEFAULT_ON) }
// 한국 2026-12-24 — 4분기
const NOW = new Date('2026-12-24T09:00:00+09:00')

const featuresOn = (ids: readonly string[]) =>
  prisma.appSetting.upsert({ where: { id: 1 }, create: { id: 1, featuresOn: [...ids] }, update: { featuresOn: [...ids] } })
const basis = (keyRoles: boolean, exporters: boolean) =>
  prisma.appSetting.update({ where: { id: 1 }, data: { internetControlKeyRoles: keyRoles, internetControlExporters: exporters } })

// user 는 cleanDb 가 지우지 않는다 — 이 테스트가 만든 계정만 지운다
const USERS = ['u-exp', 'u-lock', 'u-view', 'u-adm']
const wipeUsers = () => Promise.all([prisma.loginLock.deleteMany({ where: { userId: { in: USERS } } }), prisma.user.deleteMany({ where: { id: { in: USERS } } })])

beforeEach(async () => {
  await cleanDb()
  await wipeUsers()
  await featuresOn([...ON])
})
afterAll(async () => {
  await cleanDb()
  await wipeUsers()
  await prisma.$disconnect()
})

/**
 * 1등급 직무(서버 운영) 둘 — 한 명은 노트북, 한 명은 PC 없음. 내보내기 권한자(그룹) 한 명 — 노트북 + 모니터(PC 아님).
 * 그 밖: 일반 직원 노트북, 공용 노트북, 퇴사한 1등급 직무자의 노트북, 1등급 직무자의 폐기 노트북, 로그인이 막힌 내보내기 권한자
 */
async function seed() {
  const ops = await prisma.jobRole.create({ data: { name: '서버 운영', ciaC: 3, ciaI: 3, ciaA: 3 } })
  const desk = await prisma.jobRole.create({ data: { name: '안내', ciaC: 1, ciaI: 1, ciaA: 1 } })
  const org = await prisma.org.create({ data: { name: '운영팀' } })
  const p = (email: string, name: string, jobRoleId: string | null, status: 'ACTIVE' | 'LEFT' = 'ACTIVE') =>
    prisma.person.create({ data: { email, name, jobRoleId, status, orgId: org.id } })
  const key1 = await p('haneul.kim@example.com', '김하늘', ops.id)
  const key2 = await p('seojun.lee@example.com', '이서준', ops.id)
  const exporter = await p('jiwoo.park@example.com', '박지우', desk.id)
  const plain = await p('minseo.choi@example.com', '최민서', desk.id)
  const left = await p('yuna.jung@example.com', '정유나', ops.id, 'LEFT')
  const lockedP = await p('dohyun.kang@example.com', '강도현', desk.id)
  const nb = await prisma.classification.create({ data: { level: 1, name: '노트북', code: 'NB' } })
  await prisma.attrDef.create({ data: { classId: nb.id, key: 'disk_enc', label: '디스크 암호화', type: 'boolean', order: 1 } })
  const mon = await prisma.classification.create({ data: { level: 1, name: '모니터', code: 'MO' } })
  const a = (assetNo: string, name: string, classId: string, holderId: string | null, extra: object = {}) =>
    prisma.asset.create({ data: { assetNo, name, classId, holderId, opStatus: 'IN_USE', ...extra } })
  const nb1 = await a('NB-0001', '김하늘 노트북', nb.id, key1.id)
  const nb2 = await a('NB-0002', '박지우 노트북', nb.id, exporter.id)
  await a('MO-0001', '박지우 모니터', mon.id, exporter.id)
  const nb3 = await a('NB-0003', '최민서 노트북', nb.id, plain.id)
  await a('NB-0004', '공용 노트북', nb.id, null, { sharedOrgId: org.id })
  await a('NB-0005', '정유나 노트북', nb.id, left.id)
  await prisma.asset.create({ data: { assetNo: 'NB-0006', name: '버린 노트북', classId: nb.id, opStatus: 'DISPOSED' } })
  // 내보내기 권한 그룹 — 박지우 계정(personId 로 이음) · 강도현 계정(이메일로 잇지만 로그인 막힘)
  const g = await prisma.permGroup.create({ data: { name: '내보내기 담당' } })
  await prisma.permGroupGrant.create({ data: { groupId: g.id, area: 'export', level: 2 } })
  await prisma.user.create({ data: { id: 'u-exp', name: '박지우', email: 'other@example.com', personId: exporter.id } })
  await prisma.user.create({ data: { id: 'u-lock', name: '강도현', email: 'Dohyun.Kang@example.com' } })
  await prisma.userPermGroup.createMany({ data: [{ userId: 'u-exp', groupId: g.id }, { userId: 'u-lock', groupId: g.id }] })
  await prisma.loginLock.create({ data: { userId: 'u-lock', personId: lockedP.id, reason: 'PERSON_LEFT' } })
  // 조회만 하는 그룹 — 내보내기 권한자가 아니다
  const viewer = await prisma.permGroup.create({ data: { name: '조회' } })
  await prisma.permGroupGrant.create({ data: { groupId: viewer.id, area: 'export', level: 1 } })
  await prisma.user.create({ data: { id: 'u-view', name: '최민서', email: plain.email, personId: plain.id } })
  await prisma.userPermGroup.create({ data: { userId: 'u-view', groupId: viewer.id } })
  return { key1, key2, exporter, plain, nb1, nb2, nb3 }
}

const rowOf = async (c: Ctx = su) => (await listPeriodicChecks(c, NOW)).rows.find((r) => r.task === 'INTERNET_CONTROL_REVIEW')
const noTargetOf = async (c: Ctx = su) => (await listPeriodicChecks(c, NOW)).noTarget.find((r) => r.task === 'INTERNET_CONTROL_REVIEW')
const page = (c: Ctx, mark?: 'internet') => listAssetPage(c, { ...(mark ? { mark } : {}) })

describe('마스킹 없는 내보내기 권한자', () => {
  it('export 수정 그룹 · 최고 관리자 계정에 이어진 재직자만 — 조회 단계 · 로그인 막힘은 빠진다', async () => {
    const { exporter } = await seed()
    expect(await listUnmaskedExporterPersonIds(prisma)).toEqual([exporter.id])
    // 이메일로 잇는 최고 관리자(personId 없음, 대소문자 다름)
    const admin = await prisma.person.create({ data: { email: 'admin.ops@example.com', name: '관리자' } })
    await prisma.user.create({ data: { id: 'u-adm', name: '관리자', email: 'ADMIN.ops@example.com', role: 'SUPERADMIN' } })
    expect((await listUnmaskedExporterPersonIds(prisma)).sort()).toEqual([exporter.id, admin.id].sort())
  })
})

describe('인터넷 접속 통제 확인 줄', () => {
  it('기준이 모두 꺼져 있으면 "대상 없음" 사유 · 표시 칸 값 없음 · 태그 없음', async () => {
    await seed()
    expect(await rowOf()).toBeUndefined()
    expect(await noTargetOf()).toMatchObject({ task: 'INTERNET_CONTROL_REVIEW', reason: 'NONE' })
    expect((await listAssetQueryChoices(su)).internet).toBe(false)
    expect((await page(su)).rows.every((r) => !r.internetTag)).toBe(true)
  })

  it('1등급 직무 — 대상자 2 · 단말 1 · 단말 없음 1, 완료 창 줄은 사용자 이름 · 대상 이유, 펼침 목록은 단말 없는 사람', async () => {
    const { nb1, key2 } = await seed()
    await basis(true, false)
    const row = (await rowOf())!
    expect(row.cycle).toBe('QUARTERLY')
    expect(row.internetLine).toEqual({ people: 2, devices: 1, noDevice: 1, missing: [{ personId: key2.id, name: '이서준', org: '운영팀', reason: '1등급 직무' }] })
    expect(row.items).toEqual([{ assetId: nb1.id, assetNo: 'NB-0001', name: '김하늘 노트북', kind: '1등급 직무', user: '김하늘' }])
  })

  it('펼침 목록(13-358) — 조직 순(조직 없음은 끝) → 이름 순, 대상 이유는 기준을 합친 글. 0명이면 빈 목록', async () => {
    const { nb1, key2 } = await seed()
    await basis(true, true)
    const a = await prisma.org.create({ data: { name: '가팀' } })
    const ops = (await prisma.jobRole.findFirst({ where: { name: '서버 운영' } }))!
    const x = await prisma.person.create({ data: { email: 'x@example.com', name: '하민준', jobRoleId: ops.id, orgId: a.id } })
    const y = await prisma.person.create({ data: { email: 'y@example.com', name: '가나다', jobRoleId: ops.id } })
    const z = await prisma.person.create({ data: { email: 'z@example.com', name: '고은비', jobRoleId: ops.id, orgId: a.id } })
    // 박지우는 1등급 직무 + 내보내기 권한 — 노트북을 반납하면 단말 없음에 두 이유로
    const exp = (await prisma.person.findFirst({ where: { name: '박지우' } }))!
    await prisma.person.update({ where: { id: exp.id }, data: { jobRoleId: ops.id } })
    await prisma.asset.updateMany({ where: { holderId: exp.id }, data: { holderId: null } })
    const line = (await rowOf())!.internetLine!
    expect(line.noDevice).toBe(5)
    expect(line.missing.map((p) => [p.name, p.org, p.reason])).toEqual([
      ['고은비', '가팀', '1등급 직무'], ['하민준', '가팀', '1등급 직무'],
      ['박지우', '운영팀', '1등급 직무 · 내보내기 권한'], ['이서준', '운영팀', '1등급 직무'],
      ['가나다', null, '1등급 직무'],
    ])
    expect(line.missing.map((p) => p.personId)).toEqual([z.id, x.id, exp.id, key2.id, y.id])
    // 모두 단말을 받으면 0명 — 목록을 읽지 않는다
    const nb = (await prisma.classification.findFirst({ where: { code: 'NB' } }))!
    let n = 10
    for (const id of [z.id, x.id, exp.id, key2.id, y.id]) await prisma.asset.create({ data: { assetNo: `NB-00${n++}`, name: '새 노트북', classId: nb.id, holderId: id, opStatus: 'IN_USE' } })
    expect((await rowOf())!.internetLine).toMatchObject({ noDevice: 0, missing: [] })
    expect(nb1).toBeTruthy()
  })

  it('둘 다 켜면 합친다 — 모니터 · 공용 · 퇴사자 · 폐기는 대상이 아니다. 태그 · 필터 · 상세가 같은 판정', async () => {
    const { nb1, nb2, nb3 } = await seed()
    await basis(true, true)
    expect((await rowOf())!.internetLine).toMatchObject({ people: 3, devices: 2, noDevice: 1 })
    expect((await listAssetQueryChoices(su)).internet).toBe(true)
    const all = await page(su)
    const tagged = all.rows.filter((r) => r.internetTag).map((r) => r.assetNo)
    expect(tagged).toEqual(['NB-0001', 'NB-0002'])
    expect(all.rows.find((r) => r.id === nb2.id)!.internetTag).toEqual({ title: '내보내기 권한', issue: false })
    expect((await page(su, 'internet')).rows.map((r) => r.assetNo)).toEqual(['NB-0001', 'NB-0002'])
    expect((await getAsset(su, nb1.id)).internetTag).toEqual({ title: '1등급 직무', issue: false })
    expect((await getAsset(su, nb3.id)).internetTag).toBeUndefined()
  })

  it('완료 — 대상 단말을 다시 읽어 맞추고, 이상 있음 단말은 다음 완료까지 주황. 사용자 이름은 남기지 않는다', async () => {
    const { nb1, nb2 } = await seed()
    await basis(true, true)
    const period = (await rowOf())!.period
    // 화면이 보낸 줄이 다르면 거절
    await expect(createPeriodicCheck(su, { task: 'INTERNET_CONTROL_REVIEW', period, result: 'OK', memo: '', items: [{ assetId: nb1.id, result: 'OK', memo: '' }] }, NOW))
      .rejects.toThrow(Conflict)
    await createPeriodicCheck(su, {
      task: 'INTERNET_CONTROL_REVIEW', period, result: 'ISSUE', memo: '차단 정책 빠짐',
      items: [{ assetId: nb1.id, result: 'OK', memo: '' }, { assetId: nb2.id, result: 'ISSUE', memo: '차단 정책 빠짐' }],
    }, NOW)
    const saved = await prisma.periodicCheck.findFirstOrThrow({ where: { task: 'INTERNET_CONTROL_REVIEW', period } })
    expect(saved.counts).toEqual({ people: 3, devices: 2, noDevice: 1 })
    expect(saved.items).toEqual([
      { assetId: nb1.id, assetNo: 'NB-0001', name: '김하늘 노트북', kind: '1등급 직무', result: 'OK', memo: null },
      { assetId: nb2.id, assetNo: 'NB-0002', name: '박지우 노트북', kind: '내보내기 권한', result: 'ISSUE', memo: '차단 정책 빠짐' },
    ])
    expect(JSON.stringify(saved.items)).not.toContain('박지우"')
    const rows = (await page(su)).rows
    expect(rows.find((r) => r.id === nb2.id)!.internetTag).toEqual({ title: '내보내기 권한', issue: true })
    expect(rows.find((r) => r.id === nb1.id)!.internetTag).toEqual({ title: '1등급 직무', issue: false })
  })

  it('반납 · 퇴사면 바로 풀린다(저장하지 않는다)', async () => {
    const { key1, nb1 } = await seed()
    await basis(true, false)
    await prisma.asset.update({ where: { id: nb1.id }, data: { holderId: null } })
    expect((await rowOf())!.internetLine).toMatchObject({ people: 2, devices: 0, noDevice: 2 })
    await prisma.asset.update({ where: { id: nb1.id }, data: { holderId: key1.id } })
    await prisma.person.update({ where: { id: key1.id }, data: { status: 'LEFT' } })
    expect((await rowOf())!.internetLine).toMatchObject({ people: 1, devices: 0, noDevice: 1 })
    expect((await page(su)).rows.every((r) => !r.internetTag)).toBe(true)
  })

  it('사용자가 숨긴 사람에게는 태그 · 표시 칸 값이 없고 mark=internet 을 받지 않는다', async () => {
    await seed()
    await basis(true, true)
    const viewer: Ctx = { ...asUser('u-v'), features: ON, perms: NO_PERMS, visibility: { 'asset.holder': { general: false, manager: false } } }
    expect((await listAssetQueryChoices(viewer)).internet).toBe(false)
    expect((await page(viewer)).rows.every((r) => !r.internetTag)).toBe(true)
    expect((await page(viewer, 'internet')).total).toBe((await page(viewer)).total)
  })

  it('기능이 꺼지면 줄 · 태그 · 필터 · 설정 구획이 없다', async () => {
    await seed()
    await basis(true, true)
    await featuresOn(DEFAULT_ON)
    expect(await rowOf(off)).toBeUndefined()
    expect((await listAssetQueryChoices(off)).internet).toBe(false)
    expect((await page(off)).rows.every((r) => !r.internetTag)).toBe(true)
    expect(await getInternetControlSummary(off)).toBeNull()
  })
})

describe('대상 기준 설정', () => {
  it('자동값은 꺼진 기준도 센다 — 숫자만', async () => {
    await seed()
    expect(await getInternetControlSummary(su)).toEqual({
      basis: { keyRoles: false, exporters: false },
      keyRoles: { people: 2, devices: 1 },
      exporters: { people: 1, devices: 1 },
    })
  })

  it('접속 보안 수정만 · 기능 켜짐만 바꾼다. 사유 필수, 같은 값이면 남기지 않고, 바꾸면 이전 → 이후를 남긴다', async () => {
    const reader: Ctx = { ...asUser('u-r'), features: ON, perms: { ...NO_PERMS, access_security: 1 } }
    await expect(updateInternetControl(reader, { keyRoles: true, exporters: false, reason: '심사 대비' })).rejects.toThrow(NotFound)
    await expect(updateInternetControl(off, { keyRoles: true, exporters: false, reason: '심사 대비' })).rejects.toThrow(NotFound)
    await expect(updateInternetControl(su, { keyRoles: true, exporters: false, reason: '  ' })).rejects.toThrow(Invalid)
    await expect(updateInternetControl(su, { keyRoles: true, exporters: false, reason: 'x'.repeat(201) })).rejects.toThrow(Invalid)
    expect(await updateInternetControl(su, { keyRoles: false, exporters: false, reason: '그대로' })).toEqual({ changed: 0 })
    expect(await prisma.changeLog.count()).toBe(0)
    expect(await updateInternetControl(su, { keyRoles: true, exporters: false, reason: '심사 대비' })).toEqual({ changed: 1 })
    expect(await internetControlBasis()).toEqual({ keyRoles: true, exporters: false })
    const log = await prisma.changeLog.findFirstOrThrow({ where: { entityId: 'internetControl' } })
    expect(log).toMatchObject({ type: 'SETTING_UPDATE', action: 'UPDATE', entity: 'app_setting' })
    expect(log.before).toEqual({ internetControlKeyRoles: false, internetControlExporters: false })
    expect(log.after).toEqual({ internetControlKeyRoles: true, internetControlExporters: false, reason: '심사 대비' })
    // 읽기 전용(조회만)도 자동값은 본다
    expect(await getInternetControlSummary(reader)).not.toBeNull()
  })
})
