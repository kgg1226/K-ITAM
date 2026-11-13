import { describe, expect, it } from 'vitest'
import { applyValues, matchRow, planTransition, readHeader, readOpStatus, readRow, type Header } from './rules'

const A = { id: 'a', assetNo: 'NB-1', serial: 'S-A' }
const B = { id: 'b', assetNo: 'NB-2', serial: 'S-B' }
const BLANK = { id: 'c', assetNo: 'NB-3', serial: null }

describe('대조 규칙 — 03-flows 14 의 표', () => {
  it('둘 다 처음 보는 값이거나 비면 신규', () => {
    expect(matchRow({ assetNo: 'NEW', serial: 'NEW' }, null, null)).toEqual({ kind: 'NEW' })
    expect(matchRow({}, null, null)).toEqual({ kind: 'NEW' })
  })

  it('둘 다 같은 자산을 가리키면 그 자산', () => {
    expect(matchRow({ assetNo: 'NB-1', serial: 'S-A' }, A, A)).toEqual({ kind: 'MATCH', assetId: 'a' })
  })

  it('한 값만 적혀 있으면 그 값으로 찾는다', () => {
    expect(matchRow({ assetNo: 'NB-1' }, A, null)).toEqual({ kind: 'MATCH', assetId: 'a' })
    expect(matchRow({ serial: 'S-A' }, null, A)).toEqual({ kind: 'MATCH', assetId: 'a' })
  })

  it('비어 있던 시리얼은 채운다 — 엇갈림이 아니다', () => {
    expect(matchRow({ assetNo: 'NB-3', serial: 'S-NEW' }, BLANK, null)).toEqual({ kind: 'MATCH', assetId: 'c' })
  })

  it('자산번호만 맞고 시리얼이 다르면 충돌 ASSET_NO_ONLY', () => {
    expect(matchRow({ assetNo: 'NB-1', serial: 'S-X' }, A, null)).toMatchObject({ kind: 'CONFLICT', matchType: 'ASSET_NO_ONLY', field: 'serial', oldValue: 'S-A', newValue: 'S-X' })
  })

  it('시리얼만 맞고 자산번호가 없는 번호면 충돌 SERIAL_ONLY', () => {
    expect(matchRow({ assetNo: 'NB-9', serial: 'S-A' }, null, A)).toMatchObject({ kind: 'CONFLICT', matchType: 'SERIAL_ONLY', field: 'assetNo', oldValue: 'NB-1', newValue: 'NB-9' })
  })

  it('둘이 서로 다른 자산을 가리키면 충돌 DIFFERENT_ASSETS', () => {
    expect(matchRow({ assetNo: 'NB-1', serial: 'S-B' }, A, B)).toMatchObject({ kind: 'CONFLICT', matchType: 'DIFFERENT_ASSETS' })
  })
})

describe('운영 상태·사용자 — 전이표로 한 단계만 (03-flows 14)', () => {
  const at = (opStatus: 'IN_USE' | 'IN_STOCK' | 'WIPE_REQUIRED' | 'REPAIR' | 'DISPOSED', holderId: string | null = null) => ({ opStatus, holderId })

  it('재고에 사용자를 적으면 배정', () => {
    expect(planTransition(at('IN_STOCK'), { holderId: 'p1' })).toEqual({ kind: 'ACTION', action: 'ASSIGN', holderId: 'p1' })
    expect(planTransition(at('IN_STOCK'), { opStatus: 'IN_USE', holderId: 'p1' })).toEqual({ kind: 'ACTION', action: 'ASSIGN', holderId: 'p1' })
  })

  it('사용 중으로 바꾸는데 사용자가 없으면 오류', () => {
    expect(planTransition(at('IN_STOCK'), { opStatus: 'IN_USE' }).kind).toBe('ERROR')
  })

  it('한 단계로 가는 길은 그 동작이다', () => {
    expect(planTransition(at('IN_USE', 'p1'), { opStatus: 'WIPE_REQUIRED' })).toMatchObject({ action: 'RETURN' })
    expect(planTransition(at('WIPE_REQUIRED'), { opStatus: 'IN_STOCK' })).toMatchObject({ action: 'WIPE_DONE' })
    expect(planTransition(at('IN_USE', 'p1'), { opStatus: 'REPAIR' })).toMatchObject({ action: 'REPAIR_IN' })
    expect(planTransition(at('REPAIR', 'p1'), { opStatus: 'IN_USE' })).toMatchObject({ action: 'REPAIR_OUT', repairTo: 'IN_USE' })
    expect(planTransition(at('REPAIR', 'p1'), { opStatus: 'WIPE_REQUIRED' })).toMatchObject({ action: 'REPAIR_OUT', repairTo: 'WIPE_REQUIRED' })
    expect(planTransition(at('IN_STOCK'), { opStatus: 'DISPOSED' })).toMatchObject({ action: 'DISPOSE' })
  })

  it('두 단계 이상이면 오류 — 초기화를 건너뛰지 않는다', () => {
    expect(planTransition(at('IN_USE', 'p1'), { opStatus: 'IN_STOCK' }).kind).toBe('ERROR')
    expect(planTransition(at('IN_USE', 'p1'), { opStatus: 'DISPOSED' }).kind).toBe('ERROR')
    expect(planTransition(at('REPAIR', 'p1'), { opStatus: 'IN_STOCK' }).kind).toBe('ERROR')
  })

  it('다른 사람에게 다시 배정은 오류 — 회수·초기화를 거친다', () => {
    expect(planTransition(at('IN_USE', 'p1'), { holderId: 'p2' }).kind).toBe('ERROR')
    expect(planTransition(at('REPAIR', 'p1'), { opStatus: 'IN_USE', holderId: 'p2' }).kind).toBe('ERROR')
  })

  it('지금과 같으면 아무것도 하지 않는다', () => {
    expect(planTransition(at('IN_USE', 'p1'), { opStatus: 'IN_USE', holderId: 'p1' })).toEqual({ kind: 'NONE' })
    expect(planTransition(at('IN_STOCK'), {})).toEqual({ kind: 'NONE' })
  })

  it('폐기된 자산은 상태를 바꾸지 않는다', () => {
    expect(planTransition(at('DISPOSED'), { opStatus: 'IN_STOCK' }).kind).toBe('ERROR')
    expect(planTransition(at('DISPOSED'), { opStatus: 'DISPOSED' })).toEqual({ kind: 'NONE' })
  })
})

describe('머리글과 행', () => {
  it('가져오지 않는 칸은 알리고, 모르는 열도 따로 센다', () => {
    const h = readHeader(['자산번호', '이름', '사고 상태', '기밀성', '메모', '속성:cpu']) as Header
    expect(h.ignored).toEqual(['사고 상태', '기밀성'])
    expect(h.unknown).toEqual(['메모'])
    expect(h.cols[5]).toEqual({ attr: 'cpu' })
  })

  it('같은 열이 두 번이면 오류, 식별 열이 하나도 없으면 오류', () => {
    expect(readHeader(['이름', '이름'])).toHaveProperty('error')
    expect(readHeader(['모델', '메모'])).toHaveProperty('error')
  })

  it('빈 칸은 바꾸지 않는다 — 값으로 담지 않는다', () => {
    const h = readHeader(['자산번호', '이름', '모델']) as Header
    expect(readRow(h, ['NB-1', '', ' T14 '])).toEqual({ values: { assetNo: 'NB-1', model: 'T14' }, attrs: {} })
  })

  it('운영 상태는 화면 이름이나 코드', () => {
    expect(readOpStatus('사용 중')).toBe('IN_USE')
    expect(readOpStatus('in_stock')).toBe('IN_STOCK')
    expect(readOpStatus('분실')).toBeNull()
  })
})

describe('칸 비교', () => {
  const cur = {
    name: '노트북', serial: null, classId: null, attrs: { cpu: 'i5' }, model: 'T14',
    osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null,
  }

  it('바뀐 칸만 센다 — 같은 값은 변경이 아니다', () => {
    expect(applyValues(cur, { name: '노트북', model: 'T14' }, {}, undefined).changed).toEqual([])
    expect(applyValues(cur, { model: 'X1' }, {}, undefined).changed).toEqual(['model'])
  })

  it('속성은 적힌 열쇠만 덮는다', () => {
    const r = applyValues(cur, {}, { ram: '16GB' }, undefined)
    expect(r.next.attrs).toEqual({ cpu: 'i5', ram: '16GB' })
    expect(r.changed).toEqual(['attrs'])
  })
})
