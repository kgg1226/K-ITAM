// 즉시 내보내기(03-flows 15 "즉시 내보내기", 단계 U-12i) — DB 를 쓰는 시험이다. npm run test:db 로 돌린다.
// step-U 완료 조건 4: 가림 규칙(이름 · 이메일 · 빈 값) · 생성 기록 · 서버에 파일이 남지 않음 · 권한 없는 사람의 생성 거부.
// 시험은 층 검사의 예외라 모듈의 service 와 표를 직접 써서 밑자료를 만든다.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { createHash } from 'node:crypto'
import { prisma } from '@/core/infra/db'
import { cleanDb } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { Forbidden, Invalid, NotFound } from '@/core/domain/errors'
import { parseCsv } from '@/core/domain/csv/parse'
import { registerAsset, runAction } from '@/modules/lifecycle/service'
import { createPerson } from '@/modules/directory/service'
import { createSoftware } from '@/modules/account/service'
import { checkAuditItem, createAuditRound } from '@/modules/inventory-audit/service'
import { createInstantExport, getInstantExport } from '../service'
import { INSTANT_ROW_LIMIT } from '../rules'
import { OLD_ADMIN, asCtx, asSuper, asUser } from '@/tests/ctx'

const tag = `inst-${Date.now().toString(36)}`
const admin: Ctx = asCtx(`${tag}-ad`, OLD_ADMIN)
const su: Ctx = asSuper(`${tag}-su`)

beforeEach(async () => {
  await cleanDb()
  await prisma.user.upsert({
    where: { id: admin.userId },
    create: { id: admin.userId, name: '박관리', email: `${admin.userId}@asset-ledger.local`, role: 'ADMIN' }, update: {},
  })
})
afterAll(async () => {
  await cleanDb()
  await prisma.user.deleteMany({ where: { id: { startsWith: tag } } })
  await prisma.$disconnect()
})

/** zip 을 끝머리에서 거꾸로 읽는다 — 쓰는 코드와 다른 길로 꺼내 본다(월간 묶음 시험과 같은 방법). */
function unzip(z: Uint8Array): Map<string, string> {
  const v = new DataView(z.buffer, z.byteOffset, z.byteLength)
  const end = z.length - 22
  let p = v.getUint32(end + 16, true)
  const out = new Map<string, string>()
  for (let i = 0; i < v.getUint16(end + 10, true); i++) {
    const size = v.getUint32(p + 24, true)
    const nameLen = v.getUint16(p + 28, true)
    const local = v.getUint32(p + 42, true)
    const name = new TextDecoder().decode(z.subarray(p + 46, p + 46 + nameLen))
    const at = local + 30 + v.getUint16(local + 26, true)
    out.set(name, new TextDecoder('utf-8', { ignoreBOM: true }).decode(z.subarray(at, at + size)))
    p += 46 + nameLen
  }
  return out
}
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex')
/** CSV 를 머리 이름 → 값 줄로 */
function rowsOf(text: string): Record<string, string>[] {
  const [head, ...rest] = parseCsv(text)
  return rest.map((r) => Object.fromEntries(head!.map((h, i) => [h, r[i] ?? ''])))
}

async function laptop(name: string, serial: string | null = null) {
  return registerAsset(admin, {
    name, serial, classId: null, attrs: {}, model: null,
    osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null,
  })
}
const person = (name: string, email: string) => createPerson(admin, { email, name, orgId: null, jobRoleId: null })

/** 밑자료 — 사람 둘(3자 · 2자 이름), 자산 셋(하나는 폐기), 계정 둘(하나는 해제됨) */
async function seed() {
  const p3 = await person('김지원', 'jiwon@example.com')
  const p2 = await person('이산', 'san@example.com')
  const a = await laptop('업무 노트북', 'S-1')
  await runAction(admin, { id: a.id, action: 'ASSIGN', holderId: p3.id })
  const b = await laptop('예비 노트북')
  const gone = await laptop('낡은 모니터')
  const g = await prisma.asset.findUniqueOrThrow({ where: { id: gone.id } })
  await runAction(su, { id: gone.id, action: 'DISPOSE', confirmAssetNo: g.assetNo, confirmSerial: g.serial, reason: '노후' })
  await prisma.asset.update({ where: { id: a.id }, data: { purchasedAt: new Date('2026-03-02T00:00:00Z') } })
  const sw = await createSoftware(admin, { name: 'Figma', vendor: null, type: 'SAAS', note: null })
  await prisma.softwareAccount.create({
    data: { softwareId: sw.id, personId: p2.id, loginId: 'san@example.com', consumesSeat: false },
  })
  await prisma.softwareAccount.create({
    data: { softwareId: sw.id, personId: p3.id, loginId: 'admin01', consumesSeat: false, status: 'RELEASED' },
  })
  return { p3, p2, a, b, gone, sw }
}

describe('즉시 내보내기 — 세 대상의 칸 · 범위', () => {
  it('자산 목록은 폐기를 빼고 취득일 칸을 더한다 · 계정 목록은 해제됨을 뺀다 · 가림을 끄면 원문', async () => {
    const { a } = await seed()
    const r = await createInstantExport(admin, { targets: ['accounts', 'assets'], mask: false })
    const files = unzip(r.bytes)
    // 고른 순서와 상관없이 정한 순서 · 목록.txt 가 끝에
    expect([...files.keys()]).toEqual(['자산 목록.csv', '계정 목록.csv', '목록.txt'])
    const assets = rowsOf(files.get('자산 목록.csv')!)
    expect(assets.map((x) => x['이름']).sort()).toEqual(['업무 노트북', '예비 노트북'])
    const held = assets.find((x) => x['이름'] === '업무 노트북')!
    expect([held['사용자'], held['취득일'], held['운영 상태']]).toEqual(['김지원', '2026-03-02', '사용 중'])
    expect(Object.keys(held).at(-1)).toBe('취득일')
    const accounts = rowsOf(files.get('계정 목록.csv')!)
    expect(accounts.map((x) => [x['소프트웨어'], x['사용자'], x['로그인 아이디'], x['상태']])).toEqual([['Figma', '이산', 'san@example.com', '활성']])
    // 이메일 칸은 없다 — 사용자는 이름 · 조직만
    expect(files.get('자산 목록.csv')).not.toContain('jiwon@example.com')
    expect(r.summary.files.map((f) => [f.name, f.rows])).toEqual([['자산 목록.csv', 2], ['계정 목록.csv', 1]])
    expect(r.summary.files[0]!.columns).toContain('취득일')
    expect(r.filename).toMatch(/^자산원장_내보내기_\d{8}\.zip$/)
    expect(a.id).toBeTruthy()
  })

  it('가림을 켜면 이름은 가운데(2자는 끝), 로그인 아이디는 앞 3글자만 — 조직 · 자산 · 소프트웨어 이름은 그대로', async () => {
    await seed()
    const files = unzip((await createInstantExport(admin, { targets: ['assets', 'accounts'], mask: true })).bytes)
    const all = [...files.values()].join('\n')
    for (const raw of ['김지원', '이산', 'san@example.com']) expect(all).not.toContain(raw)
    expect(rowsOf(files.get('자산 목록.csv')!).find((x) => x['이름'] === '업무 노트북')!['사용자']).toBe('김*원')
    expect(rowsOf(files.get('계정 목록.csv')!)[0]).toMatchObject({ 소프트웨어: 'Figma', 사용자: '이*', '로그인 아이디': 'san***@example.com' })
    // 빈 값은 빈 값 — 사용자가 없는 자산의 사용자 칸
    expect(rowsOf(files.get('자산 목록.csv')!).find((x) => x['이름'] === '예비 노트북')!['사용자']).toBe('')
    expect(files.get('목록.txt')).toContain('개인정보 가림: 켬')
  })

  it('고른 자산만 — 자산 목록에서 들고 온 id 가운데 있는 것만, 고른 것이면 폐기한 자산도', async () => {
    const { a, gone } = await seed()
    const r = await createInstantExport(admin, { targets: ['assets'], assetIds: [a.id, gone.id, a.id], mask: false })
    const names = rowsOf(unzip(r.bytes).get('자산 목록.csv')!).map((x) => x['이름']).sort()
    expect(names).toEqual(['낡은 모니터', '업무 노트북'])
    expect(r.summary.selected).toBe(2)
    expect(unzip(r.bytes).get('목록.txt')).toContain('자산 목록 — 고른 2대')
    await expect(createInstantExport(admin, { targets: ['assets'], assetIds: [], mask: true })).rejects.toThrow(Invalid)
  })

  it('자산 실사 결과는 가장 최근 회차 — 결과 · 확인한 사람(가림) · 회차가 없으면 만들지 않는다', async () => {
    await expect(createInstantExport(admin, { targets: ['audit'], mask: true })).rejects.toThrow(Invalid)
    const { a } = await seed()
    await createAuditRound(admin, { name: '2026 연간 실사' })
    const item = await prisma.auditItem.findFirstOrThrow({ where: { assetId: a.id } })
    await checkAuditItem(admin, { itemId: item.id })
    const rows = rowsOf(unzip((await createInstantExport(admin, { targets: ['audit'], mask: true })).bytes).get('자산 실사 결과.csv')!)
    expect(rows.map((x) => x['회차'])).toEqual(['2026 연간 실사', '2026 연간 실사'])
    const checked = rows.find((x) => x['이름'] === '업무 노트북')!
    expect([checked['결과'], checked['사용자'], checked['확인한 사람']]).toEqual(['확인함', '김*원', '박*리'])
    expect(rows.find((x) => x['이름'] === '예비 노트북')!['결과']).toBe('아직')
  })
})

describe('생성 기록 · 서버에 남지 않음 · 권한', () => {
  it('EXPORT_GENERATED 한 줄 — 대상 · 가림 · 행 수 · 받은 zip 의 sha256, 파일 내용 · 이름은 없다', async () => {
    await seed()
    const before = { stored: await prisma.storedFile.count(), snapshots: await prisma.exportSnapshot.count() }
    const r = await createInstantExport(admin, { targets: ['assets', 'accounts'], mask: true })
    const logs = await prisma.changeLog.findMany({ where: { type: 'EXPORT_GENERATED' } })
    expect(logs).toHaveLength(1)
    const log = logs[0]!
    expect([log.entity, log.actorId, log.action]).toEqual(['instant_export', admin.userId, 'CREATE'])
    expect(log.after).toMatchObject({
      targets: ['assets', 'accounts'], masked: true, selected: null, sha256: sha(r.bytes),
      files: [{ name: '자산 목록.csv', rows: 2 }, { name: '계정 목록.csv', rows: 1 }],
    })
    const text = JSON.stringify(log)
    for (const raw of ['김지원', '이산', 'san@example.com', '업무 노트북']) expect(text).not.toContain(raw)
    // 서버에 파일이 남지 않는다 — 파일 저장소 · 월간 묶음 표가 그대로
    expect({ stored: await prisma.storedFile.count(), snapshots: await prisma.exportSnapshot.count() }).toEqual(before)

    // 최근 내보낸 기록 — 이 기록을 읽어 보인다(받기 없음)
    const form = await getInstantExport(admin)
    expect(form.recent).toEqual([expect.objectContaining({ content: '자산 · 계정 · 가림', rows: 3 })])
    expect(form.targets.map((t) => [t.key, t.available, t.note])).toEqual([
      ['assets', true, '2건'], ['accounts', true, '1건'], ['audit', false, '회차 없음'],
    ])
  })

  it('export 수정이 없으면 만들지 못하고 기록도 없다 — 조회만은 403, 권한이 없으면 404', async () => {
    await seed()
    const viewer = asCtx(`${tag}-view`, { ...OLD_ADMIN, export: 1 })
    await expect(createInstantExport(viewer, { targets: ['assets'], mask: true })).rejects.toThrow(Forbidden)
    await expect(createInstantExport(asUser(`${tag}-u`), { targets: ['assets'], mask: true })).rejects.toThrow(NotFound)
    expect(await prisma.changeLog.count({ where: { type: 'EXPORT_GENERATED' } })).toBe(0)
    expect((await getInstantExport(viewer)).canGenerate).toBe(false)
  })

  it('대상의 원장을 볼 권한이 없으면 그 대상은 잠기고 api 로도 막힌다 — 계정 목록은 software 조회', async () => {
    await seed()
    const noSoftware = asCtx(`${tag}-nosw`, { ...OLD_ADMIN, software: 0 })
    const form = await getInstantExport(noSoftware)
    expect(form.targets.find((t) => t.key === 'accounts')).toMatchObject({ available: false, note: '볼 권한 없음' })
    await expect(createInstantExport(noSoftware, { targets: ['accounts'], mask: true })).rejects.toThrow(Forbidden)
    expect(await prisma.changeLog.count({ where: { type: 'EXPORT_GENERATED' } })).toBe(0)
  })

  it('대상을 고르지 않으면 만들지 않는다 · 상한은 50,000행', async () => {
    await expect(createInstantExport(admin, { targets: [], mask: true })).rejects.toThrow(Invalid)
    await expect(createInstantExport(admin, { targets: ['nothing'], mask: true })).rejects.toThrow(Invalid)
    expect(INSTANT_ROW_LIMIT).toBe(50_000)
  })
})
