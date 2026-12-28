// 즉시 내보내기 "핵심 자산 복구 계획"(03-flows 40 · 15, 03-decisions 13-302, 리뷰 R-256).
// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { Forbidden } from '@/core/domain/errors'
import { DEFAULT_ON, type FeatureId } from '@/core/domain/features'
import { parseCsv } from '@/core/domain/csv/parse'
import { kstToday, shiftDays } from '@/core/domain/day'
import { createPerson } from '@/modules/directory/service'
import { createRecoveryTest, registerAsset, updateRecoveryPlan } from '@/modules/lifecycle/service'
import { OLD_ADMIN, asCtx } from '@/tests/ctx'
import { createInstantExport, getInstantExport } from '../service'

const on = (c: Ctx): Ctx => ({ ...c, features: new Set<FeatureId>([...DEFAULT_ON, 'recovery-plan']) })
const admin: Ctx = on(asCtx('u-r256-admin', OLD_ADMIN))
const off: Ctx = { ...admin, features: new Set<FeatureId>(DEFAULT_ON) }
const blank = { attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null, serial: null }

beforeEach(cleanDb)
afterAll(async () => { await cleanDb(); await prisma.$disconnect() })

/** zip 을 끝머리에서 거꾸로 읽는다(instant-r45.db.test.ts 와 같은 방법) */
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

describe('핵심 자산 복구 계획 내보내기', () => {
  it('대상 줄은 기능이 켜졌을 때만 · 핵심 자산 수, 파일은 열 열두 · 복구 담당은 가림을 따른다', async () => {
    const mgr = await createPerson(admin, { email: 'mgr@example.com', name: '한서진', orgId: null, jobRoleId: null })
    const a = await registerAsset(admin, { name: '결제 서버', classId: null, ...blank })
    await registerAsset(admin, { name: '모니터', classId: null, ...blank })
    await prisma.asset.update({ where: { id: a.id }, data: { ciaA: 3, managerId: mgr.id } })
    await updateRecoveryPlan(admin, { id: a.id, version: null, rto: 'D1', rpo: 'H1', alternative: '예비 서버', ownerId: null, attachmentId: null })
    await createRecoveryTest(admin, { id: a.id, testedOn: shiftDays(kstToday(), -3), hours: 2, minutes: 30 })

    expect((await getInstantExport(admin)).targets.find((t) => t.key === 'recovery')).toMatchObject({ label: '핵심 자산 복구 계획', available: true, note: '1건' })
    expect((await getInstantExport(off)).targets.some((t) => t.key === 'recovery')).toBe(false)
    await expect(createInstantExport(off, { targets: ['recovery'], mask: true })).rejects.toThrow(Forbidden)

    const text = (mask: boolean) => async () =>
      unzip((await createInstantExport(admin, { targets: ['recovery'], mask, ...(mask ? {} : { reason: 'AUDIT' }) })).bytes).get('핵심 자산 복구 계획.csv')!
    const [head, ...rows] = parseCsv(await text(false)())
    expect(head).toEqual(['자산번호', '이름', '분류', '복구 목표', '데이터 손실 허용', '대체 수단', '복구 담당', '절차 문서', '최근 테스트일', '걸린 시간', '결과', '테스트 기록 수'])
    expect(rows).toHaveLength(1)
    expect(rows[0]!.slice(1)).toEqual(['결제 서버', '', '1일', '1시간', '예비 서버', '한서진', '', shiftDays(kstToday(), -3), '2시간 30분', '목표 안', '1'])
    const masked = parseCsv(await text(true)())
    expect(masked[1]![6]).not.toBe('한서진')
  })
})
