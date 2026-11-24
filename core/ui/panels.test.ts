import { describe, expect, it } from 'vitest'
import { loadPanels } from './panels'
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
