import { describe, expect, it } from 'vitest'
import { viewChange } from './change-diff'

describe('viewChange — 변경 내용 한 줄 · 항목별 전 · 후 표(03-decisions 13-25 (가))', () => {
  it('고친 기록은 바뀐 칸만, 기술 칸은 빼고, 한 줄은 앞의 하나 "전 → 후 외 n"', () => {
    // 축 표에 없는 대상(org)의 status 는 값 그대로 — 같은 칸 이름도 대상마다 축이 다르다(13-27)
    const v = viewChange(
      'org',
      { id: 'x', version: 1, name: '디자인팀', status: 'ACTIVE', note: null, updatedAt: '2026-11-01T00:00:00Z' },
      { id: 'x', version: 2, name: '디자인팀', status: 'ON_LEAVE', note: '육아', updatedAt: '2026-11-02T00:00:00Z' },
    )
    expect(v.items).toEqual([
      { key: 'status', label: '상태', before: 'ACTIVE', after: 'ON_LEAVE' },
      { key: 'note', label: '메모', before: '—', after: '육아' },
    ])
    expect(v.summary).toEqual({ kind: 'pair', label: '상태', before: 'ACTIVE', after: 'ON_LEAVE', more: 1 })
  })

  it('사람 · 객체 칸은 id 대신 "바뀜" — 같은 기록에 이름이 있으면 이름, 로그인 아이디는 그대로', () => {
    const v = viewChange(
      'software_account',
      { orgId: 'o1', planId: 'p1', software: { name: 'Sketchline' }, softwareId: 's1', closedBy: null, loginId: 'kim' },
      { orgId: 'o2', planId: 'p1', software: { name: 'Boardly' }, softwareId: 's2', closedBy: 'u1', loginId: 'kim2' },
    )
    expect(v.items).toEqual([
      { key: 'orgId', label: '조직', before: '이전 값', after: '변경됨' },
      { key: 'software', label: '소프트웨어', before: 'Sketchline', after: 'Boardly' },
      { key: 'softwareId', label: '소프트웨어', before: 'Sketchline', after: 'Boardly' },
      { key: 'closedBy', label: '마감한 사람', before: '—', after: '지정됨' },
      { key: 'loginId', label: '로그인 아이디', before: 'kim', after: 'kim2' },
    ])
    // uuid 는 화면에 나오지 않는다
    expect(JSON.stringify(v)).not.toMatch(/o1|o2|s1|s2|u1/)
  })

  it('만든 기록은 앞의 항목 둘, 지운 기록은 이전 값 둘 — 예 · 아니요 · 날짜 · 목록 꼴', () => {
    const made = viewChange('license_plan', null, { name: 'Pro', seatTotal: 10, isAdmin: false, renewDate: '2026-12-31', items: [1, 2, 3] })
    expect(made.summary).toEqual({ kind: 'text', text: '이름 Pro · 시트 수 10' })
    expect(made.items.find((i) => i.key === 'isAdmin')!.after).toBe('아니요')
    expect(made.items.find((i) => i.key === 'renewDate')!.after).toBe('2026/12/31')
    expect(made.items.find((i) => i.key === 'items')!.after).toBe('3개')
    const gone = viewChange('classification', { name: '노트북', code: 'NB' }, null)
    expect(gone.summary).toEqual({ kind: 'text', text: '이름 노트북 · 코드 NB' })
    expect(gone.items.every((i) => i.after === '—')).toBe(true)
  })

  it('시각은 한국 시각, 표에 없는 칸은 키 그대로, 바뀐 것이 없으면 한 줄도 없다', () => {
    const v = viewChange('block', { blockedAt: null }, { blockedAt: '2026-11-27T15:30:00.000Z', mystery: 'x' })
    expect(v.items).toEqual([
      { key: 'blockedAt', label: '차단 시각', before: '—', after: '2026/11/28 00:30' },
      { key: 'mystery', label: 'mystery', before: '—', after: 'x' },
    ])
    expect(viewChange('classification', { id: 'a', version: 1 }, { id: 'a', version: 2 })).toEqual({ summary: null, items: [] })
  })

  it('열거값은 대상 · 칸으로 축을 찾아 화면의 말 — 표에 없는 칸 · 모르는 값은 그대로(03-decisions 13-27)', () => {
    const p = viewChange('person', { status: 'ACTIVE' }, { status: 'ON_LEAVE' })
    expect(p.items).toEqual([{ key: 'status', label: '상태', before: '재직', after: '휴직' }])
    expect(p.summary).toEqual({ kind: 'pair', label: '상태', before: '재직', after: '휴직', more: 0 })
    // 같은 status 라도 계정은 다른 축
    expect(viewChange('software_account', { status: 'ACTIVE' }, { status: 'RELEASED' }).items[0]).toMatchObject({ before: '활성', after: '해제됨' })
    // 만든 기록의 한 줄 · 사용자 종류
    expect(viewChange('software', null, { name: 'Sketchline', type: 'SAAS' }).summary).toEqual({ kind: 'text', text: '이름 Sketchline · 종류 SaaS' })
    expect(viewChange('user', null, { role: 'SUPERADMIN' }).items[0]).toMatchObject({ label: '사용자 종류', after: '최고 관리자' })
    // 모르는 값 · 물려받은 속성 이름은 값 그대로
    expect(viewChange('person', null, { status: 'MYSTERY' }).items[0]!.after).toBe('MYSTERY')
    expect(viewChange('person', null, { status: 'toString' }).items[0]!.after).toBe('toString')
  })

  it('문자열 칸의 값 — 속성 정의의 타입은 "키 · 타입 텍스트", 보관은 "보관 여부"(06-glossary, 리뷰 R-44)', () => {
    // R-44 의 지적 "열쇠 test · 종류 text" 가 이렇게 보인다
    expect(viewChange('attr_def', null, { key: 'test', type: 'text' }).summary).toEqual({ kind: 'text', text: '키 test · 타입 텍스트' })
    expect(viewChange('attr_def', { type: 'text' }, { type: 'select' }).items[0]).toMatchObject({ label: '타입', before: '텍스트', after: '선택 목록' })
    // 다른 대상의 type 은 이 표를 쓰지 않는다 · 모르는 값은 그대로
    expect(viewChange('notification', null, { type: 'text' }).items[0]).toMatchObject({ label: '종류', after: 'text' })
    expect(viewChange('attr_def', null, { type: 'json' }).items[0]!.after).toBe('json')
    expect(viewChange('contract', { archived: false }, { archived: true }).summary).toEqual({ kind: 'pair', label: '보관 여부', before: '아니요', after: '예', more: 0 })
  })
  it('설치 위치 합침 — 한 줄은 "위치 합침 · \'변경한 이름\' · 자산 n대", 표는 합친 위치 · 이름 · 자산(13-353 ③ · 리뷰 R-297)', () => {
    const v = viewChange('install_location', { merged: '2층서버실' }, { name: '2층 서버실', assets: 3 })
    expect(v.summary).toEqual({ kind: 'text', text: "위치 합침 · '2층서버실' · 자산 3대" })
    expect(v.items.map((x) => x.label)).toEqual(['이름', '자산', '합친 위치'])
    // 합침이 아닌 이름 변경은 보통 줄 그대로
    expect(viewChange('install_location', { name: '가' }, { name: '나' }).summary).toMatchObject({ kind: 'pair', before: '가', after: '나' })
  })
})
