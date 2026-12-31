// 폐기 확인 · 폐기 목록 · 자산번호 영구결번(03-decisions 13-10 · 03-flows "폐기 확인과 폐기 목록" · 01-structure R-35).
// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { Invalid, TransitionDenied } from '@/core/domain/errors'
import { createPerson } from '@/modules/directory/service'
import { OLD_ADMIN, asCtx, asSuper, asUser } from '@/tests/ctx'
import { getAsset, listDisposedAssets, registerAsset, runAction, updateAsset } from '../service'

const admin: Ctx = asCtx('u-admin', OLD_ADMIN)
const su: Ctx = asSuper('u-su')
const viewer: Ctx = asUser('u-viewer')
const blank = {
  classId: null, attrs: {}, model: null, osProduct: null, osRelease: null,
  osEdition: null, warrantyUntil: null, eolUntil: null,
}

beforeEach(cleanDb)
afterAll(async () => { await cleanDb(); await prisma.$disconnect() })

async function pc(name: string, serial: string | null = null) {
  const { id } = await registerAsset(admin, { name, serial, ...blank })
  return prisma.asset.findUniqueOrThrow({ where: { id } })
}
const dispose = (id: string, confirm: { assetNo?: string; serial?: string | null; reason?: string }) =>
  runAction(su, { id, action: 'DISPOSE', confirmAssetNo: confirm.assetNo ?? '', confirmSerial: confirm.serial ?? null, reason: confirm.reason ?? '' })
const disposeEvent = (id: string) => prisma.assetEvent.findFirst({ where: { assetId: id, type: 'DISPOSE' } })

describe('폐기 확인 — 자산번호 · 시리얼을 다시 적고 사유를 받는다(서버도 다시 대조한다)', () => {
  it('틀린 자산번호 · 틀린 시리얼 · 사유 없음이면 막고, 자산은 그대로다', async () => {
    const a = await pc('노트북', 'SN-ABC-1')
    await expect(dispose(a.id, { assetNo: 'NB-9999', serial: a.serial, reason: '노후' })).rejects.toThrow(new Invalid('자산번호가 맞지 않습니다.'))
    await expect(dispose(a.id, { assetNo: a.assetNo, serial: 'SN-ABC-2', reason: '노후' })).rejects.toThrow(new Invalid('시리얼이 맞지 않습니다.'))
    await expect(dispose(a.id, { assetNo: a.assetNo, serial: null, reason: '노후' })).rejects.toThrow(Invalid)
    await expect(dispose(a.id, { assetNo: a.assetNo, serial: a.serial, reason: '   ' })).rejects.toThrow(new Invalid('폐기 사유를 입력하십시오.'))
    await expect(dispose(a.id, { assetNo: a.assetNo, serial: a.serial, reason: '가'.repeat(201) })).rejects.toThrow(Invalid)
    expect((await getAsset(admin, a.id)).opStatus).toBe('IN_STOCK')
    expect(await disposeEvent(a.id)).toBeNull()
  })

  it('맞으면 폐기되고 사유가 폐기 이벤트에 남는다 — 대소문자 · 앞뒤 빈칸은 따지지 않는다', async () => {
    const a = await pc('노트북', 'SN-ABC-1')
    await dispose(a.id, { assetNo: ` ${a.assetNo.toLowerCase()} `, serial: 'sn-abc-1 ', reason: '  노후로 수리 불가  ' })
    expect((await getAsset(admin, a.id)).opStatus).toBe('DISPOSED')
    expect((await disposeEvent(a.id))?.note).toBe('노후로 수리 불가')
  })

  it('시리얼이 없는 자산은 자산번호만 본다', async () => {
    const a = await pc('모니터')
    await dispose(a.id, { assetNo: a.assetNo, reason: '파손' })
    expect((await getAsset(admin, a.id)).opStatus).toBe('DISPOSED')
  })

  it('전이표가 먼저다 — 사용 중인 자산은 맞게 적어도 "폐기할 수 있는 상태가 아니다" 로 막는다', async () => {
    const a = await pc('노트북', 'SN-1')
    const p = await createPerson(admin, { email: 'p@example.com', name: '홍길동', orgId: null, jobRoleId: null })
    await runAction(admin, { id: a.id, action: 'ASSIGN', holderId: p.id })
    await expect(dispose(a.id, { assetNo: a.assetNo, serial: a.serial, reason: '노후' })).rejects.toThrow(TransitionDenied)
  })
})

describe('폐기 목록(listDisposedAssets) — 최근이 위 · 기간 · 공개 범위 · 확인서', () => {
  it('폐기한 자산만, 최근 폐기가 위 — 사유 · 수행자 · 확인서 여부', async () => {
    const old = await pc('옛 노트북', 'SN-OLD')
    const recent = await pc('새 노트북', 'SN-NEW')
    await pc('쓰는 중이 아닌 재고')
    await dispose(old.id, { assetNo: old.assetNo, serial: old.serial, reason: '노후' })
    await dispose(recent.id, { assetNo: recent.assetNo, serial: recent.serial, reason: '파손' })
    // 확인서 — 폐기한 자산에도 첨부를 붙인다(03-flows 16)
    await prisma.attachment.create({ data: { assetId: old.id, fileKey: 'k-old', filename: '폐기 확인서.pdf', size: 10, uploadedBy: 'u-su' } })

    const page = await listDisposedAssets(admin)
    expect(page.total).toBe(2)
    expect(page.rows.map((r) => r.assetNo)).toEqual([recent.assetNo, old.assetNo])
    expect(page.rows.map((r) => r.reason)).toEqual(['파손', '노후'])
    expect(page.rows.map((r) => r.certificate)).toEqual([false, true])
    expect(page.rows[0]).toMatchObject({ name: '새 노트북', serial: 'SN-NEW' })
  })

  it('기간은 폐기 일시의 한국 날짜 — 그 밖은 빠진다', async () => {
    const a = await pc('노트북')
    await dispose(a.id, { assetNo: a.assetNo, reason: '노후' })
    await prisma.assetEvent.updateMany({ where: { assetId: a.id, type: 'DISPOSE' }, data: { occurredAt: new Date('2026-03-31T15:30:00Z') } })
    // 한국 시각 2026-04-01 00:30 이다 — 3월이 아니라 4월에 든다
    expect((await listDisposedAssets(admin, { from: '2026-04-01', to: '2026-04-30' })).total).toBe(1)
    expect((await listDisposedAssets(admin, { from: '2026-03-01', to: '2026-03-31' })).total).toBe(0)
  })

  it('조회 권한 · 공개 범위는 자산 목록과 같다 — 시리얼이 숨김인 사람에게는 칸이 없다', async () => {
    const a = await pc('노트북', 'SN-HIDE')
    await dispose(a.id, { assetNo: a.assetNo, serial: a.serial, reason: '노후' })
    const [row] = (await listDisposedAssets(viewer)).rows
    expect(row?.assetNo).toBe(a.assetNo)
    expect(row && 'serial' in row).toBe(false)
  })
})

describe('자산번호 영구결번 — 폐기한 번호를 다시 쓰지 않는다(02-data-model asset.assetNo · 13-10)', () => {
  it('폐기 뒤 다음 발급 번호는 이어진다 — 되돌아가지 않는다', async () => {
    const a = await pc('노트북')
    await dispose(a.id, { assetNo: a.assetNo, reason: '노후' })
    const b = await pc('새 노트북')
    expect(b.assetNo).not.toBe(a.assetNo)
    const seq = (no: string) => Number(no.split('-').pop())
    expect(seq(b.assetNo)).toBe(seq(a.assetNo) + 1)
  })

  it('카운터를 되돌려 같은 번호가 나와도 등록이 막힌다 — 유일 제약이 폐기 자산까지 걸린다', async () => {
    const a = await pc('노트북')
    await dispose(a.id, { assetNo: a.assetNo, reason: '노후' })
    const s = await prisma.appSetting.findUniqueOrThrow({ where: { id: 1 } })
    await prisma.appSetting.update({ where: { id: 1 }, data: { assetNoSeq: s.assetNoSeq - 1 } })
    await expect(pc('같은 번호를 받을 뻔한 것')).rejects.toMatchObject({ code: 'P2002' })
  })

  it('직접 고치기로 폐기한 자산의 번호를 가져갈 수 없다', async () => {
    const gone = await pc('버린 것')
    await dispose(gone.id, { assetNo: gone.assetNo, reason: '노후' })
    const live = await pc('쓰는 것')
    const v = (await getAsset(admin, live.id)).version
    await expect(updateAsset(admin, { id: live.id, version: v, name: '쓰는 것', serial: null, ...blank, assetNo: gone.assetNo }))
      .rejects.toThrow(/이미|쓰고|번호/)
  })
})
