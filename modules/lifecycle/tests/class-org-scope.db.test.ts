// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
// 분류 트리의 숫자 · "이 분류의 자산"(03-decisions 13-45) · 자산 목록의 조직 거르기 하위 포함(13-44) — 03-flows 6 "조직과 분류의 숫자".
// 숫자와 그 숫자를 눌러 간 목록의 건수가 같은 범위인지 본다.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb } from '@/tests/db/clean'
import { createClass, listClassTree } from '@/modules/classification/service'
import { createOrg } from '@/modules/directory/service'
import { OLD_ADMIN, asCtx, asUser, withVisibility } from '@/tests/ctx'
import { countAssetsByStatus, listAssetPage, listClassAssets, registerAsset, runAction } from '../service'

const admin = asCtx('u-admin', OLD_ADMIN)
const user = asUser('u-user')
const blank = {
  serial: null, attrs: {}, model: null, osProduct: null,
  osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null,
}
const ids = { hw: '', nb: '', mon: '', sw: '', hq: '', team: '', other: '', holder: '' }

beforeAll(async () => {
  await cleanDb()
  // 하드웨어 > 노트북 · 모니터, 소프트웨어(자산 없음)
  ids.hw = (await createClass(admin, { parentId: null, name: '하드웨어', code: 'HW' })).id
  ids.nb = (await createClass(admin, { parentId: ids.hw, name: '노트북', code: 'NB' })).id
  ids.mon = (await createClass(admin, { parentId: ids.hw, name: '모니터', code: 'MON' })).id
  ids.sw = (await createClass(admin, { parentId: null, name: '소프트웨어', code: 'SW' })).id
  // 본부 > 팀, 옆 본부 — 사용자는 팀 · 옆 본부에 한 명씩
  ids.hq = (await createOrg(admin, { parentId: null, name: '본부' })).id
  ids.team = (await createOrg(admin, { parentId: ids.hq, name: '팀' })).id
  ids.other = (await createOrg(admin, { parentId: null, name: '옆 본부' })).id
  const inTeam = await prisma.person.create({ data: { email: 'scope-team@example.local', name: '팀원', orgId: ids.team }, select: { id: true } })
  const inOther = await prisma.person.create({ data: { email: 'scope-other@example.local', name: '옆사람', orgId: ids.other }, select: { id: true } })
  ids.holder = inTeam.id
  // 노트북 12대(팀원 11 · 옆사람 1), 그 가운데 하나 폐기. 모니터 1대(재고)
  for (let n = 1; n <= 12; n++) {
    const a = await registerAsset(admin, { name: `nb-${String(n).padStart(2, '0')}`, classId: ids.nb, ...blank })
    await runAction(admin, { id: a.id, action: 'ASSIGN', holderId: n === 12 ? inOther.id : inTeam.id })
    // 등록 순서가 시각으로 갈리게 — "최근 등록" 순서를 본다
    await prisma.asset.update({ where: { id: a.id }, data: { createdAt: new Date(Date.UTC(2026, 10, n)) } })
  }
  const gone = await prisma.asset.findFirstOrThrow({ where: { name: 'nb-01' } })
  await prisma.asset.update({ where: { id: gone.id }, data: { opStatus: 'DISPOSED', holderId: null } })
  await registerAsset(admin, { name: 'mon-01', classId: ids.mon, ...blank })
})
afterAll(async () => { await cleanDb(); await prisma.$disconnect() })

describe('분류 트리의 숫자 — 하위 분류 포함, 폐기 제외(13-45)', () => {
  it('상위 분류는 하위의 합, 말단은 자기 수, 자산이 없으면 0', async () => {
    const tree = await listClassTree(user)
    const hw = tree.find((n) => n.id === ids.hw)!
    expect(hw.assetCount).toBe(12)
    expect(hw.children.map((c) => [c.name, c.assetCount])).toEqual([['노트북', 11], ['모니터', 1]])
    expect(tree.find((n) => n.id === ids.sw)!.assetCount).toBe(0)
  })

  it('자산 목록 "전체" 는 폐기를 넣으므로 1 크다 — 화면 주석이 적는 차이', async () => {
    const counts = await countAssetsByStatus(admin, { classIds: [ids.nb, ids.mon] })
    expect(counts.total).toBe(13)
    expect(counts.total - counts.DISPOSED).toBe(12)
  })
})

describe('이 분류의 자산 — 최근 10건 · 폐기 제외 · 최하위 분류(13-45)', () => {
  it('상위 분류를 고르면 하위 전체에서 최근 등록 10건, 전체 수는 트리와 같고, 말단 id 를 넘긴다', async () => {
    const out = await listClassAssets(admin, ids.hw)
    expect(out.total).toBe(12)
    expect(out.rows).toHaveLength(10)
    // 모니터(오늘 등록)가 가장 최근, 그다음 노트북 12 · 11 …
    expect(out.rows.slice(0, 3).map((r) => r.name)).toEqual(['mon-01', 'nb-12', 'nb-11'])
    expect(out.rows.map((r) => r.name)).not.toContain('nb-01')
    expect(out.leafIds.sort()).toEqual([ids.nb, ids.mon].sort())
  })

  it('자산이 없는 분류는 빈 목록 · 0, 없는 분류는 NotFound', async () => {
    expect(await listClassAssets(admin, ids.sw)).toEqual({ rows: [], total: 0, leafIds: [ids.sw] })
    await expect(listClassAssets(admin, '00000000-0000-0000-0000-000000000009')).rejects.toThrow()
  })

  it('사용자 이름은 자산 목록과 같은 공개 범위 — 일반 사용자에게는 칸이 없고, 본인 자산은 보인다', async () => {
    const seen = (await listClassAssets(admin, ids.nb)).rows
    expect(seen.find((r) => r.name === 'nb-12')!.holderName).toBe('옆사람')
    const hidden = (await listClassAssets(user, ids.nb)).rows
    expect(hidden.every((r) => !('holderName' in r))).toBe(true)
    const self = (await listClassAssets(asUser('u-team', ids.holder), ids.nb)).rows
    expect(self.find((r) => r.name === 'nb-11')!.holderName).toBe('팀원')
    expect('holderName' in self.find((r) => r.name === 'nb-12')!).toBe(false)
  })
})

describe('자산 목록의 조직 거르기 — 하위 조직까지(13-44)', () => {
  const names = async (f: Parameters<typeof listAssetPage>[1], ctx = admin) =>
    (await listAssetPage(ctx, f, 1, 100)).rows.map((r) => r.name)

  it('상위 조직을 고르면 하위 조직 사람의 자산까지, 건수도 같다', async () => {
    expect(await names({ orgIds: [ids.hq] })).toHaveLength(10)
    expect((await countAssetsByStatus(admin, { orgIds: [ids.hq] })).total).toBe(10)
    expect(await names({ orgIds: [ids.team] })).toHaveLength(10)
    expect(await names({ orgIds: [ids.other] })).toEqual(['nb-12'])
    expect(await names({ orgIds: [ids.hq, ids.other] })).toHaveLength(11)
  })

  it('하나만 받는 orgId(api)도 하위까지 — orgIds 와 함께 오면 겹침', async () => {
    expect(await names({ orgId: ids.hq })).toHaveLength(10)
    expect(await names({ orgId: ids.hq, orgIds: [ids.team] })).toHaveLength(10)
    expect(await names({ orgId: ids.hq, orgIds: [ids.other] })).toEqual([])
  })

  it('없는 조직은 0건 — 거르기가 풀려 전부가 나오지 않는다', async () => {
    expect(await names({ orgIds: ['00000000-0000-0000-0000-000000000009'] })).toEqual([])
    expect(await names({ orgId: '00000000-0000-0000-0000-000000000009' })).toEqual([])
  })

  it('사용자 이름이 숨김이면 조직 거르기를 무시한다(지금과 같다 — 07-permissions)', async () => {
    expect(await names({ orgIds: [ids.other] }, user)).toHaveLength(13)
    const open = withVisibility(user, { 'asset.holder': { general: true, manager: true } })
    expect(await names({ orgIds: [ids.other] }, open)).toEqual(['nb-12'])
  })
})
