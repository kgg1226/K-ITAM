import { describe, expect, it } from 'vitest'
import { guideStepEntries, isTaskStep, startOrderFrom, type GuideStep, type GuideStepState } from './slots'
import type { Area, Ctx, Level } from '@/core/domain/auth/ctx'
import { FEATURES } from '@/core/domain/features'
import { START_ORDER, nextStartStep } from '@/core/domain/start-order'
import { asCtx, asSuper } from '@/tests/ctx'

// 대시보드 시작 순서의 모음 함수(flows/core-common 49 "표시 조건", 03-decisions 13-396 · 리뷰 R-342). DB 없이 실제 등록의 이름 · 권한에
// 가짜 판정을 붙여 본다 — 판정을 몇 번 불렀는지도 센다(숨긴 사람 · 권한이 모자란 사람에게는 읽지 않는다).
const ALL_ON = new Set(FEATURES.map((f) => f.id))
const sup = (): Ctx => ({ ...asSuper('s-1'), features: ALL_ON })
const who = (perms: Partial<Record<Area, Level>>): Ctx => ({ ...asCtx('u-1', perms), features: ALL_ON })

function fake(states: Partial<Record<string, GuideStepState | 'throw'>>) {
  const calls: string[] = []
  const steps: GuideStep[] = guideStepEntries().filter((g) => !isTaskStep(g)).map((g) => ({
    ...g,
    done: async () => async () => {
      calls.push(g.id)
      const s = states[g.id] ?? { done: false }
      if (s === 'throw') throw new Error('읽기 실패')
      return s
    },
  }))
  return { steps, calls }
}

describe('시작 순서 — 표시 조건 · 다음 단계 · 버튼', () => {
  it('새 설치(최고 관리자) — 0 / 6, 다음 단계는 분류, 단계 이름 · 주소는 flows 표 그대로', async () => {
    const { steps } = fake({})
    const v = (await startOrderFrom(steps, sup(), false))!
    expect(v.done).toBe(0)
    expect(v.next).toBe(0)
    expect(v.steps.map((s) => [s.id, s.label, s.button, s.href])).toEqual([
      ['classification', '분류', '분류 추가', '/settings/classification?new=1'],
      ['org-role', '조직 · 직무', '조직 추가', '/settings/org?new=1'],
      ['people', '임직원', 'CSV 가져오기', '/import?kind=people'],
      ['asset', '자산', 'CSV 가져오기', '/import?kind=asset'],
      ['software', '소프트웨어', '소프트웨어 등록', '/software?new=1'],
      ['contract', '계약', '계약 등록', '/contracts/new'],
    ])
    expect(v.steps.map((s) => s.buttonName ?? null)).toEqual([null, null, '임직원 CSV 가져오기', '자산 CSV 가져오기', null, null])
  })

  it('어느 순서로 완료해도 된다 — 완료하지 않은 첫 단계가 다음 단계, 판정이 준 버튼으로 바꾼다', async () => {
    const { steps } = fake({
      classification: { done: true },
      'org-role': { done: false, action: { button: '직무 추가', href: '/settings/job-roles?new=1' } },
      asset: { done: true },
    })
    const v = (await startOrderFrom(steps, sup(), false))!
    expect(v.done).toBe(2)
    expect(v.next).toBe(1)
    expect(v.steps[1]).toMatchObject({ button: '직무 추가', href: '/settings/job-roles?new=1', done: false })
    expect(v.steps.map((s) => s.done)).toEqual([true, false, false, true, false, false])
  })

  it('여섯 단계를 모두 완료하면 카드가 없다', async () => {
    const { steps } = fake(Object.fromEntries(START_ORDER.map((id) => [id, { done: true }])))
    expect(await startOrderFrom(steps, sup(), false)).toBeNull()
  })

  it('숨긴 사람에게는 판정을 읽지 않고 없다', async () => {
    const { steps, calls } = fake({})
    expect(await startOrderFrom(steps, sup(), true)).toBeNull()
    expect(calls).toEqual([])
  })

  it.each([
    ['일반 사용자', {}],
    ['분류 권한이 없음', { asset: 2, directory: 2, job_grade: 2, software: 2, cost: 2 }],
    ['비용 권한이 없음', { asset: 2, directory: 2, job_grade: 2, software: 2, classification: 2 }],
    ['조회만', { asset: 1, directory: 1, job_grade: 1, software: 1, cost: 1, classification: 1 }],
  ] as const)('권한이 하나라도 모자라면 판정을 읽지 않고 없다 — %s', async (_n, perms) => {
    const { steps, calls } = fake({})
    expect(await startOrderFrom(steps, who(perms), false)).toBeNull()
    expect(calls).toEqual([])
  })

  it('기능이 꺼진 단계가 있으면 없다 — 지금 여섯 단계는 끌 수 없는 기본 기능이라 끌 수 있는 기능을 가짜로 붙여 본다', async () => {
    const { steps, calls } = fake({})
    const moved = steps.map((g) => (g.id === 'contract' ? { ...g, feature: 'people-sync' as const } : g))
    const ctx = { ...sup(), features: new Set([...ALL_ON].filter((f) => f !== 'people-sync')) }
    expect(await startOrderFrom(moved, ctx, false)).toBeNull()
    expect(calls).toEqual([])
  })

  it('판정 하나가 실패하면 그 단계만 미완료로 두고 카드는 그대로', async () => {
    const { steps } = fake({ classification: { done: true }, software: 'throw', contract: { done: true } })
    const v = (await startOrderFrom(steps, sup(), false))!
    expect(v.steps.map((s) => s.done)).toEqual([true, false, false, false, false, true])
    expect(v.done).toBe(2)
  })

  it('다음 단계 자리', () => {
    expect(nextStartStep([true, false, true])).toBe(1)
    expect(nextStartStep([true, true])).toBe(-1)
  })
})
