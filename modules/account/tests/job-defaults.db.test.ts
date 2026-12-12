// 직무 기본 라이선스와 자동 요청 · 임직원 상세의 라이선스(단계 U-8, 03-decisions 7-9, 03-flows 21, 05-questions U8-1 ~ U8-4).
// DB 를 쓰는 테스트다. 테스트는 층 검사의 예외라 밑자료를 prisma 와 아래 층 모듈의 service 로 직접 만든다.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb as clean } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { Forbidden, Invalid } from '@/core/domain/errors'
import { createJobRole, createPerson, updatePerson } from '@/modules/directory/service'
import { createContract } from '@/modules/cost/service'
import {
  assignAccount, countPersonLicenses, createAccountRequest, createSoftware, getJobDefaultRequests, getJobDefaults, getPersonLicenses, getRequestBox,
  handleAccountRequest, listJobDefaultChoices, runJobDefaultRequests, updateJobDefaultRequests, updateJobDefaults,
} from '../service'
import { OLD_ADMIN, asCtx, asUser } from '@/tests/ctx'

const admin: Ctx = asCtx('u-admin', OLD_ADMIN)
const DAY = 24 * 60 * 60 * 1000

beforeEach(clean)
afterAll(async () => { await clean(); await prisma.$disconnect() })

/** 자동 요청을 켠 시각을 정한다(관리자 설정 › 라이선스) — 비우면 꺼짐 */
const switchOn = (from: Date | null) =>
  prisma.appSetting.upsert({ where: { id: 1 }, create: { jobDefaultRequestsFrom: from }, update: { jobDefaultRequestsFrom: from } })

async function software(name: string, plans: string[], companyWide = false) {
  const { id } = await createSoftware(admin, { name, vendor: null, type: 'SAAS', note: null, companyWide })
  // 이름 있는 플랜을 둘 때는 기본 플랜을 걷는다 — 화면의 플랜 추가(createPlan)가 하는 것과 같다(03-decisions 13-123, 리뷰 R-38)
  if (plans.length > 0) await prisma.licensePlan.deleteMany({ where: { softwareId: id, isDefault: true } })
  const made = []
  for (const [i, p] of plans.entries()) {
    made.push(await prisma.licensePlan.create({ data: { softwareId: id, name: p, seatTotal: 10, order: i } }))
  }
  return { id, plans: made }
}

/** 디자이너(Sketchline 첫 플랜 · Pixelwave Studio) · 개발자(Repoforge) · 전사 공통 Talkbase · 직무와 상관없는 Notewell */
async function world() {
  const designer = await prisma.jobRole.create({ data: { name: '디자이너' } })
  const dev = await prisma.jobRole.create({ data: { name: '개발자' } })
  const sketchline = await software('Sketchline', ['Professional', '보기 전용'])
  const pixelwave = await software('Pixelwave Studio', ['Pro'])
  const repoforge = await software('Repoforge', ['Team'])
  const talkbase = await software('Talkbase', ['Business+'], true)
  const notewell = await software('Notewell', ['Plus'])
  await updateJobDefaults(admin, { jobRoleId: designer.id, items: [{ softwareId: sketchline.id, planId: null }, { softwareId: pixelwave.id, planId: pixelwave.plans[0]!.id }] })
  await updateJobDefaults(admin, { jobRoleId: dev.id, items: [{ softwareId: repoforge.id, planId: null }] })
  return { designer, dev, sketchline, pixelwave, repoforge, talkbase, notewell }
}

async function hire(name: string, jobRoleId: string | null) {
  return createPerson(admin, { email: `${name}@u8.test`, name, orgId: null, jobRoleId })
}

const jobRequests = (personId: string) => prisma.accountRequest.findMany({
  where: { personId, source: 'JOB_DEFAULT' }, include: { software: { select: { name: true } } }, orderBy: { requestedAt: 'asc' },
})

describe('직무 기본 라이선스 자동 요청 — 완료 조건(step-U U-8)', () => {
  it('디자이너로 입사 등록하면 다음 실행에 기본 라이선스 수만큼 요청이 생기고, 두 번 돌려도 늘지 않는다', async () => {
    const w = await world()
    await switchOn(new Date(Date.now() - DAY))
    const p = await hire('김지원', w.designer.id)
    expect((await runJobDefaultRequests()).created).toBe(2)
    const rows = await jobRequests(p.id)
    expect(rows.map((r) => [r.software.name, r.status, r.kind]).sort()).toEqual([['Pixelwave Studio', 'PENDING', 'ASSIGN'], ['Sketchline', 'PENDING', 'ASSIGN']])
    // 플랜을 비워 둔 Sketchline 은 첫 플랜, 요청한 사람은 비어 있고 그때의 직무가 남는다
    const fig = rows.find((r) => r.software.name === 'Sketchline')!
    expect(fig.planId).toBe(w.sketchline.plans[0]!.id)
    expect(fig.requestedBy).toBeNull()
    expect(fig.jobRoleId).toBe(w.designer.id)
    const log = await prisma.changeLog.findFirstOrThrow({ where: { entityId: fig.id, type: 'ACCOUNT_REQUEST_CREATE' } })
    expect(log.source).toBe('system')

    expect((await runJobDefaultRequests()).created).toBe(0)
    expect(await jobRequests(p.id)).toHaveLength(2)
  })

  it('거절한 뒤에도 다시 생기지 않는다 · 이미 계정이 있는 소프트웨어는 건너뛴다', async () => {
    const w = await world()
    await switchOn(new Date(Date.now() - DAY))
    const p = await hire('이서연', w.designer.id)
    await assignAccount(admin, {
      softwareId: w.pixelwave.id, planId: w.pixelwave.plans[0]!.id, personId: p.id, isAdmin: false, consumesSeat: true,
      isShared: false, sharedAccountResponsibleId: null, loginId: null,
    })
    await runJobDefaultRequests()
    const rows = await jobRequests(p.id)
    expect(rows.map((r) => r.software.name)).toEqual(['Sketchline'])
    await handleAccountRequest(admin, { id: rows[0]!.id, action: 'REJECT', note: '보기 전용으로 충분' })
    expect((await runJobDefaultRequests()).created).toBe(0)
    expect((await jobRequests(p.id)).map((r) => r.status)).toEqual(['REJECTED'])
  })

  it('대기 중에 퇴사하면 CANCELLED — 휴직은 그대로 둔다', async () => {
    const w = await world()
    await switchOn(new Date(Date.now() - DAY))
    const left = await hire('박민수', w.designer.id)
    const leave = await hire('최유나', w.dev.id)
    await runJobDefaultRequests()
    await prisma.person.update({ where: { id: left.id }, data: { status: 'LEFT' } })
    await prisma.person.update({ where: { id: leave.id }, data: { status: 'ON_LEAVE' } })
    expect((await runJobDefaultRequests()).cancelled).toBe(2)
    expect((await jobRequests(left.id)).map((r) => r.status)).toEqual(['CANCELLED', 'CANCELLED'])
    expect((await jobRequests(leave.id)).map((r) => r.status)).toEqual(['PENDING'])
    const log = await prisma.changeLog.findFirstOrThrow({ where: { type: 'ACCOUNT_REQUEST_CANCEL', entityId: (await jobRequests(left.id))[0]!.id } })
    expect((log.after as { reason: string }).reason).toBe('퇴사')
  })

  it('8일 전에 직무가 정해진 사람에게는 만들지 않는다 · 켠 시각보다 먼저 정해진 사람도 · 꺼져 있으면 아무것도', async () => {
    const w = await world()
    const old = await hire('정하늘', w.designer.id)
    await prisma.person.update({ where: { id: old.id }, data: { jobAssignedAt: new Date(Date.now() - 8 * DAY) } })
    const before = await hire('한겨울', w.designer.id)
    await prisma.person.update({ where: { id: before.id }, data: { jobAssignedAt: new Date(Date.now() - 2 * DAY) } })

    await switchOn(null)
    expect(await runJobDefaultRequests()).toEqual({ cancelled: 0, created: 0, on: false })
    await switchOn(new Date(Date.now() - 30 * DAY))
    await runJobDefaultRequests()
    expect(await jobRequests(old.id)).toHaveLength(0) // 7일 밖
    expect(await jobRequests(before.id)).toHaveLength(2)

    await prisma.accountRequest.deleteMany()
    await switchOn(new Date(Date.now() - DAY))
    await runJobDefaultRequests()
    expect(await jobRequests(before.id)).toHaveLength(0) // 켠 시각보다 먼저 직무가 정해졌다
  })

  it('직무가 바뀌면 이전 직무의 대기 요청을 거두고 새 직무 것을 만든다 — A → B → A 로 돌아오면 다시 만든다', async () => {
    const w = await world()
    await switchOn(new Date(Date.now() - DAY))
    const p = await hire('오세훈', w.designer.id)
    await runJobDefaultRequests()
    let person = await prisma.person.findUniqueOrThrow({ where: { id: p.id } })
    await updatePerson(admin, { id: p.id, version: person.version, jobRoleId: w.dev.id })
    const r1 = await runJobDefaultRequests()
    expect(r1).toMatchObject({ cancelled: 2, created: 1 })
    expect((await jobRequests(p.id)).filter((r) => r.status === 'PENDING').map((r) => r.software.name)).toEqual(['Repoforge'])

    person = await prisma.person.findUniqueOrThrow({ where: { id: p.id } })
    await updatePerson(admin, { id: p.id, version: person.version, jobRoleId: w.designer.id })
    await runJobDefaultRequests()
    const pending = (await jobRequests(p.id)).filter((r) => r.status === 'PENDING').map((r) => r.software.name).sort()
    expect(pending).toEqual(['Pixelwave Studio', 'Sketchline'])
  })

  it('두 직무가 같은 소프트웨어를 기본으로 가지면 정리가 먼저라 새 직무의 요청이 만들어진다', async () => {
    const w = await world()
    await updateJobDefaults(admin, { jobRoleId: w.dev.id, items: [{ softwareId: w.sketchline.id, planId: w.sketchline.plans[1]!.id }] })
    await switchOn(new Date(Date.now() - DAY))
    const p = await hire('유다은', w.designer.id)
    await runJobDefaultRequests()
    const person = await prisma.person.findUniqueOrThrow({ where: { id: p.id } })
    await updatePerson(admin, { id: p.id, version: person.version, jobRoleId: w.dev.id })
    await runJobDefaultRequests()
    const sketchline = (await jobRequests(p.id)).filter((r) => r.software.name === 'Sketchline')
    expect(sketchline.map((r) => [r.jobRoleId === w.dev.id ? 'dev' : 'designer', r.status])).toEqual([['designer', 'CANCELLED'], ['dev', 'PENDING']])
  })
})

describe('다른 길로 계정이 생기면 대기 할당 요청을 거둔다(05-questions U8-2 (가))', () => {
  it('직무 기본 요청은 거두고, 다른 플랜을 달라는 본인 요청은 남긴다', async () => {
    const w = await world()
    await switchOn(new Date(Date.now() - DAY))
    const p = await hire('서지우', w.designer.id)
    await runJobDefaultRequests()
    // Sketchline 직무 기본 요청은 거절하고, 본인이 다른 플랜(보기 전용)을 요청한다
    const fig = (await jobRequests(p.id)).find((r) => r.software.name === 'Sketchline')!
    await handleAccountRequest(admin, { id: fig.id, action: 'REJECT', note: null })
    const me = asUser('u-seo', p.id)
    await createAccountRequest(me, { softwareId: w.sketchline.id, kind: 'ASSIGN', planId: w.sketchline.plans[1]!.id, reason: null })

    // 부여 묶음으로 Pixelwave · Sketchline Professional 을 바로 준다
    for (const [sw, plan] of [[w.pixelwave.id, w.pixelwave.plans[0]!.id], [w.sketchline.id, w.sketchline.plans[0]!.id]] as const) {
      await assignAccount(admin, {
        softwareId: sw, planId: plan, personId: p.id, isAdmin: false, consumesSeat: true, isShared: false, sharedAccountResponsibleId: null, loginId: null,
      })
    }
    const all = await prisma.accountRequest.findMany({ where: { personId: p.id }, include: { software: { select: { name: true } } } })
    expect(all.find((r) => r.software.name === 'Pixelwave Studio')!.status).toBe('CANCELLED')
    expect(all.find((r) => r.source === 'SELF')!.status).toBe('PENDING')
    const log = await prisma.changeLog.findFirstOrThrow({
      where: { type: 'ACCOUNT_REQUEST_CANCEL', entityId: all.find((r) => r.software.name === 'Pixelwave Studio')!.id },
    })
    expect((log.after as { reason: string }).reason).toBe('계정 생김')
  })

  it('요청을 처리해 만든 계정은 그 요청을 DONE 으로 남긴다', async () => {
    const w = await world()
    await switchOn(new Date(Date.now() - DAY))
    const p = await hire('남궁민', w.dev.id)
    await runJobDefaultRequests()
    const [req] = await jobRequests(p.id)
    await handleAccountRequest(admin, { id: req!.id, action: 'APPROVE' })
    expect((await prisma.accountRequest.findUniqueOrThrow({ where: { id: req!.id } })).status).toBe('DONE')
  })
})

describe('직무 기본 라이선스 편집 · 관리자 설정 › 라이선스', () => {
  it('편집은 job_grade 수정 — 전사 공통 · 다른 소프트웨어의 플랜은 막고, 이력은 JOB_DEFAULT_UPDATE, 같으면 남기지 않는다', async () => {
    const w = await world()
    await expect(updateJobDefaults(asUser('u-user'), { jobRoleId: w.dev.id, items: [] })).rejects.toBeInstanceOf(Forbidden)
    await expect(updateJobDefaults(admin, { jobRoleId: w.dev.id, items: [{ softwareId: w.talkbase.id, planId: null }] }))
      .rejects.toBeInstanceOf(Invalid)
    await expect(updateJobDefaults(admin, { jobRoleId: w.dev.id, items: [{ softwareId: w.repoforge.id, planId: w.sketchline.plans[0]!.id }] }))
      .rejects.toThrow()
    expect(await updateJobDefaults(admin, { jobRoleId: w.dev.id, items: [{ softwareId: w.repoforge.id, planId: null }] })).toEqual({ changed: false })
    expect(await prisma.changeLog.count({ where: { type: 'JOB_DEFAULT_UPDATE', entityId: w.dev.id } })).toBe(1)

    const d = await getJobDefaults(asUser('u-user'), w.designer.id)
    expect(d.canEdit).toBe(false)
    expect(d.choices).toEqual([])
    expect(d.lines.map((l) => l.softwareName).sort()).toEqual(['Pixelwave Studio', 'Sketchline'])
    // 전사 공통도 목록에 있되 고를 수 없게 알린다(03-decisions 13-92 — 예전에는 목록에서 빠졌다). 저장은 위에서 막혔다
    const e = await getJobDefaults(admin, w.designer.id)
    expect(e.choices.find((c) => c.name === 'Talkbase')).toMatchObject({ companyWide: true })
    expect(e.choices.filter((c) => c.companyWide).map((c) => c.name)).toEqual(['Talkbase'])
  })

  it('자동 요청 켜기 · 끄기는 software 수정 — 켠 시각을 다시 밀지 않고, 바꾼 것만 SETTING_UPDATE', async () => {
    await expect(getJobDefaultRequests(asUser('u-user'))).rejects.toBeInstanceOf(Forbidden)
    expect(await getJobDefaultRequests(admin)).toEqual({ on: false, from: null })
    const on = await updateJobDefaultRequests(admin, true)
    expect(on.on).toBe(true)
    expect(await updateJobDefaultRequests(admin, true)).toEqual(on)
    expect((await updateJobDefaultRequests(admin, false)).on).toBe(false)
    expect(await prisma.changeLog.count({ where: { type: 'SETTING_UPDATE', entityId: 'jobDefaultRequestsFrom' } })).toBe(2)
  })
})

describe('임직원 상세의 라이선스 — 부여 근거와 공개 범위(05-questions U8-1 · U8-4)', () => {
  async function designerWithAccounts() {
    const w = await world()
    const p = await hire('김지원', w.designer.id)
    for (const s of [w.sketchline, w.talkbase, w.notewell]) {
      await assignAccount(admin, {
        softwareId: s.id, planId: s.plans[0]!.id, personId: p.id, isAdmin: false, consumesSeat: true, isShared: false,
        sharedAccountResponsibleId: null, loginId: null,
      })
    }
    return { ...w, p }
  }

  it('부여 근거는 지금 직무의 기본 → 전사 공통 → 개별 부여, 부여 묶음은 직무 기본을 미리 고른다', async () => {
    const w = await designerWithAccounts()
    const d = (await getPersonLicenses(admin, w.p.id))!
    expect(Object.fromEntries(d.rows.map((r) => [r.softwareName, r.basis]))).toEqual({ Sketchline: 'JOB', Talkbase: 'COMPANY', Notewell: 'INDIVIDUAL' })
    expect(d.job).toEqual({ id: w.designer.id, name: '디자이너' })
    expect(d.jobHasDefaults).toBe(true)
    expect(d.grant!.defaults).toEqual({ [w.sketchline.id]: w.sketchline.plans[0]!.id, [w.pixelwave.id]: w.pixelwave.plans[0]!.id })
    expect(d.grant!.hasAccountIn.sort()).toEqual([w.sketchline.id, w.talkbase.id, w.notewell.id].sort())
  })

  it('부여 묶음의 플랜에 쓰는 좌석 · 상한이 실린다 — 시트 상한 줄이 미리 판정한다(03-decisions 13-223, 리뷰 R-48 · R-123)', async () => {
    const w = await designerWithAccounts()
    const d = (await getPersonLicenses(admin, w.p.id))!
    for (const s of d.grant!.software) {
      for (const p of s.plans) {
        const row = await prisma.licensePlan.findUniqueOrThrow({ where: { id: p.id } })
        const used = await prisma.softwareAccount.count({ where: { planId: p.id, consumesSeat: true, status: { not: 'RELEASED' } } })
        expect([p.used, p.seatTotal]).toEqual([used, row.seatTotal])
        // 빈 좌석은 같은 수에서 나온다 — 상한이 없으면 null
        expect(p.free).toBe(row.seatTotal === null ? null : Math.max(0, row.seatTotal - used))
      }
    }
    expect(d.grant!.software.flatMap((s) => s.plans).length).toBeGreaterThan(0)
  })

  it('일반 사용자에게 남의 라이선스 조각은 없다 — 본인은 보이고, 관리 책임자는 맡은 소프트웨어만', async () => {
    const w = await designerWithAccounts()
    expect(await getPersonLicenses(asUser('u-user'), w.p.id)).toBeNull()
    const own = (await getPersonLicenses(asUser('u-kim', w.p.id), w.p.id))!
    expect(own.rows).toHaveLength(3)
    expect(own.grant).toBeNull()
    const mgr = await hire('관리자', null)
    await prisma.software.update({ where: { id: w.notewell.id }, data: { managerId: mgr.id } })
    const m = (await getPersonLicenses(asUser('u-mgr', mgr.id), w.p.id))!
    expect(m.rows.map((r) => [r.softwareName, r.canRelease])).toEqual([['Notewell', true]])
    // 탭 "계정 · 라이선스 n" 의 건수는 조각과 같은 판정 — 보유 계정 줄 수, 조각이 없을 사람에게는 null(03-decisions 13-22)
    expect(await countPersonLicenses(admin, w.p.id)).toBe(3)
    expect(await countPersonLicenses(asUser('u-user'), w.p.id)).toBeNull()
    expect(await countPersonLicenses(asUser('u-kim', w.p.id), w.p.id)).toBe(3)
    expect(await countPersonLicenses(asUser('u-mgr', mgr.id), w.p.id)).toBe(1)
    // 직무 · 보안 등급(person.job)이 숨김이면 직무 이름이 없다 — 부여 근거는 "직무 기본" 으로 적는다
    expect(m.job).toEqual({ id: w.designer.id })
  })

  it('퇴사자에게는 부여 묶음이 없다', async () => {
    const w = await designerWithAccounts()
    await prisma.person.update({ where: { id: w.p.id }, data: { status: 'LEFT' } })
    expect((await getPersonLicenses(admin, w.p.id))!.grant).toBeNull()
  })

  it('소프트웨어 상세 처리 대기 상자 — 직무 기본 · 자동 꼬리표와 직무 지정일, 직무가 숨김인 관리 책임자에게는 직무 없이', async () => {
    const w = await world()
    await switchOn(new Date(Date.now() - DAY))
    const p = await hire('류나래', w.dev.id)
    await runJobDefaultRequests()
    const box = await getRequestBox(admin, w.repoforge.id)
    expect(box.pending).toHaveLength(1)
    expect(box.pending[0]).toMatchObject({ source: 'JOB_DEFAULT', job: { name: '개발자' } })
    expect(box.pending[0]!.job!.assignedOn).toMatch(/^\d{4}-\d\d-\d\d$/)
    const mgr = await hire('깃관리', null)
    await prisma.software.update({ where: { id: w.repoforge.id }, data: { managerId: mgr.id } })
    const mbox = await getRequestBox(asUser('u-git', mgr.id), w.repoforge.id)
    expect(mbox.pending[0]!.source).toBe('JOB_DEFAULT')
    expect('job' in mbox.pending[0]!).toBe(false)
    void p
  })
})

describe('기본 라이선스 고를 거리 — 등록된 소프트웨어 전부(03-decisions 13-59 · 13-92, 리뷰 R-42)', () => {
  it('계약이 없는 Sketchline 도 플랜까지 오고, 계약이 있는 Pixelwave 와 같다 — 전사 공통은 표시를 달고 온다', async () => {
    const sketchline = await software('Sketchline', ['Professional', '보기 전용'])
    const pixelwave = await software('Pixelwave Studio', ['All Apps'])
    await software('Talkbase', ['Business+'], true)
    await createContract(admin, {
      name: 'Pixelwave 연간', vendor: null, cycle: 'ANNUAL', amount: '1200000', currency: 'KRW', startDate: '2026-01-01', endDate: '2026-12-31',
      renewDate: null, autoRenew: false, softwareIds: [pixelwave.id],
    })
    expect(await prisma.contractTarget.count({ where: { softwareId: sketchline.id } })).toBe(0)
    const choices = await listJobDefaultChoices(admin)
    expect(choices.map((c) => [c.name, c.companyWide, c.plans.map((p) => p.name)])).toEqual([
      ['Pixelwave Studio', false, ['All Apps']],
      ['Sketchline', false, ['Professional', '보기 전용']],
      ['Talkbase', true, ['Business+']],
    ])
  })

  it('고를 거리는 고칠 수 있는 사람(job_grade 수정)에게만', async () => {
    await expect(listJobDefaultChoices(asUser('u-user'))).rejects.toBeInstanceOf(Forbidden)
    await expect(listJobDefaultChoices(asCtx('u-sw', { software: 3 }))).rejects.toBeInstanceOf(Forbidden)
  })
})

describe('직무 추가와 기본 라이선스를 한 트랜잭션으로 — core 갈고리 onCreate.job_role(03-decisions 13-93, 리뷰 R-42)', () => {
  const role = (name: string) => prisma.jobRole.findFirst({ where: { name } })
  const logs = (type: string) => prisma.changeLog.findMany({ where: { type }, orderBy: { at: 'asc' } })

  it('고른 기본 라이선스가 직무와 함께 만들어지고, ROLE_CREATE · JOB_DEFAULT_UPDATE 두 이력이 남는다', async () => {
    const sketchline = await software('Sketchline', ['Professional', '보기 전용'])
    const pixelwave = await software('Pixelwave Studio', ['All Apps'])
    await createJobRole(admin, {
      name: '프로덕트 디자이너', cia: { c: 2, i: 2, a: 2 },
      extra: { account: [{ softwareId: sketchline.id, planId: sketchline.plans[1]!.id }, { softwareId: pixelwave.id, planId: null }] },
    })
    const r = (await role('프로덕트 디자이너'))!
    const rows = await prisma.jobDefaultPlan.findMany({ where: { jobRoleId: r.id }, orderBy: { softwareId: 'asc' } })
    expect(rows.map((x) => [x.softwareId, x.planId]).sort()).toEqual([[pixelwave.id, null], [sketchline.id, sketchline.plans[1]!.id]].sort())
    expect((await logs('ROLE_CREATE')).map((l) => l.entityId)).toEqual([r.id])
    const d = await logs('JOB_DEFAULT_UPDATE')
    expect(d.map((l) => [l.entityId, l.label])).toEqual([[r.id, '프로덕트 디자이너']])
    expect((d[0]!.before as { items: unknown[] }).items).toEqual([])
    // 직무 화면의 기본 라이선스 칸이 같은 것을 보인다
    expect((await getJobDefaults(admin, r.id)).lines.map((l) => l.softwareName).sort()).toEqual(['Pixelwave Studio', 'Sketchline'])
  })

  it('고른 것이 없으면(빈 목록 · 값 없음) 직무만 만들고 기본 라이선스 이력은 없다', async () => {
    await createJobRole(admin, { name: '빈 목록', cia: { c: 1, i: 1, a: 1 }, extra: { account: [] } })
    await createJobRole(admin, { name: '값 없음', cia: { c: 1, i: 1, a: 1 } })
    expect(await role('빈 목록')).not.toBeNull()
    expect(await role('값 없음')).not.toBeNull()
    expect(await prisma.jobDefaultPlan.count()).toBe(0)
    expect(await logs('JOB_DEFAULT_UPDATE')).toEqual([])
  })

  it('하나라도 막히면 직무도 이력도 남지 않는다 — 전사 공통 · 다른 소프트웨어의 플랜 · 없는 소프트웨어 · 같은 소프트웨어 두 번', async () => {
    const sketchline = await software('Sketchline', ['Professional'])
    const talkbase = await software('Talkbase', ['Business+'], true)
    const pixelwave = await software('Pixelwave Studio', ['All Apps'])
    const cases: [string, unknown][] = [
      ['전사 공통', [{ softwareId: sketchline.id, planId: null }, { softwareId: talkbase.id, planId: null }]],
      ['남의 플랜', [{ softwareId: sketchline.id, planId: pixelwave.plans[0]!.id }]],
      ['없는 것', [{ softwareId: '00000000-0000-4000-8000-000000000000', planId: null }]],
      ['두 번', [{ softwareId: sketchline.id, planId: null }, { softwareId: sketchline.id, planId: null }]],
    ]
    for (const [name, items] of cases) {
      await expect(createJobRole(admin, { name, cia: { c: 1, i: 1, a: 1 }, extra: { account: items } }), name).rejects.toThrow()
      expect(await role(name), name).toBeNull()
    }
    expect(await prisma.jobRole.count()).toBe(0)
    expect(await prisma.jobDefaultPlan.count()).toBe(0)
    expect(await prisma.changeLog.count({ where: { type: { in: ['ROLE_CREATE', 'JOB_DEFAULT_UPDATE'] } } })).toBe(0)
  })

  it('모양이 틀린 값 · 받을 곳이 없는 모듈 몫 · 등록된 소프트웨어보다 많은 줄은 막는다(Invalid) — 직무가 남지 않는다', async () => {
    const sketchline = await software('Sketchline', ['Professional'])
    const bad: [string, unknown][] = [
      ['문자열', { account: 'Sketchline' }],
      ['열쇠가 더 있음', { account: [{ softwareId: sketchline.id, planId: null, isAdmin: true }] }],
      ['uuid 아님', { account: [{ softwareId: 'sketchline', planId: null }] }],
      ['모르는 모듈', { cost: [{ softwareId: sketchline.id }] }],
      ['목록이 아님', ['account']],
      ['등록보다 많음', { account: [{ softwareId: sketchline.id, planId: null }, { softwareId: '00000000-0000-4000-8000-000000000001', planId: null }] }],
    ]
    for (const [name, extra] of bad) {
      await expect(createJobRole(admin, { name, cia: { c: 1, i: 1, a: 1 }, extra }), name).rejects.toBeInstanceOf(Invalid)
      expect(await role(name), name).toBeNull()
    }
  })

  it('extra 는 쓰기 통로가 아니다 — 직무를 만들 권한(job_grade 수정)이 없으면 extra 를 실어도 아무것도 만들어지지 않는다', async () => {
    const sketchline = await software('Sketchline', ['Professional'])
    await expect(createJobRole(asCtx('u-sw', { software: 3, directory: 3 }), {
      name: '권한 없음', cia: { c: 1, i: 1, a: 1 }, extra: { account: [{ softwareId: sketchline.id, planId: null }] },
    })).rejects.toBeInstanceOf(Forbidden)
    expect(await role('권한 없음')).toBeNull()
    expect(await prisma.jobDefaultPlan.count()).toBe(0)
  })

  it('갈고리도 권한을 다시 본다 — 만드는 쪽의 검사를 지나지 않고 불려도 job_grade 수정이 없으면 Forbidden', async () => {
    const sketchline = await software('Sketchline', ['Professional'])
    const r = await prisma.jobRole.create({ data: { name: '직접 부름' } })
    const { onJobRoleCreate } = await import('../hooks')
    await expect(prisma.$transaction((tx) => onJobRoleCreate(tx, asCtx('u-sw', { software: 3, directory: 3 }), r.id, [{ softwareId: sketchline.id, planId: null }])))
      .rejects.toBeInstanceOf(Forbidden)
    expect(await prisma.jobDefaultPlan.count()).toBe(0)
    // 빈 목록이어도 권한부터 본다 — 고른 것이 없다고 권한 없는 부름이 조용히 지나가지 않는다
    await expect(prisma.$transaction((tx) => onJobRoleCreate(tx, asUser('u-user'), r.id, []))).rejects.toBeInstanceOf(Forbidden)
  })
})
