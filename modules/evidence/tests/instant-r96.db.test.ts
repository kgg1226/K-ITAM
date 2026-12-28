// 즉시 내보내기 — 자산 목록 화면의 거르기로 내보내기(03-decisions 13-183, 리뷰 R-96). DB 를 쓰는 테스트다.
// 화면이 보낸 id 목록을 믿지 않고 서버가 자산 목록 화면과 같은 함수로 다시 거르는지, 여러 쪽이어도 전부 드는지를 본다.
// 테스트는 층 검사의 예외라 모듈의 service 와 표를 직접 써서 밑자료를 만든다.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { parseCsv } from '@/core/domain/csv/parse'
import { listAssetPage, registerAsset, runAction } from '@/modules/lifecycle/service'
import { createPerson } from '@/modules/directory/service'
import { createInstantExport, getAssetsPreset } from '../service'
import { OLD_ADMIN, asCtx } from '@/tests/ctx'

const tag = `r96-${Date.now().toString(36)}`
const admin: Ctx = asCtx(`${tag}-ad`, OLD_ADMIN)
/** 내보내기만 할 수 있는 사람 — `asset` 조회가 없어 자산의 사용자 이름이 숨김이다(07-permissions "정보 공개 범위" 기본값) */
const exporter: Ctx = asCtx(`${tag}-ex`, { export: 2 })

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
/** 자산 목록.csv 의 자산번호들 */
function assetNos(zip: Uint8Array): string[] {
  const [head, ...rest] = parseCsv(unzip(zip).get('자산 목록.csv')!)
  const at = head!.indexOf('자산번호')
  return rest.map((r) => r[at]!)
}

const asset = (name: string) => registerAsset(admin, {
  name, serial: null, classId: null, attrs: {}, model: null,
  osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null,
})
const lastRecord = () => prisma.changeLog.findFirst({ where: { type: 'EXPORT_GENERATED' }, orderBy: { at: 'desc' } })

/** 재고 55대(한 쪽 50건보다 많다) · 사용 중 2대(사람 둘에게 하나씩) · 폐기 1대 */
async function seed() {
  const stock: string[] = []
  for (let i = 0; i < 55; i++) stock.push((await asset(`예비 노트북 ${i}`)).id)
  const p1 = await createPerson(admin, { email: 'garam@example.com', name: '김가람', orgId: null, jobRoleId: null })
  const p2 = await createPerson(admin, { email: 'nuri@example.com', name: '이누리', orgId: null, jobRoleId: null })
  const used1 = await asset('업무 노트북 가')
  const used2 = await asset('업무 노트북 나')
  await runAction(admin, { id: used1.id, action: 'ASSIGN', holderId: p1.id })
  await runAction(admin, { id: used2.id, action: 'ASSIGN', holderId: p2.id })
  const gone = await asset('낡은 모니터')
  await prisma.asset.update({ where: { id: gone.id }, data: { opStatus: 'DISPOSED' } })
  return { stock, p1, used1, used2, gone }
}

describe('자산 목록의 거르기로 내보내기(03-decisions 13-183)', () => {
  it('여러 쪽인 조건 결과가 모두 파일에 든다 — 자산 목록 화면의 건수와 같고, 생성 기록에 조건 값이 남는다(이름 없음)', async () => {
    await seed()
    const page = await listAssetPage(admin, { statuses: ['IN_STOCK'] }, 1, 50)
    expect(page.rows).toHaveLength(50)
    expect(page.total).toBe(55)

    const r = await createInstantExport(admin, { targets: ['assets'], assetQuery: { status: 'IN_STOCK' }, mask: true })
    expect(assetNos(r.bytes)).toHaveLength(55)
    expect(r.summary.filtered).toBe(55)
    expect(r.summary.selected).toBeNull()
    const log = await lastRecord()
    expect((log!.after as { assetQuery: unknown }).assetQuery).toEqual({ status: ['IN_STOCK'] })
    expect(log!.label).toContain('자산 목록 — 필터 조건 55대')
  })

  it('내보내기 화면의 줄 — 같은 함수로 다시 거른 말과 건수. 필터 버튼 줄 앞에 "운영 상태"', async () => {
    await seed()
    const p = await getAssetsPreset(admin, { target: 'assets', status: 'IN_STOCK', q: '노트북' })
    expect(p).toEqual({ query: { status: ['IN_STOCK'], q: ['노트북'] }, text: '운영 상태 재고 · AND 검색어 "노트북"', count: 55 })
  })

  it('볼 수 없는 칸으로는 거르지 못한다 — 사용자가 숨김이면 사용자 거르기를 버리고, 자산 목록 화면과 같은 자산만', async () => {
    const s = await seed()
    // 관리자는 사용자로 거른다 — 한 대
    const own = await createInstantExport(admin, { targets: ['assets'], assetQuery: { status: 'IN_USE', holderId: s.p1.id }, mask: true })
    expect(assetNos(own.bytes)).toHaveLength(1)
    // 사용자가 숨김인 사람은 같은 주소여도 사용자 거르기가 버려진다 — 숨긴 값을 거르기로 알아내지 못한다. 자산 목록 화면의 건수와 같다
    const listed = await listAssetPage(exporter, { statuses: ['IN_USE'], holderIds: [s.p1.id] }, 1, 50)
    const hidden = await createInstantExport(exporter, { targets: ['assets'], assetQuery: { status: 'IN_USE', holderId: s.p1.id }, mask: true })
    expect(assetNos(hidden.bytes)).toHaveLength(listed.total)
    expect(listed.total).toBe(2)
    const log = await lastRecord()
    expect((log!.after as { assetQuery: unknown }).assetQuery).toEqual({ status: ['IN_USE'] })
    expect((await getAssetsPreset(exporter, { status: 'IN_USE', holderId: s.p1.id }))?.text).toBe('운영 상태 사용 중')
  })

  it('조건을 풀면(거르기 없음) 자산 목록 전체 — 폐기는 빠진다', async () => {
    await seed()
    const r = await createInstantExport(admin, { targets: ['assets'], assetQuery: null, mask: true })
    expect(assetNos(r.bytes)).toHaveLength(57)
    expect(r.summary.filtered).toBeNull()
  })

  it('거른 조건이 폐기를 고르면 폐기한 자산도 — 자산 목록 화면의 "폐기" 버튼과 같다', async () => {
    const s = await seed()
    const r = await createInstantExport(admin, { targets: ['assets'], assetQuery: { status: 'DISPOSED' }, mask: true })
    expect(assetNos(r.bytes)).toEqual([(await prisma.asset.findUnique({ where: { id: s.gone.id } }))!.assetNo])
  })

  it('체크 칸 선택과 함께 오면 선택이 먼저 — 거르기는 쓰지 않고 기록에도 없다', async () => {
    const s = await seed()
    const r = await createInstantExport(admin, {
      targets: ['assets'], assetIds: [s.used1.id], assetQuery: { status: 'IN_STOCK' }, mask: true,
    })
    expect(assetNos(r.bytes)).toHaveLength(1)
    expect(r.summary.selected).toBe(1)
    expect(r.summary.filtered).toBeNull()
    const log = await lastRecord()
    expect((log!.after as { assetQuery: unknown }).assetQuery).toBeNull()
  })

  it('주소의 알 수 없는 조건 키 · 받지 않는 값은 버린다 — 남는 것이 없으면 전체, 화면 줄도 없다', async () => {
    await seed()
    const r = await createInstantExport(admin, {
      targets: ['assets'], assetQuery: { status: ['IN_STOCK', 'NOPE'], foo: ['1'], target: ['assets'], page: ['2'] }, mask: true,
    })
    expect(assetNos(r.bytes)).toHaveLength(55)
    const log = await lastRecord()
    expect((log!.after as { assetQuery: unknown }).assetQuery).toEqual({ status: ['IN_STOCK'] })

    const all = await createInstantExport(admin, { targets: ['assets'], assetQuery: { foo: ['1'], status: ['NOPE'] }, mask: true })
    expect(assetNos(all.bytes)).toHaveLength(57)
    expect(all.summary.filtered).toBeNull()
    expect(await getAssetsPreset(admin, { target: 'assets', foo: '1' })).toBeNull()
  })
})
