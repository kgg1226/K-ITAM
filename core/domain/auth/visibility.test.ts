import { describe, expect, it } from 'vitest'
import { VISIBILITY_GROUPS, sortFields } from './visibility'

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
