// 권한 변경 기록의 펼친 표 — 기록 종류마다 표시 값(03-decisions 13-413 ① · 리뷰 R-367). 저장 형식(JSON)이 화면에 나오지 않는다
import { describe, expect, it } from 'vitest'
import { PERMISSION_FIELD_WORDS, viewPermissionChange } from './permission-diff'

const rows = (items: { label: string; before: string; after: string }[]) => items.map((i) => [i.label, i.before, i.after])

describe('권한 변경 기록의 항목 · 변경 전 · 변경 후', () => {
  it('개별 권한 — 바뀐 권한만, 권한 이름과 단계', () => {
    expect(rows(viewPermissionChange('USER_GRANT', { grants: { asset: 1, cost: 0 } }, { grants: { asset: 2, cost: 0, loss: 1 } }))).toEqual([
      ['자산', '조회', '수정'],
      ['보안 사고 판정', '없음', '조회'],
    ])
  })

  it('그룹 소속(계정 대상) — 그룹 이름 목록, 빈 목록은 —', () => {
    expect(rows(viewPermissionChange('GROUP_MEMBER', { groups: [] }, { groups: ['자산 담당', '비용 담당'] }))).toEqual([['권한 그룹', '—', '자산 담당, 비용 담당']])
  })

  it('그룹 소속(그룹 대상) — 계정 목록은 이름 대신 인원수', () => {
    expect(rows(viewPermissionChange('GROUP_MEMBER', { members: ['u1'] }, { members: ['u1', 'u2', 'u3'] }))).toEqual([['소속 인원', '1명', '3명']])
  })

  it('그룹 구성 — 이름 · 설명 · 권한 단계 · 권한이 변경된 인원(사람 수)', () => {
    const before = { name: '자산 담당', description: null, levels: { asset: 2 } }
    const after = { name: '자산 관리', description: '본사', levels: { asset: 3, export: 1 }, affected: [{ userId: 'u1', area: 'asset', before: 2, after: 3 }, { userId: 'u1', area: 'export', before: 0, after: 1 }, { userId: 'u2', area: 'asset', before: 2, after: 3 }] }
    expect(rows(viewPermissionChange('GROUP_GRANT', before, after))).toEqual([
      ['이름', '자산 담당', '자산 관리'],
      ['설명', '—', '본사'],
      ['자산', '수정', '삭제'],
      ['내보내기', '없음', '조회'],
      ['권한이 변경된 인원', '—', '2명'],
    ])
  })

  it('그룹 삭제 — 삭제 표시 한 줄과 사라진 권한', () => {
    expect(rows(viewPermissionChange('GROUP_GRANT', { name: '임시', description: null, levels: { asset: 1 } }, { deleted: true }))).toEqual([
      ['이름', '임시', '—'],
      ['자산', '조회', '없음'],
      ['그룹 삭제', '—', '예'],
    ])
  })

  it('계정 삭제 — 그룹 삭제와 다른 이름으로 표시한다', () => {
    expect(rows(viewPermissionChange('ACCOUNT_DELETE', { accountDeleted: false }, { accountDeleted: true, sessionsEnded: 2 }))).toEqual([
      ['계정 삭제', '아니요', '예'],
      ['로그아웃된 접속 수', '—', '2'],
    ])
  })

  it('IP 제한 적용 — 적용 · 적용 안 함(계정 화면의 단어)', () => {
    expect(rows(viewPermissionChange('IP_RESTRICT', { restricted: false }, { restricted: true }))).toEqual([['IP 제한 적용', '적용 안 함', '적용']])
  })

  it('권한 그룹 전환 때의 기록(group 하나)도 권한 그룹', () => {
    expect(rows(viewPermissionChange('GROUP_MEMBER', { role: 'ADMIN' }, { group: '자산 담당' }))).toEqual([['사용자 종류', 'ADMIN', '—'], ['권한 그룹', '—', '자산 담당']])
  })

  it('최고 관리자 지정 — 사용자 종류의 화면 이름과 로그아웃된 접속 수', () => {
    expect(rows(viewPermissionChange('SUPERADMIN', { role: 'USER' }, { role: 'SUPERADMIN', sessionsEnded: 2 }))).toEqual([
      ['사용자 종류', '일반 사용자', '최고 관리자'],
      ['로그아웃된 접속 수', '—', '2'],
    ])
  })

  it('정보 공개 범위 — 정보 이름 · 칸 이름, 바뀐 칸만, 값은 보임 · 숨김', () => {
    const label = (k: string) => (k === 'cost.amount' ? '비용 금액' : null)
    expect(rows(viewPermissionChange('VISIBILITY', { 'cost.amount': { general: false, manager: true }, 'x.y': { general: true, manager: true } }, { 'cost.amount': { general: true, manager: true }, 'x.y': { general: true, manager: false } }, label))).toEqual([
      ['비용 금액 · 일반 사용자', '숨김', '보임'],
      ['x.y · 관리 책임자', '보임', '숨김'],
    ])
  })

  it('정보 공개 범위 — 조회 권한이 있는 사람에게 숨긴 기록은 화면의 열 이름으로(리뷰 R-427)', () => {
    const v = { general: false, manager: false }
    expect(rows(viewPermissionChange('VISIBILITY', { 'cost.forecast': { ...v, reader: true } }, { 'cost.forecast': { ...v, reader: false } }, () => '내년 소프트웨어 예상 비용'))).toEqual([
      ['내년 소프트웨어 예상 비용 · 관리 권한이 있는 사람', '보임', '숨김'],
    ])
  })

  it('관리 책임자 — 객체 칸은 숨기고 id 는 보이지 않는다', () => {
    const base = { object: 'software', id: 's1', label: '예시 메모' }
    expect(rows(viewPermissionChange('MANAGER', { ...base, managerId: 'p1', pendingId: null }, { ...base, managerId: 'p1', pendingId: 'p2', step: '요청' }))).toEqual([
      ['이관 대기 관리 책임자', '—', '지정됨'],
      ['처리', '—', '요청'],
    ])
    expect(rows(viewPermissionChange('MANAGER', { ...base, managerId: 'p1', pendingId: 'p2' }, { ...base, managerId: 'p2', pendingId: null, step: '확인' }))[0]).toEqual(['관리 책임자', '이전 값', '변경됨'])
  })

  it('표에 없는 칸은 키 이름으로 보이고 행을 생략하지 않는다(옛 역할 기록)', () => {
    expect(rows(viewPermissionChange('ROLE', { role2: 'A' }, { role2: 'B' }))).toEqual([['role2', 'A', 'B']])
  })

  it('저장 형식(중괄호 · 따옴표)이 값에 나오지 않는다', () => {
    const all = [
      viewPermissionChange('USER_GRANT', { grants: { asset: 1 } }, { grants: { asset: 3 } }),
      viewPermissionChange('GROUP_GRANT', null, { name: 'a', description: null, levels: { asset: 1 }, affected: [] }),
    ].flat()
    for (const i of all) expect(`${i.before}${i.after}`).not.toMatch(/[{}"]/)
    expect(Object.keys(PERMISSION_FIELD_WORDS).length).toBeGreaterThan(0)
  })
})
