// 기능 켜고 끄기의 규칙(03-flows 37, 03-decisions 13-339 · 13-341 · 리뷰 R-287) — 순수 함수만
import { describe, expect, it } from 'vitest'
import {
  DEFAULT_ON, FEATURES, featureOfPath, isFeatureOn, isToggleable, nextFeaturesOn, parseFeaturesOn, type FeatureId,
} from './features'

describe('묶음 (13-339 ②)', () => {
  it('기본 11 · 운영 9 · 보안과 심사 16(증적 일감이 하나씩 더한다 — 사고 대응 모의훈련 R-289 포함, 운영에 임직원 자동 반영 R-300 · 등록되지 않은 업무 도구 찾기 R-301)', () => {
    const count = (g: string) => FEATURES.filter((f) => f.group === g).length
    expect([count('BASIC'), count('OPS'), count('AUDIT')]).toEqual([11, 9, 16])
  })
  it('처음 설치 값은 운영 묶음 전부 — 기본 묶음은 저장하지 않는다', () => {
    expect(DEFAULT_ON).toEqual(['monthly-export', 'inventory-audit', 'eol', 'network-map', 'feedback'])
    expect(isToggleable('asset')).toBe(false)
    expect(isToggleable('eol')).toBe(true)
  })
  it('기본 묶음에는 주소 꼴을 두지 않는다 — 끌 수 없는 기능을 404 로 돌리지 않게', () => {
    for (const f of FEATURES.filter((x) => x.group === 'BASIC')) expect([f.id, f.pages.length + f.apis.length]).toEqual([f.id, 0])
  })
})

describe('저장값 읽기', () => {
  it('값이 없으면 처음 설치 값, 모르는 열쇠 · 기본 묶음은 버린다', () => {
    expect([...parseFeaturesOn(undefined)]).toEqual(DEFAULT_ON)
    expect([...parseFeaturesOn(['eol', 'asset', 'nope', 3])]).toEqual(['eol'])
    expect([...parseFeaturesOn([])]).toEqual([])
  })
  it('기본 묶음은 목록과 관계없이 켜짐, 목록을 모르면 처음 설치 값', () => {
    const none = new Set<FeatureId>()
    expect(isFeatureOn(none, 'asset')).toBe(true)
    expect(isFeatureOn(none, 'eol')).toBe(false)
    expect(isFeatureOn(undefined, 'eol')).toBe(true)
  })
})

describe('주소 → 기능', () => {
  it.each([
    ['/ko/eol', 'eol'], ['/ko/eol/abc', 'eol'], ['/api/eol/products', 'eol'],
    ['/ko/audit', 'inventory-audit'], ['/api/audit/rounds/1', 'inventory-audit'],
    ['/ko/network-map', 'network-map'], ['/api/network-map/files', 'network-map'],
    ['/ko/feedback', 'feedback'], ['/api/feedback', 'feedback'],
    ['/api/exports', 'monthly-export'], ['/api/exports/0b6f2f5e-7f8c-4a8e-9a77-1b2c3d4e5f60', 'monthly-export'],
  ])('%s → %s', (path, id) => {
    expect(featureOfPath(path)).toBe(id)
  })
  it.each(['/ko/exports', '/api/exports/instant', '/ko/eolx', '/ko/assets', '/api/assets', '/ko', '/api/auditx'])('%s 는 끌 수 있는 기능에 속하지 않는다', (path) => {
    expect(featureOfPath(path)).toBeNull()
  })
})

describe('켜기 · 끄기', () => {
  const on = new Set<FeatureId>(DEFAULT_ON)
  it('끄면 목록에서 빠지고, 켜면 기능 목록 순서로 들어간다', () => {
    const off = nextFeaturesOn(on, 'eol', false)
    expect(off).toEqual({ ok: true, next: ['monthly-export', 'inventory-audit', 'network-map', 'feedback'] })
    const back = nextFeaturesOn(new Set(off.ok ? off.next : []), 'eol', true)
    expect(back).toEqual({ ok: true, next: DEFAULT_ON })
  })
  it('기본 기능은 끌 수 없다', () => {
    expect(nextFeaturesOn(on, 'asset', false)).toEqual({ ok: false, why: 'basic', by: [] })
  })
})
