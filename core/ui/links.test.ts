import { describe, expect, it } from 'vitest'
import {
  accountListHref, assetEditHref, assetHref, assetListHref, assetNewHref, changeTargetHref, classHref, contractEditHref,
  contractHref, contractListHref, contractNewHref, contractRenewHref, jobRoleHref, orgHref, peopleHref, personHref, sharedAccountsHref,
  softwareHref, softwareListHref,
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
    // 갱신 — 앞 계약 값을 채운 등록 화면(리뷰 R-72)
    expect(contractRenewHref('ko', 'c1')).toBe('/ko/contracts/new?renewFrom=c1')
  })

  it('id 의 특수 문자는 주소 마디 안에 가둔다 — 경로가 갈라지지 않는다', () => {
    expect(personHref('ko', 'a/b?c')).toBe('/ko/people/a%2Fb%3Fc')
  })

  it('걸러진 목록의 새 조건 — 관리 책임자 · 조직 · 직무 · 소프트웨어(U-12k 둘째 PR)', () => {
    expect(assetListHref('ko', { managerId: 'p1', status: ['IN_USE', 'IN_STOCK'] })).toBe('/ko/assets?managerId=p1&status=IN_USE&status=IN_STOCK')
    expect(softwareListHref('ko', { managerId: 'p1' })).toBe('/ko/software?managerId=p1')
    expect(peopleHref('ko', { orgId: 'o1' })).toBe('/ko/people?orgId=o1')
    expect(peopleHref('ko', { jobRoleId: 'r1' })).toBe('/ko/people?jobRoleId=r1')
    expect(peopleHref('ko', { orgId: 'o1', status: 'CURRENT' })).toBe('/ko/people?orgId=o1&status=CURRENT')
    expect(accountListHref('ko', { softwareId: 's1', view: 'all' })).toBe('/ko/accounts?softwareId=s1&view=all')
  })

  it('변경 이력의 대상 — 상세가 있는 종류만 주소, 그 밖은 null', () => {
    expect(changeTargetHref('ko', 'person', 'p1')).toBe('/ko/people/p1')
    expect(changeTargetHref('ko', 'software', 's1')).toBe('/ko/software/s1')
    expect(changeTargetHref('ko', 'contract', 'c1')).toBe('/ko/contracts/c1')
    expect(changeTargetHref('ko', 'org', 'o1')).toBe('/ko/settings/org?org=o1')
    expect(changeTargetHref('ko', 'job_role', 'r1')).toBe('/ko/settings/job-roles?role=r1')
    expect(changeTargetHref('ko', 'classification', 'k1')).toBe('/ko/settings/classification?class=k1')
    for (const e of ['license_plan', 'software_account', 'app_setting', 'user']) expect(changeTargetHref('ko', e, 'x')).toBeNull()
  })
})
