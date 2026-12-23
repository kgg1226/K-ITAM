import { describe, expect, it } from 'vitest'
import { collectFoldDay, foldCollectRows } from './change-fold'

const row = (id: string, at: string, type = 'ACCOUNT_ASSIGN', source = 'collect') => ({ id, at, type, source })

describe('변경 이력 자동 수집 접힌 줄(13-349 ⑥)', () => {
  it('자동 수집 할당 · 해제만 접고, 날짜는 한국 날짜', () => {
    expect(collectFoldDay(row('a', '2026-12-22T20:50:00Z'))).toBe('2026-12-23')
    expect(collectFoldDay(row('a', '2026-12-22T20:50:00Z', 'ACCOUNT_ASSIGN', 'app'))).toBeNull()
    expect(collectFoldDay(row('a', '2026-12-22T20:50:00Z', 'SETTING_UPDATE'))).toBeNull()
  })

  it('하루 한 줄 — 그날 처음 나온 자리, 다른 줄 순서는 그대로', () => {
    const out = foldCollectRows([
      row('m1', '2026-12-23T03:00:00Z', 'SETTING_UPDATE', 'app'),
      row('c1', '2026-12-22T20:50:03Z'),
      row('c2', '2026-12-22T20:50:02Z', 'ACCOUNT_RELEASE'),
      row('m2', '2026-12-22T20:49:00Z', 'ACCOUNT_ASSIGN', 'app'),
      row('c3', '2026-12-22T20:50:01Z'),
      row('d1', '2026-12-21T20:50:00Z'),
    ])
    expect(out.map((o) => (o.kind === 'row' ? o.row.id : `${o.day}:${o.assigned}/${o.released}`)))
      .toEqual(['m1', '2026-12-23:2/1', 'm2', '2026-12-22:1/0'])
  })
})
