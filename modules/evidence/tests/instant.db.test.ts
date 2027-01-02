// 즉시 내보내기(03-flows 15 "즉시 내보내기", 단계 U-12i) — DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
// step-U 완료 조건 4: 가림 규칙(이름 · 이메일 · 빈 값) · 생성 기록 · 서버에 파일이 남지 않음 · 권한 없는 사람의 생성 거부.
// 테스트는 층 검사의 예외라 모듈의 service 와 표를 직접 써서 밑자료를 만든다.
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
import { kstToday } from '@/core/domain/day'
import { OLD_ADMIN, asCtx, asSuper, asUser } from '@/tests/ctx'

const tag = `inst-${Date.now().toString(36)}`
const admin: Ctx = asCtx(`${tag}-ad`, OLD_ADMIN)
const su: Ctx = asSuper(`${tag}-su`)
/** 로그인 이력도 보는 사람 — 자산 담당자 기본값에는 `login_log` 가 없다(07-permissions) */
const auditor: Ctx = asCtx(`${tag}-ad`, { ...OLD_ADMIN, login_log: 1 })
/** 오늘(한국 날짜) 하루 — 테스트 중에 남긴 기록이 든다 */
const today = () => ({ from: kstToday(), to: kstToday() })

beforeEach(async () => {
  await cleanDb()
  await prisma.user.upsert({
    where: { id: admin.userId },
    create: { id: admin.userId, name: '박관리', email: `${admin.userId}@example.com`, role: 'ADMIN' }, update: {},
  })
})
afterAll(async () => {
  await cleanDb()
  await prisma.user.deleteMany({ where: { id: { startsWith: tag } } })
  await prisma.$disconnect()
})

/** zip 을 끝머리에서 거꾸로 읽는다 — 쓰는 코드와 다른 길로 꺼내 본다(월간 묶음 테스트와 같은 방법). */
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
  const sw = await createSoftware(admin, { name: 'Sketchline', vendor: null, type: 'SAAS', note: null })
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
    const r = await createInstantExport(admin, { targets: ['accounts', 'assets'], mask: false, reason: 'AUDIT' })
    const files = unzip(r.bytes)
    // 고른 순서와 상관없이 정한 순서 · 목록.txt 가 끝에
    expect([...files.keys()]).toEqual(['자산 목록.csv', '소프트웨어 계정 목록.csv', '목록.txt'])
    const assets = rowsOf(files.get('자산 목록.csv')!)
    expect(assets.map((x) => x['이름']).sort()).toEqual(['업무 노트북', '예비 노트북'])
    const held = assets.find((x) => x['이름'] === '업무 노트북')!
    expect([held['사용자'], held['취득일'], held['운영 상태']]).toEqual(['김지원', '2026-03-02', '사용 중'])
    expect(Object.keys(held).at(-1)).toBe('취득일')
    const accounts = rowsOf(files.get('소프트웨어 계정 목록.csv')!)
    expect(accounts.map((x) => [x['소프트웨어'], x['사용자'], x['로그인 아이디'], x['상태']])).toEqual([['Sketchline', '이산', 'san@example.com', '활성']])
    // 이메일 칸은 없다 — 사용자는 이름 · 조직만
    expect(files.get('자산 목록.csv')).not.toContain('jiwon@example.com')
    expect(r.summary.files.map((f) => [f.name, f.rows])).toEqual([['자산 목록.csv', 2], ['소프트웨어 계정 목록.csv', 1]])
    expect(r.summary.files[0]!.columns).toContain('취득일')
    expect(r.filename).toMatch(/^K-ITAM_내보내기_\d{8}\.zip$/)
    expect(a.id).toBeTruthy()
  })

  it('가림을 켜면 이름은 가운데(2자는 끝), 로그인 아이디는 앞 3글자만 — 조직 · 자산 · 소프트웨어 이름은 그대로', async () => {
    await seed()
    const files = unzip((await createInstantExport(admin, { targets: ['assets', 'accounts'], mask: true })).bytes)
    const all = [...files.values()].join('\n')
    for (const raw of ['김지원', '이산', 'san@example.com']) expect(all).not.toContain(raw)
    expect(rowsOf(files.get('자산 목록.csv')!).find((x) => x['이름'] === '업무 노트북')!['사용자']).toBe('김*원')
    expect(rowsOf(files.get('소프트웨어 계정 목록.csv')!)[0]).toMatchObject({ 소프트웨어: 'Sketchline', 사용자: '이*', '로그인 아이디': 'san***@example.com' })
    // 빈 값은 빈 값 — 사용자가 없는 자산의 사용자 칸
    expect(rowsOf(files.get('자산 목록.csv')!).find((x) => x['이름'] === '예비 노트북')!['사용자']).toBe('')
    expect(files.get('목록.txt')).toContain('개인정보 마스킹: 켬')
  })

  it('"사용자 조직" 바로 뒤 "사용자 직책" — 자산 목록 · 계정 목록, 가림을 켜도 직책은 남는다(03-decisions 13-134 · 리뷰 R-54)', async () => {
    const { p2, a } = await seed()
    await prisma.person.update({ where: { id: p2.id }, data: { title: '선임' } })
    const holder = (await prisma.asset.findUniqueOrThrow({ where: { id: a.id }, select: { holderId: true } })).holderId!
    await prisma.person.update({ where: { id: holder }, data: { title: '팀장' } })
    for (const mask of [false, true]) {
      const files = unzip((await createInstantExport(admin, { targets: ['assets', 'accounts'], mask, reason: 'AUDIT' })).bytes)
      const head = (name: string) => parseCsv(files.get(name)!)[0]!
      const after = (h: string[], col: string) => h[h.indexOf(col) + 1]
      expect([after(head('자산 목록.csv'), '사용자 조직'), after(head('소프트웨어 계정 목록.csv'), '사용자 조직')]).toEqual(['사용자 직책', '사용자 직책'])
      expect(rowsOf(files.get('자산 목록.csv')!).find((x) => x['이름'] === '업무 노트북')!['사용자 직책']).toBe('팀장')
      expect(rowsOf(files.get('소프트웨어 계정 목록.csv')!)[0]!['사용자 직책']).toBe('선임')
    }
  })

  it('고른 자산만 — 자산 목록에서 들고 온 id 가운데 있는 것만, 고른 것이면 폐기한 자산도', async () => {
    const { a, gone } = await seed()
    const r = await createInstantExport(admin, { targets: ['assets'], assetIds: [a.id, gone.id, a.id], mask: false, reason: 'AUDIT' })
    const names = rowsOf(unzip(r.bytes).get('자산 목록.csv')!).map((x) => x['이름']).sort()
    expect(names).toEqual(['낡은 모니터', '업무 노트북'])
    expect(r.summary.selected).toBe(2)
    expect(unzip(r.bytes).get('목록.txt')).toContain('자산 목록 — 선택한 2대')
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

  it('자동으로 확인한 항목의 확인한 사람 칸은 "자동(Intune)" 이다(docs/flows/inventory-audit "자동 확인", 리뷰 R-435)', async () => {
    const { a } = await seed()
    process.env.ENDPOINT_PROVIDER = 'intune'
    try {
      await prisma.endpointStatus.create({ data: { assetId: a.id, provider: 'INTUNE', lastSeenAt: new Date(), collectedAt: new Date() } })
      await createAuditRound(admin, { name: '2026 연간 실사' })
    } finally {
      delete process.env.ENDPOINT_PROVIDER
    }
    const rows = rowsOf(unzip((await createInstantExport(admin, { targets: ['audit'], mask: true })).bytes).get('자산 실사 결과.csv')!)
    const auto = rows.find((x) => x['이름'] === '업무 노트북')!
    expect([auto['결과'], auto['확인한 사람']]).toEqual(['확인함', '자동(Intune)'])
    expect(rows.find((x) => x['이름'] === '예비 노트북')!['확인한 사람']).toBe('')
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
      files: [{ name: '자산 목록.csv', rows: 2 }, { name: '소프트웨어 계정 목록.csv', rows: 1 }],
    })
    const text = JSON.stringify(log)
    for (const raw of ['김지원', '이산', 'san@example.com', '업무 노트북']) expect(text).not.toContain(raw)
    // 서버에 파일이 남지 않는다 — 파일 저장소 · 월간 묶음 표가 그대로
    expect({ stored: await prisma.storedFile.count(), snapshots: await prisma.exportSnapshot.count() }).toEqual(before)

    // 최근 내보낸 기록 — 이 기록을 읽어 보인다(받기 없음)
    const form = await getInstantExport(admin)
    expect(form.recent).toEqual([expect.objectContaining({ content: '자산 · 소프트웨어 계정 · 마스킹', rows: 3 })])
    // 로그인 이력은 볼 권한(`login_log`)이 없으면 줄이 없다(13-30) — 자산 담당자 기본값에는 없다
    expect(form.targets.map((t) => [t.key, t.available, t.note])).toEqual([
      ['assets', true, '2건'], ['accounts', true, '1건'], ['changes', true, '기간 적용'], ['audit', false, '회차 없음'],
      // 2026-12-01(13-107 ~ 13-110) — 원장 사용자는 최고 관리자만이라 잠긴다
      ['software', true, '1건'], ['users', false, '최고 관리자만'], ['costs', true, '기간 적용 · 달마다 한 칸'],
    ])
    expect((await getInstantExport(auditor)).targets.map((t) => t.key)).toEqual(['assets', 'accounts', 'changes', 'logins', 'audit', 'software', 'users', 'costs'])
    // 기간 칸의 기본값 — 이번 달 1일 ~ 오늘(한국 날짜)
    expect(form.period).toEqual({ from: `${kstToday().slice(0, 8)}01`, to: kstToday() })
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

describe('기간 칸 (리뷰 62 — U-12i 둘째)', () => {
  it('끝일이 시작일보다 앞서면 만들지 않는다 — 기간이 걸리는 대상이 없어도. 걸리는 대상인데 비면 만들지 않는다', async () => {
    await seed()
    const reversed = { from: '2026-11-10', to: '2026-11-09' }
    await expect(createInstantExport(admin, { targets: ['changes'], period: reversed, mask: true })).rejects.toThrow(Invalid)
    await expect(createInstantExport(admin, { targets: ['assets'], period: reversed, mask: true })).rejects.toThrow(Invalid)
    await expect(createInstantExport(admin, { targets: ['changes'], period: null, mask: true })).rejects.toThrow(Invalid)
    await expect(createInstantExport(admin, { targets: ['changes'], period: { from: '2026-02-30', to: '2026-03-01' }, mask: true })).rejects.toThrow(Invalid)
    expect(await prisma.changeLog.count({ where: { type: 'EXPORT_GENERATED' } })).toBe(0)
  })

  it('기간은 생성 기록의 "후" 에 남고 목록.txt · 결과에 적힌다 — 걸리는 대상이 없으면 null', async () => {
    await seed()
    const r = await createInstantExport(admin, { targets: ['changes'], period: today(), mask: true })
    const log = await prisma.changeLog.findFirstOrThrow({ where: { type: 'EXPORT_GENERATED' } })
    expect(log.after).toMatchObject({ targets: ['changes'], period: today(), changes: null, masked: true })
    const shown = `${kstToday().replaceAll('-', '/')} ~ ${kstToday().replaceAll('-', '/')}`
    expect(r.summary.period).toBe(shown)
    expect(unzip(r.bytes).get('목록.txt')).toContain(`기간: ${shown}`)
    expect((await getInstantExport(admin)).recent[0]!.content).toBe(`변경 이력 · ${shown} · 마스킹`)

    await createInstantExport(admin, { targets: ['assets'], period: today(), mask: true })
    const second = await prisma.changeLog.findFirstOrThrow({ where: { type: 'EXPORT_GENERATED', NOT: { id: log.id } } })
    expect((second.after as { period: unknown }).period).toBeNull()
  })
})

describe('변경 이력 대상 (03-decisions 13-31 · 13-32)', () => {
  it('가림을 끄면 열 칸 원값 — 수행자는 "이름 (이메일)", 시각은 한국 시각, 기간 밖은 없다', async () => {
    await seed()
    const files = unzip((await createInstantExport(admin, { targets: ['changes'], period: today(), mask: false, reason: 'AUDIT' })).bytes)
    const text = files.get('변경 이력.csv')!
    expect(text.charCodeAt(0)).toBe(0xfeff)
    const rows = rowsOf(text)
    expect(Object.keys(rows[0]!)).toEqual(['시각', '작업명', '내용', '코드', '대상 종류', '대상', '동작', '수행자', '출처', '변경 전', '변경 후'])
    const person = rows.find((x) => x['코드'] === 'PERSON_CREATE' && x['대상']!.includes('김지원'))
    expect(person).toBeTruthy()
    expect(person!['수행자']).toBe(`박관리 (${admin.userId}@example.com)`)
    expect(rows[0]!['시각']).toMatch(new RegExp(`^${kstToday()} \\d{2}:\\d{2}$`))
    // 어제까지만 고르면 오늘 기록은 들지 않는다
    const before = unzip((await createInstantExport(admin, { targets: ['changes'], period: { from: '2020-01-01', to: '2020-01-31' }, mask: false, reason: 'AUDIT' })).bytes)
    expect(rowsOf(before.get('변경 이력.csv')!)).toHaveLength(0)
  })

  it('가림을 켜면 대상 · 변경 전 · 변경 후 칸이 없다 — 가린 값도 남기지 않고, 수행자 이름 · 이메일을 가린다. 목록.txt 에 뺀 사실', async () => {
    await seed()
    const files = unzip((await createInstantExport(admin, { targets: ['changes'], period: today(), mask: true })).bytes)
    const text = files.get('변경 이력.csv')!
    expect(parseCsv(text)[0]).toEqual(['시각', '작업명', '내용', '코드', '대상 종류', '동작', '수행자', '출처'])
    for (const raw of ['김지원', '이산', 'jiwon@example.com', 'san@example.com', '박관리', `${admin.userId}@`]) expect(text).not.toContain(raw)
    expect(rowsOf(text).some((x) => x['수행자'] === '박*리 (ins***@example.com)')).toBe(true)
    expect(files.get('목록.txt')).toContain('마스킹으로 대상 · 변경 전 · 변경 후 칸을 뺐다')
  })

  it('변경 이력 화면에서 들고 온 거르기 — 대상 하나 · 대상 종류, 모르는 종류는 버린다. 생성 기록에 거르기가 남는다', async () => {
    const { p3 } = await seed()
    const one = unzip((await createInstantExport(admin, {
      targets: ['changes'], period: today(), changes: { entity: ['person'], entityId: p3.id }, mask: false, reason: 'AUDIT',
    })).bytes)
    const rows = rowsOf(one.get('변경 이력.csv')!)
    expect(rows.length).toBeGreaterThan(0)
    expect(rows.every((x) => x['대상 종류'] === '임직원')).toBe(true)
    expect(rows.some((x) => x['대상']!.includes('이산'))).toBe(false)
    expect(one.get('목록.txt')).toContain('변경 이력 필터: 임직원 한 명')
    const log = await prisma.changeLog.findFirstOrThrow({ where: { type: 'EXPORT_GENERATED' } })
    expect(log.after).toMatchObject({ changes: { entity: ['person'], entityId: p3.id } })
    expect(log.label).toContain('변경 이력 — 필터 조건(임직원 한 명)')

    const kinds = unzip((await createInstantExport(admin, {
      targets: ['changes'], period: today(), changes: { entity: ['software', 'no-such-kind'] }, mask: false, reason: 'AUDIT',
    })).bytes)
    const kindRows = rowsOf(kinds.get('변경 이력.csv')!)
    expect(kindRows.length).toBeGreaterThan(0)
    expect(new Set(kindRows.map((x) => x['코드'])).has('PERSON_CREATE')).toBe(false)
  })

  it('change_log 조회가 없으면 잠기고 api 로도 막힌다 — 기록도 없다', async () => {
    await seed()
    const noLog = asCtx(`${tag}-nolog`, { ...OLD_ADMIN, change_log: 0 })
    expect((await getInstantExport(noLog)).targets.find((t) => t.key === 'changes')).toMatchObject({ available: false, note: '볼 권한 없음' })
    await expect(createInstantExport(noLog, { targets: ['changes'], period: today(), mask: false, reason: 'AUDIT' })).rejects.toThrow(Forbidden)
    expect(await prisma.changeLog.count({ where: { type: 'EXPORT_GENERATED' } })).toBe(0)
  })
})

describe('로그인 이력 대상 (03-decisions 13-30)', () => {
  async function logins() {
    await prisma.user.upsert({
      where: { id: `${tag}-hong` },
      create: { id: `${tag}-hong`, name: '홍길동', email: 'gildong@example.com', role: 'USER' }, update: {},
    })
    await prisma.loginLog.createMany({
      data: [
        { userId: `${tag}-hong`, attemptedId: 'gildong@example.com', ip: '10.0.0.5', result: 'SUCCESS', newDevice: true },
        { userId: null, attemptedId: 'admin01@corp.example', ip: '203.0.113.9', result: 'FAIL', failReason: 'INVALID_EMAIL_OR_PASSWORD' },
        { userId: null, attemptedId: 'Secret-Pass!9', ip: '203.0.113.9', result: 'FAIL', failReason: 'INVALID_EMAIL_OR_PASSWORD' },
      ],
    })
  }

  it('등록되지 않은 아이디는 가림을 꺼도 가린다 — 입력한 원문은 파일 어디에도 없고, IP 는 그대로', async () => {
    await logins()
    for (const mask of [false, true]) {
      const files = unzip((await createInstantExport(auditor, { targets: ['logins'], period: today(), mask, reason: 'AUDIT' })).bytes)
      const text = files.get('로그인 이력.csv')!
      expect(parseCsv(text)[0]).toEqual(['시각', '결과', '실패 사유', '계정', 'IP', '기기', '새 기기'])
      const all = [...files.values()].join('\n')
      for (const raw of ['admin01@corp.example', 'Secret-Pass!9']) expect(all).not.toContain(raw)
      const rows = rowsOf(text)
      expect(rows.map((x) => x['계정']).sort()).toEqual(
        [mask ? '홍*동 (gil***@example.com)' : '홍길동 (gildong@example.com)', 'adm***@corp.example', 'Sec***'].sort(),
      )
      expect(rows.find((x) => x['결과'] === '성공')).toMatchObject({ IP: '10.0.0.5', '새 기기': '예' })
      expect(rows.filter((x) => x['결과'] === '실패').map((x) => x['실패 사유'])).toEqual(['이메일 또는 비밀번호 오류', '이메일 또는 비밀번호 오류'])
      expect(files.get('목록.txt')).toContain('등록되지 않은 아이디는 마스킹 설정과 상관없이 항상 마스킹했다')
    }
    // 생성 기록에도 아이디가 없다
    const logs = JSON.stringify(await prisma.changeLog.findMany({ where: { type: 'EXPORT_GENERATED' } }))
    for (const raw of ['admin01', 'Secret-Pass', 'gildong@']) expect(logs).not.toContain(raw)
  })

  it('login_log 조회가 없으면 줄이 없고 api 로도 막힌다 — 기록도 없다', async () => {
    await logins()
    expect((await getInstantExport(admin)).targets.some((t) => t.key === 'logins')).toBe(false)
    await expect(createInstantExport(admin, { targets: ['logins'], period: today(), mask: true })).rejects.toThrow(Forbidden)
    expect(await prisma.changeLog.count({ where: { type: 'EXPORT_GENERATED' } })).toBe(0)
  })
})
