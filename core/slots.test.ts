import { describe, expect, it, vi } from 'vitest'
import type { Ctx } from '@/core/domain/auth/ctx'
import { asSuper, asUser } from '@/tests/ctx'

/**
 * core 의 새 창구 넷(step-U U-2). 모듈 등록은 아직 비어 있으므로 가짜 등록을 넣어 모으는 방식을 본다.
 * `@/modules` 를 바꿔 끼운다 — core 는 등록 지점 하나(`core/slots.ts`)로만 모듈을 안다.
 */
vi.mock('@/modules', () => {
  const field = (key: string, group: string, order: number) => ({
    key, area: 'asset', label: key, group, order, defaults: { general: false, manager: true },
  })
  return {
    slots: [
      {
        id: 'm1',
        layer: 1,
        panels: [
          { place: 'dashboard.main', order: 20, load: async () => ({ default: () => 'm1-main' }) },
          { place: 'asset.detail', order: 1, load: async () => ({ default: () => 'm1-asset' }) },
        ],
        settings: [{ label: '접속 보안', path: '관리자 설정 › 접속 보안', description: '허용 IP', href: '/settings/ip', keywords: ['IP'], can: (c: Ctx) => c.role === 'SUPERADMIN' }],
        visibility: [field('person.email', '임직원', 2), field('software.holder', '소프트웨어', 4)],
        managedBy: async (_c: Ctx, ids: string[]) =>
          new Map(ids.filter((i) => i === 'p1').map((i) => [i, [{ kind: 'software', id: 's1', label: 'Sketchline', href: '/software/s1' }]])),
      },
      {
        id: 'm2',
        layer: 2,
        panels: [{ place: 'dashboard.main', order: 10, can: (c: Ctx) => c.role === 'SUPERADMIN', load: async () => ({ default: () => 'm2-main' }) }],
        settings: [{ label: 'Slack 연결', path: '관리자 설정 › 알림 · Slack', description: '테스트 발송', href: '/settings/admin', keywords: ['슬랙'] }],
        visibility: [field('asset.serial', '하드웨어 자산', 3), field('software.seats', '소프트웨어', 1)],
        managedBy: async (_c: Ctx, ids: string[]) =>
          new Map(ids.map((i) => [i, [{ kind: 'asset', id: `a-${i}`, label: 'LT-0001', href: '/assets/a' }]])),
      },
    ],
  }
})

const { managedByOf, panelsOf, settingsOf, visibilityFieldsOf } = await import('./slots')
const user: Ctx = asUser('u')
const su: Ctx = asSuper('s')

describe('panelsOf — 그 자리의 조각, 볼 수 있는 것만, 순서대로', () => {
  it('자리로 고르고 order 로 늘어놓는다', () => {
    expect(panelsOf(su, 'dashboard.main').map((p) => p.order)).toEqual([10, 20])
    expect(panelsOf(su, 'asset.detail')).toHaveLength(1)
    expect(panelsOf(su, 'org.summary')).toEqual([])
  })
  it('can 이 막은 조각은 오지 않는다', () => {
    expect(panelsOf(user, 'dashboard.main').map((p) => p.order)).toEqual([20])
  })
})

describe('settingsOf — 권한으로 거른 목록만 내려보낸다', () => {
  const fromModules = (list: { href: string }[]) => list.filter((i) => i.href === '/settings/ip' || i.href === '/settings/admin')
  it('막힌 항목은 목록에 없고, can 은 화면으로 나가지 않는다', () => {
    expect(fromModules(settingsOf(user)).map((i) => i.href)).toEqual(['/settings/admin'])
    const all = settingsOf(su)
    expect(fromModules(all).map((i) => i.href)).toEqual(['/settings/ip', '/settings/admin'])
    expect(all.every((i) => !('can' in i))).toBe(true)
  })
  it('core 의 설정도 같이 모은다 — 권한 없는 사람에게는 일반 설정만, 묶음은 일반 → 관리자 → 최고 관리자 → 왼쪽 메뉴 계정 순서', () => {
    const mine = settingsOf(user).filter((i) => !fromModules([i]).length)
    expect([...new Set(mine.map((i) => i.path))]).toEqual(['일반 설정'])
    const heads = settingsOf(su).map((i) => i.path.split(' › ')[0])
    expect([...new Set(heads)]).toEqual(['일반 설정', '관리자 설정', '최고 관리자 설정', '계정'])
  })
})

describe('visibilityFieldsOf — 묶음 순서는 core, 묶음 안은 order', () => {
  it('모듈 등록 순서가 아니라 소프트웨어 → 하드웨어 자산 → 임직원 순서다', () => {
    expect(visibilityFieldsOf().map((f) => f.key)).toEqual([
      'software.seats', 'software.holder', 'asset.serial', 'person.email',
    ])
  })
})

describe('managedByOf — 여러 사람을 한 번에, 모듈의 것을 사람마다 합친다', () => {
  it('두 모듈이 낸 것을 합치고, 맡은 것이 없는 사람은 그 모듈 몫만 받는다', async () => {
    const m = await managedByOf(su, ['p1', 'p2', 'p1'])
    expect(m.get('p1')?.map((i) => i.kind)).toEqual(['software', 'asset'])
    expect(m.get('p2')?.map((i) => i.kind)).toEqual(['asset'])
  })
  it('사람이 없으면 모듈을 부르지 않고 빈 지도', async () => {
    expect((await managedByOf(su, [])).size).toBe(0)
  })
})

describe('assetDaysFrom — 자산 상세 라이프사이클 축의 위 층 날(04-architecture assetDays, 리뷰 R-190)', () => {
  it('모듈마다 받은 날을 모으고, 실패한 모듈의 날만 뺀다 — 화면은 그린다', async () => {
    const { assetDaysFrom } = await import('./slots')
    const got = await assetDaysFrom([
      { id: 'a', assetDays: async () => [{ key: 'acquired', role: 'start', label: '취득', day: '2024-03-04' }] },
      { id: 'b', assetDays: async () => { throw new Error('boom') } },
      { id: 'c' },
      { id: 'd', assetDays: async (_ctx, id) => [{ key: 'eos', role: 'end', label: '보안 지원 종료', day: id === 'x' ? null : '2028-10-14' }] },
    ], su, 'x')
    expect(got).toEqual([
      { key: 'acquired', role: 'start', label: '취득', day: '2024-03-04' },
      { key: 'eos', role: 'end', label: '보안 지원 종료', day: null },
    ])
  })
})
