import { beforeEach, describe, expect, it, vi } from 'vitest'

// api 의 입력 검사만 본다 — 로그인 · DB 는 부르지 않으므로 빈 것으로 바꾼다(DB 없이 도는 단위 테스트)
vi.mock('@/core/auth/require-ctx', () => ({ requireCtx: vi.fn(async () => ({})) }))
vi.mock('@/core/infra/db', () => ({ prisma: {} }))
vi.mock('../service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../service')>()),
  createPlan: vi.fn(async () => ({ id: '00000000-0000-4000-8000-000000000001' })),
  updatePlan: vi.fn(async () => undefined),
  createSoftware: vi.fn(async () => ({ id: '00000000-0000-4000-8000-000000000002' })),
}))

const plans = await import('./plans')
const planItem = await import('./plan-item')
const software = await import('./software')
const { createPlan, updatePlan, createSoftware } = await import('../service')

/**
 * 단가 칸(플랜 · 소프트웨어 단가)이 받는 통화 · 금액 틀림 문구(리뷰 R-90 라 · 마, 03-decisions 13-176 ③ · ④).
 * 통화는 KRW 와 고시를 받아오는 통화만 — 목록 밖은 400 이고 service 까지 가지 않는다. 금액은 무엇이 틀렸는지 가른 문장이다.
 */

const SW = '00000000-0000-4000-8000-0000000000aa'
const PLAN = '00000000-0000-4000-8000-0000000000bb'
const ONLY = '통화는 KRW · USD · JPY · EUR · CNH · GBP 가운데 하나로 선택하십시오.'

const json = (url: string, method: string, data: unknown) =>
  new Request(`http://localhost${url}`, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) })

async function read(res: Response): Promise<{ status: number; message?: string }> {
  const text = await res.text()
  return { status: res.status, message: text ? (JSON.parse(text) as { message?: string }).message : undefined }
}

const newPlan = (over: Record<string, unknown>) =>
  plans.POST(json('/api/account/plans', 'POST', { softwareId: SW, name: 'Team', seatTotal: 5, unitPrice: '12', currency: 'USD', ...over }))
const editPlan = (over: Record<string, unknown>) =>
  planItem.PATCH(json(`/api/account/plans/${PLAN}`, 'PATCH', { version: 0, ...over }), { params: Promise.resolve({ id: PLAN }) })
const newSoftware = (defaultPlan: Record<string, unknown>) =>
  software.POST(json('/api/account/software', 'POST', {
    name: 'R-90 테스트', vendor: null, type: 'SAAS', note: null,
    defaultPlan: { seatTotal: null, unitPrice: '10', currency: 'KRW', ...defaultPlan },
  }))

beforeEach(() => {
  vi.mocked(createPlan).mockClear()
  vi.mocked(updatePlan).mockClear()
  vi.mocked(createSoftware).mockClear()
})

describe('단가 칸의 통화 — KRW 와 고시 통화만(R-90 라)', () => {
  it('플랜 추가 · 플랜 수정 · 소프트웨어 등록의 기본 플랜 모두 목록 밖 통화는 400 이고 service 를 부르지 않는다', async () => {
    expect(await read(await newPlan({ currency: 'ABC' }))).toEqual({ status: 400, message: ONLY })
    expect(await read(await editPlan({ currency: 'ABC' }))).toEqual({ status: 400, message: ONLY })
    expect(await read(await newSoftware({ currency: 'ABC' }))).toEqual({ status: 400, message: ONLY })
    // 세 자리 대문자여도 고시가 없으면 받지 않는다 — 예전 칸은 이것을 받아 "환율 없음" 으로 비용에서 뺐다
    expect(await read(await newPlan({ currency: 'CNY' }))).toEqual({ status: 400, message: ONLY })
    expect(createPlan).not.toHaveBeenCalled()
    expect(updatePlan).not.toHaveBeenCalled()
    expect(createSoftware).not.toHaveBeenCalled()
  })

  it('목록 안의 여섯 통화는 받는다 · 단가가 없으면 통화도 비운 채(null) 받는다', async () => {
    for (const currency of ['KRW', 'USD', 'JPY', 'EUR', 'CNH', 'GBP']) {
      expect((await newPlan({ currency })).status).toBe(201)
    }
    expect((await newPlan({ unitPrice: null, currency: null })).status).toBe(201)
    expect((await editPlan({ seatTotal: 3 })).status).toBe(204)
    expect(createPlan).toHaveBeenCalledTimes(7)
  })
})

describe('금액 틀림 문구 — 무엇이 틀렸는지 가른다(R-90 마)', () => {
  it.each([
    ['-5', '금액은 0 이상으로 입력하십시오.'],
    ['1234567890123', '금액은 999,999,999,999 까지 입력할 수 있습니다.'],
    ['1.005', '소수점은 두 자리까지입니다.'],
    ['1,000', '금액은 숫자로 입력하십시오.'],
  ])('단가 %s → %s (플랜 추가 · 플랜 수정 · 소프트웨어 등록)', async (unitPrice, message) => {
    expect(await read(await newPlan({ unitPrice }))).toEqual({ status: 400, message })
    expect(await read(await editPlan({ unitPrice }))).toEqual({ status: 400, message })
    expect(await read(await newSoftware({ unitPrice }))).toEqual({ status: 400, message })
  })

  it('경계 — 정수부 12자리 · 소수 둘째 자리 · 0 은 받는다', async () => {
    for (const unitPrice of ['999999999999', '999999999999.99', '0', '12.5']) {
      expect((await newPlan({ unitPrice })).status).toBe(201)
    }
  })
})
