import { describe, expect, it } from 'vitest'
import { toResponse } from '@/core/http/respond'
import type { PersonStatus } from './dto'
import {
  roleHintKeys,
  CRITERIA_MAX, DEFAULT_CRITERIA, canChangeStatus, canMarkLeft, checkCriteria, criteriaOf, isCia, isDefaultCriteria, isGrade, isUpgrade,
  RETAIN_MONTHS, defaultRetainUntil, earliestRetainDay, isRetainTooEarly,
  keepEditOpen, regradeOutcome, retainUntilFrom, showRegradeLine, statusDenied,
  countSiblingDupes, findSiblingNamed, orgLabels, orgPeopleCounts, peopleFigures, orgSplit, sharePct,
  PEOPLE_IMPORT_COLUMNS, PEOPLE_IMPORT_OPTIONAL, VENDOR_MAX, nextEmployment, externalDaysLeft, externalEnded, PEOPLE_TEMPLATE_ROWS, countJudged, judgePeopleRows, orgCellKey, orgLookup, peopleTemplateFilename, readPeopleHeader,
  TRAINING_IMPORT_COLUMNS, TRAINING_TEMPLATE_ROWS, countTraining, isThisYear, judgeTrainingRows, pledgeDayError, readTrainingHeader,
  securityFilterOf, trainingTemplateFilename, yearRange, gradeFilterOf, keyRoleListFilename,
} from './rules'
import { ko } from './locales/ko'
import { readImportDay } from '@/core/domain/day'

describe('등급', () => {
  it('1~3 만 등급이다', () => {
    expect(isGrade(1)).toBe(true)
    expect(isGrade(3)).toBe(true)
    expect(isGrade(0)).toBe(false)
    expect(isGrade(4)).toBe(false)
    expect(isGrade('2')).toBe(false)
  })

  it('세 축이 모두 등급이어야 CIA 다', () => {
    expect(isCia({ c: 1, i: 2, a: 3 })).toBe(true)
    expect(isCia({ c: 1, i: 2, a: 9 })).toBe(false)
  })

  it('합이 커지면 올라가는 방향이다', () => {
    expect(isUpgrade({ c: 1, i: 1, a: 1 }, { c: 3, i: 1, a: 1 })).toBe(true)
    expect(isUpgrade({ c: 3, i: 3, a: 3 }, { c: 1, i: 1, a: 1 })).toBe(false)
  })
})

describe('퇴사', () => {
  it('보유 자산이 있으면 퇴사로 바꿀 수 없다', () => {
    expect(canMarkLeft(0)).toBe(true)
    expect(canMarkLeft(1)).toBe(false)
  })

  it('퇴사에서 되돌아오는 길은 없다', () => {
    expect(canChangeStatus('ACTIVE', 'ON_LEAVE')).toBe(true)
    expect(canChangeStatus('ON_LEAVE', 'ACTIVE')).toBe(true)
    expect(canChangeStatus('LEFT', 'ACTIVE')).toBe(false)
    expect(canChangeStatus('ACTIVE', 'ACTIVE')).toBe(false)
  })

  it('파기 예정일은 퇴사일에 보유기간을 더한 날이다', () => {
    expect(retainUntilFrom(new Date('2026-03-31T00:00:00Z'), 12)).toBe('2027-03-31')
    // 1월 31일 + 1개월이 3월로 굴러가지 않는다
    expect(retainUntilFrom(new Date('2026-01-31T00:00:00Z'), 1)).toBe('2026-02-28')
  })

  it('퇴사 칸이 채워 여는 날 · 서버 기본값은 오늘 + 12개월 하나다(03-decisions 13-172 ②, R-79)', () => {
    expect(RETAIN_MONTHS).toBe(12)
    expect(defaultRetainUntil('2026-12-03')).toBe('2027-12-03')
    // 윤일에 퇴사하면 다음 해 2월의 마지막 날 — 3월로 굴러가지 않는다
    expect(defaultRetainUntil('2028-02-29')).toBe('2029-02-28')
  })

  it('파기 예정일의 가장 이른 날은 내일이다 — 달 · 해가 바뀌어도', () => {
    expect(earliestRetainDay('2026-12-03')).toBe('2026-12-04')
    expect(earliestRetainDay('2026-11-30')).toBe('2026-12-01')
    expect(earliestRetainDay('2026-12-31')).toBe('2027-01-01')
  })

  it('내일보다 이른 날 · 오늘은 거부하고 내일은 받는다(R-79)', () => {
    const today = '2026-12-03'
    expect(isRetainTooEarly('2020-01-01', today)).toBe(true)
    expect(isRetainTooEarly('2026-12-02', today)).toBe(true)
    expect(isRetainTooEarly('2026-12-03', today)).toBe(true)
    expect(isRetainTooEarly('2026-12-04', today)).toBe(false)
    expect(isRetainTooEarly(defaultRetainUntil(today), today)).toBe(false)
    // 해가 바뀌는 날 — 12월 31일의 내일은 1월 1일
    expect(isRetainTooEarly('2026-12-31', '2026-12-31')).toBe(true)
    expect(isRetainTooEarly('2027-01-01', '2026-12-31')).toBe(false)
  })
})

describe('CIA 점수 기준 문구(03-decisions 7-7, 단계 U-8)', () => {
  it('저장값이 비거나 모양이 어긋나면 칸마다 기본 문구로 채운다', () => {
    expect(criteriaOf(null)).toEqual(DEFAULT_CRITERIA)
    const one = criteriaOf({ a: { '3': ' 결제 불가 ', '2': '', x: 'y' }, c: 'oops' })
    expect(one.a['3']).toBe('결제 불가')
    expect(one.a['2']).toBe(DEFAULT_CRITERIA.a['2'])
    expect(one.c).toEqual(DEFAULT_CRITERIA.c)
  })
  it('빈 칸 · 120자 넘는 칸은 그 칸 이름과 함께 막는다', () => {
    const empty = { ...DEFAULT_CRITERIA, i: { ...DEFAULT_CRITERIA.i, '1': '  ' } }
    expect(checkCriteria(empty)).toBe('I 무결성 · 1점 (낮음) 칸이 비었습니다.')
    const long = { ...DEFAULT_CRITERIA, c: { ...DEFAULT_CRITERIA.c, meaning: 'ㄱ'.repeat(CRITERIA_MAX + 1) } }
    expect(checkCriteria(long)).toBe(`C 기밀성 · 뜻 칸은 ${CRITERIA_MAX}자까지입니다.`)
    expect(checkCriteria({ ...DEFAULT_CRITERIA, c: { ...DEFAULT_CRITERIA.c, meaning: 'ㄱ'.repeat(CRITERIA_MAX) } })).toBeNull()
  })
  it('기본 문구와 같으면 기본으로 본다', () => {
    expect(isDefaultCriteria(DEFAULT_CRITERIA)).toBe(true)
    expect(isDefaultCriteria({ ...DEFAULT_CRITERIA, a: { ...DEFAULT_CRITERIA.a, '3': '다름' } })).toBe(false)
  })
})

describe('임직원 상태를 바꿀 수 없을 때의 문장(리뷰 50) — 화면의 말, 영문 상태 코드 없음', () => {
  const ALL: PersonStatus[] = ['ACTIVE', 'ON_LEAVE', 'LEFT']
  const text = async (from: PersonStatus, to: PersonStatus) => {
    const res = toResponse(statusDenied(from, to))
    expect(res.status).toBe(409)
    return ((await res.json()) as { message: string }).message
  }

  it('막히는 모든 짝이 409 이고, 문장에 영문 대문자 코드([A-Z_]{3,})가 없다', async () => {
    let seen = 0
    for (const from of ALL) {
      for (const to of ALL) {
        if (canChangeStatus(from, to)) continue
        seen++
        const m = await text(from, to)
        expect(m, `${from}→${to}`).not.toMatch(/[A-Z_]{3,}/)
        expect(m).toMatch(/[가-힣]/)
      }
    }
    expect(seen).toBe(5) // 같은 상태 셋 + 퇴사에서 나가는 둘
  })

  it('그 상태로 바꿀 수 있는 상태와 지금 상태를 말한다 — 퇴사는 "퇴사 취소" 를 가리킨다', async () => {
    expect(await text('ON_LEAVE', 'ON_LEAVE')).toBe('재직인 사람만 휴직으로 변경할 수 있습니다. 지금 상태는 휴직입니다.')
    expect(await text('ACTIVE', 'ACTIVE')).toBe('휴직인 사람만 재직으로 돌릴 수 있습니다. 지금 상태는 재직입니다.')
    expect(await text('LEFT', 'ACTIVE')).toContain('퇴사 취소')
  })
})

// 사람 등급 이어 갱신 줄(03-decisions 13-158, 리뷰 102) — 줄이 보이려면 버전 충돌로 건너뛴 자산이 있어야 해 e2e 로 만들기 어렵다.
// 화면 조각이 기대는 판정을 여기서 본다
describe('사람 등급 이어 갱신 줄(13-158)', () => {
  it('저장 응답 — 건너뛴 것이 있을 때만 남은 수를 다시 센다', () => {
    expect(regradeOutcome({ regraded: 3, skipped: 2 })).toEqual({ regraded: 3, checkPending: true })
    expect(regradeOutcome({ regraded: 3, skipped: 0 })).toEqual({ regraded: 3, checkPending: false })
    expect(regradeOutcome({})).toEqual({ regraded: 0, checkPending: false })
  })

  it('고친 것이나 남은 것이 있으면 정보 수정 칸을 닫지 않는다', () => {
    expect(keepEditOpen(0, 0)).toBe(false)
    expect(keepEditOpen(4, 0)).toBe(true)
    expect(keepEditOpen(0, 2)).toBe(true)
  })

  it('상세의 줄 — 이어 갱신할 수 있는 사람에게, 남은 것이 있을 때만', () => {
    expect(showRegradeLine(true, 5)).toBe(true)
    expect(showRegradeLine(true, 0)).toBe(false)
    expect(showRegradeLine(true, null)).toBe(false)
    expect(showRegradeLine(true, undefined)).toBe(false)
    expect(showRegradeLine(false, 5)).toBe(false)
  })
})

describe('같은 이름의 조직(03-decisions 13-178, 리뷰 R-93)', () => {
  const rows = [
    { id: 'hq', parentId: null, name: '본사' },
    { id: 'lab', parentId: null, name: '연구소' },
    { id: 'ops1', parentId: 'hq', name: '운영팀' },
    { id: 'ops2', parentId: 'lab', name: '운영팀' },
    { id: 'dev', parentId: 'hq', name: '개발팀' },
  ]

  it('같은 상위 · 최상위끼리 같은 이름은 겹침이고, 앞뒤 공백은 빼고 본다', () => {
    expect(findSiblingNamed(rows, { parentId: 'hq', name: '개발팀' })?.id).toBe('dev')
    expect(findSiblingNamed(rows, { parentId: null, name: ' 본사 ' })?.id).toBe('hq')
  })

  it('상위가 다르면 같은 이름을 허용한다 · 대소문자는 가린다', () => {
    expect(findSiblingNamed(rows, { parentId: 'lab', name: '개발팀' })).toBeNull()
    expect(findSiblingNamed([{ id: 'a', parentId: null, name: 'QA' }], { parentId: null, name: 'qa' })).toBeNull()
  })

  it('자기 자신은 겹침이 아니다 — 이름 그대로 저장하거나 옮겨도 자기에게 막히지 않는다', () => {
    expect(findSiblingNamed(rows, { id: 'dev', parentId: 'hq', name: '개발팀' })).toBeNull()
    // 다른 상위로 옮기면 그 상위의 아이들과 본다
    expect(findSiblingNamed(rows, { id: 'ops2', parentId: 'hq', name: '운영팀' })?.id).toBe('ops1')
  })

  it('고르기 칸 글 — 원장 전체에서 이름이 둘 이상인 조직만 맨 위부터의 경로가 붙는다', () => {
    const labels = orgLabels(rows)
    expect(labels.get('ops1')).toBe('본사 › 운영팀')
    expect(labels.get('ops2')).toBe('연구소 › 운영팀')
    expect(labels.get('dev')).toBe('개발팀')
    expect(labels.get('hq')).toBe('본사')
  })

  it('상위 관계가 돌아도 경로 글은 멈춘다', () => {
    const loop = [
      { id: 'a', parentId: 'b', name: '팀' }, { id: 'b', parentId: 'a', name: '본부' }, { id: 'c', parentId: null, name: '팀' },
    ]
    expect(orgLabels(loop).get('a')).toBe('본부 › 팀')
    expect(orgLabels(loop).get('c')).toBe('팀')
  })

  it('같은 상위 아래 이미 겹친 조직 수 — 겹친 무리를 모두 센다, 상위가 다른 같은 이름은 세지 않는다', () => {
    expect(countSiblingDupes(rows)).toBe(0)
    expect(countSiblingDupes([...rows, { id: 'hq2', parentId: null, name: '본사 ' }, { id: 'dev2', parentId: 'hq', name: '개발팀' }])).toBe(4)
  })

  it('오류 문구는 이름 바로 뒤에 조사를 붙이지 않는다(13-171 ④)', () => {
    expect(ko.orgNameTaken('개발본부')).toBe('같은 상위 조직 아래 "개발본부" 조직이 이미 있습니다.')
    expect(ko.orgDupeNotice(2)).toBe('같은 상위 아래 이름이 겹치는 조직 2개 — 이름을 변경해 구분하십시오')
  })
})

describe('roleHintKeys — 직무 및 보안 등급 빈 목록 · 오른쪽 안내(리뷰 R-136)', () => {
  it('수정 권한이 있으면 지금 안내 그대로', () => {
    expect(roleHintKeys(true, false)).toEqual({ empty: 'roleEmpty', side: 'rolePickHint' })
    expect(roleHintKeys(true, true)).toEqual({ empty: 'roleEmpty', side: 'rolePickHint' })
  })
  it('수정 권한이 없으면 직무가 없을 때 한 줄만, 있을 때 보기 안내', () => {
    expect(roleHintKeys(false, false)).toEqual({ empty: 'roleEmptyView', side: null })
    expect(roleHintKeys(false, true)).toEqual({ empty: 'roleEmptyView', side: 'rolePickHintView' })
    expect(ko.roleEmptyView).toBe('등록된 직무가 없습니다.')
    expect(ko.rolePickHintView).toBe('직무를 선택하면 상세가 표시됩니다.')
  })
})

describe('임직원 목록 카드 값 (R-158)', () => {
  let seq = 0
  const person = (o: Partial<import('./dto').PersonDto>): import('./dto').PersonDto => ({
    id: `p${++seq}`, version: 1, name: `사람 ${seq}`, orgId: null, orgName: null, title: null, status: 'ACTIVE',
    retainUntil: null, employment: 'EMPLOYEE', vendor: null, endsOn: null, endsPast: false, disposed: false, disposable: false, ...o,
  })

  it('상태별 수 — 재직 · 휴직 · 퇴사(점 그림은 없앴다, 13-251)', () => {
    const rows = [person({ status: 'LEFT' }), person({}), person({ status: 'ON_LEAVE' }), person({})]
    const f = peopleFigures(rows, { job: true, assets: true })
    expect(f.total).toBe(4)
    expect(f.counts).toEqual({ ACTIVE: 2, ON_LEAVE: 1, LEFT: 1 })
  })

  it('직무 막대는 재직자만, 사람 수 순 앞 여섯 + 그 외 · 직무 없음은 끝', () => {
    const rows = [
      ...Array.from({ length: 7 }, (_, i) => Array.from({ length: 7 - i }, () => person({ jobRoleId: `j${i}`, jobRoleName: `직무${i}` }))).flat(),
      person({ jobRoleId: null }), person({ jobRoleId: null }),
      person({ status: 'ON_LEAVE', jobRoleId: 'j6', jobRoleName: '직무6' }),
    ]
    const jobs = peopleFigures(rows, { job: true, assets: false }).jobs!
    expect(jobs.map((j) => j.kind)).toEqual(['job', 'job', 'job', 'job', 'job', 'job', 'other', 'none'])
    expect(jobs[0]).toMatchObject({ name: '직무0', n: 7 })
    expect(jobs[6]).toMatchObject({ n: 1, folded: 1 })
    expect(jobs[7]).toMatchObject({ n: 2 })
    expect(peopleFigures(rows, { job: false, assets: false }).jobs).toBeNull()
  })

  it('조직 칩 — 하위 조직 포함 인원(조직도 peopleCount) 순, 열 개를 넘으면 앞 아홉 + 숫자 없는 그 외 n곳, 조직 없음은 퇴사자만 빼고 끝에', () => {
    const rows11 = Array.from({ length: 11 }, (_, i) => ({ id: `o${i}`, name: `조직${i}`, n: 11 - i }))
    const orgs = peopleFigures([person({})], { job: false, assets: false }, rows11).orgs
    expect(orgs).toHaveLength(10)
    expect(orgs[0]).toMatchObject({ id: 'o0', n: 11 })
    expect(orgs[9]).toEqual({ id: null, name: null, n: null, folded: 3 })
    const few = peopleFigures(
      [person({}), person({ status: 'ON_LEAVE' }), person({ status: 'LEFT' }), person({ orgId: 'a', orgName: '가' })],
      { job: false, assets: false },
      [{ id: 'up', name: '상위', n: 3 }, { id: 'a', name: '가', n: 2 }, { id: 'empty', name: '빈', n: 0 }],
    ).orgs
    expect(few).toEqual([{ id: 'up', name: '상위', n: 3 }, { id: 'a', name: '가', n: 2 }, { id: null, name: null, n: 2 }])
  })

  it('orgPeopleCounts — 조직도 나무의 하위 포함 인원을 조직마다 그대로 옮긴다', () => {
    const tree = [{ id: 'r', peopleCount: 5, children: [{ id: 'c', peopleCount: 2, children: [{ id: 'g', peopleCount: 1, children: [] }] }] }]
    expect([...orgPeopleCounts(tree)]).toEqual([['r', 5], ['c', 2], ['g', 1]])
  })

  it('보유 자산 합 · 자산 없는 재직자 — 보유 자산이 숨김이면 없음', () => {
    const rows = [person({ assetCount: 2 }), person({ assetCount: 0 }), person({ status: 'ON_LEAVE', assetCount: 0 }), person({ status: 'LEFT', assetCount: 1 })]
    expect(peopleFigures(rows, { job: false, assets: true }).assets).toEqual({ held: 3, none: 1 })
    expect(peopleFigures(rows, { job: false, assets: false }).assets).toBeNull()
  })
})

describe('조직도 상세 비율 · 소속 (R-159)', () => {
  it('비율은 반올림, 전체가 0 이면 없음', () => {
    expect(sharePct(22, 38)).toBe(58)
    expect(sharePct(0, 0)).toBeNull()
  })
  it('하위 조직 인원 순 · 앞 여섯 + 그 외 · 바로 속한 사람은 끝', () => {
    const kids = Array.from({ length: 8 }, (_, i) => ({ id: `o${i}`, name: `조직${i}`, peopleCount: 8 - i }))
    const parts = orgSplit({ peopleCount: 40, children: kids })
    expect(parts.map((p) => p.kind)).toEqual(['org', 'org', 'org', 'org', 'org', 'org', 'other', 'direct'])
    expect(parts[0]).toMatchObject({ id: 'o0', n: 8 })
    expect(parts[6]).toMatchObject({ n: 2 + 1, folded: 2 })
    expect(parts[7]).toMatchObject({ n: 40 - 36 })
    expect(orgSplit({ peopleCount: 3, children: [{ id: 'a', name: '가', peopleCount: 0 }] })).toEqual([
      { id: 'a', name: '가', n: 0, kind: 'org' }, { id: null, name: null, n: 3, kind: 'direct' },
    ])
  })
})

// ── 임직원 가져오기 판정(03-flows 14-1 표, 리뷰 R-176) ──────────────
const EMP = { employment: 'EMPLOYEE' as const, vendor: null, endsOn: null }
describe('임직원 가져오기 — 판정 규칙', () => {
  const orgRows = [
    { id: 'o-hq', parentId: null, name: '본사' },
    { id: 'o-hr', parentId: 'o-hq', name: '인사팀' },
    { id: 'o-dev1', parentId: 'o-hq', name: '개발팀' },
    { id: 'o-lab', parentId: null, name: '연구소' },
    { id: 'o-dev2', parentId: 'o-lab', name: '개발팀' },
  ]
  const look = {
    people: [
      { id: 'p1', email: 'mina.kang@example.com', name: '강미나', orgId: 'o-hr', jobRoleId: 'r-hr', title: '매니저', status: 'ACTIVE' as const, version: 3 , ...EMP },
      { id: 'p2', email: 'old.hand@example.com', name: '오래된', orgId: 'o-hr', jobRoleId: 'r-hr', title: null, status: 'LEFT' as const, version: 1 , ...EMP },
      { id: 'p3', email: 'rest.time@example.com', name: '휴직자', orgId: 'o-hr', jobRoleId: 'r-hr', title: '선임', status: 'ON_LEAVE' as const, version: 0 , ...EMP },
    ],
    orgs: orgLookup(orgRows),
    roles: new Map([['인사 담당', 'r-hr'], ['개발자', 'r-dev']]),
  }
  const head = readPeopleHeader(['이름', '이메일', '조직', '직책', '직무'])
  if (!('at' in head)) throw new Error('머리글')
  const judge = (...rows: string[][]) => judgePeopleRows(head.at, rows, look)

  it('머리글 — 순서는 달라도 되고, 빠진 열은 이름으로 알린다', () => {
    const swapped = readPeopleHeader(['직무', '이메일', '이름', '조직', '직책', '비고'])
    expect('at' in swapped && swapped.at['이름']).toBe(2)
    expect(readPeopleHeader(['이름', '이메일', '조직'])).toEqual({ missing: ['직책', '직무'] })
  })

  it('머리글은 공백을 지우고 비교한다 — 화면과 같은 "고용 형태" · "소속 업체" · "종료 예정일" 도 선택 열이다(리뷰 R-374)', () => {
    const h = readPeopleHeader(['이 름', ' 이메일', '조직', '직 책', '직무', '고용 형태', '소속 업체', '종료 예정일'])
    expect(h).toEqual({ at: { 이름: 0, 이메일: 1, 조직: 2, 직책: 3, 직무: 4, 고용형태: 5, 소속업체: 6, 종료예정일: 7 }, unknown: [] })
    expect(readTrainingHeader(['이 메 일', '이수 일'])).toEqual({ at: { 이메일: 0, 이수일: 1 }, unknown: [] })
  })

  it('이름이 다른 열은 가져오지 않고 unknown 으로 알린다 — 선택 열과 이름이 다른 외부 인력 열(조사 csv-roundtrip 5절, 리뷰 R-415)', () => {
    const h = readPeopleHeader(['이름', '이메일', '조직', '직책', '직무', '구분', '업체명', '종료일', ''])
    expect(h).toEqual({ at: { 이름: 0, 이메일: 1, 조직: 2, 직책: 3, 직무: 4 }, unknown: ['구분', '업체명', '종료일'] })
  })

  it('조직 경로는 ">" 와 "›" 를 모두 받는다 — 앞뒤 공백이 없어도 같다(리뷰 R-374)', () => {
    for (const path of ['본사 > 개발팀', '본사 › 개발팀', '본사>개발팀', '본사›개발팀', ' 본사 >  개발팀 ']) {
      expect(orgCellKey(path)).toBe('본사 › 개발팀')
      const [r] = judge(['정하준', 'hajun.jung@example.com', path, '', '개발자'])
      expect(r).toMatchObject({ kind: 'NEW', set: { orgId: 'o-dev1' } })
    }
    expect(PEOPLE_TEMPLATE_ROWS[1]![2]).toBe('본사 > 개발1팀')
  })

  it('같은 이메일 없음 → 신규, 이메일은 소문자로', () => {
    const [r] = judge(['정하준', 'Hajun.Jung@Example.com', '인사팀', '', '인사 담당'])
    expect(r).toEqual({ rowNo: 2, kind: 'NEW', email: 'hajun.jung@example.com', set: { name: '정하준', orgId: 'o-hr', jobRoleId: 'r-hr', title: null, ...EMP } })
  })

  it('같은 이메일(대소문자 무시) · 변경된 칸 있음 → 변경, 바뀐 칸만', () => {
    const [r] = judge(['강미나', 'MINA.KANG@example.com', '본사 › 개발팀', '매니저', '개발자'])
    expect(r).toEqual({ rowNo: 2, kind: 'UPDATE', personId: 'p1', version: 3, set: { orgId: 'o-dev1', jobRoleId: 'r-dev' } })
  })

  it('빈 직책 칸은 지우지 않는다 — 나머지가 같으면 그대로', () => {
    expect(judge(['강미나', 'mina.kang@example.com', '인사팀', '', '인사 담당'])[0]!.kind).toBe('UNCHANGED')
    expect(judge(['강미나', 'mina.kang@example.com', '인사팀', '팀장', '인사 담당'])[0]).toMatchObject({ kind: 'UPDATE', set: { title: '팀장' } })
  })

  it('휴직자도 대조한다 — 상태는 바꾸지 않는다', () => {
    expect(judge(['휴직자', 'rest.time@example.com', '인사팀', '', '인사 담당'])[0]!.kind).toBe('UNCHANGED')
  })

  it('빈 칸 — 이름 · 이메일 · 조직 · 직무는 오류, 직책은 괜찮다', () => {
    const [r] = judge(['', '', '', '', ''], ['이름만', '', '', '', ''])
    expect(r).toEqual({ rowNo: 3, kind: 'ERROR', reasons: ['이메일 칸이 비어 있습니다.', '조직 칸이 비어 있습니다.', '직무 칸이 비어 있습니다.'] })
  })

  it('칸이 모두 빈 줄은 건너뛰되 행 번호는 엑셀과 같다', () => {
    const rows = judge(['', '', '', '', ''], ['정하준', 'hajun@example.com', '인사팀', '', '인사 담당'])
    expect(rows).toHaveLength(1)
    expect(rows[0]!.rowNo).toBe(3)
  })

  it('이메일 형식 · 파일 안 중복 → 오류(중복은 두 줄 모두)', () => {
    expect(judge(['정하준', 'hajun.example.com', '인사팀', '', '인사 담당'])[0]).toMatchObject({ kind: 'ERROR', reasons: ['이메일 형식이 맞지 않습니다.'] })
    const twice = judge(['가', 'same@example.com', '인사팀', '', '인사 담당'], ['나', 'SAME@example.com', '인사팀', '', '인사 담당'])
    expect(twice.map((r) => r.kind)).toEqual(['ERROR', 'ERROR'])
  })

  it('조직 · 직무를 못 찾음 → 오류, 같은 이름 조직을 이름만 적으면 경로로 적으라고', () => {
    const [a, b, c] = judge(
      ['가', 'a@example.com', '영업3팀', '', '인사 담당'],
      ['나', 'b@example.com', '개발팀', '', '개발자'],
      ['다', 'c@example.com', '연구소 › 개발팀', '', '디자이너'],
    )
    expect(a).toMatchObject({ kind: 'ERROR', reasons: ['조직을 찾을 수 없습니다: "영업3팀"'] })
    expect(b).toMatchObject({ kind: 'ERROR', reasons: [expect.stringContaining('같은 이름의 조직이 여럿입니다')] })
    expect(c).toMatchObject({ kind: 'ERROR', reasons: ['직무를 찾을 수 없습니다: "디자이너"'] })
  })

  it('경로 — 이름이 하나인 조직도 전체 경로로 적을 수 있고, › 앞뒤 공백은 맞춘다', () => {
    expect(judge(['가', 'a@example.com', '연구소›개발팀', '', '개발자'])[0]).toMatchObject({ kind: 'NEW', set: { orgId: 'o-dev2' } })
    expect(judge(['가', 'a@example.com', '본사 › 인사팀', '', '개발자'])[0]).toMatchObject({ kind: 'NEW', set: { orgId: 'o-hr' } })
  })

  it('퇴사한 임직원의 이메일 → 오류', () => {
    expect(judge(['오래된', 'old.hand@example.com', '인사팀', '', '인사 담당'])[0]).toMatchObject({ kind: 'ERROR', reasons: [expect.stringContaining('퇴사한 임직원')] })
  })

  it('길이 상한 — 이름 60자 · 직책 40자', () => {
    expect(judge(['가'.repeat(61), 'a@example.com', '인사팀', '나'.repeat(41), '개발자'])[0]).toMatchObject({
      kind: 'ERROR', reasons: ['이름 칸은 60자까지입니다.', '직책 칸은 40자까지입니다.'],
    })
  })

  it('건수 — 신규 · 변경 · 그대로 · 오류', () => {
    const rows = judge(
      ['정하준', 'hajun@example.com', '인사팀', '', '인사 담당'],
      ['강미나', 'mina.kang@example.com', '인사팀', '팀장', '인사 담당'],
      ['휴직자', 'rest.time@example.com', '인사팀', '', '인사 담당'],
      ['', 'x@example.com', '인사팀', '', '인사 담당'],
    )
    expect(countJudged(rows)).toEqual({ created: 1, updated: 1, unchanged: 1, error: 1 })
  })

  it('예시 파일 — 이름은 날짜를 붙이고, 예시 줄은 example.com 만', () => {
    expect(peopleTemplateFilename('2026-12-16')).toBe('임직원 가져오기 예시_2026-12-16.csv')
    expect(PEOPLE_TEMPLATE_ROWS).toHaveLength(2)
    expect(PEOPLE_TEMPLATE_ROWS.every((r) => r.length === PEOPLE_IMPORT_COLUMNS.length + PEOPLE_IMPORT_OPTIONAL.length && r[1]!.endsWith('@example.com'))).toBe(true)
  })
})

describe('보안 서약 · 교육 이수(03-flows 34, 리뷰 R-238)', () => {
  it('보안 필터 값은 둘뿐이다 — 그 밖은 거르지 않는다', () => {
    expect(securityFilterOf('pledge')).toBe('pledge')
    expect(securityFilterOf('training')).toBe('training')
    expect(securityFilterOf('PLEDGE')).toBeUndefined()
    expect(securityFilterOf(undefined)).toBeUndefined()
  })

  it('올해는 한국 날짜의 연도 — 12/31 과 1/1 이 갈린다', () => {
    expect(yearRange('2026-12-20')).toEqual({ from: '2026-01-01', to: '2026-12-31' })
    expect(isThisYear('2026-01-01', '2026-12-31')).toBe(true)
    expect(isThisYear('2025-12-31', '2026-01-01')).toBe(false)
    expect(isThisYear(null, '2026-01-01')).toBe(false)
  })

  it('날짜 칸은 - / . 세 꼴을 받고 없는 날은 거절한다', () => {
    expect(readImportDay('2026-03-14')).toBe('2026-03-14')
    expect(readImportDay('2026/3/4')).toBe('2026-03-04')
    expect(readImportDay(' 2026.03.14 ')).toBe('2026-03-14')
    expect(readImportDay('2026-02-30')).toBeNull()
    expect(readImportDay('14/03/2026')).toBeNull()
  })

  it('서약일 — 형식 · 미래 날짜를 막고 오늘은 받는다', () => {
    expect(pledgeDayError('2026-12-20', '2026-12-20')).toBeNull()
    expect(pledgeDayError('2026-12-21', '2026-12-20')).toBe('future')
    expect(pledgeDayError('2026/12/01', '2026-12-20')).toBe('shape')
  })

  it('예시 파일 — 열 둘, example.com 만', () => {
    expect(trainingTemplateFilename('2026-12-20')).toBe('교육 이수 가져오기 예시_2026-12-20.csv')
    for (const r of TRAINING_TEMPLATE_ROWS) {
      expect(r).toHaveLength(TRAINING_IMPORT_COLUMNS.length)
      expect(r[0]).toMatch(/@example\.com$/)
    }
    expect(readTrainingHeader(['이수일', ' 이메일 ', '비고'])).toEqual({ at: { 이메일: 1, 이수일: 0 }, unknown: ['비고'] })
    expect(readTrainingHeader(['이메일'])).toEqual({ missing: ['이수일'] })
  })

  it('줄 판정 — 이수 · 미등록 · 오류, 이미 있는 줄은 이수로 세되 새로 만들지 않는다', () => {
    const at = { 이메일: 0, 이수일: 1 }
    const people = [
      { id: 'p1', email: 'Seoyun.Lee@example.com', status: 'ACTIVE' as const },
      { id: 'p2', email: 'dohyun.park@example.com', status: 'ACTIVE' as const },
      { id: 'p3', email: 'left@example.com', status: 'LEFT' as const },
    ]
    const rows = judgeTrainingRows(at, [
      ['seoyun.lee@example.com', '2026/03/14'],
      ['dohyun.park@example.com', '2026-03-15'],
      ['dohyun.park@example.com', '2026-03-15'],
      ['nobody@example.com', '2026-03-15'],
      ['left@example.com', '2026-03-15'],
      ['seoyun.lee@example.com', '2026-12-21'],
      ['not-an-email', ''],
      ['', ''],
    ], { people, existing: new Set(['p1|2026-03-14']), today: '2026-12-20' })
    expect(rows.map((r) => r.kind)).toEqual(['DONE', 'DONE', 'DONE', 'UNKNOWN', 'ERROR', 'ERROR', 'ERROR'])
    expect(rows[0]).toEqual({ rowNo: 2, kind: 'DONE', personId: 'p1', day: '2026-03-14', exists: true })
    expect(rows[4]).toMatchObject({ rowNo: 6, reasons: [ko.trainingLeft] })
    expect(rows[5]).toMatchObject({ reasons: [ko.trainingDayFuture('2026-12-21')] })
    expect(rows[6]).toMatchObject({ rowNo: 8, reasons: [ko.importBlank('이수일'), ko.importEmailShape] })
    // 같은 파일 안 같은 (사람, 이수일) 두 줄은 새 줄 하나, 이미 있는 줄은 새로 만들지 않는다
    expect(countTraining(rows)).toEqual({ done: 3, unknown: 1, error: 3, added: 1 })
  })
})

// ── 외부 인력(03-flows 39 · 14-1, 리뷰 R-254) ──────────────
describe('외부 인력 — 저장 규칙 · 종료 판정', () => {
  const emp = { employment: 'EMPLOYEE' as const, vendor: null, endsOn: null }
  const ext = { employment: 'EXTERNAL' as const, vendor: '예시파트너스', endsOn: '2027-01-31' }

  it('외부 인력으로 바꾸면 업체 · 종료일을 받고, 앞뒤 공백을 뺀다', () => {
    expect(nextEmployment(emp, { employment: 'EXTERNAL', vendor: '  예시파트너스 ', endsOn: '2027-01-31' })).toEqual(ext)
  })
  it('임직원으로 바꾸면 업체 · 종료일을 비운다', () => {
    expect(nextEmployment(ext, { employment: 'EMPLOYEE' })).toEqual(emp)
  })
  it('임직원에게 업체 · 종료일을 보내면 막는다', () => {
    expect(nextEmployment(emp, { vendor: '예시파트너스' })).toBe('notExternal')
    expect(nextEmployment(ext, { employment: 'EMPLOYEE', endsOn: '2027-01-31' })).toBe('notExternal')
  })
  it('보내지 않은 칸은 그대로, 빈 값은 지운다', () => {
    expect(nextEmployment(ext, { vendor: '' })).toEqual({ ...ext, vendor: null })
    expect(nextEmployment(ext, {})).toEqual(ext)
  })
  it('업체 60자 · 실제 날짜만', () => {
    expect(nextEmployment(ext, { vendor: '가'.repeat(VENDOR_MAX) })).not.toBeTypeOf('string')
    expect(nextEmployment(ext, { vendor: '가'.repeat(VENDOR_MAX + 1) })).toBe('vendorLong')
    expect(nextEmployment(ext, { endsOn: '2027-02-30' })).toBe('badDay')
  })
  it('종료 지남 — 오늘은 아직 지나지 않음, 퇴사자 · 임직원 · 날짜 없음은 아님', () => {
    expect(externalDaysLeft(ext, '2027-01-01')).toBe(30)
    expect(externalEnded({ ...ext, status: 'ACTIVE' }, '2027-01-31')).toBe(false)
    expect(externalEnded({ ...ext, status: 'ACTIVE' }, '2027-02-01')).toBe(true)
    expect(externalEnded({ ...ext, status: 'LEFT' }, '2027-02-01')).toBe(false)
    expect(externalEnded({ ...ext, endsOn: null, status: 'ACTIVE' }, '2027-02-01')).toBe(false)
    expect(externalEnded({ ...emp, status: 'ACTIVE' }, '2027-02-01')).toBe(false)
  })
})

describe('외부 인력 — CSV 선택 열(03-flows 14-1)', () => {
  const look = {
    people: [
      { id: 'p1', email: 'mina.kang@example.com', name: '강미나', orgId: 'o1', jobRoleId: 'r1', title: null, status: 'ACTIVE' as const, version: 3, employment: 'EMPLOYEE' as const, vendor: null, endsOn: null },
      { id: 'p2', email: 'out.side@example.com', name: '외부자', orgId: 'o1', jobRoleId: 'r1', title: null, status: 'ACTIVE' as const, version: 1, employment: 'EXTERNAL' as const, vendor: '예시파트너스', endsOn: '2027-01-31' },
    ],
    orgs: orgLookup([{ id: 'o1', parentId: null, name: '인사팀' }]),
    roles: new Map([['인사 담당', 'r1']]),
  }
  const head = readPeopleHeader(['이름', '이메일', '조직', '직책', '직무', '고용형태', '소속업체', '종료예정일'])
  if (!('at' in head)) throw new Error('머리글')
  const judge = (...rows: string[][]) => judgePeopleRows(head.at, rows, look)

  it('선택 열이 없는 옛 파일도 받는다 — 고용 형태는 바꾸지 않는다', () => {
    const old = readPeopleHeader(['이름', '이메일', '조직', '직책', '직무'])
    if (!('at' in old)) throw new Error('머리글')
    const [r] = judgePeopleRows(old.at, [['외부자', 'out.side@example.com', '인사팀', '', '인사 담당']], look)
    expect(r!.kind).toBe('UNCHANGED')
  })
  it('신규 외부 인력', () => {
    const [r] = judge(['새사람', 'new.one@example.com', '인사팀', '', '인사 담당', '외부', '예시파트너스', '2027-03-31'])
    expect(r).toMatchObject({ kind: 'NEW', set: { employment: 'EXTERNAL', vendor: '예시파트너스', endsOn: '2027-03-31' } })
  })
  it('고용형태는 화면의 이름 "외부 인력" 과 이전 파일의 "외부" 를 모두 인정한다(13-455 · 리뷰 R-423)', () => {
    const [x, y] = judge(
      ['새사람', 'new.two@example.com', '인사팀', '', '인사 담당', '외부 인력', '예시파트너스', '2026. 12. 31'],
      ['새사람', 'new.three@example.com', '인사팀', '', '인사 담당', '외부', '예시파트너스', '2026년 12월 31일'],
    )
    expect(x).toMatchObject({ kind: 'NEW', set: { employment: 'EXTERNAL', endsOn: '2026-12-31' } })
    expect(y).toMatchObject({ kind: 'NEW', set: { employment: 'EXTERNAL', endsOn: '2026-12-31' } })
    expect(ko.importEmployment('정규직')).toBe('고용형태는 "임직원" · "외부 인력" 중 하나입니다: "정규직"')
  })
  it('수식 오류 값은 다른 오류보다 먼저 판정하고 그 행은 오류다(13-455 · 리뷰 R-423)', () => {
    const [r, keep] = judge(
      ['외부자', 'out.side@example.com', '#N/A', '#REF!', '없는 직무', '', '', ''],
      ['#3 회의실', 'c3@example.com', '인사팀', 'C#', '인사 담당', '', '', ''],
    )
    expect(r).toEqual({ rowNo: 2, kind: 'ERROR', reasons: [
      '조직: 수식 오류 값입니다(받은 값: #N/A). 엑셀 원본에서 수식을 확인하십시오.',
      '직책: 수식 오류 값입니다(받은 값: #REF!). 엑셀 원본에서 수식을 확인하십시오.',
    ] })
    expect(keep!.kind).toBe('NEW')
  })
  it('빈 칸은 그대로, 바뀐 종료일만 변경', () => {
    const [r] = judge(['외부자', 'out.side@example.com', '인사팀', '', '인사 담당', '', '', '2027-04-30'])
    expect(r).toEqual({ rowNo: 2, kind: 'UPDATE', personId: 'p2', version: 1, set: { endsOn: '2027-04-30' } })
  })
  it('임직원으로 바꾸면 업체 · 종료일을 비운다', () => {
    const [r] = judge(['외부자', 'out.side@example.com', '인사팀', '', '인사 담당', '임직원', '', ''])
    expect(r).toEqual({ rowNo: 2, kind: 'UPDATE', personId: 'p2', version: 1, set: { employment: 'EMPLOYEE', vendor: null, endsOn: null } })
  })
  it('오류 — 모르는 고용형태 · 날짜 아님 · 임직원 줄에 업체', () => {
    const [a, b, c] = judge(
      ['새사람', 'a@example.com', '인사팀', '', '인사 담당', '정규직', '', ''],
      ['새사람', 'b@example.com', '인사팀', '', '인사 담당', '외부', '', '2027-02-30'],
      ['강미나', 'mina.kang@example.com', '인사팀', '', '인사 담당', '', '예시파트너스', ''],
    )
    expect(a).toEqual({ rowNo: 2, kind: 'ERROR', reasons: [ko.importEmployment('정규직')] })
    expect(b).toEqual({ rowNo: 3, kind: 'ERROR', reasons: [ko.importEndsDay('2027-02-30')] })
    expect(c).toEqual({ rowNo: 4, kind: 'ERROR', reasons: [ko.importNotExternal] })
  })
})

describe('주요 직무자(13-301 · 리뷰 R-255)', () => {
  it('보안 등급 필터 값은 1 · 2 · 3 만 받는다', () => {
    expect([gradeFilterOf('1'), gradeFilterOf('2'), gradeFilterOf('3')]).toEqual([1, 2, 3])
    expect([gradeFilterOf('0'), gradeFilterOf('4'), gradeFilterOf('1등급'), gradeFilterOf(undefined), gradeFilterOf(null)]).toEqual([undefined, undefined, undefined, undefined, undefined])
  })
  it('명단 파일 이름은 "이름_날짜"', () => {
    expect(keyRoleListFilename('2026-12-23')).toBe('주요 직무자 명단_2026-12-23.csv')
  })
})
