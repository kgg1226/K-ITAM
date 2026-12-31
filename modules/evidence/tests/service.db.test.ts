import { APP_VERSION } from '@/core/infra/app-version'
// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createHash } from 'node:crypto'
import { prisma } from '@/core/infra/db'
import { cleanDb } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { Conflict, Invalid, NotFound } from '@/core/domain/errors'
import { kstMonthStart, kstPeriod, shiftPeriod } from '@/core/domain/day'
import { parseCsv } from '@/core/domain/csv/parse'
import { registerAsset, runAction, updateAsset } from '@/modules/lifecycle/service'
import { createPerson } from '@/modules/directory/service'
import { createSoftware } from '@/modules/account/service'
import { createContract } from '@/modules/cost/service'
import {
  createExport, getExportFile, listExports, runExportCatchUp, runExportCleanup, runMonthlyExport,
} from '../service'
import { OLD_ADMIN, asCtx, asSuper, asUser } from '@/tests/ctx'
import { recordDeploy } from '@/core/app/record/deploy-record'
import { confirmLoss, dismissLoss, reportLoss } from '@/modules/loss/service'

/** 폐기 확인(R-35) — 자산번호 · 시리얼을 다시 적고 사유를 붙여 폐기한다 */
async function disposeAsset(ctx: Parameters<typeof runAction>[0], id: string, reason = '테스트 폐기') {
  const a = await prisma.asset.findUniqueOrThrow({ where: { id }, select: { assetNo: true, serial: true } })
  return runAction(ctx, { id, action: 'DISPOSE', confirmAssetNo: a.assetNo, confirmSerial: a.serial, reason })
}


/** 묶음 만들기를 일부러 실패시키는 스위치 — 재시도 마지막의 알림을 본다. */
const fault = vi.hoisted(() => ({ costs: false }))
vi.mock('@/modules/cost/reads', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/modules/cost/reads')>()
  return {
    ...real,
    listMonthlyCosts: async (...args: Parameters<typeof real.listMonthlyCosts>) => {
      if (fault.costs) throw new Error('비용 읽기 실패 (테스트가 일부러 냄)')
      return real.listMonthlyCosts(...args)
    },
  }
})

const admin: Ctx = asCtx('u-admin', OLD_ADMIN)
const su: Ctx = asSuper('u-su')
const user: Ctx = asUser('u-user')

beforeEach(cleanDb)
afterEach(() => { fault.costs = false })
afterAll(async () => { await cleanDb(); await prisma.$disconnect() })

const HOUR = 3_600_000
const DAY = 24 * HOUR
const P0 = kstPeriod(new Date())                  // 이번 달 — 지금 만든 이벤트가 들어가는 달
const Pm1 = shiftPeriod(P0, -1)                   // 지난달
const nextMonth9 = new Date(kstMonthStart(shiftPeriod(P0, 1)).getTime() + 9 * HOUR) // 다음 달 1일 09:00 → 이번 달 묶음
const thisMonth9 = new Date(kstMonthStart(P0).getTime() + 9 * HOUR)                 // 이번 달 1일 09:00 → 지난달 묶음
const inPm1 = new Date(kstMonthStart(Pm1).getTime() + 10 * DAY)

/** zip 을 끝머리에서 거꾸로 읽는다 — 쓰는 코드와 다른 길로 꺼내 본다. */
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
const table = (text: string) => parseCsv(text)
const sha = (b: Uint8Array | string) => createHash('sha256').update(b).digest('hex')

async function pc(name: string, serial: string | null = null) {
  const { id } = await registerAsset(admin, {
    name, serial, classId: null, attrs: {}, model: null,
    osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null,
  })
  return prisma.asset.findUniqueOrThrow({ where: { id } })
}
const rename = async (id: string, name: string) => {
  const a = await prisma.asset.findUniqueOrThrow({ where: { id } })
  await updateAsset(admin, {
    id, version: a.version, name, serial: a.serial, classId: null, attrs: {}, model: null,
    osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null,
  })
}
/** 자산을 지난달에 있던 것으로 옮긴다(테스트 밑자료). 이벤트 시각도 함께. */
const backdate = async (id: string, at = inPm1) => {
  await prisma.asset.update({ where: { id }, data: { createdAt: at } })
  await prisma.assetEvent.updateMany({ where: { assetId: id }, data: { occurredAt: at } })
}

async function filesOf(period: string, ctx: Ctx = admin) {
  const s = await prisma.exportSnapshot.findUniqueOrThrow({ where: { period } })
  const f = await getExportFile(ctx, s.id)
  return { row: s, file: f, files: unzip(f.bytes) }
}

describe('월간 묶음 — 내보내기 한 번으로 증적 세 건 (완료 조건)', () => {
  it('자산 현황·자산 변동 이력·폐기 자산과 계약·비용, 목록이 zip 하나로 온다', async () => {
    const p = await createPerson(admin, { email: 'holder@example.com', name: '홍길동', orgId: null, jobRoleId: null })
    const kept = await pc('업무 노트북', 'S-1')
    await runAction(admin, { id: kept.id, action: 'ASSIGN', holderId: p.id })
    const gone = await pc('낡은 모니터')
    await disposeAsset(su, gone.id, '노후로 수리 불가')
    const year = P0.slice(0, 4)
    const sw = await createSoftware(admin, { name: 'Sketchline', vendor: null, type: 'SAAS', note: null })
    await createContract(admin, {
      name: 'Sketchline 연간', vendor: 'Sketchline Inc.', cycle: 'ANNUAL', amount: '1200000', currency: 'KRW',
      startDate: `${year}-01-01`, endDate: `${year}-12-31`, renewDate: null, autoRenew: false, softwareIds: [sw.id],
    })

    expect(await runMonthlyExport(nextMonth9)).toEqual({ period: P0, created: true })
    const { row, file, files } = await filesOf(P0)
    expect(row.origin).toBe('SCHEDULE')
    expect([...files.keys()]).toEqual(['자산 현황.csv', '자산 변동 이력.csv', '폐기 자산.csv', '계약·비용.csv', '목록.txt'])

    // 자산 현황 — 폐기된 자산은 빠지고, 사용자는 이름만
    const assets = table(files.get('자산 현황.csv')!)
    expect(assets.slice(1).map((r) => [r[1], r[5], r[8]])).toEqual([['업무 노트북', '사용 중', '홍길동']])
    // 변동 이력 — 등록·배정·폐기
    expect(table(files.get('자산 변동 이력.csv')!).slice(1).map((r) => r[3]).sort()).toEqual(['할당', '등록', '등록', '폐기'].sort())
    expect(table(files.get('폐기 자산.csv')!).slice(1).map((r) => r[2])).toEqual(['낡은 모니터'])
    // 폐기 확인에서 받은 사유가 "사유" 칸에 남는다(R-35) — 머리 줄의 "사유" 자리
    const disposed = table(files.get('폐기 자산.csv')!)
    expect(disposed[1]![disposed[0]!.indexOf('사유')]).toBe('노후로 수리 불가')
    const costs = table(files.get('계약·비용.csv')!)
    expect(costs.slice(1).map((r) => [r[0], r[9]])).toEqual([['Sketchline 연간', '100000']])
    expect(row.hasCost).toBe(true)

    // 이메일은 어디에도 없다 — 5년 보관하는 파일이다(2026-11-08)
    for (const text of files.values()) expect(text).not.toContain('holder@example.com')
    // 받은 파일이 그때 만든 것과 같은지 — zip 과 파일별 해시
    expect(sha(file.bytes)).toBe(row.sha256)
    expect(files.get('목록.txt')).toContain(`자산 현황.csv  1행  sha256 ${sha(new TextEncoder().encode(files.get('자산 현황.csv')!))}`)
    expect(file.filename).toBe(`월간 내보내기 ${P0}.zip`)

    // 자동이면 수행자 없음·system 으로 남고, 알림이 하나
    const log = await prisma.changeLog.findFirstOrThrow({ where: { type: 'EXPORT_CREATE' } })
    expect([log.actorId, log.source]).toEqual([null, 'system'])
    expect(await prisma.notificationLog.count({ where: { kind: 'EXPORT_READY' } })).toBe(1)
    // 알림의 달은 화면 꼴 yyyy/mm(03-decisions 13-48) — 파일 이름 · 중복 방지 열쇠는 저장 값이라 ISO 그대로
    const ready = await prisma.notificationLog.findFirstOrThrow({ where: { kind: 'EXPORT_READY' } })
    expect(ready.title).toBe(`${P0.replace('-', '/')} 월간 내보내기를 만들었습니다`)
    expect(ready.body).toContain(`${P0.replace('-', '/')} 말일 기준`)
    expect(ready.dedupeKey).toBe(`export:${P0}`)
  })

  it('폐기가 없던 달은 폐기 자산 파일을 넣지 않고 목록에 적는다', async () => {
    await pc('노트북')
    await runMonthlyExport(nextMonth9)
    const { files } = await filesOf(P0)
    expect(files.has('폐기 자산.csv')).toBe(false)
    expect(files.get('목록.txt')).toContain('폐기 자산.csv  — 이달 폐기 없음')
    // 배포가 없던 달도 같다(13-304 ②)
    expect(files.has('배포 기록.csv')).toBe(false)
    expect(files.get('목록.txt')).toContain('배포 기록.csv  — 이달 배포 없음')
  })

  it('운영 배포가 있던 달은 배포 기록 파일이 들어가고, 없던 달은 목록에 적는다(13-304 ② · 리뷰 R-258)', async () => {
    const sha1 = 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678'
    await recordDeploy({ commit: sha1, pr: 131, result: 'OK', restored: false, stage: null }, new Date(kstMonthStart(P0).getTime() + 2 * DAY))
    await recordDeploy({ commit: sha1, pr: 130, result: 'FAIL', restored: true, stage: 'NGINX' }, new Date(kstMonthStart(P0).getTime() + DAY))
    // 지난달 배포는 이번 달 묶음에 들어가지 않는다
    await recordDeploy({ commit: sha1, pr: 129, result: 'OK', restored: false, stage: null }, inPm1)
    await runMonthlyExport(nextMonth9)
    const { files } = await filesOf(P0)
    expect([...files.keys()]).toEqual(['자산 현황.csv', '자산 변동 이력.csv', '계약·비용.csv', '배포 기록.csv', '목록.txt'])
    const rows = table(files.get('배포 기록.csv')!)
    expect(rows[0]).toEqual(['시각', '커밋', 'PR', '버전', '결과', '이전 버전 복귀', '실패 단계'])
    expect(rows.slice(1).map((r) => [r[1], r[2], r[3], r[4], r[5], r[6]])).toEqual([
      [sha1, '130', `v${APP_VERSION}`, '실패', '예', '전환 뒤 헬스체크'],
      [sha1, '131', `v${APP_VERSION}`, '성공', '아니요', ''],
    ])
    expect(files.get('목록.txt')).toContain('배포 기록.csv  2행')

    await runMonthlyExport(thisMonth9)
    const prev = (await filesOf(Pm1)).files
    expect(table(prev.get('배포 기록.csv')!).slice(1).map((r) => r[2])).toEqual(['129'])
  })

  it('수식으로 읽힐 자산 이름은 작은따옴표가 붙어 나간다', async () => {
    await pc('=HYPERLINK("http://x","y")')
    await runMonthlyExport(nextMonth9)
    const { files } = await filesOf(P0)
    const text = files.get('자산 현황.csv')!
    expect(text).toContain(`"'=HYPERLINK(""http://x"",""y"")"`)
    // 다시 읽으면 가져오기가 수식 방지 `'` 를 뗀다(03-decisions 13-402 ④ · 리뷰 R-355)
    expect(table(text)[1]![1]).toBe('=HYPERLINK("http://x","y")')
  })
})

describe('분실 외 사고의 표시 — 13-412 · 리뷰 R-366', () => {
  it('자산 현황의 "사고 상태" 는 "사고 · 악성코드", 변동 이력의 "무엇" 은 사고 신고 · 조치 완료 · 사고 종결에 종류가 붙는다', async () => {
    const open = await pc('신고 중인 노트북')
    await reportLoss(admin, { assetId: open.id, reason: '수상한 첨부 파일', kind: 'MALWARE' })
    const done = await pc('조치한 노트북')
    await reportLoss(admin, { assetId: done.id, reason: 'x', kind: 'LEAK' })
    await confirmLoss(admin, { assetId: done.id, reason: '조치', version: (await prisma.asset.findUniqueOrThrow({ where: { id: done.id } })).version })
    const no = await pc('종결한 노트북')
    await reportLoss(admin, { assetId: no.id, reason: 'x', kind: 'CARRY' })
    await dismissLoss(admin, { assetId: no.id, reason: '사고 아님', version: (await prisma.asset.findUniqueOrThrow({ where: { id: no.id } })).version })
    const lost = await pc('분실 노트북')
    await reportLoss(admin, { assetId: lost.id, reason: '지하철' })

    expect(await runMonthlyExport(nextMonth9)).toEqual({ period: P0, created: true })
    const { files } = await filesOf(P0)
    const assets = table(files.get('자산 현황.csv')!)
    const col = assets[0]!.indexOf('사고 상태')
    expect(Object.fromEntries(assets.slice(1).map((r) => [r[1], r[col]]))).toEqual({
      '신고 중인 노트북': '사고 · 악성코드', '조치한 노트북': '', '종결한 노트북': '', '분실 노트북': '분실 의심',
    })
    const changes = table(files.get('자산 변동 이력.csv')!).slice(1)
    const what = (name: string) => changes.filter((r) => r[2] === name).map((r) => r[3])
    expect(what('신고 중인 노트북')).toEqual(['등록', '사고 신고 · 악성코드'])
    expect(what('조치한 노트북')).toEqual(['등록', '사고 신고 · 유출 의심', '조치 완료 · 유출 의심'])
    expect(what('종결한 노트북')).toEqual(['등록', '사고 신고 · 무단 반출', '사고 종결 · 무단 반출'])
    expect(what('분실 노트북')).toEqual(['등록', '분실 신고'])
    // "변경된 칸" 의 사고 상태도 같은 말이다
    expect(changes.find((r) => r[3] === '사고 신고 · 악성코드')![4]).toContain('사고 상태: 없음 → 사고 · 악성코드')
  })
})

describe('말일 시점을 되살린다 — 작업이 늦게 돌아도 말일 뒤의 변경이 섞이지 않는다', () => {
  it('말일 뒤에 바꾼 이름이 아니라 그때의 이름이 나간다', async () => {
    const x = await pc('그때 이름')
    await backdate(x.id)
    await rename(x.id, '바뀐 이름') // 이번 달의 변경
    await runMonthlyExport(thisMonth9) // 지난달 묶음
    const { files } = await filesOf(Pm1)
    expect(table(files.get('자산 현황.csv')!).slice(1).map((r) => r[1])).toEqual(['그때 이름'])
    expect(table(files.get('자산 변동 이력.csv')!).slice(1).map((r) => r[3])).toEqual(['등록'])
  })

  it('말일 뒤에 등록한 자산은 빠진다', async () => {
    await pc('이번 달 자산')
    const old = await pc('지난달 자산')
    await backdate(old.id)
    await runMonthlyExport(thisMonth9)
    const { files } = await filesOf(Pm1)
    expect(table(files.get('자산 현황.csv')!).slice(1).map((r) => r[1])).toEqual(['지난달 자산'])
  })

  it('이력이 보관 기간으로 지워졌으면 그 뒤 첫 이벤트의 before, 그것도 없으면 지금 행', async () => {
    const y = await pc('처음 이름 Y')
    await backdate(y.id)
    await prisma.assetEvent.deleteMany({ where: { assetId: y.id } }) // 3년이 지나 지워졌다고 친다
    await rename(y.id, '바뀐 이름 Y')
    const z = await pc('그대로 Z')
    await backdate(z.id)
    await prisma.assetEvent.deleteMany({ where: { assetId: z.id } })
    await runMonthlyExport(thisMonth9)
    const { files } = await filesOf(Pm1)
    expect(table(files.get('자산 현황.csv')!).slice(1).map((r) => r[1]).sort()).toEqual(['그대로 Z', '처음 이름 Y'])
  })

  it('한 트랜잭션의 이벤트는 시각이 같다 — seq 가 큰 쪽이 나중이다', async () => {
    // 시각이 같으면 seq 를 보지 않는 한 순서는 정해지지 않는다 — 넣은 순서를 따르기도, 따르지 않기도 한다.
    // 그래서 **넣은 순서가 seq 순서와 같은 자산과 반대인 자산**을 둘 다 둔다. seq 를 보지 않으면 어느 쪽으로
    // 정해지든 둘 중 하나가 틀린다(seq 정렬을 빼 보니 한 자산만으로는 초록이었다).
    const top = (await prisma.assetEvent.aggregate({ _max: { seq: true } }))._max.seq ?? 0n
    for (const [name, reversed] of [['W1', false], ['W2', true]] as const) {
      const w = await pc(name)
      await backdate(w.id, new Date(inPm1.getTime() - DAY))
      const row = await prisma.asset.findUniqueOrThrow({ where: { id: w.id } })
      const snap = (n: string) => JSON.parse(JSON.stringify({ ...row, name: n }))
      const first = { assetId: w.id, type: 'FIELD_CHANGE', before: snap(name), after: snap(`${name}-먼저`), occurredAt: inPm1, seq: top + (reversed ? 300n : 100n) }
      const last = { assetId: w.id, type: 'FIELD_CHANGE', before: snap(`${name}-먼저`), after: snap(`${name}-나중`), occurredAt: inPm1, seq: top + (reversed ? 400n : 200n) }
      for (const data of reversed ? [last, first] : [first, last]) await prisma.assetEvent.create({ data })
    }
    await runMonthlyExport(thisMonth9)
    const { files } = await filesOf(Pm1)
    expect(table(files.get('자산 현황.csv')!).slice(1).map((r) => r[1])).toEqual(['W1-나중', 'W2-나중'])
  })
})

describe('한 달에 한 묶음 · 놓친 실행 보정 · 재시도 알림', () => {
  it('두 번 돌려도, 동시에 돌려도 한 묶음이고 남는 파일도 하나다', async () => {
    await pc('노트북')
    await runMonthlyExport(nextMonth9)
    expect(await runMonthlyExport(nextMonth9)).toEqual({ period: P0, created: false })
    await prisma.exportSnapshot.deleteMany()
    await prisma.storedFile.deleteMany()
    const both = await Promise.all([runMonthlyExport(nextMonth9), runMonthlyExport(nextMonth9)])
    expect(both.filter((r) => r.created)).toHaveLength(1)
    expect(await prisma.exportSnapshot.count()).toBe(1)
    expect(await prisma.storedFile.count()).toBe(1)
  })

  it('보정은 없을 때만 만들고 CATCH_UP 으로 남긴다', async () => {
    await pc('노트북')
    expect(await runExportCatchUp(nextMonth9)).toEqual({ period: P0, created: true })
    expect((await prisma.exportSnapshot.findUniqueOrThrow({ where: { period: P0 } })).origin).toBe('CATCH_UP')
    expect(await runExportCatchUp(nextMonth9)).toEqual({ period: P0, created: false })
  })

  it('09:20 에 실패하면 조용히 다음 재시도, 09:30 도 실패하면 알림', async () => {
    fault.costs = true
    await expect(runMonthlyExport(new Date(nextMonth9.getTime() + 20 * 60_000))).rejects.toThrow(/비용 읽기 실패/)
    expect(await prisma.notificationLog.count({ where: { kind: 'EXPORT_FAILED' } })).toBe(0)
    await expect(runMonthlyExport(new Date(nextMonth9.getTime() + 30 * 60_000))).rejects.toThrow(/비용 읽기 실패/)
    expect(await prisma.notificationLog.count({ where: { kind: 'EXPORT_FAILED' } })).toBe(1)
    const failed = await prisma.notificationLog.findFirstOrThrow({ where: { kind: 'EXPORT_FAILED' } })
    expect(`${failed.title}\n${failed.body}`).toContain(`${P0.replace('-', '/')} 월간 내보내기를 만들지 못했습니다`)
    expect(failed.body).toContain(`${P0.replace('-', '/')} 묶음을`)
    expect(await prisma.exportSnapshot.count()).toBe(0)
    expect(await prisma.storedFile.count()).toBe(0)
  })
})

describe('수동 생성과 권한', () => {
  it('아직 없는 지난달을 만든다 — 수동은 만든 사람이 남는다. 다시는 만들지 않는다', async () => {
    await pc('노트북')
    expect((await listExports(admin)).missing[0]).toBe(Pm1)
    const { id } = await createExport(admin, { period: Pm1 })
    const s = await prisma.exportSnapshot.findUniqueOrThrow({ where: { id } })
    expect([s.origin, s.generatedBy]).toEqual(['MANUAL', admin.userId])
    expect((await prisma.changeLog.findFirstOrThrow({ where: { type: 'EXPORT_CREATE' } })).actorId).toBe(admin.userId)
    await expect(createExport(admin, { period: Pm1 })).rejects.toThrow(Conflict)
    expect((await listExports(admin)).missing).not.toContain(Pm1)
  })

  it('이번 달·형식이 틀린 달은 만들 수 없다', async () => {
    await expect(createExport(admin, { period: P0 })).rejects.toThrow(Conflict)
    await expect(createExport(admin, { period: '2026-13' })).rejects.toThrow(Invalid)
  })

  it('일반 사용자에게는 내보내기가 없는 것과 같다 — 목록·생성·내려받기 모두 404', async () => {
    await pc('노트북')
    await runMonthlyExport(nextMonth9)
    const s = await prisma.exportSnapshot.findUniqueOrThrow({ where: { period: P0 } })
    await expect(listExports(user)).rejects.toThrow(NotFound)
    await expect(createExport(user, { period: Pm1 })).rejects.toThrow(NotFound)
    await expect(getExportFile(user, s.id)).rejects.toThrow(NotFound)
  })
})

describe('보관과 파기 — 5년 (03-flows 15)', () => {
  it('5년이 지나면 묶음과 파일을 지우고 EXPORT_PURGE 를 남긴다', async () => {
    await pc('노트북')
    await runMonthlyExport(nextMonth9)
    const s = await prisma.exportSnapshot.findUniqueOrThrow({ where: { period: P0 } })
    const later = (years: number, days: number) => new Date(s.generatedAt.getTime() + years * 365.25 * DAY + days * DAY)

    expect(await runExportCleanup(later(5, -2))).toEqual({ purged: 0 })
    expect(await runExportCleanup(later(5, 2))).toEqual({ purged: 1 })
    expect(await prisma.exportSnapshot.count()).toBe(0)
    expect(await prisma.storedFile.count({ where: { key: s.fileKey } })).toBe(0)
    const log = await prisma.changeLog.findFirstOrThrow({ where: { type: 'EXPORT_PURGE' } })
    expect([log.entityId, log.actorId, log.source]).toEqual([s.id, null, 'system'])
  })
})
