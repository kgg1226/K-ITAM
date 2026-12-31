// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
// 월별 묶음의 기간 다운로드(03-flows 15 "월별 묶음의 기간 다운로드", 13-390 ② · 리뷰 R-331).
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { createHash } from 'node:crypto'
import { prisma } from '@/core/infra/db'
import { fileStore } from '@/core/infra/file-store'
import { cleanDb } from '@/tests/db/clean'
import { DEFAULT_ON, type FeatureId } from '@/core/domain/features'
import type { Ctx } from '@/core/domain/auth/ctx'
import { Conflict, Invalid, NotFound } from '@/core/domain/errors'
import { kstMonthStart, shiftPeriod } from '@/core/domain/day'
import { registerAsset } from '@/modules/lifecycle/service'
import { getExportFile, getExportRangeFile, listExports, runMonthlyExport } from '../service'
import { OLD_ADMIN, asCtx, asUser } from '@/tests/ctx'

const admin: Ctx = asCtx('u-admin', OLD_ADMIN)
// 내보내기는 있지만 비용을 볼 수 없는 사람 — 계약·비용 파일이 든 묶음은 받을 수 없다(canReadExport)
const noCost: Ctx = asCtx('u-nocost', { ...OLD_ADMIN, cost: 0 })
const user: Ctx = asUser('u-user')
const off = (c: Ctx): Ctx => ({ ...c, features: new Set<FeatureId>(DEFAULT_ON.filter((f) => f !== 'monthly-export')) })

// 고정한 "지금" — 한국 날짜 2026-12-29. 고를 수 있는 범위는 2023-01 ~ 2026-12
const NOW = new Date('2026-12-29T03:00:00Z')

beforeEach(cleanDb)
afterAll(async () => { await cleanDb(); await prisma.$disconnect() })

const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex')

/** zip 을 끝머리에서 거꾸로 읽어 이름 → 바이트(쓰는 코드와 다른 길) */
function unzip(z: Uint8Array): Map<string, Uint8Array> {
  const v = new DataView(z.buffer, z.byteOffset, z.byteLength)
  const end = z.length - 22
  let p = v.getUint32(end + 16, true)
  const out = new Map<string, Uint8Array>()
  for (let i = 0; i < v.getUint16(end + 10, true); i++) {
    const size = v.getUint32(p + 24, true)
    const nameLen = v.getUint16(p + 28, true)
    const local = v.getUint32(p + 42, true)
    const name = new TextDecoder().decode(z.subarray(p + 46, p + 46 + nameLen))
    const at = local + 30 + v.getUint16(local + 26, true)
    out.set(name, z.slice(at, at + size))
    p += 46 + nameLen
  }
  return out
}

/** 테스트 밑자료 — 그 달의 묶음 행과 파일을 바로 둔다(내용은 달마다 다른 바이트) */
async function bundle(period: string, opts: { hasCost?: boolean } = {}) {
  const bytes = new TextEncoder().encode(`묶음 ${period}`)
  const fileKey = `exports/${period}-test.zip`
  await fileStore().put(fileKey, bytes, 'application/zip')
  return prisma.exportSnapshot.create({
    data: {
      period, fileKey, sha256: sha(bytes), size: bytes.byteLength, files: [], hasCost: opts.hasCost ?? false, origin: 'SCHEDULE',
      generatedAt: kstMonthStart(shiftPeriod(period, 1)),
    },
  })
}

describe('기간 다운로드 — 저장된 원본을 그대로 담는다', () => {
  it('실제로 만든 묶음을 담으면 안의 zip 의 SHA-256 이 저장된 기록 · 달별 다운로드와 같다', async () => {
    await registerAsset(admin, {
      name: '노트북', serial: null, classId: null, attrs: {}, model: null,
      osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null,
    })
    // 2026-12-01 09:00 에 돈 작업 → 2026-11 묶음
    await runMonthlyExport(new Date(kstMonthStart('2026-12').getTime() + 9 * 3_600_000))
    const s = await prisma.exportSnapshot.findUniqueOrThrow({ where: { period: '2026-11' } })
    const f = await getExportRangeFile(admin, { from: '2026-11', to: '2026-11' }, NOW)
    expect(f.filename).toBe('K-ITAM_월별 묶음_202611-202611.zip')
    const inner = unzip(f.bytes).get('월간 내보내기 2026-11.zip')!
    expect(sha(inner)).toBe(s.sha256)
    expect(sha(inner)).toBe(sha((await getExportFile(admin, s.id)).bytes))
  })

  it('연도 하나 — 그 해의 묶음만, 이름은 실제로 담은 첫 달 · 마지막 달', async () => {
    for (const p of ['2025-02', '2025-03', '2025-11', '2026-01']) await bundle(p)
    const f = await getExportRangeFile(admin, { from: '2025-01', to: '2025-12' }, NOW)
    expect([...unzip(f.bytes).keys()]).toEqual(['월간 내보내기 2025-02.zip', '월간 내보내기 2025-03.zip', '월간 내보내기 2025-11.zip'])
    expect(f.filename).toBe('K-ITAM_월별 묶음_202502-202511.zip')
  })

  it('한 달 · 연도를 넘는 기간', async () => {
    for (const p of ['2025-11', '2025-12', '2026-01', '2026-02']) await bundle(p)
    expect([...unzip((await getExportRangeFile(admin, { from: '2026-01', to: '2026-01' }, NOW)).bytes).keys()]).toEqual(['월간 내보내기 2026-01.zip'])
    const f = await getExportRangeFile(admin, { from: '2025-12', to: '2026-01' }, NOW)
    expect([...unzip(f.bytes).keys()]).toEqual(['월간 내보내기 2025-12.zip', '월간 내보내기 2026-01.zip'])
    expect(f.filename).toBe('K-ITAM_월별 묶음_202512-202601.zip')
  })

  it('없는 달은 빼고 담는다 — 화면의 연도 칸 수와 받을 수 있는 달이 같다', async () => {
    for (const p of ['2026-07', '2026-09']) await bundle(p)
    const f = await getExportRangeFile(admin, { from: '2026-07', to: '2026-09' }, NOW)
    expect([...unzip(f.bytes).keys()]).toEqual(['월간 내보내기 2026-07.zip', '월간 내보내기 2026-09.zip'])
    const list = await listExports(admin, NOW)
    expect(list.range.years).toEqual([{ year: 2026, count: 2 }])
    expect(list.range.periods.sort()).toEqual(['2026-07', '2026-09'])
  })

  it('담을 묶음이 하나도 없으면 404', async () => {
    await bundle('2026-07')
    await expect(getExportRangeFile(admin, { from: '2026-08', to: '2026-09' }, NOW)).rejects.toThrow(NotFound)
  })
})

describe('기간 판정 — 서버가 다시 확인한다', () => {
  it('3년 전 1월보다 이르거나 이번 달보다 늦으면 400', async () => {
    await bundle('2023-01')
    await expect(getExportRangeFile(admin, { from: '2022-12', to: '2023-01' }, NOW)).rejects.toThrow(Invalid)
    await expect(getExportRangeFile(admin, { from: '2026-12', to: '2027-01' }, NOW)).rejects.toThrow(Invalid)
    // 경계는 받는다
    expect((await getExportRangeFile(admin, { from: '2023-01', to: '2023-01' }, NOW)).filename).toBe('K-ITAM_월별 묶음_202301-202301.zip')
  })

  it('순서가 반대 · 형식이 틀리면 400', async () => {
    await expect(getExportRangeFile(admin, { from: '2026-09', to: '2026-07' }, NOW)).rejects.toThrow('종료 월이 시작 월보다 앞섭니다.')
    await expect(getExportRangeFile(admin, { from: '2026-7', to: '2026-09' }, NOW)).rejects.toThrow(Invalid)
    await expect(getExportRangeFile(admin, { from: '2026-13', to: '2026-13' }, NOW)).rejects.toThrow(Invalid)
  })
})

describe('권한 — 묶음 행마다 canReadExport', () => {
  it('권한 없는 계정은 404 — 기능이 꺼져 있어도 404', async () => {
    await bundle('2026-07')
    await expect(getExportRangeFile(user, { from: '2026-07', to: '2026-07' }, NOW)).rejects.toThrow(NotFound)
    await expect(getExportRangeFile(off(admin), { from: '2026-07', to: '2026-07' }, NOW)).rejects.toThrow(NotFound)
  })

  it('비용을 볼 수 없으면 계약·비용이 든 묶음은 빼고, 그것뿐이면 404', async () => {
    await bundle('2026-07', { hasCost: true })
    await bundle('2026-08')
    const f = await getExportRangeFile(noCost, { from: '2026-07', to: '2026-08' }, NOW)
    expect([...unzip(f.bytes).keys()]).toEqual(['월간 내보내기 2026-08.zip'])
    await expect(getExportRangeFile(noCost, { from: '2026-07', to: '2026-07' }, NOW)).rejects.toThrow(NotFound)
    expect((await listExports(noCost, NOW)).range.periods).toEqual(['2026-08'])
  })
})

describe('저장된 파일이 없거나 손상되면 전체 실패', () => {
  it('파일이 없으면 그 달을 문장에 적고 아무것도 보내지 않는다', async () => {
    await bundle('2026-07')
    const s = await bundle('2026-08')
    await fileStore().delete(s.fileKey)
    await expect(getExportRangeFile(admin, { from: '2026-07', to: '2026-08' }, NOW)).rejects.toThrow(Conflict)
    await expect(getExportRangeFile(admin, { from: '2026-07', to: '2026-08' }, NOW)).rejects.toThrow('2026/08')
  })

  it('SHA-256 이 기록과 다르면 실패', async () => {
    const s = await bundle('2026-07')
    await fileStore().put(s.fileKey, new TextEncoder().encode('바뀐 내용'), 'application/zip')
    await expect(getExportRangeFile(admin, { from: '2026-07', to: '2026-07' }, NOW)).rejects.toThrow(/2026\/07.*무결성 확인값/)
  })
})
