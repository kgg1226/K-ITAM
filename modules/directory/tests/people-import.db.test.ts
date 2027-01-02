// DB 를 쓰는 테스트다. npm run test:db 로 돌린다. 임직원 가져오기(03-flows 14-1, 리뷰 R-176)
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { kstToday, shiftDays } from '@/core/domain/day'
import { cleanDb as clean } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { Invalid, NotFound } from '@/core/domain/errors'
import { toCsv } from '@/core/domain/csv/write'
import {
  applyPeopleImport, changePersonStatus, createJobRole, createOrg, createPerson, getPeopleImportTemplate, getPeopleImportPreview, updateOrg,
} from '../service'
import { OLD_ADMIN, asCtx, asSuper, asUser } from '@/tests/ctx'
import { cp949Csv } from '@/tests/cp949'

/** 파기 예정일 — 실행하는 날부터 1년 뒤(05-test "날짜", 리뷰 R-350) */
const RETAIN = shiftDays(kstToday(), 365)

const su: Ctx = asSuper('u-super')
const admin: Ctx = asCtx('u-admin', OLD_ADMIN)
const user: Ctx = asUser('u-user')

const HEAD = ['이름', '이메일', '조직', '직책', '직무']
const file = (rows: string[][]) => new TextEncoder().encode(toCsv(HEAD, rows))

beforeEach(clean)
afterAll(async () => {
  await clean()
  await prisma.$disconnect()
})

async function seed() {
  const hq = await createOrg(admin, { parentId: null, name: '본사' })
  const hr = await createOrg(admin, { parentId: hq.id, name: '인사팀' })
  const dev = await createOrg(admin, { parentId: hq.id, name: '개발팀' })
  await createJobRole(admin, { name: '인사 담당', cia: { c: 2, i: 2, a: 1 } })
  await createJobRole(admin, { name: '개발자', cia: { c: 3, i: 3, a: 2 } })
  const roles = await prisma.jobRole.findMany()
  const role = (n: string) => roles.find((r) => r.name === n)!.id
  const kept = await createPerson(admin, { email: 'kept@example.com', name: '유지원', orgId: hr.id, jobRoleId: role('인사 담당'), title: '선임' })
  const moved = await createPerson(admin, { email: 'moved@example.com', name: '이동훈', orgId: hr.id, jobRoleId: role('인사 담당'), title: '매니저' })
  const left = await createPerson(admin, { email: 'left@example.com', name: '퇴사자', orgId: hr.id, jobRoleId: null })
  await changePersonStatus(su, { id: left.id, version: 0, status: 'LEFT', retainUntil: RETAIN })
  // 옮겨 갈 사람이 인사팀 조직장 — 조직이 바뀌면 조직장이 비어야 한다(임직원 수정과 같다)
  const hrRow = await prisma.org.findUniqueOrThrow({ where: { id: hr.id } })
  await updateOrg(admin, { id: hr.id, version: hrRow.version, headId: moved.id })
  return { hq, hr, dev, kept, moved, role }
}

const MIXED = [
  ['정하준', 'Hajun.Jung@example.com', '인사팀', '', '인사 담당'], // 2 신규
  ['이동훈', 'moved@example.com', '개발팀', '', '개발자'], //          3 변경(조직 · 직무, 직책은 그대로)
  ['유지원', 'KEPT@example.com', '본사 › 인사팀', '', '인사 담당'], // 4 그대로
  ['한소율', 'soyul@example.com', '영업3팀', '', '개발자'], //          5 오류 — 조직 없음
  ['퇴사자', 'left@example.com', '인사팀', '', '인사 담당'], //        6 오류 — 퇴사자
]

describe('임직원 가져오기', () => {
  it('권한 — directory 수정이 없으면 미리보기 · 적용 · 예시 파일 모두 없는 것과 같다(404)', async () => {
    await seed()
    await expect(getPeopleImportPreview(user, file(MIXED))).rejects.toThrow(NotFound)
    await expect(applyPeopleImport(user, { bytes: file(MIXED), fingerprint: 'x' })).rejects.toThrow(NotFound)
    await expect(getPeopleImportTemplate(user)).rejects.toThrow(NotFound)
    expect(await prisma.person.count()).toBe(3)
  })

  it('미리보기는 저장하지 않는다 — 건수와 오류 줄(행 번호 · 이유)', async () => {
    await seed()
    const before = await prisma.changeLog.count()
    const p = await getPeopleImportPreview(admin, file(MIXED))
    expect(p.counts).toEqual({ created: 1, updated: 1, unchanged: 1, error: 2 })
    expect(p.errors).toEqual([
      { rowNo: 5, reasons: ['조직을 찾을 수 없습니다: "영업3팀"'] },
      { rowNo: 6, reasons: ['퇴사한 임직원입니다. 퇴사 취소는 임직원 상세에서 합니다.'] },
    ])
    expect(await prisma.person.count()).toBe(3)
    expect(await prisma.changeLog.count()).toBe(before)
  })

  it('섞인 파일을 적용하면 오류 줄만 빼고 원장 · 변경 이력이 바뀐다', async () => {
    const s = await seed()
    const p = await getPeopleImportPreview(admin, file(MIXED))
    const r = await applyPeopleImport(admin, { bytes: file(MIXED), fingerprint: p.fingerprint })
    expect(r).toEqual({ applied: true, counts: { created: 1, updated: 1, unchanged: 1, error: 2 } })

    const added = await prisma.person.findUniqueOrThrow({ where: { email: 'hajun.jung@example.com' } })
    expect(added).toMatchObject({ name: '정하준', orgId: s.hr.id, jobRoleId: s.role('인사 담당'), title: null, status: 'ACTIVE' })
    expect(added.jobAssignedAt).not.toBeNull()
    const moved = await prisma.person.findUniqueOrThrow({ where: { id: s.moved.id } })
    expect(moved).toMatchObject({ orgId: s.dev.id, jobRoleId: s.role('개발자'), title: '매니저' })
    expect(await prisma.person.findUnique({ where: { email: 'soyul@example.com' } })).toBeNull()

    const logs = await prisma.changeLog.findMany({ where: { entity: 'person', after: { path: ['via'], equals: 'import' } }, orderBy: { at: 'asc' } })
    expect(logs.map((l) => [l.type, l.entityId])).toEqual([['PERSON_CREATE', added.id], ['PERSON_UPDATE', s.moved.id]])
    // 조직을 옮긴 조직장 — 인사팀 조직장이 비고 ORG_UPDATE 가 같은 트랜잭션에 남는다
    expect((await prisma.org.findUniqueOrThrow({ where: { id: s.hr.id } })).headId).toBeNull()
    expect(await prisma.changeLog.count({ where: { entity: 'org', entityId: s.hr.id, type: 'ORG_UPDATE', after: { path: ['reason'], equals: 'PERSON_MOVED' } } })).toBe(1)
  })

  it('미리보기 뒤 원장이 바뀌어 판정이 달라지면 적용하지 않고 새 미리보기를 돌려준다', async () => {
    const s = await seed()
    const p = await getPeopleImportPreview(admin, file(MIXED))
    // 그 사이 다른 사람이 "유지원" 을 저장했다 — 버전이 올라 판정의 지문이 달라진다
    await prisma.person.update({ where: { id: s.kept.id }, data: { version: { increment: 1 } } })
    const r = await applyPeopleImport(admin, { bytes: file(MIXED), fingerprint: p.fingerprint })
    expect(r.applied).toBe(false)
    if (r.applied) return
    expect(r.preview.fingerprint).not.toBe(p.fingerprint)
    expect(await prisma.person.findUnique({ where: { email: 'hajun.jung@example.com' } })).toBeNull()
  })

  it('엑셀의 "CSV(쉼표로 분리)" 파일(CP949) — UTF-8 파일과 같은 판정이고, 확장 한글 이름도 그대로 등록한다(13-445 · 리뷰 R-415)', async () => {
    await seed()
    // "›" 는 CP949 에 없는 글자라 엑셀이 저장하지 못한다 — 경로 구분은 ">"
    const rows = [...MIXED.map((r) => r.map((c) => c.replace('›', '>'))), ['박똠', 'ddom.park@example.com', '개발팀', '', '개발자']]
    const p = await getPeopleImportPreview(admin, cp949Csv(HEAD, rows))
    expect(p).toEqual(await getPeopleImportPreview(admin, file(rows)))
    expect(p.counts).toEqual({ created: 2, updated: 1, unchanged: 1, error: 2 })
    const r = await applyPeopleImport(admin, { bytes: cp949Csv(HEAD, rows), fingerprint: p.fingerprint })
    expect(r.applied).toBe(true)
    expect((await prisma.person.findUnique({ where: { email: 'ddom.park@example.com' } }))?.name).toBe('박똠')
  })

  it('이름이 다른 열은 가져오지 않고 미리보기가 알린다(리뷰 R-415)', async () => {
    await seed()
    const p = await getPeopleImportPreview(admin, new TextEncoder().encode(toCsv([...HEAD, '구분', '업체명'], [[...MIXED[0]!, '외부', '예시파트너스']])))
    expect(p.unknown).toEqual(['구분', '업체명'])
    expect(p.counts.created).toBe(1)
    expect((await getPeopleImportPreview(admin, file(MIXED))).unknown).toEqual([])
  })

  it('파일 — 머리글 열이 빠지거나 해석할 수 없거나 데이터가 없으면 거절', async () => {
    await seed()
    await expect(getPeopleImportPreview(admin, new TextEncoder().encode('이름,이메일\r\n가,a@example.com\r\n'))).rejects.toThrow(Invalid)
    await expect(getPeopleImportPreview(admin, new Uint8Array([0xff, 0xfe, 0x41]))).rejects.toThrow('CSV 파일을 읽을 수 없습니다. 엑셀에서 CSV 형식으로 다시 저장하십시오.')
    await expect(getPeopleImportPreview(admin, file([]))).rejects.toThrow(Invalid)
  })

  it('예시 파일 — 열 다섯 개 + 선택 열 셋(리뷰 R-254) · 예시 두 줄, BOM 과 CRLF', async () => {
    const t = await getPeopleImportTemplate(admin)
    expect(t.filename).toMatch(/^임직원 가져오기 예시_\d{4}-\d{2}-\d{2}\.csv$/)
    const lines = t.body.replace(/^﻿/, '').trimEnd().split('\r\n')
    expect(lines).toHaveLength(3)
    expect(lines[0]).toBe('"이름","이메일","조직","직책","직무","고용형태","소속업체","종료예정일"')
  })
})
