// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
// 새 계약 폼의 기간 기본값 — 같은 대상의 지난 계약의 기간(03-flows 12 "계약 기간과 종료일", 03-decisions 13-56 · 13-96, 리뷰 R-39).
// 테스트는 층 검사의 예외라 다른 모듈의 service 를 직접 불러 밑자료를 만든다.
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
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

// 계약 등록 api 를 직접 부른다 — 로그인 대신 관리자 문맥(13-425 ③ · 리뷰 R-382 의 400 확인)
vi.mock('@/core/auth/require-ctx', async () => {
  const t = await import('@/tests/ctx')
  return { requireCtx: async () => t.asCtx('u-admin', t.OLD_ADMIN) }
})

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

describe('계약 기간의 상한 1,200개월(03-decisions 13-425 ③ · 리뷰 R-382)', () => {
  it('개월 수 없이 종료일이 9999-12-31 이면 400 · "계약 기간은 100년 이하로 입력하십시오." · 계약과 월간 비용 행을 저장하지 않는다', async () => {
    const { POST } = await import('../api/contracts')
    const softwareId = (await sw('Docuworks')).id
    const res = await POST(new Request('http://localhost/api/cost/contracts', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: '종료일 없는 계약', vendor: null, cycle: 'ANNUAL', amount: '1200000', currency: 'KRW',
        startDate: '2026-01-01', endDate: '9999-12-31', renewDate: null, autoRenew: false, softwareIds: [softwareId],
      }),
    }))
    expect(res.status).toBe(400)
    expect((await res.json()).message).toBe('계약 기간은 100년 이하로 입력하십시오.')
    expect(await prisma.contract.count()).toBe(0)
    expect(await prisma.costAccrual.count()).toBe(0)
  })

  it('보낸 개월 수가 1,200 을 넘어도 같은 문구, 1,200개월은 저장한다', async () => {
    const softwareId = (await sw('Pixelwave Studio')).id
    await expect(contract('1,201개월', softwareId, '2026-01-01', 1201, null, '2126-01-31')).rejects.toThrow('계약 기간은 100년 이하로 입력하십시오.')
    const ok = await contract('1,200개월', softwareId, '2026-01-01', 1200)
    expect((await getContract(admin, ok.id)).months).toBe(1200)
  })
})

describe('월별 비용 조회의 기간(03-decisions 13-425 · 리뷰 R-382)', () => {
  it('GET /api/cost/summary — 1,201개월은 400, 역순은 400, 1,200개월은 200', async () => {
    const { GET } = await import('../api/summary')
    const get = (from: string, to: string) => GET(new Request(`http://localhost/api/cost/summary?from=${from}&to=${to}`))
    const long = await get('2026-01', '2126-01')
    expect(long.status).toBe(400)
    expect((await long.json()).message).toBe('기간은 100년 이하로 입력하십시오.')
    const reversed = await get('2028-01', '2027-06')
    expect(reversed.status).toBe(400)
    expect((await reversed.json()).message).toBe('종료 월이 시작 월보다 앞섭니다.')
    expect((await get('2026-01', '2125-12')).status).toBe(200)
  })
})
