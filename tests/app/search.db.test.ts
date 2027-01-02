// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
// 전체 검색(screens "전체 검색", step-U U-10) — 묶음마다 그 목록의 조회 권한 · 공개 범위(기본값)로 거른다.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { searchOf, type SearchGroup } from '@/core/slots'
import { registerAsset } from '@/modules/lifecycle/service'
import { createPerson } from '@/modules/directory/service'
import { createSoftware } from '@/modules/account/service'
import { OLD_ADMIN, asCtx, asUser } from '@/tests/ctx'

/** 소프트웨어 묶음을 일부러 실패시키는 스위치 — 나머지 묶음은 그대로 나오는지 본다. */
const fault = vi.hoisted(() => ({ software: false }))
vi.mock('@/modules/account/service', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/modules/account/service')>()
  return {
    ...real,
    listSoftwareHits: async (...args: Parameters<typeof real.listSoftwareHits>) => {
      if (fault.software) throw Object.assign(new Error(`질의 실패 — ${args[1]}`), { code: 'P9999' })
      return real.listSoftwareHits(...args)
    },
  }
})

const admin: Ctx = asCtx('u-admin', OLD_ADMIN)
const user: Ctx = asUser('u-user')

beforeEach(cleanDb)
afterEach(() => { fault.software = false; vi.restoreAllMocks() })
afterAll(async () => { await cleanDb(); await prisma.$disconnect() })

const kinds = (g: SearchGroup[]) => g.map((x) => x.kind)
const hitsOf = (g: SearchGroup[], kind: string) => g.find((x) => x.kind === kind)?.hits ?? []

/** 홍길순(가상 이메일)이 쓰는 노트북 하나와 소프트웨어 하나. */
async function world() {
  const p = await createPerson(admin, { email: 'gilsoon.search@example.com', name: '홍길순', orgId: null, jobRoleId: null })
  const { id } = await registerAsset(admin, {
    name: '노바북 개발용', serial: 'C02SEARCH77', classId: null, attrs: {}, model: 'Novabook Pro 14',
    osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null,
  })
  const asset = await prisma.asset.update({ where: { id }, data: { holderId: p.id, opStatus: 'IN_USE' } })
  await createSoftware(admin, { name: '검색용 디자인 툴', vendor: 'Figmo', type: 'SAAS', note: null })
  return { p, asset }
}

describe('전체 검색 (step-U U-10)', () => {
  it('일반 사용자 — 남의 자산의 일련번호 · 사용자 이름으로는 자산이 없고, 자산번호 · 이름 · 모델로는 나온다', async () => {
    const { asset } = await world()
    expect(hitsOf(await searchOf(user, 'C02SEARCH'), 'asset')).toEqual([])
    expect(hitsOf(await searchOf(user, '홍길순'), 'asset')).toEqual([])
    const byNo = hitsOf(await searchOf(user, asset.assetNo), 'asset')
    expect(byNo.map((h) => h.id)).toEqual([asset.id])
    expect(byNo[0]!.sub).not.toContain('홍길순')
    expect(byNo[0]!.href).toBe(`/assets/${asset.id}`)
    expect(hitsOf(await searchOf(user, 'novabook pro'), 'asset').map((h) => h.id)).toEqual([asset.id])
  })

  it('공개 범위가 보이는 사람(관리 권한) — 일련번호 · 사용자 이름으로도 찾고 보조 줄에 사용자', async () => {
    const { asset } = await world()
    expect(hitsOf(await searchOf(admin, 'c02search'), 'asset').map((h) => h.id)).toEqual([asset.id])
    const byHolder = hitsOf(await searchOf(admin, '홍길순'), 'asset')
    expect(byHolder.map((h) => h.id)).toEqual([asset.id])
    expect(byHolder[0]!.sub).toContain('홍길순')
  })

  it('이메일이 숨김이면 이메일 일부로 사람을 찾지 못한다 — 보이면 찾는다. 파기한 사람은 찾지 않는다', async () => {
    const { p } = await world()
    expect(hitsOf(await searchOf(user, 'gilsoon.search'), 'person')).toEqual([])
    expect(hitsOf(await searchOf(admin, 'gilsoon.search'), 'person').map((h) => h.id)).toEqual([p.id])
    expect(hitsOf(await searchOf(user, '홍길순'), 'person').map((h) => h.href)).toEqual([`/people/${p.id}`])
    await prisma.personDisposal.create({
      data: { personId: p.id, retainedUntil: new Date('2026-01-01'), disposedAt: new Date(), disposedBy: 'u-admin', method: 'MASK' },
    })
    expect(hitsOf(await searchOf(admin, '홍길순'), 'person')).toEqual([])
  })

  it('한 글자 · 공백 · · 만 있으면 찾지 않는다 — · 는 변환하지 않는다(13-441 · 리뷰 R-403)', async () => {
    await world()
    expect(await searchOf(admin, '맥')).toEqual([])
    expect(await searchOf(admin, ' · ')).toEqual([])
    expect(hitsOf(await searchOf(admin, '노바북·개발용'), 'asset')).toHaveLength(0)
  })

  it('묶음 순서는 자산 · 사람 · 소프트웨어, 묶음마다 5건까지', async () => {
    await world()
    for (let i = 0; i < 7; i++) {
      await registerAsset(admin, {
        name: `검색용 모니터 ${i}`, serial: null, classId: null, attrs: {}, model: null,
        osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null,
      })
    }
    const g = await searchOf(admin, '검색용')
    expect(kinds(g)).toEqual(['asset', 'software'])
    expect(hitsOf(g, 'asset')).toHaveLength(5)
    expect(hitsOf(g, 'software')[0]!.sub).toContain('플랜 0개')
  })

  it('묶음 하나가 던져도 나머지는 나오고, 로그에 검색어가 없다', async () => {
    await world()
    fault.software = true
    const lines: string[] = []
    for (const k of ['log', 'warn', 'error', 'info'] as const) {
      vi.spyOn(console, k).mockImplementation((...a: unknown[]) => { lines.push(a.map(String).join(' ')) })
    }
    const g = await searchOf(admin, '검색용 디자인')
    expect(kinds(g)).not.toContain('software')
    expect(lines.some((l) => l.includes('"kind":"software"') && l.includes('P9999'))).toBe(true)
    expect(lines.join('\n')).not.toContain('검색용 디자인')
    const g2 = await searchOf(admin, '홍길순')
    expect(kinds(g2)).toEqual(['asset', 'person'])
    expect(lines.join('\n')).not.toContain('홍길순')
  })
})
