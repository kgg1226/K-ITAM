import { describe, expect, it } from 'vitest'
import {
  assetNoTail, attrScopeIds, childLevel, classHintKeys, cleanOptions, countByValue, countValued, diffAttrDefs, emptyLiveRows, isEmptyAttrValue,
  isValidCode, isValidKey, matchTemplate, mergeAttrDefs, planClassMove, removedOptionInUse, requiredBlockGroups, reservedAttrError,
  subtreeOf, validateAttrValues, type ClassLink, matchClassPath } from './rules'
import type { AttrDefDto } from './dto'
import { ko } from './locales/ko'
import { ATTR_TEMPLATES } from './templates'

const def = (o: Partial<AttrDefDto>): AttrDefDto => ({
  id: 'd', classId: 'c', version: 0, key: 'k', label: '라벨', type: 'text',
  required: false, options: null, order: 0, inherited: false, ...o,
})

describe('코드와 키', () => {
  it('코드는 영문 대문자 2~4자다', () => {
    expect(isValidCode('NB')).toBe(true)
    expect(isValidCode('MOBI')).toBe(true)
    expect(isValidCode('N')).toBe(false)
    expect(isValidCode('NOTEB')).toBe(false)
    expect(isValidCode('nb')).toBe(false)
  })

  it('키는 영소문자로 시작하는 snake_case 다', () => {
    expect(isValidKey('cpu_core')).toBe(true)
    expect(isValidKey('Cpu')).toBe(false)
    expect(isValidKey('1cpu')).toBe(false)
  })
})

describe('예약 키 · 라벨 (02-data-model attr_def, 05-questions U9-1 (가))', () => {
  it('키는 밑줄을 빼고 소문자로 맞춰 비교한다 — snake_case 로 적은 고정 칸이 걸린다', () => {
    for (const k of ['asset_no', 'warranty_until', 'purchase_price', 'purchased_at', 'serial', 'name', 'model', 'cia_c', 'manager_id']) {
      expect(reservedAttrError({ key: k }), k).not.toBeNull()
    }
    expect(reservedAttrError({ key: 'cpu_core' })).toBeNull()
    expect(reservedAttrError({ key: 'serial_port' })).toBeNull()
  })

  it('라벨은 공백을 빼고 소문자로 맞춰 비교한다', () => {
    for (const l of ['보증 만료일', '보증만료일', ' 보증  만료일 ', 'os 제품', 'OS제품', '관리 책임자', '구매가', 'CIA 점수', '보안 등급',
      // 끝나는 날의 지금 이름(13-97 · R-52) — 예전 이름(보증 만료일 · 내용연수 만료일)도 위처럼 막힌다
      '무상 수리 만료', '무상수리(보증)만료', '보안 지원 종료', '내용연수 만료', '내용연수만료일']) {
      expect(reservedAttrError({ label: l }), l).not.toBeNull()
    }
    expect(reservedAttrError({ label: '보증 업체' })).toBeNull()
    // 예전 이름이 걸려도 안내는 지금 이름으로 한다 — 화면에 예전 이름을 다시 보이지 않게(13-97)
    expect(reservedAttrError({ label: '보증만료일' })).toContain('고정 칸(무상 수리 만료)')
    expect(reservedAttrError({ label: '내용연수 만료일' })).toContain('고정 칸(내용연수 만료)')
    expect(reservedAttrError({ label: '메모리' })).toBeNull()
  })

  it('넘긴 것만 본다 — 라벨만 고칠 때 키는 보지 않는다', () => {
    expect(reservedAttrError({ label: '메모리' })).toBeNull()
    expect(reservedAttrError({ key: 'ram', label: '이름' })).toMatch(/이름/)
  })
})

describe('단계', () => {
  it('부모가 없으면 대분류다', () => {
    expect(childLevel(null)).toBe(1)
  })

  it('3단계를 넘기지 못한다', () => {
    expect(childLevel(1)).toBe(2)
    expect(childLevel(2)).toBe(3)
    expect(() => childLevel(3)).toThrow()
  })
})

describe('속성 상속', () => {
  it('같은 키는 하위가 이긴다', () => {
    const merged = mergeAttrDefs(
      [[def({ classId: 'mid', key: 'ram', label: '상위 램' })],
       [def({ classId: 'leaf', key: 'ram', label: '하위 램' })]],
      'leaf',
    )
    expect(merged).toHaveLength(1)
    expect(merged[0].label).toBe('하위 램')
    expect(merged[0].inherited).toBe(false)
  })

  it('상위에서 온 정의는 inherited 로 표시된다', () => {
    const merged = mergeAttrDefs(
      [[def({ classId: 'mid', key: 'ram' })], [def({ classId: 'leaf', key: 'ssd' })]],
      'leaf',
    )
    expect(merged.find((d) => d.key === 'ram')!.inherited).toBe(true)
    expect(merged.find((d) => d.key === 'ssd')!.inherited).toBe(false)
  })
})

describe('값 검증', () => {
  it('필수 값이 비면 오류다', () => {
    expect(validateAttrValues([def({ required: true })], {})).toHaveLength(1)
  })

  it('select 는 목록 밖의 값을 거부한다', () => {
    const d = def({ type: 'select', options: ['A', 'B'] })
    expect(validateAttrValues([d], { k: 'A' })).toHaveLength(0)
    expect(validateAttrValues([d], { k: 'C' })).toHaveLength(1)
  })

  it('date 는 형식과 유효 날짜를 본다', () => {
    const d = def({ type: 'date' })
    expect(validateAttrValues([d], { k: '2026-01-31' })).toHaveLength(0)
    expect(validateAttrValues([d], { k: '2026-1-31' })).toHaveLength(1)
    expect(validateAttrValues([d], { k: '2026-02-31' })).toHaveLength(1)
  })

  it('정의에 없는 고아 키는 오류로 보지 않는다', () => {
    expect(validateAttrValues([def({ key: 'ram' })], { ram: 'x', 지워진키: 'y' })).toHaveLength(0)
  })
})

describe('값 검증 — 경계', () => {
  it('공백만 있는 값은 빈 값으로 본다', () => {
    expect(validateAttrValues([def({ required: true })], { k: '   ' })).toHaveLength(1)
  })

  it('무한대는 숫자로 보지 않는다', () => {
    const d = def({ type: 'number' })
    expect(validateAttrValues([d], { k: 0 })).toHaveLength(0)
    expect(validateAttrValues([d], { k: Infinity })).toHaveLength(1)
    expect(validateAttrValues([d], { k: -Infinity })).toHaveLength(1)
  })

  it('false 는 boolean 의 유효한 값이다', () => {
    expect(validateAttrValues([def({ type: 'boolean', required: true })], { k: false })).toHaveLength(0)
  })

  it('text 는 500자까지 받고 501자를 거부한다', () => {
    const d = def({ type: 'text' })
    expect(validateAttrValues([d], { k: 'a'.repeat(500) })).toHaveLength(0)
    expect(validateAttrValues([d], { k: 'a'.repeat(501) })).toHaveLength(1)
  })

  it('선택지가 빈 select 정의는 값 문제가 아니라 정의 문제로 알린다', () => {
    const errs = validateAttrValues([def({ type: 'select', options: [] })], { k: '8GB' })
    expect(errs[0]).toContain('분류 화면에서')
  })

  // 라벨은 사람이 짓는 말이라 받침 따라 바뀌는 조사를 바로 뒤에 붙이면 반은 틀린다(03-decisions 13-171 ④ · 리뷰 R-82 나)
  it('문장은 고정된 말 "속성" · 라벨 · 쌍점으로 시작한다 — 라벨 바로 뒤에 조사가 없다', () => {
    const one = (o: Partial<AttrDefDto>, v: unknown) => validateAttrValues([def({ label: 'CPU', ...o })], { k: v })
    expect(one({ required: true }, '')).toEqual(['속성 CPU: 값을 입력해야 합니다.'])
    expect(one({}, 3)).toEqual(['속성 CPU: 글자여야 합니다.'])
    expect(one({}, 'a'.repeat(501))).toEqual(['속성 CPU: 500자를 넘을 수 없습니다.'])
    expect(one({ type: 'number' }, 'x')).toEqual(['속성 CPU: 유한한 숫자여야 합니다.'])
    expect(one({ type: 'select', options: [] }, 'A')).toEqual(['속성 CPU: 선택지가 비어 있습니다. 분류 화면에서 속성을 수정하십시오.'])
    expect(one({ type: 'select', options: ['A'] }, 'B')).toEqual(['속성 CPU: 목록에 있는 값이어야 합니다.'])
    expect(one({ type: 'date' }, '2026-02-31')).toEqual(['속성 CPU: YYYY-MM-DD 형식의 실제 날짜여야 합니다.'])
    expect(one({ type: 'boolean' }, '예')).toEqual(['속성 CPU: 예/아니요여야 합니다.'])
    // 어느 문장도 라벨 바로 뒤에 은/는 · 이/가 · 을/를 · 와/과 를 붙이지 않는다
    const all = [one({ required: true }, ''), one({}, 3), one({ type: 'number' }, 'x'), one({ type: 'boolean' }, 1)].flat()
    for (const m of all) expect(m, m).not.toMatch(/CPU\s?(은|는|이|가|을|를|와|과)/)
  })
})

describe('상속 표시 순서', () => {
  it('상위 단계가 먼저 오고, 같은 단계 안에서 order 순이다', () => {
    const merged = mergeAttrDefs(
      [
        [def({ classId: 'top', key: 'brand', order: 0 })],
        [def({ classId: 'mid', key: 'ram', order: 0 })],
        [def({ classId: 'leaf', key: 'aaa', order: 0 }), def({ classId: 'leaf', key: 'bbb', order: 1 })],
      ],
      'leaf',
    )
    expect(merged.map((d) => d.key)).toEqual(['brand', 'ram', 'aaa', 'bbb'])
  })

  it('하위가 같은 key 를 덮으면 하위 위치로 간다', () => {
    const merged = mergeAttrDefs(
      [
        [def({ classId: 'mid', key: 'ram', order: 0 })],
        [def({ classId: 'leaf', key: 'ssd', order: 0 }), def({ classId: 'leaf', key: 'ram', order: 1, label: '하위 램' })],
      ],
      'leaf',
    )
    expect(merged.map((d) => d.key)).toEqual(['ssd', 'ram'])
    expect(merged[1].label).toBe('하위 램')
    expect(merged[1].inherited).toBe(false)
  })
})

describe('분류 옮기기 계획(03-flows 20)', () => {
  // 대 A ─ 중 B ─ 소 C,  대 D ─ 중 E,  대 F
  const rows: ClassLink[] = [
    { id: 'A', parentId: null, level: 1 }, { id: 'B', parentId: 'A', level: 2 }, { id: 'C', parentId: 'B', level: 3 },
    { id: 'D', parentId: null, level: 1 }, { id: 'E', parentId: 'D', level: 2 },
    { id: 'F', parentId: null, level: 1 },
  ]

  it('하위 분류 전체를 옮기는 분류부터 모은다', () => {
    expect(subtreeOf(rows, 'A')).toEqual(['A', 'B', 'C'])
    expect(subtreeOf(rows, 'C')).toEqual(['C'])
  })

  it('중분류를 대분류로 올리면 하위도 한 단계 올라간다', () => {
    expect(planClassMove(rows, 'B', null)).toEqual({ ok: true, subtree: ['B', 'C'], fromLevel: 2, toLevel: 1, deepest: 2 })
  })

  it('다른 대분류 아래로 같은 단계로 옮긴다', () => {
    expect(planClassMove(rows, 'B', 'D')).toMatchObject({ ok: true, toLevel: 2, deepest: 3 })
  })

  it('하위까지 세어 3단계를 넘으면 막는다 — 대 A(중·소 포함)를 대 F 아래로', () => {
    expect(planClassMove(rows, 'A', 'F')).toEqual({ ok: false, reason: 'TOO_DEEP', deepest: 4 })
    // 하위가 없는 대분류는 내려갈 수 있다
    expect(planClassMove(rows, 'F', 'E')).toMatchObject({ ok: true, toLevel: 3, deepest: 3 })
  })

  it('자기 자신이나 자기 하위 아래로는 막는다', () => {
    expect(planClassMove(rows, 'A', 'A')).toEqual({ ok: false, reason: 'INTO_ITSELF' })
    expect(planClassMove(rows, 'A', 'C')).toEqual({ ok: false, reason: 'INTO_ITSELF' })
  })

  it('지금 상위와 같은 곳은 막는다 — 맨 위에서 맨 위도', () => {
    expect(planClassMove(rows, 'B', 'A')).toEqual({ ok: false, reason: 'SAME_PARENT' })
    expect(planClassMove(rows, 'F', null)).toEqual({ ok: false, reason: 'SAME_PARENT' })
  })
})

describe('옮기면 바뀌는 속성', () => {
  it('빠지는 것 · 새로 필수인 것 · 형식이 바뀌는 것을 가른다', () => {
    const before = [def({ key: 'ram' }), def({ key: 'os', required: false }), def({ key: 'size', type: 'number' })]
    const after = [def({ key: 'os', required: true }), def({ key: 'size', type: 'text' }), def({ key: 'tag', required: true })]
    const d = diffAttrDefs(before, after)
    expect(d.removed.map((x) => x.key)).toEqual(['ram'])
    expect(d.newlyRequired.map((x) => x.key)).toEqual(['os', 'tag'])
    expect(d.typeChanged.map((x) => [x.after.key, x.before.type, x.after.type])).toEqual([['size', 'number', 'text']])
  })

  it('이미 필수이던 속성은 새로 필수가 아니다', () => {
    expect(diffAttrDefs([def({ key: 'os', required: true })], [def({ key: 'os', required: true })]).newlyRequired).toEqual([])
  })

  it('빈 값은 속성 검증과 같은 기준이다 — 공백만 있는 글자도 비었다', () => {
    expect([undefined, null, '', '  '].map(isEmptyAttrValue)).toEqual([true, true, true, true])
    expect([0, false, 'a'].map(isEmptyAttrValue)).toEqual([false, false, false])
  })
})

// ── 속성 정의 수정(03-decisions 13-60 · 13-69 · 13-95, 리뷰 R-43) ─────────────────────
describe('속성 정의 수정 — 적용 범위 · 판정', () => {
  // 노트북(NB) > 개발용(DEV) · 디자인용(DSN), 디자인용 > 맥(MAC). 모니터(MON) 는 다른 갈래
  const tree = [
    { id: 'nb', parentId: null }, { id: 'dev', parentId: 'nb' }, { id: 'dsn', parentId: 'nb' },
    { id: 'mac', parentId: 'dsn' }, { id: 'mon', parentId: null },
  ]

  it('적용 범위는 정의가 놓인 분류와 그 하위 — 같은 키를 따로 정의한 하위는 그 아래까지 빠진다', () => {
    expect(attrScopeIds(tree, 'nb', new Set())).toEqual(['nb', 'dev', 'dsn', 'mac'])
    expect(attrScopeIds(tree, 'nb', new Set(['dsn', 'mon']))).toEqual(['nb', 'dev'])
    expect(attrScopeIds(tree, 'dsn', new Set(['nb']))).toEqual(['dsn', 'mac'])
    // 상위 관계가 끊겨 순환이 있어도 멈춘다
    expect(attrScopeIds([{ id: 'a', parentId: 'b' }, { id: 'b', parentId: 'a' }], 'a', new Set())).toEqual(['a', 'b'])
  })

  const r = (assetNo: string, classId: string, attrs: Record<string, unknown>, disposed = false) =>
    ({ id: assetNo, assetNo, classId, attrs, disposed })

  it('값이 빈 자산 — 판정 하나: 폐기는 빼고, 키 없음 · null · 빈 글자 · 공백만은 비었고 false 는 값이다', () => {
    const rows = [
      r('A1', 'nb', {}), r('A2', 'nb', { k: null }), r('A3', 'nb', { k: '  ' }), r('A4', 'nb', { k: false }),
      r('A5', 'nb', { k: 0 }), r('A6', 'nb', {}, true), r('A7', 'nb', { k: 'x' }),
    ]
    expect(emptyLiveRows(rows, 'k').map((x) => x.assetNo)).toEqual(['A1', 'A2', 'A3'])
  })

  it('값이 있는 자산 · 값마다 쓰는 자산은 폐기를 넣어 세고 그중 폐기를 따로 센다(13-95)', () => {
    const rows = [r('A1', 'nb', { k: '개발' }), r('A2', 'nb', { k: '개발' }, true), r('A3', 'nb', { k: '디자인' }), r('A4', 'nb', {}, true)]
    expect(countValued(rows, 'k')).toEqual({ total: 3, disposed: 1 })
    expect([...countByValue(rows, 'k')]).toEqual([['개발', { total: 2, disposed: 1 }], ['디자인', { total: 1, disposed: 0 }]])
  })

  it('끝번호 — 끝의 숫자 묶음, 끝이 숫자가 아니면 번호 전체', () => {
    expect(assetNoTail('NB-2026-0012')).toBe('0012')
    expect(assetNoTail('NB0015')).toBe('0015')
    expect(assetNoTail('임시-번호')).toBe('임시-번호')
  })

  it('막는 문구 — 분류 이름 순으로 묶고 같은 분류는 자산번호 순, 10대가 넘으면 앞 10대 + 외 n대(13-69)', () => {
    const names: Record<string, string> = { dev: '개발용', dsn: '디자인용' }
    const rows = [
      ...Array.from({ length: 9 }, (_, i) => r(`DSN-2026-${String(20 + i).padStart(4, '0')}`, 'dsn', {})),
      r('DEV-2026-0003', 'dev', {}), r('DEV-2026-0001', 'dev', {}), r('DEV-2026-0002', 'dev', {}),
    ]
    const { groups, rest } = requiredBlockGroups(rows, (id) => names[id]!)
    expect(groups).toEqual([
      { name: '개발용', tails: ['0001', '0002', '0003'] },
      { name: '디자인용', tails: ['0020', '0021', '0022', '0023', '0024', '0025', '0026'] },
    ])
    expect(rest).toBe(2)
    expect(ko.attrRequiredBlocked(groups, rest)).toBe(
      '[개발용 0001 · 0002 · 0003 / 디자인용 0020 · 0021 · 0022 · 0023 · 0024 · 0025 · 0026 외 2대]에 값이 비어 있어 필수로 지정할 수 없습니다.',
    )
    expect(ko.attrRequiredBlocked([{ name: '노트북', tails: ['0012', '0015'] }], 0))
      .toBe('[노트북 0012 · 0015]에 값이 비어 있어 필수로 지정할 수 없습니다.')
  })

  it('선택지 모양 — 앞뒤 공백을 떼고 빈 값 · 겹침 · 0개를 막는다', () => {
    expect(cleanOptions([' 개발 ', '디자인'])).toEqual({ ok: true, options: ['개발', '디자인'] })
    expect(cleanOptions([])).toEqual({ ok: false, reason: 'none' })
    expect(cleanOptions(['개발', ' '])).toEqual({ ok: false, reason: 'blank' })
    expect(cleanOptions(['개발', '개발 '])).toEqual({ ok: false, reason: 'duplicate', value: '개발' })
  })

  it('빼는 선택지 가운데 쓰는 자산이 있는 첫 값 — 이름 바꾸기도 빼기라 걸린다', () => {
    const use = new Map([['개발', { total: 2, disposed: 1 }], ['테스트', { total: 0, disposed: 0 }]])
    expect(removedOptionInUse(['개발', '디자인', '테스트'], ['디자인', '개발'], use)).toBeNull()
    expect(removedOptionInUse(['개발', '디자인', '테스트'], ['디자인'], use)).toEqual({ value: '개발', count: { total: 2, disposed: 1 } })
    expect(removedOptionInUse(['개발'], ['개발팀'], use)?.value).toBe('개발')
  })
})

describe('템플릿 패널이 처음 보일 템플릿(03-flows 23 "패널을 열 때", R-92)', () => {
  const name = (className: string, ancestors: string[] = []) => matchTemplate(className, ancestors, ATTR_TEMPLATES)?.name
  it('분류 이름이 템플릿 이름의 낱말과 같으면 그 템플릿', () => {
    expect(name('노트북')).toBe('노트북 · 데스크톱')
    expect(name('데스크톱')).toBe('노트북 · 데스크톱')
    expect(name('모니터')).toBe('모니터')
    expect(name('네트워크')).toBe('서버 · 네트워크')
    expect(name('도메인')).toBe('도메인')
  })
  it('맞는 것이 없으면 가까운 상위부터 올라가며 찾는다', () => {
    expect(name('노바북', ['노트북'])).toBe('노트북 · 데스크톱')
    expect(name('노바북 프로', ['노바북', '노트북', '하드웨어'])).toBe('노트북 · 데스크톱')
    // 가까운 상위가 먼저 — 더 위의 "문서" 보다 "모니터"
    expect(name('27인치', ['모니터', '문서'])).toBe('모니터')
  })
  it('끝까지 없으면 첫 템플릿', () => {
    expect(name('가구')).toBe(ATTR_TEMPLATES[0]!.name)
    expect(name('의자', ['가구', '비품'])).toBe(ATTR_TEMPLATES[0]!.name)
  })
  it('낱말 전체가 같아야 한다 — 일부만 겹치면 맞지 않는다 · 앞뒤 빈칸은 뗀다', () => {
    expect(name('노트')).toBe(ATTR_TEMPLATES[0]!.name)
    expect(name('노트북 거치대')).toBe(ATTR_TEMPLATES[0]!.name)
    expect(name(' 노트북 ')).toBe('노트북 · 데스크톱')
  })
  it('템플릿이 없으면 null', () => {
    expect(matchTemplate('노트북', [], [])).toBeNull()
  })
})

describe('classHintKeys — 분류 관리 빈 목록 · 오른쪽 안내(03-decisions 13-230, 리뷰 R-133)', () => {
  it('수정 권한이 있으면 지금 그대로 — 분류가 있든 없든', () => {
    expect(classHintKeys(true, false)).toEqual({ empty: 'classEmpty', side: 'classPickHint' })
    expect(classHintKeys(true, true)).toEqual({ empty: 'classEmpty', side: 'classPickHint' })
  })
  it('조회만이면 빈 목록은 한 줄, 분류가 없을 때 오른쪽 안내는 없고 있을 때는 "분류를 선택하면 상세가 표시됩니다."', () => {
    expect(classHintKeys(false, false)).toEqual({ empty: 'classEmptyView', side: null })
    expect(classHintKeys(false, true)).toEqual({ empty: 'classEmptyView', side: 'classPickHintView' })
    expect(ko.classEmptyView).toBe('등록된 분류가 없습니다.')
    expect(ko.classPickHintView).toBe('분류를 선택하면 상세가 표시됩니다.')
    expect(ko.classEmptyView).not.toContain('분류 추가')
  })
})

describe('분류 경로로 최하위 분류 찾기 — 03-decisions 13-402 ② · 리뷰 R-355', () => {
  const leaves = [
    { id: 'nb', names: ['IT 장비', '노트북'], codes: ['IT', 'NB'] },
    { id: 'mo', names: ['IT 장비', '모바일'], codes: ['IT', 'MO'] },
    { id: 'm1', names: ['사무용품', '모니터'], codes: ['OF', 'MON1'] },
    { id: 'm2', names: ['사무용품', '모니터'], codes: ['OF2', 'MON2'] },
    { id: 'top', names: ['소모품'], codes: ['SUP'] },
  ]
  it('두 구분 기호 · 공백 차이를 받는다', () => {
    expect(matchClassPath(leaves, 'IT 장비 > 노트북')).toEqual({ id: 'nb', code: 'NB' })
    expect(matchClassPath(leaves, 'IT 장비 › 모바일')).toEqual({ id: 'mo', code: 'MO' })
    expect(matchClassPath(leaves, ' IT 장비>노트북 ')).toEqual({ id: 'nb', code: 'NB' })
    expect(matchClassPath(leaves, '소모품')).toEqual({ id: 'top', code: 'SUP' })
  })
  it('상위 분류 · 없는 경로는 null, 같은 경로가 둘이면 dup', () => {
    expect(matchClassPath(leaves, 'IT 장비')).toBeNull()
    expect(matchClassPath(leaves, 'IT 장비 > 태블릿')).toBeNull()
    expect(matchClassPath(leaves, 'IT 장비 > ')).toBeNull()
    expect(matchClassPath(leaves, '사무용품 > 모니터')).toBe('dup')
  })
})
