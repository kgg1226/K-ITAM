import { describe, expect, it } from 'vitest'
import { importEntries, importsFrom, pickImport, tabsOf, type ImportEntry } from './slots'
import type { Area, Ctx, Level } from '@/core/domain/auth/ctx'
import { FEATURES } from '@/core/domain/features'
import { asCtx, asSuper } from '@/tests/ctx'

// 가져오기 공통 화면(flows/integrity 14-0 · 03-decisions 13-387 · 리뷰 R-322). DB 없이 실제 등록으로 종류 · 탭을 본다 —
// 접속 위치 기록 켜짐(`enabled`)만 가짜로 바꾼다.
const ALL_ON = new Set(FEATURES.map((f) => f.id))
const who = (perms: Partial<Record<Area, Level>>): Ctx => ({ ...asCtx('u-1', perms), features: ALL_ON })
const real = (accessOn: boolean): ImportEntry[] =>
  importEntries().map((e) => (e.enabled ? { ...e, enabled: async () => accessOn } : e))
const kindsOf = async (ctx: Ctx, accessOn = true) => (await importsFrom(real(accessOn), ctx)).map((e) => e.kind)
const hasTab = (ctx: Ctx) => tabsOf(ctx, '/assets').some((n) => n.href === '/import')

describe('가져오기 종류 — 권한 조합별 표시 종류와 탭(14-0)', () => {
  it('실제 등록은 다섯 종류이고 순서는 자산 · 임직원 · 교육 이수 · 구매 정보 · 원격 접속 기록', () => {
    const all = importEntries()
    expect(new Set(all.map((e) => e.kind)).size).toBe(all.length)
    expect([...all].sort((a, b) => a.order - b.order).map((e) => [e.kind, e.label])).toEqual([
      ['asset', '자산'], ['people', '임직원'], ['training', '교육 이수'], ['purchase', '구매 정보'], ['access', '원격 접속 기록'],
    ])
  })

  it.each([
    ['자산만', { asset: 2 }, ['asset'], true],
    ['임직원만', { directory: 2 }, ['people', 'training'], true],
    ['비용만', { cost: 2 }, ['purchase'], true],
    ['로그인 이력만', { login_log: 1 }, ['access'], false],
    ['조회만(수정 없음)', { asset: 1, directory: 1, cost: 1 }, [], false],
  ] as const)('%s', async (_name, perms, kinds, tab) => {
    const ctx = who(perms)
    expect(await kindsOf(ctx)).toEqual(kinds)
    expect(hasTab(ctx)).toBe(tab)
  })

  it('전체 — 최고 관리자는 다섯 종류 모두, 탭도 있다', async () => {
    const ctx = { ...asSuper('s-1'), features: ALL_ON }
    expect(await kindsOf(ctx)).toEqual(['asset', 'people', 'training', 'purchase', 'access'])
    expect(hasTab(ctx)).toBe(true)
  })

  it('접속 위치 기록이 꺼져 있으면 원격 접속 기록을 표시하지 않는다', async () => {
    const ctx = { ...asSuper('s-1'), features: ALL_ON }
    expect(await kindsOf(ctx, false)).toEqual(['asset', 'people', 'training', 'purchase'])
    expect(await kindsOf(who({ login_log: 1 }), false)).toEqual([])
  })

  it('추가 조건을 읽지 못하면 그 종류만 뺀다', async () => {
    const ctx = { ...asSuper('s-1'), features: ALL_ON }
    const broken = importEntries().map((e) => (e.enabled ? { ...e, enabled: async () => { throw new Error('읽기 실패') } } : e))
    expect((await importsFrom(broken, ctx)).map((e) => e.kind)).toEqual(['asset', 'people', 'training', 'purchase'])
  })

  it('꺼진 기능의 종류는 뺀다 — 지금 다섯 종류는 끌 수 없는 기본 기능이라 가짜 등록으로 본다', async () => {
    const fake: ImportEntry = { kind: 'x', order: 9, label: 'X', can: () => true, feature: 'people-sync', load: async () => ({ default: () => null }) }
    const ctx = { ...asSuper('s-1'), features: new Set() } as unknown as Ctx
    expect((await importsFrom([fake], ctx)).map((e) => e.kind)).toEqual([])
    expect((await importsFrom([fake], { ...ctx, features: ALL_ON })).map((e) => e.kind)).toEqual(['x'])
  })
})

describe('pickImport — 주소의 kind', () => {
  const kinds = [{ kind: 'people' }, { kind: 'training' }]
  it('있는 종류는 그대로', () => expect(pickImport(kinds, 'training')?.kind).toBe('training'))
  it('없거나 권한 없는 종류이면 가능한 첫 종류', () => {
    expect(pickImport(kinds, undefined)?.kind).toBe('people')
    expect(pickImport(kinds, 'asset')?.kind).toBe('people')
  })
  it('가능한 종류가 없으면 null — 화면은 권한 없음(404)', () => expect(pickImport([], 'asset')).toBeNull())
})
