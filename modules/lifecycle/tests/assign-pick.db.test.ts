// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
// 자산 배정 창의 받는 사람 후보(03-decisions 13-364 · 리뷰 R-280) — 서약 기록 유무는 그 자산을 배정할 수 있는 사람에게만, 그 자산 기준.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb } from '@/tests/db/clean'
import { NotFound } from '@/core/domain/errors'
import { asCtx } from '@/tests/ctx'
import { listPeopleToPick } from '@/modules/directory/reads'
import { listAssignPeopleToPick, registerAsset } from '../service'

const blank = {
  serial: null, attrs: {}, model: null, osProduct: null,
  osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null,
}
const editor = asCtx('u-editor', { asset: 2 })

let mine: string
let other: string
let mgr: string

beforeEach(async () => {
  await cleanDb()
  mgr = (await prisma.person.create({ data: { email: 'pick-mgr@example.com', name: '맡은사람' } })).id
  await prisma.person.create({ data: { email: 'pick-new@example.com', name: '새사람' } })
  mine = (await registerAsset(editor, { name: '노트북', classId: null, ...blank })).id
  other = (await registerAsset(editor, { name: '모니터', classId: null, ...blank })).id
  await prisma.asset.update({ where: { id: mine }, data: { managerId: mgr } })
})

afterAll(async () => {
  await cleanDb()
  await prisma.$disconnect()
})

describe('listAssignPeopleToPick — 그 자산을 배정하는 사람의 후보', () => {
  it('asset 수정 없는 관리 책임자가 맡은 자산을 배정할 때 서약 없는 사람이 보인다', async () => {
    const asMgr = asCtx('u-mgr', { directory: 1 }, mgr)
    const r = await listAssignPeopleToPick(asMgr, mine, null)
    expect(r.rows.length).toBeGreaterThan(0)
    expect(r.rows.every((p) => p.noPledge === true)).toBe(true)
  })

  it('맡지 않은 자산은 404, 자산을 정하지 않은 칸(임직원 후보)에는 서약 기록 유무가 없다', async () => {
    const asMgr = asCtx('u-mgr', { directory: 1 }, mgr)
    await expect(listAssignPeopleToPick(asMgr, other, null)).rejects.toBeInstanceOf(NotFound)
    expect((await listPeopleToPick(asMgr, 'assignable', null)).rows.every((p) => p.noPledge === false)).toBe(true)
  })

  it('맡은 사람도 권한도 없으면 404', async () => {
    await expect(listAssignPeopleToPick(asCtx('u-viewer', { directory: 1 }), mine, null)).rejects.toBeInstanceOf(NotFound)
  })
})
