// DB 를 쓰는 테스트다. npm run test:db 로 돌린다. 보안 서약 · 교육 이수(03-flows 34, 리뷰 R-238)
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb as clean } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { Conflict, Invalid, NotFound } from '@/core/domain/errors'
import { dayToDate, kstToday, shiftDays } from '@/core/domain/day'
import { cp949Csv } from '@/tests/cp949'
import { toCsv } from '@/core/domain/csv/write'
import { createPeriodicCheck, listPeriodicChecks } from '@/core/app/record/periodic-check'
import {
  applyTrainingImport, changePersonStatus, createPerson, disposePerson, getPersonDetail, getPledgeFile, getTrainingImportPreview,
  getTrainingImportTemplate, listPeople, listPledgelessIds, recordPledge,
} from '../service'
import { OLD_ADMIN, asCtx, asSuper, asUser } from '@/tests/ctx'

const su: Ctx = asSuper('u-super')
const admin: Ctx = asCtx('u-admin', OLD_ADMIN)
const user: Ctx = asUser('u-user')

const today = kstToday()
const y = today.slice(0, 4)
const lastYear = `${Number(y) - 1}-11-20`
// 올해의 날짜는 오늘 — `${연도}-01-02` 는 1월 1일에 미래가 된다(05-test "날짜", 리뷰 R-350)
const thisYear = today
const csv = (rows: string[][]) => new TextEncoder().encode(toCsv(['이메일', '이수일'], rows))
const pdf = new TextEncoder().encode('%PDF-1.4 서약서')

beforeEach(clean)
afterAll(async () => {
  await clean()
  await prisma.$disconnect()
})

async function seed() {
  const a = await createPerson(admin, { email: 'haneul.kim@example.com', name: '김하늘', orgId: null, jobRoleId: null })
  const b = await createPerson(admin, { email: 'seojun.lee@example.com', name: '이서준', orgId: null, jobRoleId: null })
  return { a, b }
}

describe('보안 서약', () => {
  it('기록 · 머리 값 · 서약서 다운로드 — 다른 사람 주소로는 없는 것과 같다', async () => {
    const { a, b } = await seed()
    expect((await getPersonDetail(admin, a.id)).security).toEqual({ pledge: null, trainedOn: null, trainedOrigin: null, trainedThisYear: false })
    await recordPledge(admin, { personId: a.id, signedOn: lastYear })
    const { id } = await recordPledge(admin, { personId: a.id, signedOn: thisYear, file: { name: 'C:\\scan\\서약서.pdf', bytes: pdf } })
    const d = await getPersonDetail(admin, a.id)
    expect(d.security?.pledge).toEqual({ id, day: thisYear, hasFile: true, origin: { source: 'MANUAL', provider: null, at: expect.any(String), filename: '서약서.pdf' } })
    // 지난 줄은 남는다(새 줄만 쌓인다)
    expect(await prisma.securityPledge.count({ where: { personId: a.id } })).toBe(2)
    const f = await getPledgeFile(admin, a.id, id)
    expect(f.filename).toBe('서약서.pdf')
    expect(new TextDecoder().decode(f.bytes)).toBe('%PDF-1.4 서약서')
    await expect(getPledgeFile(admin, b.id, id)).rejects.toThrow(NotFound)
    const log = await prisma.changeLog.findFirstOrThrow({ where: { type: 'PERSON_PLEDGE' }, orderBy: { at: 'desc' } })
    expect(log.after).toEqual({ signedOn: thisYear, filename: '서약서.pdf', size: pdf.byteLength })
  })

  it('권한 — directory 수정이 없으면 기록 · 다운로드 · 머리 값 모두 없다', async () => {
    const { a } = await seed()
    const { id } = await recordPledge(admin, { personId: a.id, signedOn: thisYear, file: { name: 'x.pdf', bytes: pdf } })
    await expect(recordPledge(user, { personId: a.id, signedOn: thisYear })).rejects.toThrow(NotFound)
    await expect(getPledgeFile(user, a.id, id)).rejects.toThrow(NotFound)
    expect((await getPersonDetail(user, a.id)).security).toBeUndefined()
    // 배정 안내 줄은 기록 유무만 — 조회 권한이면 받는다
    expect(await listPledgelessIds(user, [a.id])).toEqual([])
  })

  it('미래 날짜 · 형식 · 빈 파일 · 퇴사자는 거절하고 아무것도 남기지 않는다', async () => {
    const { a } = await seed()
    await expect(recordPledge(admin, { personId: a.id, signedOn: shiftDays(today, 1) })).rejects.toThrow(Invalid)
    await expect(recordPledge(admin, { personId: a.id, signedOn: '2026/01/02' })).rejects.toThrow(Invalid)
    await expect(recordPledge(admin, { personId: a.id, signedOn: thisYear, file: { name: 'x', bytes: new Uint8Array() } })).rejects.toThrow(Invalid)
    await changePersonStatus(su, { id: a.id, version: 0, status: 'LEFT', retainUntil: '2099-01-01' })
    await expect(recordPledge(admin, { personId: a.id, signedOn: thisYear })).rejects.toThrow(Conflict)
    expect(await prisma.securityPledge.count()).toBe(0)
  })

  it('파기하면 서약 줄 · 서약서 파일 · 이수 줄이 함께 지워진다', async () => {
    const { a } = await seed()
    await recordPledge(admin, { personId: a.id, signedOn: thisYear, file: { name: 'x.pdf', bytes: pdf } })
    await prisma.trainingCompletion.create({ data: { personId: a.id, completedOn: dayToDate(thisYear), createdBy: 'u-admin' } })
    await changePersonStatus(su, { id: a.id, version: 0, status: 'LEFT' })
    await prisma.person.update({ where: { id: a.id }, data: { retainUntil: dayToDate('2020-01-01') } })
    const files = await prisma.storedFile.count()
    const v = (await prisma.person.findUniqueOrThrow({ where: { id: a.id } })).version
    await disposePerson(su, { id: a.id, version: v })
    expect(await prisma.securityPledge.count()).toBe(0)
    expect(await prisma.trainingCompletion.count()).toBe(0)
    expect(await prisma.storedFile.count()).toBe(files - 1)
  })
})

describe('교육 이수 가져오기', () => {
  it('미리보기 → 적용 — 이수 · 미등록 · 오류, 적용하면 정기 점검 올해 줄이 건수와 함께 완료된다', async () => {
    const { a, b } = await seed()
    const bytes = csv([
      ['HANEUL.KIM@example.com', thisYear.replaceAll('-', '/')],
      ['nobody@example.com', thisYear],
      ['seojun.lee@example.com', shiftDays(today, 1)],
    ])
    const p = await getTrainingImportPreview(admin, bytes)
    expect(p.counts).toEqual({ done: 1, unknown: 1, error: 1 })
    expect(p.errors.map((e) => e.rowNo)).toEqual([4])
    expect(await prisma.trainingCompletion.count()).toBe(0)
    const r = await applyTrainingImport(admin, { bytes, fingerprint: p.fingerprint })
    expect(r).toEqual({ applied: true, counts: { done: 1, unknown: 1, error: 1 }, checked: true })
    expect(await prisma.trainingCompletion.findMany({ select: { personId: true } })).toEqual([{ personId: a.id }])
    const check = await prisma.periodicCheck.findFirstOrThrow({ where: { task: 'TRAINING_REVIEW' } })
    expect([check.period, check.result, check.counts]).toEqual([y, 'OK', { completed: 1, missing: 1 }])
    const logs = await prisma.changeLog.findMany({ where: { type: { in: ['TRAINING_IMPORT', 'PERIODIC_CHECK'] } }, orderBy: { at: 'asc' } })
    expect(logs.map((l) => l.type)).toEqual(['TRAINING_IMPORT', 'PERIODIC_CHECK'])
    // 출처는 periodic_check.via 와 같은 값(13-385 · 리뷰 R-317 — 앞의 "import" 를 대체)
    expect([(logs[1]!.after as { via: string }).via, check.via]).toEqual(['TRAINING_IMPORT', 'TRAINING_IMPORT'])
    // 정기 점검 탭 — 지난해 줄은 올해 명단으로 채우지 않는다(기한 지남 그대로). 지난해를 직접 마치면 올해 완료 줄이 보인다
    const tab = async () => (await listPeriodicChecks(su)).rows.find((x) => x.task === 'TRAINING_REVIEW')!
    expect(await tab()).toMatchObject({ period: String(Number(y) - 1), overdue: true, done: null })
    await createPeriodicCheck(su, { task: 'TRAINING_REVIEW', period: String(Number(y) - 1), result: 'OK', memo: '' })
    expect(await tab()).toMatchObject({ period: y, done: { result: 'OK' } })
    // 머리 값 · 목록 필터
    expect((await getPersonDetail(admin, a.id)).security).toMatchObject({ trainedOn: thisYear, trainedThisYear: true })
    expect((await listPeople(admin, { security: 'training' })).map((x) => x.id)).toEqual([b.id])
    expect((await listPeople(admin, { security: 'pledge' })).map((x) => x.id).sort()).toEqual([a.id, b.id].sort())
    // 권한 없으면 필터는 무시된다
    expect((await listPeople(user, { security: 'training' })).length).toBe(2)
  })

  it('엑셀의 "CSV(쉼표로 분리)" 파일(CP949) — UTF-8 파일과 같은 판정, 이름이 다른 열은 알린다(13-445 · 리뷰 R-415)', async () => {
    await seed()
    const head = ['이메일', '이수일', '교육 과정명']
    const rows = [['haneul.kim@example.com', thisYear, '정보보호 기본 교육'], ['nobody@example.com', thisYear, '똠방 과정']]
    const p = await getTrainingImportPreview(admin, cp949Csv(head, rows))
    expect(p).toEqual(await getTrainingImportPreview(admin, new TextEncoder().encode(toCsv(head, rows))))
    expect(p.counts).toEqual({ done: 1, unknown: 1, error: 0 })
    expect(p.unknown).toEqual(['교육 과정명'])
    await expect(getTrainingImportPreview(admin, Uint8Array.of(0x41, 0xb0))).rejects.toThrow('CSV 파일을 읽을 수 없습니다. 엑셀에서 CSV 형식으로 다시 저장하십시오.')
  })

  it('같은 파일을 다시 적용해도 줄이 늘지 않고, 정기 점검은 이미 완료라 다시 만들지 않는다', async () => {
    await seed()
    const bytes = csv([['haneul.kim@example.com', thisYear], ['haneul.kim@example.com', thisYear]])
    const p = await getTrainingImportPreview(admin, bytes)
    await applyTrainingImport(admin, { bytes, fingerprint: p.fingerprint })
    const p2 = await getTrainingImportPreview(admin, bytes)
    const r = await applyTrainingImport(admin, { bytes, fingerprint: p2.fingerprint })
    expect(r).toMatchObject({ applied: true, checked: false })
    expect(await prisma.trainingCompletion.count()).toBe(1)
    expect(await prisma.periodicCheck.count({ where: { task: 'TRAINING_REVIEW' } })).toBe(1)
  })

  it('지난해 이수만 있으면 올해 미이수 — 연도 경계', async () => {
    const { a } = await seed()
    await prisma.trainingCompletion.create({ data: { personId: a.id, completedOn: dayToDate(lastYear), createdBy: 'u-admin' } })
    expect((await getPersonDetail(admin, a.id)).security).toMatchObject({ trainedOn: lastYear, trainedThisYear: false })
    expect((await listPeople(admin, { security: 'training' })).map((x) => x.id)).toContain(a.id)
  })

  it('미리보기 뒤 사람이 바뀌면 적용하지 않고 새 미리보기를 돌려준다', async () => {
    await seed()
    const bytes = csv([['new.person@example.com', thisYear]])
    const p = await getTrainingImportPreview(admin, bytes)
    expect(p.counts).toEqual({ done: 0, unknown: 1, error: 0 })
    await createPerson(admin, { email: 'new.person@example.com', name: '정하준', orgId: null, jobRoleId: null })
    const r = await applyTrainingImport(admin, { bytes, fingerprint: p.fingerprint })
    expect(r).toMatchObject({ applied: false, preview: { counts: { done: 1, unknown: 0, error: 0 } } })
    expect(await prisma.trainingCompletion.count()).toBe(0)
  })

  it('권한 — 미리보기 · 적용 · 예시 파일 모두 404', async () => {
    await seed()
    const bytes = csv([['haneul.kim@example.com', thisYear]])
    await expect(getTrainingImportPreview(user, bytes)).rejects.toThrow(NotFound)
    await expect(applyTrainingImport(user, { bytes, fingerprint: 'x' })).rejects.toThrow(NotFound)
    await expect(getTrainingImportTemplate(user)).rejects.toThrow(NotFound)
  })
})
