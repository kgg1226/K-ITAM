// DB 를 쓰는 테스트다. npm run test:db 로 돌린다. 외부 인력 고용 형태 · 종료 예정일(03-flows 39 · 14-1, 리뷰 R-254)
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb as clean } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { Invalid } from '@/core/domain/errors'
import { kstToday, shiftDays } from '@/core/domain/day'
import { toCsv } from '@/core/domain/csv/write'
import {
  applyPeopleImport, changePersonStatus, countExternalEnded, createJobRole, createOrg, createPerson, getPeopleImportPreview,
  getPeopleImportTemplate, getPersonDetail, listExternalDue, listPeople, updatePerson,
} from '../service'
import { OLD_ADMIN, asCtx, asSuper, asUser } from '@/tests/ctx'

/** 파기 예정일 — 실행하는 날부터 1년 뒤(05-test "날짜", 리뷰 R-350) */
const RETAIN = shiftDays(kstToday(), 365)

const su: Ctx = asSuper('u-super')
const admin: Ctx = asCtx('u-admin', OLD_ADMIN)
const user: Ctx = asUser('u-user')
const today = kstToday()

beforeEach(clean)
afterAll(async () => {
  await clean()
  await prisma.$disconnect()
})

async function seed() {
  const org = await createOrg(admin, { parentId: null, name: '운영팀' })
  await createJobRole(admin, { name: '운영 담당', cia: { c: 2, i: 2, a: 1 } })
  const role = (await prisma.jobRole.findFirstOrThrow()).id
  const staff = await createPerson(admin, { email: 'staff@example.com', name: '임직원', orgId: org.id, jobRoleId: role })
  const soon = await createPerson(admin, {
    email: 'soon@example.com', name: '곧종료', orgId: org.id, jobRoleId: role,
    employment: 'EXTERNAL', vendor: '예시파트너스', endsOn: shiftDays(today, 10),
  })
  const ended = await createPerson(admin, {
    email: 'ended@example.com', name: '종료됨', orgId: org.id, jobRoleId: role,
    employment: 'EXTERNAL', vendor: null, endsOn: shiftDays(today, -3),
  })
  const far = await createPerson(admin, {
    email: 'far@example.com', name: '먼종료', orgId: org.id, jobRoleId: role, employment: 'EXTERNAL', endsOn: shiftDays(today, 45),
  })
  const undated = await createPerson(admin, { email: 'undated@example.com', name: '날짜없음', orgId: org.id, jobRoleId: role, employment: 'EXTERNAL' })
  return { org, role, staff, soon, ended, far, undated }
}

describe('외부 인력 — 저장 · 이력', () => {
  it('추가 · 수정 · 임직원으로 바꾸면 업체 · 종료일을 비우고, 전후가 변경 이력에 남는다', async () => {
    const { soon } = await seed()
    const row = await prisma.person.findUniqueOrThrow({ where: { id: soon.id } })
    expect(row.employment).toBe('EXTERNAL')
    expect(row.vendor).toBe('예시파트너스')

    await updatePerson(admin, { id: soon.id, version: row.version, endsOn: shiftDays(today, 20) })
    await updatePerson(admin, { id: soon.id, version: row.version + 1, employment: 'EMPLOYEE' })
    const after = await prisma.person.findUniqueOrThrow({ where: { id: soon.id } })
    expect({ e: after.employment, v: after.vendor, d: after.endsOn }).toEqual({ e: 'EMPLOYEE', v: null, d: null })

    const logs = await prisma.changeLog.findMany({ where: { entityId: soon.id, type: 'PERSON_UPDATE' }, orderBy: { at: 'asc' } })
    expect(logs).toHaveLength(2)
    const last = logs[1]!
    expect((last.before as { employment: string; vendor: string }).employment).toBe('EXTERNAL')
    expect((last.before as { vendor: string }).vendor).toBe('예시파트너스')
    expect((last.after as { employment: string; vendor: string | null }).vendor).toBeNull()
  })

  it('임직원에게 업체 · 종료일을 보내면 막는다 · 업체 60자', async () => {
    const { staff, soon } = await seed()
    await expect(updatePerson(admin, { id: staff.id, version: 0, vendor: '예시파트너스' })).rejects.toThrow(Invalid)
    await expect(createPerson(admin, { email: 'x@example.com', name: '엑스', orgId: null, jobRoleId: null, endsOn: today })).rejects.toThrow(Invalid)
    await expect(updatePerson(admin, { id: soon.id, version: 0, vendor: '가'.repeat(61) })).rejects.toThrow(Invalid)
  })

  it('상세 — 남은 날, 임직원은 종료일 없음', async () => {
    const { staff, soon, ended } = await seed()
    expect(await getPersonDetail(user, soon.id)).toMatchObject({ employment: 'EXTERNAL', vendor: '예시파트너스', endsDays: 10 })
    expect(await getPersonDetail(user, ended.id)).toMatchObject({ endsDays: -3 })
    expect(await getPersonDetail(user, staff.id)).toMatchObject({ employment: 'EMPLOYEE', vendor: null, endsOn: null, endsDays: null })
  })
})

describe('외부 인력 — 목록 필터 · 곧 만료 · 오늘 할 일', () => {
  it('필터 "외부 인력" 은 퇴사 제외, "종료 지남" 은 날짜가 지난 사람만 · 목록 태그 값', async () => {
    const { ended, far } = await seed()
    await changePersonStatus(su, { id: far.id, version: 0, status: 'LEFT', retainUntil: RETAIN })
    const all = await listPeople(user, { external: 'ALL' })
    expect(all.map((p) => p.name).sort()).toEqual(['곧종료', '날짜없음', '종료됨'])
    const past = await listPeople(user, { external: 'ENDED' })
    expect(past.map((p) => p.id)).toEqual([ended.id])
    expect(past[0]!.endsPast).toBe(true)
    expect(all.find((p) => p.name === '곧종료')!.endsPast).toBe(false)
  })

  it('곧 만료 — 30일 안 · 지난 사람, 퇴사하면 빠진다. directory 수정이 아니면 빈 목록 · 오늘 할 일 없음', async () => {
    const { soon, ended } = await seed()
    const due = await listExternalDue(admin, 30)
    expect(due.map((d) => [d.name, d.vendor, d.days]).sort()).toEqual([['곧종료', '예시파트너스', 10], ['종료됨', null, -3]])
    expect(await countExternalEnded(admin)).toBe(1)
    expect(await listExternalDue(user, 30)).toEqual([])
    expect(await countExternalEnded(user)).toBeNull()

    await changePersonStatus(su, { id: ended.id, version: 0, status: 'LEFT', retainUntil: RETAIN })
    expect((await listExternalDue(admin, 30)).map((d) => d.personId)).toEqual([soon.id])
    expect(await countExternalEnded(admin)).toBe(0)
  })
})

describe('외부 인력 — CSV 가져오기 선택 열', () => {
  const HEAD = ['이름', '이메일', '조직', '직책', '직무', '고용형태', '소속업체', '종료예정일']
  const file = (rows: string[][]) => new TextEncoder().encode(toCsv(HEAD, rows))

  it('종료예정일은 다섯 종류의 가져오기와 같은 날짜 형식(03-decisions 13-402 ⑤ · 리뷰 R-355)', async () => {
    await seed()
    const bytes = file([
      ['새외부일', 'ext.one@example.com', '운영팀', '', '운영 담당', '외부', '예시파트너스', '2027/6/30'],
      ['새외부이', 'ext.two@example.com', '운영팀', '', '운영 담당', '외부', '예시파트너스', '2027.07.01 00:00'],
      ['새외부삼', 'ext.three@example.com', '운영팀', '', '운영 담당', '외부', '예시파트너스', '2027-07-01 09:00'],
    ])
    const preview = await getPeopleImportPreview(admin, bytes)
    expect(preview.counts).toEqual({ created: 2, updated: 0, unchanged: 0, error: 1 })
    await applyPeopleImport(admin, { bytes, fingerprint: preview.fingerprint })
    const day = async (email: string) => (await prisma.person.findUniqueOrThrow({ where: { email } })).endsOn?.toISOString().slice(0, 10)
    expect([await day('ext.one@example.com'), await day('ext.two@example.com')]).toEqual(['2027-06-30', '2027-07-01'])
  })

  it('신규 외부 인력 · 종료일 변경 · 오류 줄, 예시 파일에 선택 열', async () => {
    await seed()
    const bytes = file([
      ['새외부', 'new.ext@example.com', '운영팀', '', '운영 담당', '외부', '예시파트너스', '2027-06-30'],
      ['곧종료', 'soon@example.com', '운영팀', '', '운영 담당', '', '', '2027-07-31'],
      ['임직원', 'staff@example.com', '운영팀', '', '운영 담당', '', '예시파트너스', ''],
    ])
    const preview = await getPeopleImportPreview(admin, bytes)
    expect(preview.counts).toEqual({ created: 1, updated: 1, unchanged: 0, error: 1 })
    const out = await applyPeopleImport(admin, { bytes, fingerprint: preview.fingerprint })
    expect(out.applied).toBe(true)
    const made = await prisma.person.findUniqueOrThrow({ where: { email: 'new.ext@example.com' } })
    expect({ e: made.employment, v: made.vendor, d: made.endsOn?.toISOString().slice(0, 10) }).toEqual({ e: 'EXTERNAL', v: '예시파트너스', d: '2027-06-30' })
    const soon = await prisma.person.findUniqueOrThrow({ where: { email: 'soon@example.com' } })
    expect(soon.endsOn?.toISOString().slice(0, 10)).toBe('2027-07-31')
    expect(soon.vendor).toBe('예시파트너스')

    const t = await getPeopleImportTemplate(admin)
    expect(t.body.split(/\r?\n/)[0]).toContain('"고용형태","소속업체","종료예정일"')
  })

  it('머리글을 화면과 같게 "고용 형태" · "소속 업체" · "종료 예정일" 로 적어도 외부 인력으로 등록하고 두 값을 저장한다(리뷰 R-374)', async () => {
    await seed()
    const bytes = new TextEncoder().encode(toCsv(['이름', '이메일', '조직', '직책', '직무', '고용 형태', '소속 업체', '종료 예정일'], [
      ['띄운외부', 'spaced.ext@example.com', '운영팀', '', '운영 담당', '외부', '예시파트너스', '2027-06-30'],
    ]))
    const preview = await getPeopleImportPreview(admin, bytes)
    expect(preview.counts).toEqual({ created: 1, updated: 0, unchanged: 0, error: 0 })
    await applyPeopleImport(admin, { bytes, fingerprint: preview.fingerprint })
    const made = await prisma.person.findUniqueOrThrow({ where: { email: 'spaced.ext@example.com' } })
    expect({ e: made.employment, v: made.vendor, d: made.endsOn?.toISOString().slice(0, 10) }).toEqual({ e: 'EXTERNAL', v: '예시파트너스', d: '2027-06-30' })
  })
})
