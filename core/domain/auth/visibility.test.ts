import { describe, expect, it } from 'vitest'
import { VISIBILITY_GROUPS, parseVisibility, sortFields } from './visibility'

describe('정보 공개 범위의 묶음 순서 — 07-permissions 기본값 표 순서', () => {
  it('묶음은 소프트웨어 → 하드웨어 자산 → 공용 계정 → 임직원 → 대시보드', () => {
    expect([...VISIBILITY_GROUPS]).toEqual(['소프트웨어', '하드웨어 자산', '공용 계정', '임직원', '대시보드'])
  })
  it('묶음 → order → 열쇠 순으로 늘어놓는다', () => {
    const f = (key: string, group: (typeof VISIBILITY_GROUPS)[number], order: number) => ({ key, group, order })
    expect(sortFields([f('cost.dashSoftware', '대시보드', 1), f('b', '소프트웨어', 2), f('a', '소프트웨어', 2), f('z', '소프트웨어', 1)]).map((x) => x.key))
      .toEqual(['z', 'a', 'b', 'cost.dashSoftware'])
  })
})

describe('저장값 읽기 — 모양이 틀린 줄은 없는 것으로 본다(기본값으로 돌아간다)', () => {
  it('두 칸이 모두 참 · 거짓인 줄만 남긴다', () => {
    expect(parseVisibility({
      'cost.amount': { general: true, manager: false },
      'asset.holder': { general: 'yes', manager: true },
      'asset.serial': { general: true },
      'person.email': null,
    })).toEqual({ 'cost.amount': { general: true, manager: false } })
  })
  it('조회 권한자 칸(`reader`)은 참 · 거짓일 때만 남긴다(리뷰 R-426)', () => {
    const v = { general: false, manager: false }
    expect(parseVisibility({ a: { ...v, reader: false }, b: { ...v, reader: 'no' }, c: v })).toEqual({ a: { ...v, reader: false }, b: v, c: v })
  })
  it('객체가 아니면 빈 값이다', () => {
    for (const raw of [null, undefined, 'x', 1, [], [{ general: true, manager: true }]]) expect(parseVisibility(raw)).toEqual({})
  })
  it('남는 칸은 버린다 — 저장값에 다른 것이 끼어 화면으로 가지 않게', () => {
    expect(parseVisibility({ k: { general: true, manager: true, extra: 1 } })).toEqual({ k: { general: true, manager: true } })
  })
})
