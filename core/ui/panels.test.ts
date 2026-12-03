import { describe, expect, it } from 'vitest'
import { loadPanels, loadTabs, nothingDrawn, pickTab } from './panels'
import { asUser } from '@/tests/ctx'

const ctx = asUser('u')

describe('loadPanels — 조각 하나가 실패해도 나머지는 그린다(05-questions U2-1)', () => {
  it('불러오기 실패 · 그리기 실패는 그 자리만 비우고, 성공한 조각은 그대로 둔다', async () => {
    const out = await loadPanels(
      [
        { place: 'dashboard.main', order: 1, load: async () => ({ default: () => 'ok-1' }) },
        { place: 'dashboard.main', order: 2, load: async () => { throw new Error('모듈을 못 불러옴') } },
        { place: 'dashboard.main', order: 3, load: async () => ({ default: async () => { throw new Error('DB 오류') } }) },
        { place: 'dashboard.main', order: 4, load: async () => ({ default: async ({ subjectId }) => `ok-${subjectId}` }) },
      ],
      { ctx, locale: 'ko', subjectId: 'x' },
    )
    expect(out).toEqual([{ ok: true, node: 'ok-1' }, { ok: false }, { ok: false }, { ok: true, node: 'ok-x' }])
  })
})

describe('loadTabs · pickTab — 조각을 탭으로(04-architecture, 03-decisions 13-22)', () => {
  const props = { ctx, locale: 'ko', subjectId: 'x' }
  const noop = async () => ({ default: () => null })
  const panel = (order: number, key: string, count: () => Promise<number | null>) =>
    ({ place: 'person.detail' as const, order, load: noop, tab: { key, label: key, count } })

  it('건수가 null 인 조각(보이지 않는 사람)은 탭째 빼고, 건수를 읽다 실패하면 탭은 두고 건수만 비운다', async () => {
    const tabs = await loadTabs([
      panel(10, 'assets', async () => 2),
      panel(20, 'licenses', async () => null),
      panel(30, 'broken', async () => { throw new Error('DB 오류') }),
    ], props)
    expect(tabs.map((t) => [t.key, t.count])).toEqual([['assets', 2], ['broken', undefined]])
  })

  it('고른 탭 — 주소의 값이 보이는 탭이면 그것, 없거나 모르는 값 · 숨겨진 탭이면 첫 탭, 탭이 없으면 null', () => {
    const tabs = [{ key: 'assets' }, { key: 'licenses' }]
    expect(pickTab(tabs, 'licenses')).toBe('licenses')
    expect(pickTab(tabs, undefined)).toBe('assets')
    expect(pickTab(tabs, 'nope')).toBe('assets')
    expect(pickTab([{ key: 'licenses' }], 'assets')).toBe('licenses')
    expect(pickTab([], 'assets')).toBeNull()
  })
})

describe('nothingDrawn — 자리의 조각이 모두 비었는가(퇴사 정리 상자 "정리할 것이 없습니다.", 리뷰 R-68)', () => {
  it('모든 조각이 null · undefined · false 를 그렸을 때만 참이고, 실패한 조각이 있으면 거짓이다', () => {
    expect(nothingDrawn([{ ok: true, node: null }, { ok: true, node: undefined }, { ok: true, node: false }])).toBe(true)
    expect(nothingDrawn([])).toBe(true)
    expect(nothingDrawn([{ ok: true, node: null }, { ok: true, node: 'row' }])).toBe(false)
    expect(nothingDrawn([{ ok: true, node: null }, { ok: false }])).toBe(false)
  })
})
