import { describe, expect, it } from 'vitest'
import {
  IGNORED_GROUPS, ignoredGroupsOf, isMediaAssignRow, isExcelExponent, isSameHolderName, keepReason, lostLeadingZeros,
  COLUMNS, DISPOSE_NOT_IMPORTED, applyValues, attrFormatLabel, buildTemplate, changeLines, columnOf, dayError, exampleAttrValue, isExampleRow, matchRow,
  planTransition, readAttrValue, NO_CLASS, OLD_COLUMNS, readHeader, readOpStatus, readRow, showValue, templateFilename, type Header,
} from './rules'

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

  it('분실로 확정한 자산은 상태를 바꾸지 않는다 — 자산 상세 · 일괄 처리와 같은 사고 상태 문장(13-461 · 리뷰 R-428)', () => {
    const lost = { opStatus: 'IN_USE' as const, holderId: 'p1', incidentStatus: 'LOST' as const, incidentKind: 'LOSS' as const }
    const r = planTransition(lost, { opStatus: 'WIPE_REQUIRED' })
    expect(r.kind).toBe('ERROR')
    expect(r.kind === 'ERROR' && r.message).toMatch(/^분실 상태인 자산은 회수 접수할 수 없습니다/)
    expect(planTransition({ ...lost, opStatus: 'REPAIR' }, { opStatus: 'WIPE_REQUIRED' }).kind).toBe('ERROR')
    // 바뀜 없는 행은 그대로 · 확정 전은 지금과 같다
    expect(planTransition(lost, {})).toEqual({ kind: 'NONE' })
    expect(planTransition({ ...lost, incidentStatus: 'SUSPECT_LOST' }, { opStatus: 'WIPE_REQUIRED' })).toEqual({ kind: 'ACTION', action: 'RETURN' })
  })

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
    // 회수한 기기 · 사용자가 없는 자산은 초기화 필요로만(13-435 · 리뷰 R-394) — 미리보기에서 오류
    const wipeOnly = { kind: 'ERROR', message: '이미 회수했거나 사용자가 없는 자산은 초기화 필요로만 변경할 수 있습니다.' }
    expect(planTransition({ ...at('REPAIR', 'p1'), repairAfterReturn: true }, { opStatus: 'IN_USE' })).toEqual(wipeOnly)
    expect(planTransition(at('REPAIR'), { opStatus: 'IN_USE' })).toEqual(wipeOnly)
    expect(planTransition({ ...at('REPAIR'), sharedOrgId: 'o1' }, { opStatus: 'IN_USE' })).toMatchObject({ action: 'REPAIR_OUT', repairTo: 'IN_USE' })
    expect(planTransition({ ...at('REPAIR', 'p1'), repairAfterReturn: true }, { opStatus: 'WIPE_REQUIRED' })).toMatchObject({ repairTo: 'WIPE_REQUIRED' })
  })

  it('폐기로 가는 길은 없다 — 폐기하지 않은 어느 상태에서든 오류(13-10 · R35-1 (가), 폐기는 자산 상세에서 한 대씩)', () => {
    for (const cur of [at('IN_STOCK'), at('WIPE_REQUIRED'), at('IN_USE', 'p1'), at('REPAIR', 'p1')]) {
      expect(planTransition(cur, { opStatus: 'DISPOSED' })).toEqual({ kind: 'ERROR', message: DISPOSE_NOT_IMPORTED })
    }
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
    expect(planTransition(at('DISPOSED'), { opStatus: 'IN_STOCK' })).toEqual({ kind: 'ERROR', message: '폐기된 자산은 상태를 변경할 수 없습니다.' })
    expect(planTransition(at('DISPOSED'), {})).toEqual({ kind: 'NONE' })
    // 이미 폐기한 자산에 "폐기" 를 다시 적으면 바뀜 없음 — 폐기 안내 오류가 아니다(리뷰 51 둘째 판)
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

  it('끝나는 날 두 칸 — 지금 머리와 예전 머리("보증 만료일" · "내용연수 만료일")가 같은 칸이다(13-97 · R-52)', () => {
    const now = readHeader(['자산번호', '무상 수리 만료', '내용연수 만료']) as Header
    const old = readHeader(['자산번호', '보증 만료일', '내용연수 만료일']) as Header
    expect(now.cols).toEqual([{ field: 'assetNo' }, { field: 'warrantyUntil' }, { field: 'eolUntil' }])
    expect(old.cols).toEqual(now.cols)
    // 예전 머리는 모르는 열로 세지 않는다 — 미리보기가 "모르는 열" 로 알리면 값이 버려진다고 읽힌다
    expect([old.unknown, old.ignored]).toEqual([[], []])
    // 예시 파일 · 내보내기는 지금 머리만 — 예전 머리는 받기만 한다
    expect(Object.keys(COLUMNS)).not.toContain('보증 만료일')
    expect(Object.keys(OLD_COLUMNS).map((k) => COLUMNS[OLD_COLUMNS[k]!])).toEqual(['warrantyUntil', 'eolUntil'])
  })

  it('물려받은 열쇠 이름의 머리("toString" · "constructor" · "__proto__")는 모르는 열이다 — 칸으로 알아보지 않는다', () => {
    const h = readHeader(['자산번호', 'toString', 'constructor', '__proto__']) as Header
    expect(h.cols).toEqual([{ field: 'assetNo' }, null, null, null])
    expect(h.unknown).toEqual(['toString', 'constructor', '__proto__'])
    expect(h.ignored).toEqual([])
  })

  it('한 파일에 예전 머리와 지금 머리가 함께 있으면 어느 값을 쓸지 몰라 막는다', () => {
    const r = readHeader(['자산번호', '무상 수리 만료', '보증 만료일'])
    expect(r).toHaveProperty('error')
    expect((r as { error: string }).error).toBe('머리글에 같은 칸(무상 수리 만료)을 가리키는 열이 둘 있습니다 — "무상 수리 만료" · "보증 만료일". 하나만 남기십시오.')
    expect(readHeader(['자산번호', '내용연수 만료일', '내용연수 만료'])).toHaveProperty('error')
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

describe('머리글의 공백(리뷰 R-374, flows/integrity 14)', () => {
  it('공백만 다른 머리글은 같은 열이다 — 지금 머리 · 예전 머리 · 가져오지 않는 칸', () => {
    const h = readHeader(['자산번호', '운영상태', 'OS제품', '보증만료일 ', '사고상태']) as Header
    expect(h).not.toHaveProperty('error')
    expect(h.cols.slice(0, 4)).toEqual([{ field: 'assetNo' }, { field: 'opStatus' }, { field: 'osProduct' }, { field: 'warrantyUntil' }])
    expect(h.ignored).toEqual(['사고상태'])
    expect(ignoredGroupsOf(['사고상태'])).toEqual(ignoredGroupsOf(['사고 상태']))
    expect(ignoredGroupsOf(['사고상태'])).toEqual([{ where: '자산 상세에서 변경', names: ['사고 상태'] }])
  })

  it('예전 머리와 지금 머리가 공백만 다르게 함께 있어도 같은 칸 두 열 오류다', () => {
    expect(readHeader(['자산번호', '무상수리만료', '보증 만료일'])).toHaveProperty('error')
  })

  it('공백만 다른 열이 둘이면 중복 열 오류다', () => {
    expect(readHeader(['자산번호', '운영 상태', '운영상태'])).toEqual({ error: '머리글에 "운영상태" 열이 두 번 있습니다.' })
    // 이름이 빈 열은 제외하고 중복 열로 판정하지 않는다 — 값이 있는 열만 모르는 열에 열 문자로(13-455 · 리뷰 R-423)
    const blank = readHeader(['자산번호', '이름', '', '', '비고', ''], [['A-1', '노트북', '', '메모', '', ''], ['A-2', '모니터', '', '', '', '']]) as Header
    expect(blank.cols).toEqual([{ field: 'assetNo' }, { field: 'name' }, null, null, null, null])
    expect(blank.unknown).toEqual([{ letter: 'D' }, '비고'])
    expect((readHeader(['자산번호', '이름', '', '']) as Header).unknown).toEqual([])
  })

  it('속성 열은 "속성:" 뒤의 이름에서 앞뒤 공백만 지운다', () => {
    const h = readHeader(['자산번호', '속성 : cpu ', '속성:화면 크기']) as Header
    expect(h.cols.slice(1)).toEqual([{ attr: 'cpu' }, { attr: '화면 크기' }])
  })
})

describe('칸 비교', () => {
  const cur = {
    name: '노트북', serial: null, classId: null, attrs: { cpu: 'i5' }, model: 'T14',
    osProduct: null, osRelease: null, osEdition: null, osDetail: null, warrantyUntil: null, eolUntil: null,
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

  // 리뷰 R-80 라 ① — 미리보기는 속성을 JSON 한 덩어리가 아니라 바뀐 열쇠마다 한 줄로 보인다
  it('바뀌는 칸 줄 — 속성은 바뀐 열쇠마다 한 줄(attrs.<열쇠>), 같은 열쇠 값은 줄이 없다', () => {
    const none = () => undefined
    const r = applyValues(cur, { model: 'X1' }, { cpu: 'i5', ram: '16GB' }, undefined)
    expect(changeLines(cur, r.next, r.changed, none)).toEqual([
      { field: 'attrs.ram', oldValue: '', newValue: '16GB' },
      { field: 'model', oldValue: 'T14', newValue: 'X1' },
    ])
    const s = applyValues(cur, {}, { cpu: 'i7' }, undefined)
    expect(changeLines(cur, s.next, s.changed, none)).toEqual([{ field: 'attrs.cpu', oldValue: 'i5', newValue: 'i7' }])
  })

  // 리뷰 R-82 가 — 분류는 id 가 아니라 CSV 에 적는 분류 코드, 참/거짓은 "예" · "아니요"
  it('바뀌는 칸 줄의 값 — 분류는 코드(없으면 "(빈 칸)"), 참/거짓은 예 · 아니요, 숫자 · 글자는 그대로', () => {
    const codes = new Map([['cls-nb', 'HW-NB'], ['cls-mon', 'HW-MON']])
    const code = (id: string) => codes.get(id)
    const toNb = applyValues(cur, {}, {}, 'cls-nb')
    expect(changeLines(cur, toNb.next, toNb.changed, code)).toEqual([{ field: 'classId', oldValue: '(빈 칸)', newValue: 'HW-NB' }])
    const nb = { ...cur, classId: 'cls-nb', attrs: { mdm: false, inch: 14 } }
    const r = applyValues(nb, {}, { mdm: true, inch: 16 }, 'cls-mon')
    expect(changeLines(nb, r.next, r.changed, code)).toEqual([
      { field: 'classId', oldValue: 'HW-NB', newValue: 'HW-MON' },
      { field: 'attrs.mdm', oldValue: '아니요', newValue: '예' },
      { field: 'attrs.inch', oldValue: '14', newValue: '16' },
    ])
    const off = applyValues({ ...nb, attrs: {} }, {}, { mdm: false }, undefined)
    expect(changeLines({ ...nb, attrs: {} }, off.next, off.changed, code)).toEqual([{ field: 'attrs.mdm', oldValue: '', newValue: '아니요' }])
  })

  it('값 하나 — 빈 값은 빈 글자, 참/거짓은 예 · 아니요, 글자는 그대로, 그 밖은 JSON', () => {
    expect([showValue(null), showValue(undefined), showValue(true), showValue(false)]).toEqual(['', '', '예', '아니요'])
    expect([showValue('2026-12-01'), showValue(27), showValue(['a', 'b'])]).toEqual(['2026-12-01', '27', '["a","b"]'])
    expect(NO_CLASS).toBe('(빈 칸)')
  })
})

describe('화면에 적는 열 이름 · 날짜 오류 (리뷰 R-80 라 ① ②)', () => {
  it('칸 코드는 CSV 머리글 이름으로 — 공통 열 열세 개 · 분류(classId) · 속성(속성:<열쇠>)', () => {
    for (const [col, field] of Object.entries(COLUMNS)) expect(columnOf(field), field).toBe(col)
    expect(columnOf('name')).toBe('이름')
    expect(columnOf('serial')).toBe('시리얼')
    expect(columnOf('assetNo')).toBe('자산번호')
    expect(columnOf('classId')).toBe('분류')
    expect(columnOf('warrantyUntil')).toBe('무상 수리 만료')
    expect(columnOf('attrs.cpu')).toBe('속성:cpu')
    expect(columnOf('모르는칸')).toBe('모르는칸')
  })

  it('날짜 오류는 고정된 말 "날짜 칸" 뒤에 열 이름 — 이름 뒤에 조사를 붙이지 않는다(03-decisions 13-171 ④)', () => {
    expect(dayError('무상 수리 만료', '2026-13-01')).toBe('날짜 칸 무상 수리 만료: YYYY-MM-DD 로 입력하십시오(받은 값: 2026-13-01).')
    expect(dayError('내용연수 만료', '2026-12-01 09:30')).toBe('날짜 칸 내용연수 만료: YYYY-MM-DD 로 입력하십시오(받은 값: 2026-12-01 09:30).')
    // 다섯 종류의 가져오기가 같은 날짜 형식(03-decisions 13-402 ⑤ · 리뷰 R-355)
    expect(dayError('내용연수 만료', '2026/12/01')).toBeNull()
    expect(dayError('무상 수리 만료', '2026-02-28')).toBeNull()
    expect(dayError('무상 수리 만료', undefined)).toBeNull()
  })
})

describe('속성 값 — 글자를 속성 형식으로 (03-flows 14 "가져오는 칸")', () => {
  it('number 는 숫자 글자만 숫자로, boolean 은 예 · 아니요(아니오 · true · false)', () => {
    expect(readAttrValue('number', ' 1200 ')).toBe(1200)
    expect(readAttrValue('number', '-3')).toBe(-3)
    expect(readAttrValue('number', '0.5')).toBe(0.5)
    // 세 자리마다 있는 쉼표는 제외하고 해석한다(13-455 · 리뷰 R-423) — 자리가 맞지 않는 쉼표는 그대로 넘겨 속성 검사가 형식 오류로 적는다
    expect(readAttrValue('number', '1,200')).toBe(1200)
    expect(readAttrValue('number', '1,024')).toBe(1024)
    expect(readAttrValue('number', '-1,234,567.5')).toBe(-1234567.5)
    expect(readAttrValue('number', '12,00')).toBe('12,00')
    expect(readAttrValue('number', '1,2000')).toBe('1,2000')
    expect(readAttrValue('number', ',100')).toBe(',100')
    expect(readAttrValue('boolean', '예')).toBe(true)
    expect(readAttrValue('boolean', '아니요')).toBe(false)
    expect(readAttrValue('boolean', '아니오')).toBe(false)
    expect(readAttrValue('boolean', 'TRUE')).toBe(true)
    expect(readAttrValue('boolean', '모름')).toBe('모름')
    expect(readAttrValue('select', ' 16 GB ')).toBe('16 GB')
    expect(readAttrValue('date', '2026-11-25')).toBe('2026-11-25')
  })
})

describe('예시 파일 (03-flows 14 "예시 파일", 05-questions U9-2 (가))', () => {
  const hw = { key: 'maker', label: '제조사', type: 'text', required: true, options: null }
  const ram = { key: 'ram', label: '메모리', type: 'select', required: true, options: ['8 GB', '16 GB'] }
  const mdm = { key: 'mdm', label: 'MDM 등록', type: 'boolean', required: false, options: null }
  const inch = { key: 'inch', label: '크기', type: 'number', required: false, options: null }
  const made = { key: 'made_on', label: '제조일', type: 'date', required: false, options: null }

  it('예시 행은 자산번호가 예시- 로 시작하는 행이다', () => {
    expect(isExampleRow({ assetNo: '예시-0001' })).toBe(true)
    expect(isExampleRow({ assetNo: 'NB-2026-0001' })).toBe(false)
    expect(isExampleRow({ name: '예시 자산' })).toBe(false)
  })

  it('분류 둘의 속성 열은 겹치지 않고 한 번씩 — 처음 나온 순서대로', () => {
    const t = buildTemplate([
      { code: 'NBD', attrs: [hw, ram, mdm] },
      { code: 'MON', attrs: [hw, inch] },
    ], '2026-11-25')
    expect(t.header.slice(0, 13)).toEqual(Object.keys(COLUMNS))
    expect(t.header.slice(13)).toEqual(['속성:maker', '속성:ram', '속성:mdm', '속성:inch'])
    expect(new Set(t.header).size).toBe(t.header.length)
  })

  it('예시 행은 하나 — 예시-0001 · 예시 자산 · 처음 고른 분류 코드, 나머지 공통 열은 빈칸, 처음 분류의 속성만 채움', () => {
    const t = buildTemplate([
      { code: 'NBD', attrs: [hw, ram, mdm, made] },
      { code: 'MON', attrs: [inch] },
    ], '2026-11-25')
    const cell = (h: string) => t.example[t.header.indexOf(h)]
    expect(t.example).toHaveLength(t.header.length)
    expect(cell('자산번호')).toBe('예시-0001')
    expect(cell('이름')).toBe('예시 자산')
    expect(cell('분류')).toBe('NBD')
    for (const h of ['시리얼', '모델', 'OS 제품', '무상 수리 만료', '운영 상태', '사용자']) expect(cell(h)).toBe('')
    expect(cell('속성:maker')).toBe('예시')
    expect(cell('속성:ram')).toBe('8 GB')
    expect(cell('속성:mdm')).toBe('예')
    expect(cell('속성:made_on')).toBe('2026-11-25')
    expect(cell('속성:inch')).toBe('')
    expect(exampleAttrValue(inch, '2026-11-25')).toBe('0')
  })

  it('입력 형식 글자와 파일 이름', () => {
    expect(attrFormatLabel(ram)).toBe('목록: 8 GB · 16 GB')
    expect(attrFormatLabel(mdm)).toBe('예 / 아니요')
    expect(attrFormatLabel(hw)).toBe('텍스트')
    expect(templateFilename(['NBD', 'MON'], '2026-11-25')).toBe('자산 가져오기 예시_NBD-MON_2026-11-25.csv')
  })
})

describe('isMediaAssignRow — 보조저장매체 배정 행(03-decisions 13-260 · 리뷰 R-198)', () => {
  const media = new Set(['usb'])
  it('매체 분류에 다른 사용자 · 신규 행에 사용자면 참, 같은 사용자 · 사용자 없음 · 다른 분류면 거짓', () => {
    expect(isMediaAssignRow({ holderId: 'p1', classId: 'usb' }, { holderId: null }, media)).toBe(true)
    expect(isMediaAssignRow({ holderId: 'p1', classId: 'usb' }, { holderId: 'p2' }, media)).toBe(true)
    expect(isMediaAssignRow({ holderId: 'p1', classId: 'usb' }, null, media)).toBe(true)
    expect(isMediaAssignRow({ holderId: 'p1', classId: 'usb' }, { holderId: 'p1' }, media)).toBe(false)
    expect(isMediaAssignRow({ holderId: undefined, classId: 'usb' }, { holderId: 'p1' }, media)).toBe(false)
    expect(isMediaAssignRow({ holderId: 'p1', classId: 'nb' }, null, media)).toBe(false)
    expect(isMediaAssignRow({ holderId: 'p1', classId: null }, null, media)).toBe(false)
  })
})

describe('내보낸 파일을 다시 가져올 때 — 03-flows 14 · 03-decisions 13-402 ③ · 리뷰 R-355', () => {
  it('지수 표기 — E+ 와 지수 11 이상만', () => {
    expect(isExcelExponent('3.56938E+14')).toBe(true)
    expect(isExcelExponent('3.56938035643809E+014')).toBe(true)
    expect(isExcelExponent('2.02612E+11')).toBe(true)
    expect(isExcelExponent('4C5300E12')).toBe(false)
    expect(isExcelExponent('1E12')).toBe(false)
    expect(isExcelExponent('1.2E+5')).toBe(false)
    expect(isExcelExponent('SN-1E+14')).toBe(false)
    expect(isExcelExponent('356938035643809')).toBe(false)
  })
  it('앞자리 0 — 기존 값이 숫자만이고 앞자리 0만 빠졌을 때', () => {
    expect(lostLeadingZeros('00482913', '482913')).toBe(true)
    expect(lostLeadingZeros('007', '7')).toBe(true)
    expect(lostLeadingZeros('007', '07')).toBe(false)
    expect(lostLeadingZeros('007', '007')).toBe(false)
    expect(lostLeadingZeros('482913', '482913')).toBe(false)
    expect(lostLeadingZeros('0A12', 'A12')).toBe(false)
    expect(lostLeadingZeros('000', '')).toBe(false)
    expect(lostLeadingZeros(null, '7')).toBe(false)
  })
  it('유지할 이유 — 같으면 없음, 지수 표기, 앞자리 0', () => {
    expect(keepReason('356938035643809', '3.56938E+14')).toBe('exponent')
    expect(keepReason(null, '3.56938E+14')).toBe('exponent')
    expect(keepReason('3.56938E+14', '3.56938E+14')).toBeNull()
    expect(keepReason('00482913', '482913')).toBe('zeros')
    // 끝자리 0(13-444 · 리뷰 R-414) — 스프레드시트가 소수로 읽어 지운 값
    expect(keepReason('26100.10250', '26100.1025')).toBe('trailing')
    expect(keepReason('26100.10', '26100.1')).toBe('trailing')
    expect(keepReason('26100.0', '26100')).toBe('trailing')
    expect(keepReason('26100.10250', '26100.10253')).toBeNull()
    expect(keepReason('22.04.50', '22.04.5')).toBeNull()
    expect(keepReason('SN-1', 'SN-2')).toBeNull()
  })
  it('사용자 이름 — 지금 사용자의 이름 또는 마스킹된 이름과 같을 때만', () => {
    expect(isSameHolderName('홍길동', '홍길동', '홍*동')).toBe(true)
    expect(isSameHolderName(' 홍*동 ', '홍길동', '홍*동')).toBe(true)
    expect(isSameHolderName('김철수', '홍길동', '홍*동')).toBe(false)
    expect(isSameHolderName('홍길동', null, null)).toBe(false)
  })
})

describe('변경하지 않는 필드의 묶음(screens/integrity "제외되는 열의 안내", 03-decisions 13-445 · 리뷰 R-415)', () => {
  it('업로드 화면의 목록은 13개이고, 묶음은 변경할 수 있는 위치 순서다', () => {
    expect(IGNORED_GROUPS.flatMap((g) => g.names)).toHaveLength(13)
    expect(IGNORED_GROUPS.map((g) => g.where)).toEqual([
      '자산 상세에서 변경', '구매 정보 가져오기에서 변경', '할당과 직무에 따라 자동 변경', '상세 버전을 변경하면 자동 기록',
      '실사에서 확인', '임직원 정보에서 변경', '예시 파일의 열로 나누어 입력',
    ])
  })

  it('내보낸 자산 목록(evidence 자산 목록 = 월간 자산 현황의 칸 + 취득일)의 머리글을 그대로 읽으면 12개 — 구매가 열이 없다', () => {
    const header = ['자산번호', '이름', '분류', '시리얼', '모델', '운영 상태', '사고 상태', '실사 미확인', '사용자', '사용자 조직',
      '사용자 직책', '관리 책임자', '기밀성', '무결성', '가용성', 'OS', 'OS 상세 버전', 'OS 상세 버전 기록일', '무상 수리 만료', '내용연수 만료', '속성', '취득일']
    const h = readHeader(header) as Header
    expect(h.unknown).toEqual([])
    const groups = ignoredGroupsOf(h.ignored)
    expect(groups.flatMap((g) => g.names)).toHaveLength(12)
    expect(groups.flatMap((g) => g.names)).not.toContain('구매가')
  })

  it('예전 이름 — 구매일은 취득일로, CIA 점수는 기밀성 묶음에 그 이름으로. 같은 이름은 한 번', () => {
    expect(ignoredGroupsOf(['구매일', '취득일', 'CIA 점수'])).toEqual([
      { where: '구매 정보 가져오기에서 변경', names: ['취득일'] },
      { where: '할당과 직무에 따라 자동 변경', names: ['CIA 점수'] },
    ])
    expect(ignoredGroupsOf(['메모', '속성:cpu'])).toEqual([])
  })

  it('`속성:` 이 붙은 열은 속성 열이고, 붙지 않은 "속성" · "OS" 는 가져오지 않는 열이다', () => {
    const h = readHeader(['자산번호', '속성:OS', 'OS', '속성']) as Header
    expect(h.cols).toEqual([{ field: 'assetNo' }, { attr: 'OS' }, null, null])
    expect(h.ignored).toEqual(['OS', '속성'])
  })
})
