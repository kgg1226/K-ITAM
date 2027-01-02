// 자산 등록 칸의 취득일 · 하드웨어 상세에서 자산 목록으로 가는 길(01-structure R-112 완료 조건, 03-decisions 13-198 · 13-199).
// DB 를 쓰는 테스트다. 테스트는 층 검사의 예외라 밑자료를 prisma 와 다른 모듈의 service 로 직접 만든다.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb as clean } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { Forbidden, Invalid } from '@/core/domain/errors'
import { panelsOf } from '@/core/slots'
import { kstToday } from '@/core/domain/day'
import { createClass } from '@/modules/classification/service'
import { listAssetPage, registerAsset } from '@/modules/lifecycle/service'
import { getHardwareFinance, updateAssetPurchase } from '../service'
import { POST as assetsPost } from '@/modules/lifecycle/api/assets'
import { ASSET_MANAGER, OLD_ADMIN, asCtx, withVisibility } from '@/tests/ctx'

/** 옛 관리자 — `cost` 삭제(수정 포함)라 구매 정보 칸이 보인다 */
const admin: Ctx = asCtx('u-acq', OLD_ADMIN)
/** 자산 담당자 기본값 — 자산은 등록하지만 `cost` 는 조회뿐이라 구매 정보 칸이 없다 */
const assetOnly: Ctx = asCtx('u-acq-asset', ASSET_MANAGER)

beforeEach(clean)
afterAll(async () => { await clean(); await prisma.$disconnect() })

const blank = {
  serial: null, attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null,
} as const

describe('자산 등록 칸의 취득일(13-198) — 구매 정보와 같은 판정 · 등록과 한 트랜잭션', () => {
  it('적으면 그 자산의 개별 취득일로 저장하고, 구매 정보 변경 이력이 등록 이력과 함께 남는다', async () => {
    const nb = await createClass(admin, { parentId: null, name: '노트북', code: 'NBA', usefulLifeYears: 4 })
    const { id } = await registerAsset(admin, {
      ...blank, name: '취득일 노트북', classId: nb.id, eolUntil: '2030-03-10', extra: { cost: { purchasedAt: '2026-03-10' } },
    })
    const row = await prisma.asset.findUniqueOrThrow({ where: { id } })
    expect(row.purchasedAt?.toISOString().slice(0, 10)).toBe('2026-03-10')
    expect(row.purchasePrice).toBeNull()
    const events = await prisma.assetEvent.findMany({ where: { assetId: id }, orderBy: { seq: 'asc' }, select: { type: true } })
    expect(events.map((e) => e.type)).toEqual(['REGISTER', 'FIELD_CHANGE'])
  })

  it('비운 날 · 칸이 없는 등록(갈고리에 값이 없음)은 취득일을 쓰지 않는다', async () => {
    const a = await registerAsset(admin, { ...blank, name: '빈 칸', classId: null, extra: { cost: { purchasedAt: '' } } })
    const b = await registerAsset(assetOnly, { ...blank, name: '칸 없음', classId: null })
    for (const { id } of [a, b]) {
      expect((await prisma.asset.findUniqueOrThrow({ where: { id } })).purchasedAt).toBeNull()
      expect(await prisma.assetEvent.count({ where: { assetId: id, type: 'FIELD_CHANGE' } })).toBe(0)
    }
  })

  it('구매 정보 쓰기가 막히면 자산도 남지 않는다(한 트랜잭션)', async () => {
    await expect(registerAsset(admin, { ...blank, name: '없는 날', classId: null, extra: { cost: { purchasedAt: '2026-02-30' } } }))
      .rejects.toBeInstanceOf(Invalid)
    await expect(registerAsset(admin, { ...blank, name: '틀린 모양', classId: null, extra: { cost: '2026-03-10' } }))
      .rejects.toBeInstanceOf(Invalid)
    expect(await prisma.asset.count()).toBe(0)
    expect(await prisma.assetEvent.count()).toBe(0)
  })

  it('칸이 없는 사람이 값을 실어 보내면 권한 없음(바깥 답은 404 — 07-permissions) — 자산도 만들어지지 않는다', async () => {
    await expect(registerAsset(assetOnly, { ...blank, name: '몰래', classId: null, extra: { cost: { purchasedAt: '2026-03-10' } } }))
      .rejects.toBeInstanceOf(Forbidden)
    // 공개 설정으로 구매가가 보여도 `cost` 수정 권한이 없으면 같다
    const opened = withVisibility(assetOnly, { 'cost.purchase': { general: true, manager: true } })
    await expect(registerAsset(opened, { ...blank, name: '몰래 2', classId: null, extra: { cost: { purchasedAt: '2026-03-10' } } }))
      .rejects.toBeInstanceOf(Forbidden)
    expect(await prisma.asset.count()).toBe(0)
  })

  it('등록 칸의 조각은 같은 판정일 때만 그려진다', () => {
    expect(panelsOf(admin, 'asset.new').map((p) => p.order)).toEqual([10])
    expect(panelsOf(assetOnly, 'asset.new')).toHaveLength(0)
  })
})

describe('자산 등록 칸의 구매가(13-407 ① · 리뷰 R-360) — 취득일과 같은 판정 · 같은 트랜잭션', () => {
  const eventsOf = async (assetId: string) =>
    (await prisma.assetEvent.findMany({ where: { assetId }, orderBy: { seq: 'asc' }, select: { type: true } })).map((e) => e.type)

  it('구매가 · 취득일을 함께 적으면 두 값을 저장하고, 변경 이력은 생성과 구매 정보의 2건이다', async () => {
    const { id } = await registerAsset(admin, {
      ...blank, name: '구매가 노트북', classId: null, extra: { cost: { purchasedAt: '2026-12-30', purchasePrice: '1890000' } },
    })
    const row = await prisma.asset.findUniqueOrThrow({ where: { id } })
    expect(row.purchasePrice).toBe(1_890_000n)
    expect(row.purchasedAt?.toISOString().slice(0, 10)).toBe('2026-12-30')
    expect(await eventsOf(id)).toEqual(['REGISTER', 'FIELD_CHANGE'])
  })

  it('구매가만 적어도 저장한다 — 취득일은 비운 채', async () => {
    const { id } = await registerAsset(admin, { ...blank, name: '구매가만', classId: null, extra: { cost: { purchasedAt: '', purchasePrice: '0' } } })
    const row = await prisma.asset.findUniqueOrThrow({ where: { id } })
    expect(row.purchasePrice).toBe(0n)
    expect(row.purchasedAt).toBeNull()
    expect(await eventsOf(id)).toEqual(['REGISTER', 'FIELD_CHANGE'])
  })

  it('둘 다 비우면 구매 정보를 쓰지 않는다 — 변경 이력은 생성 1건', async () => {
    const { id } = await registerAsset(admin, { ...blank, name: '구매가 없음', classId: null, extra: { cost: { purchasedAt: '', purchasePrice: '' } } })
    const row = await prisma.asset.findUniqueOrThrow({ where: { id } })
    expect([row.purchasePrice, row.purchasedAt]).toEqual([null, null])
    expect(await eventsOf(id)).toEqual(['REGISTER'])
  })

  it('형식이 틀린 구매가는 Invalid(400) 이고 자산도 만들지 않는다 — 자산 상세 저장과 같은 판정', async () => {
    for (const purchasePrice of ['1,890,000', '-1', '12.5', '1e6', 1890000, '99999999999999999999']) {
      await expect(registerAsset(admin, { ...blank, name: '틀린 구매가', classId: null, extra: { cost: { purchasedAt: '2026-12-30', purchasePrice } } }))
        .rejects.toBeInstanceOf(Invalid)
    }
    expect(await prisma.asset.count()).toBe(0)
    expect(await prisma.assetEvent.count()).toBe(0)
  })

  it('칸이 없는 사람이 구매가를 보내면 권한 없음 — 자산도 만들어지지 않는다', async () => {
    await expect(registerAsset(assetOnly, { ...blank, name: '몰래 구매가', classId: null, extra: { cost: { purchasedAt: '', purchasePrice: '1000' } } }))
      .rejects.toBeInstanceOf(Forbidden)
    expect(await prisma.asset.count()).toBe(0)
  })
})

describe('하드웨어 상세에서 가는 길(13-199)', () => {
  it('계산 제외 펼침 줄 수 = 표 아래 숫자, 줄마다 빠진 것 · 빠진 항목이 적은 순(13-363 ⑤) · 대분류를 고르면 그 안에서만', async () => {
    const nb = await createClass(admin, { parentId: null, name: '노트북', code: 'NBB', usefulLifeYears: 4 })
    const mon = await createClass(admin, { parentId: null, name: '모니터', code: 'MOB' })
    await registerAsset(admin, { ...blank, name: '셈에 듦', classId: nb.id, extra: { cost: { purchasedAt: '2026-01-05' } } })
      .then(({ id }) => prisma.asset.update({ where: { id }, data: { purchasePrice: 1_200_000n } }))
    await registerAsset(admin, { ...blank, name: '나 구매가 없음', classId: nb.id, extra: { cost: { purchasedAt: '2026-01-05' } } })
    await registerAsset(admin, { ...blank, name: '가 모두 없음', classId: mon.id })
    // 접혀 있으면 숫자만(13-363 ②)
    const closed = await getHardwareFinance(admin, null, '2026-11-30')
    expect(closed.excluded).toBe(2)
    expect(closed.excludedRows).toEqual([])
    expect(closed.excludedRange).toBeNull()
    const d = await getHardwareFinance(admin, null, '2026-11-30', 1)
    expect(d.excludedRows).toHaveLength(d.excluded)
    expect(d.excludedRows.map((r) => [r.name, r.missing])).toEqual([
      ['나 구매가 없음', ['price']],
      ['가 모두 없음', ['price', 'day', 'life']],
    ])
    const one = await getHardwareFinance(admin, nb.id, '2026-11-30', 1)
    expect(one.excludedRows.map((r) => r.name)).toEqual(['나 구매가 없음'])
    expect(one.excluded).toBe(1)
  })

  it('내용연수 만료 "올해" · "내년" 거르기 — 한국 시간 달력 해, 분류와 함께', async () => {
    const nb = await createClass(admin, { parentId: null, name: '노트북', code: 'NBC', usefulLifeYears: 4 })
    const y = Number(kstToday().slice(0, 4))
    const at = async (name: string, eolUntil: string, classId: string | null = nb.id) =>
      registerAsset(admin, { ...blank, name, classId, eolUntil })
    await at('올해 첫날', `${y}-01-01`)
    await at('올해 끝날', `${y}-12-31`)
    await at('작년 끝날', `${y - 1}-12-31`)
    await at('내년 첫날', `${y + 1}-01-01`)
    await at('내년 끝날', `${y + 1}-12-31`)
    await at('분류 밖 올해', `${y}-06-01`, null)
    const names = async (eol: 'thisYear' | 'nextYear', classIds?: string[]) =>
      (await listAssetPage(admin, { eol, ...(classIds ? { classIds } : {}) })).rows.map((r) => r.name).sort()
    expect(await names('thisYear', [nb.id])).toEqual(['올해 끝날', '올해 첫날'])
    expect(await names('thisYear')).toEqual(['분류 밖 올해', '올해 끝날', '올해 첫날'])
    expect(await names('nextYear', [nb.id])).toEqual(['내년 끝날', '내년 첫날'])
  })
})

// 미래 취득일(03-decisions 13-427 · 리뷰 R-384) — 일괄 등록과 같은 판정(`acquiredDayProblem`) · 같은 문구, 오늘(KST)은 허용
describe('취득일의 미래 날짜 — 자산 등록 · 자산 상세 구매 정보', () => {
  const tomorrow = () => {
    const d = new Date(`${kstToday()}T00:00:00Z`)
    d.setUTCDate(d.getUTCDate() + 1)
    return d.toISOString().slice(0, 10)
  }

  it('자산 등록 — 내일 취득일은 400(칸 키 purchasedAt)이고 자산 · 이력이 남지 않는다. 오늘은 저장된다', async () => {
    const err = await registerAsset(admin, { ...blank, name: '미래 취득', classId: null, extra: { cost: { purchasedAt: tomorrow() } } })
      .catch((e: unknown) => e)
    expect(err).toBeInstanceOf(Invalid)
    expect((err as Invalid).message).toBe('취득일 — 미래 날짜 불가')
    expect((err as Invalid).field).toBe('purchasedAt')
    expect(await prisma.asset.count()).toBe(0)
    expect(await prisma.assetEvent.count()).toBe(0)

    const { id } = await registerAsset(admin, { ...blank, name: '오늘 취득', classId: null, extra: { cost: { purchasedAt: kstToday() } } })
    expect((await prisma.asset.findUniqueOrThrow({ where: { id } })).purchasedAt?.toISOString().slice(0, 10)).toBe(kstToday())
  })

  it('자산 상세 구매 정보 — 미래 취득일은 400 이고 값 · 버전 · 이력이 그대로다', async () => {
    const { id } = await registerAsset(admin, { ...blank, name: '상세 수정', classId: null, extra: { cost: { purchasedAt: '2024-10-20' } } })
    const before = await prisma.asset.findUniqueOrThrow({ where: { id } })
    const events = await prisma.assetEvent.count({ where: { assetId: id } })
    const err = await updateAssetPurchase(admin, { assetId: id, version: before.version, purchasePrice: null, purchasedAt: '2032-10-20' })
      .catch((e: unknown) => e)
    expect(err).toBeInstanceOf(Invalid)
    expect((err as Invalid).field).toBe('purchasedAt')
    const after = await prisma.asset.findUniqueOrThrow({ where: { id } })
    expect(after.purchasedAt?.toISOString().slice(0, 10)).toBe('2024-10-20')
    expect(after.version).toBe(before.version)
    expect(await prisma.assetEvent.count({ where: { assetId: id } })).toBe(events)

    await updateAssetPurchase(admin, { assetId: id, version: before.version, purchasePrice: null, purchasedAt: kstToday() })
    expect((await prisma.asset.findUniqueOrThrow({ where: { id } })).purchasedAt?.toISOString().slice(0, 10)).toBe(kstToday())
  })

  it('저장 요청 본문의 널 문자 · 깨진 글자는 api 한 곳(core/http handler)에서 400 — 자산이 만들어지지 않는다', async () => {
    const post = (body: string) => assetsPost(new Request('http://localhost:3000/api/lifecycle/assets', {
      method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' }, body,
    }))
    for (const name of ['널\u0000문자', '깨진\uD800글자']) {
      const res = await post(JSON.stringify({ ...blank, name, classId: null }))
      expect(res.status, JSON.stringify(name)).toBe(400)
      expect(((await res.json()) as { message: string }).message).toBe('사용할 수 없는 글자가 있습니다. 붙여 넣은 값을 삭제하고 직접 입력하십시오.')
    }
    // 같은 요청에서 글자만 정상이면 400 이 아니다(로그인 없음 → 401) — 400 의 원인이 글자임을 확인
    expect((await post(JSON.stringify({ ...blank, name: '정상 이름', classId: null }))).status).not.toBe(400)
    expect(await prisma.asset.count()).toBe(0)
  })
})
