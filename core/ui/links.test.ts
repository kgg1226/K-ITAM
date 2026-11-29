import { describe, expect, it } from 'vitest'
import {
  accountListHref, assetEditHref, assetHref, assetListHref, assetNewHref, classHref, contractEditHref, contractHref,
  contractListHref, contractNewHref, jobRoleHref, orgHref, peopleHref, personHref, sharedAccountsHref, softwareHref,
  softwareListHref,
} from './links'

describe('연결 이동 주소(rulebook 04-ui "연결 이동")', () => {
  it('상세 · 수정 · 등록 · 목록은 언어를 앞에 붙인다', () => {
    expect(personHref('ko', 'p1')).toBe('/ko/people/p1')
    expect(peopleHref('ko')).toBe('/ko/people')
    expect(assetHref('ko', 'a1')).toBe('/ko/assets/a1')
    expect(assetEditHref('ko', 'a1')).toBe('/ko/assets/a1/edit')
    expect(assetNewHref('ko')).toBe('/ko/assets/new')
    expect(softwareHref('ko', 's1')).toBe('/ko/software/s1')
    expect(softwareListHref('ko')).toBe('/ko/software')
    expect(contractHref('ko', 'c1')).toBe('/ko/contracts/c1')
    expect(contractEditHref('ko', 'c1')).toBe('/ko/contracts/c1/edit')
    expect(contractListHref('ko')).toBe('/ko/contracts')
    expect(accountListHref('ko')).toBe('/ko/accounts')
    expect(sharedAccountsHref('ko')).toBe('/ko/accounts/shared')
  })

  it('걸러진 목록 — 조건 이름은 목록의 질의 그대로, 여럿이면 같은 이름을 되풀이한다', () => {
    expect(assetListHref('ko')).toBe('/ko/assets')
    expect(assetListHref('ko', { orgId: 'o1' })).toBe('/ko/assets?orgId=o1')
    expect(assetListHref('ko', { classId: ['c1', 'c2'] })).toBe('/ko/assets?classId=c1&classId=c2')
    expect(assetListHref('ko', { status: 'WIPE_REQUIRED' })).toBe('/ko/assets?status=WIPE_REQUIRED')
    expect(assetListHref('ko', { warranty: 'month' })).toBe('/ko/assets?warranty=month')
    expect(assetListHref('ko', { auditUnchecked: '1' })).toBe('/ko/assets?auditUnchecked=1')
  })

  it('빈 값은 뺀다 — null · undefined · 빈 글자 · 빈 배열 · 배열 안의 빈 글자', () => {
    expect(assetListHref('ko', { holderId: undefined, orgId: '', classId: [] })).toBe('/ko/assets')
    expect(assetListHref('ko', { classId: ['', 'c1'] })).toBe('/ko/assets?classId=c1')
    expect(orgHref('ko')).toBe('/ko/settings/org')
    expect(orgHref('ko', null)).toBe('/ko/settings/org')
    expect(contractNewHref('ko')).toBe('/ko/contracts/new')
  })

  it('골라진 화면 · 등록 화면의 질의와 칸 이름(#)', () => {
    expect(orgHref('ko', 'o1')).toBe('/ko/settings/org?org=o1')
    expect(jobRoleHref('ko', 'r1')).toBe('/ko/settings/job-roles?role=r1')
    expect(jobRoleHref('ko', 'r1', 'job-defaults')).toBe('/ko/settings/job-roles?role=r1#job-defaults')
    expect(jobRoleHref('ko')).toBe('/ko/settings/job-roles')
    expect(classHref('ko', 'k1')).toBe('/ko/settings/classification?class=k1')
    expect(contractNewHref('ko', { software: 's1' })).toBe('/ko/contracts/new?software=s1')
    expect(contractNewHref('ko', { software: 's1', plan: 'p1' })).toBe('/ko/contracts/new?software=s1&plan=p1')
  })

  it('id 의 특수 문자는 주소 마디 안에 가둔다 — 경로가 갈라지지 않는다', () => {
    expect(personHref('ko', 'a/b?c')).toBe('/ko/people/a%2Fb%3Fc')
  })
})
