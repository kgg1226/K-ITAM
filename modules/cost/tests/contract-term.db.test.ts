// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
// 새 계약 폼의 기간 기본값 — 같은 대상의 지난 계약의 기간(03-flows 12 "계약 기간과 종료일", 03-decisions 13-56 · 13-96, 리뷰 R-39).
// 테스트는 층 검사의 예외라 다른 모듈의 service 를 직접 불러 밑자료를 만든다.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb as clean } from '@/tests/db/clean'
import { Forbidden, NotFound } from '@/core/domain/errors'
import { termEndDay } from '@/core/domain/contract-term'
import { createPlan, createSoftware } from '@/modules/account/service'
import {
  archiveContract, createContract, getContract, listLastContractTerms, terminateContract, updateContract,
} from '../service'
import { contractTermKey } from '../rules'
import { OLD_ADMIN, asCtx, asUser } from '@/tests/ctx'

const admin = asCtx('u-admin', OLD_ADMIN)

beforeEach(clean)
afterAll(async () => { await clean(); await prisma.$disconnect() })

const sw = (name: string) => createSoftware(admin, { name, vendor: null, type: 'SAAS', note: null })
/** 기간으로 센 종료일 — 폼이 채우는 것과 같다 */
const contract = (name: string, softwareId: string, start: string, months: number, plan: string | null = null, end?: string) =>
  createContract(admin, {
    name, vendor: null, cycle: 'ANNUAL', amount: '1200000', currency: 'KRW',
    startDate: start, endDate: end ?? termEndDay(start, months)!, months, renewDate: null, autoRenew: false,
    softwareIds: [softwareId], ...(plan ? { planBySoftware: { [softwareId]: plan } } : {}),
  })
const terms = async () => Object.fromEntries((await listLastContractTerms(admin)).map((t) => [t.key, t.term]))

describe('지난 계약의 기간 — 대상마다 시작일이 가장 늦은 계약', () => {
  it('소프트웨어 전체 · 플랜마다 따로, 기간은 날짜 · 계약 개월 수로 되짚는다(저장하지 않는다)', async () => {
    const domain = await sw('example.co.kr')
    const basic = await createPlan(admin, { softwareId: domain.id, name: '기본', seatTotal: null, unitPrice: null, currency: null })
    await contract('도메인 1', domain.id, '2023-12-01', 36, basic.id)
    await contract('도메인 연간', domain.id, '2026-12-01', 12)

    const t = await terms()
    expect(t[contractTermKey(domain.id, basic.id)]).toBe(36)
    expect(t[contractTermKey(domain.id, null)]).toBe(12)
    // 말일 시작 계약도 같은 함수로 되짚는다(13-96)
    const c = await getContract(admin, (await contract('말일 월간', (await sw('Talkbase')).id, '2026-01-31', 1)).id)
    expect([c.endDate, c.months]).toEqual(['2026-02-28', 1])
  })

  it('해지 · 보관한 계약도 지난 계약이다 — 더 늦게 시작한 것이 이긴다', async () => {
    const sketchline = await sw('Sketchline')
    const old = await contract('예전', sketchline.id, '2024-01-01', 12)
    const late = await contract('나중', sketchline.id, '2025-01-01', 24)
    const lateRow = await getContract(admin, late.id)
    await terminateContract(admin, { id: late.id, version: lateRow.version, on: '2025-06-30' })
    const oldRow = await getContract(admin, old.id)
    await archiveContract(admin, { id: old.id, version: oldRow.version, archived: true })
    expect((await terms())[contractTermKey(sketchline.id, null)]).toBe(24)
  })

  it('시작일이 같으면 늦게 만든 계약의 기간 — DB 가 돌려준 순서와 상관없다(리뷰 80)', async () => {
    const notewell = await sw('Notewell')
    const first = await contract('먼저 만든 연간', notewell.id, '2026-01-01', 12)
    await contract('나중에 만든 2년', notewell.id, '2026-01-01', 24)
    expect((await terms())[contractTermKey(notewell.id, null)]).toBe(24)
    // 먼저 만든 계약을 고쳐도(갱신 시각이 바뀌어도) 만든 순서는 그대로다
    const row = await getContract(admin, first.id)
    await updateContract(admin, { id: first.id, version: row.version, name: '먼저 만든 연간(이름 고침)' })
    expect((await terms())[contractTermKey(notewell.id, null)]).toBe(24)
  })

  it('종료일을 고친 계약(직접)은 null — 폼은 "직접" 을 고른다', async () => {
    const pixelwave = await sw('Pixelwave')
    await contract('유예 포함', pixelwave.id, '2026-01-01', 12, null, '2027-01-15')
    expect((await terms())[contractTermKey(pixelwave.id, null)]).toBeNull()
  })

  it('계약을 만들 수 없는 사람에게는 주지 않는다 — 비용을 못 보면 404(기능을 숨김), 보기만 하면 403', async () => {
    await expect(listLastContractTerms(asUser('u-user'))).rejects.toThrow(NotFound)
    await expect(listLastContractTerms(asCtx('u-viewer', { cost: 1 }))).rejects.toThrow(Forbidden)
  })
})
