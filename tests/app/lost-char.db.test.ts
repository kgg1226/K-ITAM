// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
// 엑셀 "CSV(쉼표로 분리)"(CP949) 파일에 저장되지 않은 글자 — docs/flows/integrity.md 14 "내보낸 파일을 다시 가져올 때" · 14-1, 03-decisions 13-454 · 리뷰 R-422.
// 내보낸 자산 목록과 임직원 명단을 엑셀처럼 CP949 로 저장(없는 글자는 `?`)해 다시 가져와도 변경이 0건이고, 대조할 수 없는 `?` 는 오류다.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { parseCsv } from '@/core/domain/csv/parse'
import { toCsv } from '@/core/domain/csv/write'
import { lostText } from '@/core/domain/csv/lost'
import { registerAsset } from '@/modules/lifecycle/service'
import { createInstantExport } from '@/modules/evidence/service'
import { createClass } from '@/modules/classification/service'
import { applyImport, createImport, getImportPreview } from '@/modules/integrity/service'
import { applyPeopleImport, createJobRole, createOrg, createPerson, getPeopleImportPreview } from '@/modules/directory/service'
import { OLD_ADMIN, asCtx } from '@/tests/ctx'
import { cp949Csv, encodeCp949 } from '@/tests/cp949'

const admin: Ctx = asCtx('u-lost-admin', OLD_ADMIN)

beforeEach(cleanDb)
afterAll(async () => { await cleanDb(); await prisma.$disconnect() })

/** 즉시 내보내기 zip 에서 한 파일의 글자 */
function unzipOne(z: Uint8Array, want: string): string {
  const v = new DataView(z.buffer, z.byteOffset, z.byteLength)
  const end = z.length - 22
  let p = v.getUint32(end + 16, true)
  for (let i = 0; i < v.getUint16(end + 10, true); i++) {
    const size = v.getUint32(p + 24, true)
    const nameLen = v.getUint16(p + 28, true)
    const local = v.getUint32(p + 42, true)
    const name = new TextDecoder().decode(z.subarray(p + 46, p + 46 + nameLen))
    const at = local + 30 + v.getUint16(local + 26, true)
    if (name === want) return new TextDecoder('utf-8').decode(z.subarray(at, at + size)) // BOM 은 TextDecoder 가 제거한다
    p += 46 + nameLen
  }
  throw new Error(`zip 에 ${want} 가 없습니다`)
}

const MODELS = ['Nexa Phone 9 Café', 'Viewline 27‑inch', '회의실 😀 모니터', '北京国际 지사 노트북', 'A.B (Café) [1]+*']

async function assetsWorld() {
  const it = await createClass(admin, { parentId: null, name: 'IT 장비', code: 'IT' })
  const nb = await createClass(admin, { parentId: it.id, name: '노트북', code: 'NB' })
  const reg = (name: string, model: string | null) => registerAsset(admin, {
    name, serial: null, classId: nb.id, attrs: {}, model, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null,
  })
  await reg('테스트용 휴대폰 – 예비', MODELS[0]!)
  for (const [i, m] of MODELS.slice(1).entries()) await reg(`자산 ${i + 1}`, m)
  // 기존 값에 이미 있는 `?` — 변경이 아니다
  await reg('무엇? 모니터', null)
}

async function exportedAssetCsv(): Promise<string> {
  const r = await createInstantExport(admin, { targets: ['assets'], mask: false, reason: 'AUDIT' })
  return unzipOne(r.bytes, '자산 목록.csv')
}

async function previewOf(bytes: Uint8Array) {
  const id = (await createImport(admin, { filename: 'assets.csv', bytes })).id
  return { id, p: await getImportPreview(admin, id) }
}

describe('자산 — CP949 파일의 저장되지 않은 글자', () => {
  it('내보낸 자산 목록을 CP949 로 저장해 다시 가져오면 변경 0건이고 유지한 칸을 회색 한 줄로 알린다. 적용해도 값이 그대로다', async () => {
    await assetsWorld()
    const text = await exportedAssetCsv()
    const bytes = encodeCp949(text, true)
    expect(new TextDecoder('latin1').decode(bytes)).toContain('Caf?')
    const { id, p } = await previewOf(bytes)
    expect(p.counts).toEqual({ created: 0, updated: 0, unchanged: 6, conflict: 0, error: 0 })
    const notes = p.rows.flatMap((r) => r.notes)
    expect(notes).toContain(lostText.kept('이름'))
    expect(notes.filter((n) => n === lostText.kept('모델'))).toHaveLength(5)

    await applyImport(admin, { batchId: id, version: p.batch.version })
    const after = await prisma.asset.findMany({ select: { name: true, model: true } })
    expect(after.map((a) => a.model).filter(Boolean).sort()).toEqual([...MODELS].sort())
    expect(after.map((a) => a.name)).toContain('테스트용 휴대폰 – 예비')
  })

  it('같은 파일의 UTF-8 판은 정상 — 그대로 6건이고 유지 안내가 없다', async () => {
    await assetsWorld()
    const text = await exportedAssetCsv()
    const { p } = await previewOf(new TextEncoder().encode(text))
    expect(p.counts).toEqual({ created: 0, updated: 0, unchanged: 6, conflict: 0, error: 0 })
    expect(p.rows.flatMap((r) => r.notes)).toEqual([])
  })

  it('다른 위치도 수정한 값 · 신규 행 · 찾지 못한 분류의 `?` 는 오류이고, 적용할 때도 같은 판정이다', async () => {
    await assetsWorld()
    const rows = parseCsv(await exportedAssetCsv())
    const head = rows[0]!
    const col = (n: string) => head.indexOf(n)
    const body = rows.slice(1)
    const phone = body.find((r) => r[col('이름')] === '테스트용 휴대폰 – 예비')!
    phone[col('이름')] = '영업용 휴대폰 – 예비' // CP949 로 저장하면 "영업용 휴대폰 ? 예비"
    const fresh = head.map(() => '')
    fresh[col('이름')] = 'Zoë Müller 노트북'
    fresh[col('분류')] = 'NB'
    const badClass = head.map(() => '')
    badClass[col('이름')] = '새 노트북'
    badClass[col('분류')] = 'IT 장비 › 노트북' // › 는 CP949 에 없다
    const { id, p } = await previewOf(cp949Csv(head, [...body, fresh, badClass], true))
    expect(p.counts).toMatchObject({ created: 0, updated: 0, error: 3 })
    const reasons = p.rows.filter((r) => r.kind === 'ERROR').flatMap((r) => r.errors)
    expect(reasons).toContain(lostText.error('이름', '영업용 휴대폰 ? 예비'))
    expect(reasons).toContain(lostText.error('이름', 'Zo? M?ller 노트북'))
    expect(reasons).toContain(lostText.error('분류', 'IT 장비 ? 노트북'))

    await applyImport(admin, { batchId: id, version: p.batch.version })
    expect(await prisma.asset.count({ where: { name: { contains: '?' } } })).toBe(1) // 기존 "무엇? 모니터" 만
    expect(await prisma.asset.count()).toBe(6)
  })
})

const HEAD = ['이름', '이메일', '조직', '직책', '직무', '고용형태', '소속업체']

async function peopleWorld() {
  const hq = await createOrg(admin, { parentId: null, name: '본사' })
  await createOrg(admin, { parentId: hq.id, name: '개발팀' })
  await createJobRole(admin, { name: '개발자', cia: { c: 3, i: 3, a: 2 } })
  const role = (await prisma.jobRole.findFirstOrThrow()).id
  const org = (await prisma.org.findFirstOrThrow({ where: { name: '개발팀' } })).id
  await createPerson(admin, { email: 'jose@example.com', name: 'José García', orgId: org, jobRoleId: role, title: 'Ingeniero – Sr.' })
  await createPerson(admin, { email: 'an@example.com', name: 'Nguyễn Văn An', orgId: org, jobRoleId: role, employment: 'EXTERNAL', vendor: 'Café Partners' })
}

const ROWS = [
  ['José García', 'jose@example.com', '본사 > 개발팀', 'Ingeniero – Sr.', '개발자', '', ''],
  ['Nguyễn Văn An', 'an@example.com', '본사 > 개발팀', '', '개발자', '', 'Café Partners'],
]

describe('임직원 — CP949 파일의 저장되지 않은 글자', () => {
  it('명단을 CP949 로 저장해 다시 가져오면 그대로 2건이고, 적용해도 이름 · 직책 · 소속업체가 그대로다', async () => {
    await peopleWorld()
    const bytes = cp949Csv(HEAD, ROWS, true)
    const p = await getPeopleImportPreview(admin, bytes)
    expect(p.counts).toEqual({ created: 0, updated: 0, unchanged: 2, error: 0 })
    expect(p).toEqual({ ...(await getPeopleImportPreview(admin, new TextEncoder().encode(toCsv(HEAD, ROWS)))), fingerprint: p.fingerprint })
    const r = await applyPeopleImport(admin, { bytes, fingerprint: p.fingerprint })
    expect(r.applied).toBe(true)
    const people = await prisma.person.findMany({ orderBy: { email: 'asc' }, select: { name: true, title: true, vendor: true } })
    expect(people).toEqual([
      { name: 'Nguyễn Văn An', title: null, vendor: 'Café Partners' },
      { name: 'José García', title: 'Ingeniero – Sr.', vendor: null },
    ])
  })

  it('신규 사람 · 다른 위치도 수정한 이름 · 조직의 `?` 는 오류이고 적용해도 저장되지 않는다', async () => {
    await peopleWorld()
    const rows = [
      ['Josè García', 'jose@example.com', '본사 > 개발팀', 'Ingeniero – Sr.', '개발자', '', ''], // è 는 CP949 에 없다 — 기존 é 자리이므로 그대로
      ['Nguyễn Văn Anh', 'an@example.com', '본사 > 개발팀', '', '개발자', '', ''], // 끝에 h 를 더함 — 대조할 수 없다
      ['Zoë Müller', 'zoe@example.com', '본사 > 개발팀', '', '개발자', '', ''],
      ['신규 사람', 'new@example.com', '본사 › 개발팀', '', '개발자', '', ''],
    ]
    const bytes = cp949Csv(HEAD, rows, true)
    const p = await getPeopleImportPreview(admin, bytes)
    expect(p.counts).toEqual({ created: 0, updated: 0, unchanged: 1, error: 3 })
    expect(p.errors.flatMap((e) => e.reasons)).toEqual([
      lostText.error('이름', 'Nguy?n V?n Anh'),
      lostText.error('이름', 'Zo? M?ller'),
      lostText.error('조직', '본사 ? 개발팀'),
    ])
    await applyPeopleImport(admin, { bytes, fingerprint: p.fingerprint })
    expect(await prisma.person.count({ where: { name: { contains: '?' } } })).toBe(0)
    expect(await prisma.person.count()).toBe(2)
  })

  it('UTF-8 파일의 `?` 는 그대로 저장한다', async () => {
    await peopleWorld()
    const rows = [['물음표? 님', 'q@example.com', '본사 > 개발팀', '', '개발자', '', '']]
    const bytes = new TextEncoder().encode(toCsv(HEAD, rows))
    const p = await getPeopleImportPreview(admin, bytes)
    expect(p.counts).toEqual({ created: 1, updated: 0, unchanged: 0, error: 0 })
  })
})
