// 플랜의 순서 · 소프트웨어 삭제가 막히는 까닭(리뷰 R-90 가 · 다, 03-decisions 13-176 ② · ⑦).
// DB 를 쓰는 테스트다. 테스트는 층 검사의 예외라 밑자료를 prisma 와 아래 층 모듈의 service 로 직접 만든다.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb as clean } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { Conflict } from '@/core/domain/errors'
import { createPerson } from '@/modules/directory/service'
import {
  assignAccount, createPlan, createSoftware, deleteSoftware, getPersonLicenses, getSoftware, listJobDefaultChoices, listSoftware,
  runJobDefaultRequests, updateJobDefaults,
} from '../service'
import { OLD_ADMIN, asCtx } from '@/tests/ctx'

const admin: Ctx = asCtx('u-admin', OLD_ADMIN)
const DAY = 24 * 60 * 60 * 1000

beforeEach(clean)
afterAll(async () => { await clean(); await prisma.$disconnect() })

/** 만든 시각이 갈리게 — `created_at` 은 밀리초까지다. 같으면 id 가 가르지만, 테스트는 "먼저 만든 것" 을 보려 한다 */
const tick = () => new Promise((r) => setTimeout(r, 5))

/** 화면의 플랜 추가와 같다 — 순서 값은 비워(0) 둔다. 그래서 순서는 만든 차례로만 갈린다 */
async function addPlan(softwareId: string, name: string) {
  await tick()
  return createPlan(admin, { softwareId, name, seatTotal: 10, unitPrice: null, currency: null })
}

let seq = 0
async function hire(name: string, jobRoleId: string | null) {
  seq += 1
  return createPerson(admin, { email: `r90-${seq}@example.com`, name, orgId: null, jobRoleId })
}

describe('플랜의 순서 — 순서 값 → 먼저 만든 것 → id(03-decisions 13-176 ②, 리뷰 R-90 가)', () => {
  it('플랜이 둘인 소프트웨어에 이름이 가나다로 앞서는 플랜을 더해도 "첫 플랜" 은 처음 만든 플랜 그대로 — 목록 · 부여 · 직무 기본', async () => {
    const sw = await createSoftware(admin, { name: 'R-90 Sketchline', vendor: null, type: 'SAAS', note: null })
    // 처음 만든 플랜이 이름으로는 뒤다 — 예전 정렬(순서 값 → 이름)이면 처음부터 Organization 이 첫 플랜이었다
    const professional = await addPlan(sw.id, 'Professional')
    const organization = await addPlan(sw.id, 'Organization')
    const designer = await prisma.jobRole.create({ data: { name: 'R-90 디자이너' } })
    await updateJobDefaults(admin, { jobRoleId: designer.id, items: [{ softwareId: sw.id, planId: null }] })
    const p = await hire('R90 김지원', designer.id)

    const firsts = async () => ({
      list: (await listSoftware(admin, {})).find((s) => s.id === sw.id)!.plans.map((x) => x.name),
      detail: (await getSoftware(admin, sw.id)).plans.map((x) => x.name),
      grant: (await getPersonLicenses(admin, p.id))!.grant!.defaults[sw.id],
      choice: (await listJobDefaultChoices(admin)).find((c) => c.id === sw.id)!.plans.map((x) => x.name),
    })

    expect(await firsts()).toEqual({
      list: ['Professional', 'Organization'], detail: ['Professional', 'Organization'],
      grant: professional.id, choice: ['Professional', 'Organization'],
    })

    // 셋째 플랜 — 이름으로는 맨 앞(Admin). 예전에는 이것이 말없이 첫 플랜이 되었다(QA 순회 2026-12-04 둘째 #4)
    await addPlan(sw.id, 'Admin')
    expect(await firsts()).toEqual({
      list: ['Professional', 'Organization', 'Admin'], detail: ['Professional', 'Organization', 'Admin'],
      grant: professional.id, choice: ['Professional', 'Organization', 'Admin'],
    })

    // 직무 기본 자동 요청(플랜을 비워 둔 기본은 첫 플랜)도 같은 플랜을 요청한다
    await prisma.appSetting.upsert({ where: { id: 1 }, create: { jobDefaultRequestsFrom: new Date(Date.now() - DAY) }, update: { jobDefaultRequestsFrom: new Date(Date.now() - DAY) } })
    expect((await runJobDefaultRequests()).created).toBe(1)
    const req = await prisma.accountRequest.findFirstOrThrow({ where: { personId: p.id, softwareId: sw.id } })
    expect(req.planId).toBe(professional.id)
    expect(req.planId).not.toBe(organization.id)
  })

  it('순서 값을 준 플랜은 만든 차례보다 앞선다 — 순서 값이 먼저다', async () => {
    const sw = await createSoftware(admin, { name: 'R-90 Notewell', vendor: null, type: 'SAAS', note: null })
    await addPlan(sw.id, 'Plus')
    await tick()
    await createPlan(admin, { softwareId: sw.id, name: 'Business', seatTotal: 10, unitPrice: null, currency: null, order: 0 })
    await tick()
    const enterprise = await createPlan(admin, { softwareId: sw.id, name: 'Enterprise', seatTotal: 10, unitPrice: null, currency: null, order: 5 })
    await prisma.licensePlan.updateMany({ where: { softwareId: sw.id, name: { in: ['Plus', 'Business'] } }, data: { order: 9 } })
    expect((await getSoftware(admin, sw.id)).plans.map((x) => x.name)).toEqual(['Enterprise', 'Plus', 'Business'])
    expect((await getSoftware(admin, sw.id)).plans[0]!.id).toBe(enterprise.id)
  })
})

describe('소프트웨어 삭제가 막히는 까닭 — 걸린 것을 다 센 뒤 한 문장(03-decisions 13-176 ⑦, 리뷰 R-90 다)', () => {
  it('계정 셋 · 플랜 하나인 소프트웨어는 둘 다 적힌 한 문장으로 막히고, 아무것도 지워지지 않는다', async () => {
    const sw = await createSoftware(admin, { name: 'R-90 Talkbase', vendor: null, type: 'SAAS', note: null })
    const plan = await addPlan(sw.id, 'Pro')
    for (const name of ['R90 가', 'R90 나', 'R90 다']) {
      const p = await hire(name, null)
      await assignAccount(admin, {
        softwareId: sw.id, planId: plan.id, personId: p.id, isAdmin: false, consumesSeat: true,
        isShared: false, sharedAccountResponsibleId: null, loginId: null,
      })
    }
    const err = await deleteSoftware(admin, sw.id).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(Conflict)
    expect((err as Error).message).toBe('삭제할 수 없습니다 — 플랜 1개 · 계정 3개')
    expect(await prisma.software.count({ where: { id: sw.id } })).toBe(1)
    expect(await prisma.softwareAccount.count({ where: { softwareId: sw.id } })).toBe(3)
  })
})
