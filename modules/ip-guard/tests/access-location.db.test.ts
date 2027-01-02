// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
// 접속 위치 기록(03-flows 30 · 03-decisions 13-257 · 리뷰 R-195). 주소는 문서용(RFC 5737)만, 사람 · 회사는 지어낸 것만 쓴다.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb } from '@/tests/db/clean'
import { Conflict, Invalid, NotFound } from '@/core/domain/errors'
import { asCtx, asSuper, asUser } from '@/tests/ctx'
import {
  disableAccessLocation, enableAccessLocation, getAccessLocationSetting, getAccessNoticeFile,
} from '@/core/app/settings/access-location'
import { createWorkLocation, deleteWorkLocation, getPersonDetail, updatePerson } from '@/modules/directory/service'
import {
  applyAccessImport, confirmAccessLocation, countAccessFilters, countUnconfirmedAccess, getAccessImportPreview,
  listAccessLocations, runAccessLocationCleanup, findLastAccessSource, findRemoteAccessIntegration, getAccessImportTemplate,
} from '../service'
import { readAccessHeader } from '../rules'
import { parseCsv } from '@/core/domain/csv/parse'
import { encodeCp949 } from '@/tests/cp949'
import { sheetErrorText } from '@/core/domain/csv/sheet-error'

const sup = asSuper('u-super')
const viewer = asCtx('u-viewer', { login_log: 1 })
const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37, 0x0a])
const now = new Date('2026-12-17T03:00:00Z') // 한국 2026-12-17 12:00
const csv = (s: string) => new TextEncoder().encode(s)

let geoDir = ''
beforeAll(() => {
  geoDir = mkdtempSync(join(tmpdir(), 'geo-'))
  const file = join(geoDir, 'city.csv')
  writeFileSync(file, [
    '198.51.100.0,198.51.100.255,AS,KR,Seoul,Seoul,37.5,127.0',
    '203.0.113.0,203.0.113.255,AS,JP,Tokyo,Tokyo,35.6,139.7',
  ].join('\n'))
  process.env.ACCESS_GEO_CSV = file
})
beforeEach(cleanDb)
afterAll(async () => {
  delete process.env.ACCESS_GEO_CSV
  rmSync(geoDir, { recursive: true, force: true })
  await cleanDb(); await prisma.$disconnect()
})

async function turnOn() {
  await enableAccessLocation(sup, { file: { name: '접속 위치 공지.pdf', bytes: PDF }, date: '2026-12-10', method: 'NOTICE' }, now)
}

describe('켜기 — 공지 첨부가 있어야 켠다(13-257 ②)', () => {
  it('공지 세 칸 중 하나라도 비면 켜지지 않고, 기록도 남지 않는다', async () => {
    await expect(enableAccessLocation(sup, { file: null, date: '2026-12-10', method: 'NOTICE' }, now)).rejects.toBeInstanceOf(Invalid)
    await expect(enableAccessLocation(sup, { file: { name: 'a.pdf', bytes: PDF }, date: null, method: 'NOTICE' }, now)).rejects.toBeInstanceOf(Invalid)
    await expect(enableAccessLocation(sup, { file: { name: 'a.pdf', bytes: PDF }, date: '2026-12-18', method: 'NOTICE' }, now)).rejects.toBeInstanceOf(Invalid)
    await expect(enableAccessLocation(sup, { file: { name: 'a.docx', bytes: PDF }, date: '2026-12-10', method: 'NOTICE' }, now)).rejects.toBeInstanceOf(Invalid)
    expect((await getAccessLocationSetting(sup)).enabledAt).toBeNull()
    expect(await prisma.changeLog.count({ where: { entity: 'app_setting' } })).toBe(0)
  })

  it('켜면 상태 · 공지가 남고 SETTING_UPDATE 한 줄(파일 열쇠는 숨김 칸). 공지문은 로그인 이력 권한이면 받는다', async () => {
    await turnOn()
    const s = await getAccessLocationSetting(sup)
    expect(s).toMatchObject({ noticeDate: '2026-12-10', noticeMethod: 'NOTICE', noticeFilename: '접속 위치 공지.pdf', cityCheck: false })
    expect(s.enabledAt).not.toBeNull()
    const log = await prisma.changeLog.findFirstOrThrow({ where: { entity: 'app_setting', type: 'SETTING_UPDATE' } })
    expect(log.after).toMatchObject({ accessLocationOn: true, noticeMethod: 'NOTICE', noticeFile: '접속 위치 공지.pdf' })
    expect((await getAccessNoticeFile(viewer)).bytes).toEqual(PDF)
    await expect(getAccessNoticeFile(asUser('u-none'))).rejects.toBeInstanceOf(NotFound)
  })

  it('설정은 최고 관리자만 — 로그인 이력 권한으로는 켜지도 끄지도 못한다(404)', async () => {
    await expect(enableAccessLocation(viewer, { file: { name: 'a.pdf', bytes: PDF }, date: '2026-12-10', method: 'MAIL' }, now)).rejects.toBeInstanceOf(NotFound)
    await turnOn()
    await expect(disableAccessLocation(viewer, '정책 종료')).rejects.toBeInstanceOf(NotFound)
  })

  it('끌 때는 사유가 있어야 하고, 끄면 가져오기 · 확인이 멈춘다', async () => {
    await turnOn()
    await expect(disableAccessLocation(sup, '  ')).rejects.toBeInstanceOf(Invalid)
    expect(await countUnconfirmedAccess(viewer)).toBe(0)
    await disableAccessLocation(sup, '인사팀 정책 종료')
    await expect(getAccessImportPreview(viewer, csv('일시,계정,출발지 IP\n2026-12-01 09:00,a@example.com,198.51.100.1\n'), now)).rejects.toBeInstanceOf(Invalid)
    // 꺼지면 오늘 할 일 칸이 없다 — 0건(켜짐)과 나눈다(13-377 ② · 리뷰 430)
    expect(await countUnconfirmedAccess(viewer)).toBeNull()
  })
})

describe('가져오기 · 판정 · 확인(03-flows 30)', () => {
  async function setup() {
    await turnOn()
    const home = await createWorkLocation(sup, { name: '재택 · 서울', country: 'KR', city: 'Seoul' })
    const a = await prisma.person.create({ data: { name: '한지우', email: 'jiwoo@example.com', workLocationId: home.id } })
    const b = await prisma.person.create({ data: { name: '오서준', email: 'seojun@example.com' } })
    const pc = await prisma.asset.create({ data: { assetNo: 'NB-0001', name: '노트북 한지우' } })
    return { home, a, b, pc }
  }
  const FILE = [
    '일시,계정(이메일),출발지 IP,기기 이름 또는 자산번호',
    '2026-12-01 09:00,jiwoo@example.com,198.51.100.10,nb-0001',
    '2026-12-02 09:00,JIWOO@example.com,203.0.113.10,NB-0001',
    '2026-12-02 09:00,jiwoo@example.com,203.0.113.10,NB-0001',
    '2026-12-03 10:00,seojun@example.com,203.0.113.11,',
    '2026-12-03 10:00,ghost@example.com,198.51.100.12,',
    '2026-12-31 10:00,jiwoo@example.com,198.51.100.13,',
    '2026-12-04 10:00,jiwoo@example.com,10.0.0.4,',
    'yesterday,jiwoo@example.com,198.51.100.14,',
  ].join('\n')

  it('미리보기 건수 — 같은 줄은 한 번, 미등록 · 오류는 행 번호와 까닭. 근무지 없는 사람의 해외 접속도 해외로 센다', async () => {
    await setup()
    const p = await getAccessImportPreview(viewer, csv(FILE), now)
    // 국내: 서울 · 사설 IP(위치 모름) / 해외: 일본(근무지 서울) · 일본(근무지 없음)
    expect(p.counts).toEqual({ domestic: 2, abroad: 2, unregistered: 1, error: 2 })
    expect(p.problems.map((x) => x.rowNo)).toEqual([6, 7, 9])
    expect(p.geo).toBe(true)
    expect(await prisma.accessLocation.count()).toBe(0)
  })

  it('엑셀의 "CSV(쉼표로 분리)" 파일(CP949) — UTF-8 파일과 같은 판정, 읽지 않는 열은 알린다(13-445 · 리뷰 R-415)', async () => {
    await setup()
    const lines = FILE.split('\n').map((l, i) => `${l},${i === 0 ? '접속 지역' : '서울'}`).join('\r\n')
    const p = await getAccessImportPreview(viewer, encodeCp949(lines), now)
    expect(p).toEqual(await getAccessImportPreview(viewer, csv(lines), now))
    expect(p.counts).toEqual({ domestic: 2, abroad: 2, unregistered: 1, error: 2 })
    expect(p.unknown).toEqual(['접속 지역'])
    expect((await getAccessImportPreview(viewer, csv(FILE), now)).unknown).toEqual([])
  })

  it('수식 오류 값은 미등록이 아니라 오류, 이름이 없는 열은 값이 있을 때만 알린다 — 적용도 같은 판정(13-455 · 리뷰 R-423)', async () => {
    await setup()
    const lines = [
      '일시,계정(이메일),출발지 IP,,',
      '2026-12-01 09:00,jiwoo@example.com,198.51.100.10,,',
      '2026-12-01 10:00,#N/A,198.51.100.11,메모,',
    ].join('\n')
    const p = await getAccessImportPreview(viewer, csv(lines), now)
    expect(p.counts).toEqual({ domestic: 1, abroad: 0, unregistered: 0, error: 1 })
    expect(p.problems).toEqual([{ rowNo: 3, reason: sheetErrorText('계정(이메일)', '#N/A') }])
    expect(p.unknown).toEqual([{ letter: 'D' }])
    const r = await applyAccessImport(viewer, { bytes: csv(lines), fingerprint: p.fingerprint, source: 'VPN' }, now)
    expect(r).toMatchObject({ applied: true, added: 1 })
  })

  it('적용 — 근무지와 다른 나라만 미확인, 근무지 없으면 판정 안 함. 이력에는 건수만', async () => {
    const { a, pc } = await setup()
    const p = await getAccessImportPreview(viewer, csv(FILE), now)
    expect(await findLastAccessSource(viewer)).toBeNull()
    const r = await applyAccessImport(viewer, { bytes: csv(FILE), fingerprint: p.fingerprint, source: 'SECURE_ACCESS' }, now)
    expect(r).toEqual({ applied: true, added: 4, unconfirmed: 1 })
    // 출처는 줄마다 · 목록 dto · 이력에 남고, 다음 가져오기의 기본값이 된다(리뷰 R-235)
    expect(new Set((await prisma.accessLocation.findMany({ select: { source: true } })).map((x) => x.source))).toEqual(new Set(['SECURE_ACCESS']))
    expect(await findLastAccessSource(viewer)).toBe('SECURE_ACCESS')
    expect((await findRemoteAccessIntegration())?.lastImportedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    const rows = await prisma.accessLocation.findMany({ orderBy: { at: 'asc' } })
    expect(rows.map((x) => [x.ip, x.country, x.status, x.abroad])).toEqual([
      ['198.51.100.10', 'KR', 'OK', false], ['203.0.113.10', 'JP', 'UNCONFIRMED', true],
      ['203.0.113.11', 'JP', 'UNKNOWN', true], ['10.0.0.4', null, 'UNKNOWN', false],
    ])
    expect(rows[0]!.assetId).toBe(pc.id)
    const log = await prisma.changeLog.findFirstOrThrow({ where: { type: 'ACCESS_LOCATION_IMPORT' } })
    expect(JSON.stringify(log.after)).not.toMatch(/example\.com|198\.51|203\.0/)
    expect((log.after as { source?: string }).source).toBe('SECURE_ACCESS')
    expect((await listAccessLocations(viewer)).rows.every((x) => x.source === 'SECURE_ACCESS')).toBe(true)
    // 다시 넣어도 겹치지 않는다
    const again = await getAccessImportPreview(viewer, csv(FILE), now)
    expect(again.counts).toEqual({ domestic: 0, abroad: 0, unregistered: 1, error: 2 })
    // 목록 · 필터 · 오늘 할 일
    expect(await countAccessFilters(viewer)).toEqual({ all: 4, unconfirmed: 1, abroad: 2 })
    expect((await listAccessLocations(viewer, { personId: a.id })).rows).toHaveLength(3)
    expect((await listAccessLocations(viewer, { assetId: pc.id })).rows.map((x) => x.region)).toEqual(['일본 · Tokyo', '대한민국 · Seoul'])
    expect(await countUnconfirmedAccess(viewer)).toBe(1)
  })

  it('예시 CSV — 머리는 가져오기가 읽는 열 이름, 값은 지어낸 것뿐. 로그인 이력 권한이 없으면 404(리뷰 R-235)', () => {
    const f = getAccessImportTemplate(viewer)
    expect(f.filename).toBe('remote-access-example.csv')
    const [head, ...rows] = parseCsv(f.body.replace(/^\uFEFF/, ''))
    expect(readAccessHeader(head!).missing).toEqual([])
    expect(rows.filter((r) => r.some((c) => c !== ''))).toHaveLength(2)
    for (const r of rows.filter((x) => x.some((c) => c !== ''))) expect(`${r[1]} ${r[2]}`).toMatch(/@example\.com (203\.0\.113|198\.51\.100)\./)
    expect(() => getAccessImportTemplate(asUser('u-plain'))).toThrow(NotFound)
  })

  it('지문이 달라지면 넣지 않고 새 미리보기를 돌려준다', async () => {
    await setup()
    const p = await getAccessImportPreview(viewer, csv(FILE), now)
    const r = await applyAccessImport(viewer, { bytes: csv(FILE), fingerprint: `${p.fingerprint}-old`, source: 'VPN' }, now)
    expect(r.applied).toBe(false)
    expect(await prisma.accessLocation.count()).toBe(0)
  })

  it('확인 — 이상 있음은 메모 필수. 확인하면 오늘 할 일에서 빠지고, 두 번 확인하지 않는다', async () => {
    await setup()
    const p = await getAccessImportPreview(viewer, csv(FILE), now)
    await applyAccessImport(viewer, { bytes: csv(FILE), fingerprint: p.fingerprint, source: 'VPN' }, now)
    const row = await prisma.accessLocation.findFirstOrThrow({ where: { status: 'UNCONFIRMED' } })
    await expect(confirmAccessLocation(viewer, { id: row.id, result: 'ISSUE', memo: ' ' }, now)).rejects.toBeInstanceOf(Invalid)
    await confirmAccessLocation(viewer, { id: row.id, result: 'OK', memo: '출장 신고 확인' }, now)
    expect(await prisma.accessLocation.findUniqueOrThrow({ where: { id: row.id } })).toMatchObject({ status: 'REVIEWED', reviewResult: 'APPROVED', reviewedBy: 'u-viewer' })
    expect(await countUnconfirmedAccess(viewer)).toBe(0)
    await expect(confirmAccessLocation(viewer, { id: row.id, result: 'OK', memo: '' }, now)).rejects.toBeInstanceOf(Conflict)
    expect(await prisma.changeLog.count({ where: { type: 'ACCESS_LOCATION_REVIEW' } })).toBe(1)
  })

  it('로그인 이력 권한이 없으면 목록 · 가져오기 · 확인 모두 없는 것과 같다(404), 임직원 상세에도 근무지가 없다', async () => {
    const { a } = await setup()
    const u = asCtx('u-dir', { directory: 3 })
    await expect(listAccessLocations(u)).rejects.toBeInstanceOf(NotFound)
    await expect(getAccessImportPreview(u, csv(FILE), now)).rejects.toBeInstanceOf(NotFound)
    await expect(countUnconfirmedAccess(u)).rejects.toBeInstanceOf(NotFound)
    expect((await getPersonDetail(u, a.id)).workLocation).toBeUndefined()
    expect((await getPersonDetail(sup, a.id)).workLocation?.name).toBe('재택 · 서울')
  })
})

describe('근무지 · 보관 기간', () => {
  it('쓰는 사람이 있는 근무지는 지우지 않고 숨긴다. 숨긴 근무지는 새로 고를 수 없다', async () => {
    await turnOn()
    const used = await createWorkLocation(sup, { name: '사무실', country: 'KR' })
    const spare = await createWorkLocation(sup, { name: '재택 · 부산', country: 'KR', city: 'Busan' })
    const p = await prisma.person.create({ data: { name: '윤하린', email: 'harin@example.com', workLocationId: used.id } })
    const q = await prisma.person.create({ data: { name: '강도윤', email: 'doyun@example.com' } })
    expect(await deleteWorkLocation(sup, used.id)).toEqual({ archived: true })
    expect(await deleteWorkLocation(sup, spare.id)).toEqual({ archived: false })
    expect(await prisma.workLocation.count()).toBe(1)
    expect((await prisma.person.findUniqueOrThrow({ where: { id: p.id } })).workLocationId).toBe(used.id)
    const v = (await prisma.person.findUniqueOrThrow({ where: { id: q.id } })).version
    await expect(updatePerson(sup, { id: q.id, version: v, workLocationId: used.id })).rejects.toBeInstanceOf(Invalid)
    await expect(createWorkLocation(viewer, { name: '해외 지사', country: 'JP' })).rejects.toBeInstanceOf(NotFound)
  })

  it('1년이 지난 기록은 지우고 건수만 남긴다 — 꺼져 있어도 돈다', async () => {
    const p = await prisma.person.create({ data: { name: '서민재', email: 'minjae@example.com' } })
    const batch = '00000000-0000-4000-8000-000000000001'
    await prisma.accessLocation.createMany({
      data: [
        { at: new Date('2025-12-16T14:59:00Z'), personId: p.id, ip: '198.51.100.1', status: 'UNKNOWN', importBatchId: batch },
        { at: new Date('2025-12-16T15:00:00Z'), personId: p.id, ip: '198.51.100.2', status: 'UNKNOWN', importBatchId: batch },
      ],
    })
    const r = await runAccessLocationCleanup(now)
    expect(r).toEqual({ deleted: 1, before: '2025-12-17' })
    expect(await prisma.accessLocation.count()).toBe(1)
    const log = await prisma.changeLog.findFirstOrThrow({ where: { type: 'ACCESS_LOCATION_PURGE' } })
    expect(log.before).toEqual({ count: 1, before: '2025-12-17' })
    expect((await runAccessLocationCleanup(now)).deleted).toBe(0)
  })
})
