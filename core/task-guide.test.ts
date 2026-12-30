import { describe, expect, it } from 'vitest'
import { guideStepEntries, taskGuideFrom, taskGuideOf } from './slots'
import type { Ctx } from '@/core/domain/auth/ctx'
import { FEATURES, type FeatureId } from '@/core/domain/features'
import { buildTasks, matchTasks, type TaskView } from '@/core/domain/task-guide'
import { ASSET_MANAGER, asCtx, asSuper, asUser } from '@/tests/ctx'

// 업무 안내(flows/core-common 49 "업무 안내", screens "업무 안내", 03-decisions 13-396 ② · 리뷰 R-343). 판정은 권한 · 기능 ·
// 연결된 임직원만으로 하므로 DB 없이 실제 등록으로 본다(정책 테스트).
const ALL_ON = new Set(FEATURES.map((f) => f.id))
const on = (c: Ctx, off: FeatureId[] = []): Ctx => ({ ...c, features: new Set([...ALL_ON].filter((f) => !off.includes(f))) })
const names = (ts: TaskView[]) => ts.map((t) => t.name)
const steps = (ts: TaskView[], name: string) => ts.find((t) => t.name === name)?.steps.map((s) => s.label)

describe('업무 안내 — 누구에게 무엇이 보이나', () => {
  it('최고 관리자 — 관리 업무 8개, 단계는 flows 표 그대로이고 본인 업무는 없다', () => {
    const ts = taskGuideOf(on(asSuper('s-1', 'p-1')))
    expect(names(ts)).toEqual(['입사', '퇴사', '기기 구매', '소프트웨어 구매', '계약 갱신', '분실', '월간 보고', '일괄 등록'])
    expect(steps(ts, '퇴사')).toEqual(['퇴사 처리', '회수 접수', '계정 해제', '퇴사 확정'])
    expect(steps(ts, '소프트웨어 구매')).toEqual(['소프트웨어 등록', '계약 등록', '계정 할당'])
    expect(ts.find((t) => t.name === '입사')!.steps.map((s) => s.href)).toEqual(['/people?new=1', '/people', '/accounts?new=1'])
  })

  it('자산 담당자 — 권한이 있는 단계만(비용은 조회만이라 계약 등록 · 갱신 · 구매 정보 입력이 없고, 퇴사 처리 · 확정이 없다)', () => {
    const ts = taskGuideOf(on({ ...asCtx('a-1', {}, 'p-2'), perms: ASSET_MANAGER }))
    expect(steps(ts, '퇴사')).toEqual(['회수 접수', '계정 해제'])
    expect(steps(ts, '기기 구매')).toEqual(['자산 등록'])
    expect(steps(ts, '소프트웨어 구매')).toEqual(['소프트웨어 등록', '계정 할당'])
    expect(steps(ts, '계약 갱신')).toEqual(['갱신 예정'])
    // 관리 업무 "분실" 이 보이므로 본인 업무는 붙지 않는다
    expect(names(ts)).not.toContain('내 자산 확인')
  })

  it('일반 사용자 — 본인 업무 2개, 갈 곳은 본인 상세 · 의견 보내기 창', () => {
    const ts = taskGuideOf(on(asUser('u-1', 'p-3')))
    expect(names(ts)).toEqual(['내 자산 확인', '분실'])
    expect(ts[0]!.steps).toEqual([
      { id: 'my-assets', label: '내 자산 · 계정', href: '/people/p-3' },
      { id: 'feedback', label: '의견 보내기', open: 'feedback' },
    ])
    expect(ts[1]!.steps.map((s) => s.href)).toEqual(['/people/p-3', '/people/p-3'])
  })

  it('연결된 임직원이 없는 일반 사용자 — 0개(의견 보내기만 남는 업무도 붙이지 않는다)', () => {
    expect(taskGuideOf(on(asUser('u-2')))).toEqual([])
  })

  it('기능 `monthly-export` 를 끄면 월간 보고가, `feedback` 을 끄면 의견 보내기 단계가 없다', () => {
    expect(names(taskGuideOf(on(asSuper('s-1'), ['monthly-export'])))).not.toContain('월간 보고')
    expect(steps(taskGuideOf(on(asUser('u-1', 'p-3'), ['feedback'])), '내 자산 확인')).toEqual(['내 자산 · 계정'])
  })

  it('화면이 받는 값은 업무 이름과 단계의 이름 · 갈 곳뿐이다(권한 함수 · 기능 칸이 실리지 않는다)', () => {
    for (const t of taskGuideOf(on(asSuper('s-1', 'p-1')))) {
      expect(Object.keys(t).sort()).toEqual(['id', 'name', 'steps'])
      for (const s of t.steps) expect(Object.keys(s).every((k) => ['id', 'label', 'href', 'open'].includes(k)), s.id).toBe(true)
    }
  })

  it('주소가 null 인 단계는 빼고, 단계가 남지 않은 업무는 이름도 뺀다', () => {
    const all = guideStepEntries().map((g) => (g.task && g.id === 'export' ? { ...g, href: () => null } : g))
    expect(names(taskGuideFrom(all, on(asSuper('s-1'))))).not.toContain('월간 보고')
  })
})

describe('업무 안내 — 검색어 맞추기', () => {
  const ts = taskGuideOf(on(asSuper('s-1', 'p-1')))
  const self = taskGuideOf(on(asUser('u-1', 'p-3')))

  it('"퇴사" — 업무 이름으로 퇴사 하나', () => {
    expect(names(matchTasks(ts, '퇴사'))).toEqual(['퇴사'])
  })
  it('"분실" — 관리 업무의 분실, 일반 사용자는 본인 업무의 분실', () => {
    expect(names(matchTasks(ts, '분실'))).toEqual(['분실'])
    expect(matchTasks(self, '분실').map((t) => t.id)).toEqual(['my-loss'])
  })
  it('"내보내기" — 단계 이름으로 월간 보고', () => {
    expect(names(matchTasks(ts, '내보내기'))).toEqual(['월간 보고'])
  })
  it('"CSV" · "csv" · " c s v " — 대소문자 · 공백을 구분하지 않는다', () => {
    for (const q of ['CSV', 'csv', ' c s v ']) expect(names(matchTasks(ts, q)), q).toEqual(['일괄 등록'])
  })
  it('두 글자에 못 미치면 맞추지 않는다', () => {
    expect(matchTasks(ts, '퇴')).toEqual([])
    expect(matchTasks(ts, '  ')).toEqual([])
  })
})

describe('업무 안내 — 목록 꾸리기', () => {
  const n = { join: 'A', leave: 'B', 'buy-device': 'C', 'buy-software': 'D', renew: 'E', loss: 'F', 'monthly-report': 'G', bulk: 'H', 'my-assets': 'I', 'my-loss': 'J' }
  it('단계가 없는 업무는 빼고, 본인 업무는 관리 분실이 없고 임직원이 있을 때만 끝에', () => {
    const only = (ids: string[]) => (id: string) => (ids.includes(id) ? { id, label: id, href: '/x' } : null)
    expect(names(buildTasks(n, only(['export', 'my-assets']), true))).toEqual(['G', 'I', 'J'])
    expect(names(buildTasks(n, only(['export', 'my-assets']), false))).toEqual(['G'])
    expect(names(buildTasks(n, only(['loss-report', 'my-assets']), true))).toEqual(['F'])
  })
})
