// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
// 테스트는 층 검사의 예외라 다른 모듈의 service 를 직접 불러 밑자료를 만든다.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb as clean } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { kstToday } from '@/core/domain/day'
import { Invalid, NeedsConfirm, NotFound } from '@/core/domain/errors'
import { registerAsset, updateAsset } from '@/modules/lifecycle/service'
import { buildOsChoices, openOs, osSubmit, withDetail } from '@/core/domain/os-choice'
import { confirmEol, getAssetEos, listEolAssets, listHwSupport, deleteHwSupport, upsertHwSupport } from '../service'
import { listEolDue } from '../reads'
import { OLD_ADMIN, asCtx, asUser } from '@/tests/ctx'

/**
 * 이력 기록을 일부러 실패시키는 스위치. 켜지 않으면 진짜 `writeChangeLog` 가 돈다.
 * 기록이 실패할 때 변경도 함께 되돌아가는지 보려면 기록 쪽을 깨뜨려야 한다(05-test).
 */
const logFault = vi.hoisted(() => ({ on: false }))
vi.mock('@/core/app/record/change-log', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/core/app/record/change-log')>()
  return {
    ...real,
    writeChangeLog: async (...args: Parameters<typeof real.writeChangeLog>) => {
      if (logFault.on) throw new Error('이력 기록 실패 (테스트가 일부러 냄)')
      return real.writeChangeLog(...args)
    },
  }
})
afterEach(() => { logFault.on = false })

const admin: Ctx = asCtx('u-admin', OLD_ADMIN)
const user: Ctx = asUser('u-user')

function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00.000Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
const T = kstToday()
const PAST = addDays(T, -30)
const FUTURE = addDays(T, 365)

beforeEach(clean)
afterAll(async () => { await clean(); await prisma.$disconnect() })

/** OS 가 적힌 자산. 판정은 이 세 칸으로 돈다. */
async function pc(over: {
  model?: string | null
  osProduct?: string
  osRelease?: string
  osEdition?: string
  name?: string
} = {}) {
  return registerAsset(admin, {
    name: over.name ?? '노트북',
    serial: null, classId: null, attrs: {},
    model: over.model ?? 'Nova T14',
    osProduct: over.osProduct ?? 'windows',
    osRelease: over.osRelease ?? '10-22h2',
    osEdition: over.osEdition ?? '',
    warrantyUntil: null, eolUntil: null,
  })
}

async function eolRow(o: {
  product?: string; release?: string; edition?: string; label?: string; eolDate: string
}) {
  return prisma.osEol.create({
    data: {
      product: o.product ?? 'windows',
      release: o.release ?? '10-22h2',
      edition: o.edition ?? '',
      label: o.label ?? '10 22H2',
      eolDate: new Date(`${o.eolDate}T00:00:00Z`),
      policyLink: 'https://learn.microsoft.com/windows/release-health/',
    },
  })
}

describe('판정 네 갈래', () => {
  it('수집분이 없으면 목록에 오르지 않는다 — 모르는 것을 종료로 보지 않는다', async () => {
    await pc()
    const { rows, summary } = await listEolAssets(admin)
    expect(rows).toEqual([])
    expect(summary.fetchedOn).toBeNull()
  })

  it('아직 지원 중이면 오르지 않는다', async () => {
    await pc()
    await eolRow({ eolDate: FUTURE })
    expect((await listEolAssets(admin)).rows).toEqual([])
  })

  it('모델이 hw_support 에 없으면 판정 보류다 — 교체로 떨어지지 않는다', async () => {
    await pc()
    await eolRow({ eolDate: PAST })
    const { rows, summary } = await listEolAssets(admin)
    expect(rows).toHaveLength(1)
    expect(rows[0]!.verdict).toBe('HOLD')
    expect(rows[0]!.maxOs).toBeNull()
    expect(summary.hold).toBe(1)
    expect(summary.replace).toBe(0)
  })

  it('상위 OS 가 지원 중이면 업그레이드다', async () => {
    await pc()
    await eolRow({ eolDate: PAST })
    await eolRow({ release: '11-24h2', edition: 'w', label: '11 24H2 (W)', eolDate: FUTURE })
    await upsertHwSupport(admin, { model: 'Nova T14', maxOs: 'windows 11-24h2' })

    const { rows, summary } = await listEolAssets(admin)
    expect(rows[0]!.verdict).toBe('UPGRADE')
    expect(rows[0]!.maxOs).toBe('Windows 11 24H2')
    expect(summary.upgrade).toBe(1)
  })

  it('상위 OS 도 끝났으면 기기 교체다', async () => {
    await pc()
    await eolRow({ eolDate: PAST })
    await eolRow({ release: '11-21h2', edition: 'w', eolDate: addDays(T, -1) })
    await upsertHwSupport(admin, { model: 'Nova T14', maxOs: 'windows 11-21h2' })

    const { rows, summary } = await listEolAssets(admin)
    expect(rows[0]!.verdict).toBe('REPLACE')
    expect(summary.replace).toBe(1)
  })

  it('상위 OS 가 미수집이면 업그레이드로 본다 — 수집 공백으로 예산을 잡지 않는다', async () => {
    await pc()
    await eolRow({ eolDate: PAST })
    await upsertHwSupport(admin, { model: 'Nova T14', maxOs: 'windows 11-26h2' })
    expect((await listEolAssets(admin)).rows[0]!.verdict).toBe('UPGRADE')
  })

  it('지난 날을 센다', async () => {
    await pc()
    await eolRow({ eolDate: addDays(T, -10) })
    expect((await listEolAssets(admin)).rows[0]!.daysPast).toBe(10)
  })
})

describe('입력한 표기의 대조(flows/eol, 13-417 · 리뷰 R-372)', () => {
  // 2026/10/13 에 끝난 Windows 11 24H2 — Home · Pro(w) 는 끝났고 Enterprise(e) 는 2027/10/12 까지다
  async function win1124h2() {
    await eolRow({ release: '11-24h2', edition: 'w', label: '11 24H2 (W)', eolDate: '2026-10-13' })
    await eolRow({ release: '11-24h2', edition: 'e', label: '11 24H2 (E)', eolDate: '2027-10-12' })
  }

  it('"pro" 로 등록한 Windows 11 24H2 가 목록에 표시된다 — 저장된 값은 그대로', async () => {
    const a = await pc({ osRelease: '11-24h2', osEdition: 'pro' })
    await win1124h2()
    const { rows, summary } = await listEolAssets(admin)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      assetId: a.id, eolDate: '2026-10-13', osLabel: 'Windows 11 24H2', osEditionKind: 'w', editionGuessed: false,
      osProduct: 'windows', osRelease: '11-24h2', osEdition: 'pro',
    })
    expect(summary.notCollected).toBe(0)
    const stored = await prisma.asset.findUniqueOrThrow({ where: { id: a.id }, select: { osProduct: true, osRelease: true, osEdition: true } })
    expect(stored).toEqual({ osProduct: 'windows', osRelease: '11-24h2', osEdition: 'pro' })
  })

  it('대소문자 · 공백 · 제품 칸의 버전이 달라도 같은 릴리스로 본다 — 상세 · 즉시 내보내기도 같은 날', async () => {
    const a = await pc({ osProduct: 'Windows 11', osRelease: '24H2', osEdition: 'Pro' })
    const b = await pc({ osProduct: 'Windows', osRelease: '11 24H2', osEdition: '' })
    await win1124h2()
    const { rows } = await listEolAssets(admin)
    expect(rows.map((r) => [r.assetId, r.eolDate, r.editionGuessed]).sort()).toEqual(
      [[a.id, '2026-10-13', false], [b.id, '2026-10-13', true]].sort(),
    )
    expect(await getAssetEos(admin, a.id)).toEqual({ state: 'FOUND', eolDate: '2026-10-13', editionGuessed: false })
  })

  it('에디션 구분이 없는 릴리스는 적은 에디션을 무시한다(Windows 10 22H2 · pro)', async () => {
    await pc({ osRelease: '10-22h2', osEdition: 'pro' })
    await eolRow({ eolDate: '2025-10-14' })
    const { rows } = await listEolAssets(admin)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ osLabel: 'Windows 10 22H2', osEditionKind: null, editionGuessed: false })
  })

  it('상위 OS 를 "windows 11 23h2" 로 적어도 교체로 판정한다', async () => {
    await pc({ osRelease: '10-22h2' })
    await eolRow({ eolDate: '2025-10-14' })
    await eolRow({ release: '11-23h2', edition: 'w', label: '11 23H2 (W)', eolDate: '2025-11-11' })
    await eolRow({ release: '11-23h2', edition: 'e', label: '11 23H2 (E)', eolDate: '2026-11-10' })
    await upsertHwSupport(admin, { model: 'Nova T14', maxOs: 'windows 11 23h2' })
    const { rows } = await listEolAssets(admin)
    expect(rows[0]).toMatchObject({ verdict: 'REPLACE', maxOs: 'Windows 11 23H2' })
    // 저장된 값은 입력한 그대로다
    expect((await listHwSupport(admin))[0]!.maxOs).toBe('windows 11 23h2')
  })

  it('macOS 는 주 버전으로 보고 별칭은 따로 준다', async () => {
    await pc({ osProduct: 'macOS', osRelease: '14.6', osEdition: '', model: 'Mac A' })
    await eolRow({ product: 'macos', release: '14', label: '14 Sonoma', eolDate: '2026-09-14' })
    const { rows } = await listEolAssets(admin)
    expect(rows[0]).toMatchObject({ osLabel: 'macOS 14', osAlias: 'Sonoma', osEditionKind: null })
  })
})

describe('종료일 미발표 릴리스(13-417 ④ · 리뷰 R-373)', () => {
  it('macOS 26 자산은 조치 없음이고 "수집 범위 밖" 건수에서 제외된다 — 수집하지 않은 릴리스만 센다', async () => {
    const a = await pc({ osProduct: 'macos', osRelease: '26', model: 'Mac Air' })
    await pc({ osProduct: 'macos', osRelease: '99', model: 'Mac Air' })
    await prisma.osEol.create({ data: { product: 'macos', release: '26', edition: '', label: '26 Tahoe', eolDate: null } })
    await eolRow({ product: 'macos', release: '14', label: '14 Sonoma', eolDate: PAST })
    const { rows, summary } = await listEolAssets(admin)
    expect(rows).toEqual([])
    expect(summary.notCollected).toBe(1)   // 99 만 — 26 은 지원 중
    expect(await getAssetEos(admin, a.id)).toEqual({ state: 'UNANNOUNCED', eolDate: null, editionGuessed: false })
  })

  it('상위 OS 가 미발표 릴리스면 올릴 수 있다고 본다', async () => {
    await pc({ osProduct: 'macos', osRelease: '14', model: 'Mac Air' })
    await eolRow({ product: 'macos', release: '14', label: '14 Sonoma', eolDate: PAST })
    await prisma.osEol.create({ data: { product: 'macos', release: '26', edition: '', label: '26 Tahoe', eolDate: null } })
    await upsertHwSupport(admin, { model: 'Mac Air', maxOs: 'macos 26' })
    expect((await listEolAssets(admin)).rows[0]).toMatchObject({ verdict: 'UPGRADE', maxOs: 'macOS 26' })
  })
})

describe('에디션', () => {
  it('에디션이 비면 그 릴리스의 가장 이른 종료일을 쓰고 표시한다', async () => {
    await pc({ osRelease: '11-26h2', osEdition: '' })
    await eolRow({ release: '11-26h2', edition: 'e', label: '11 26H2 (E)', eolDate: FUTURE })
    await eolRow({ release: '11-26h2', edition: 'w', label: '11 26H2 (W)', eolDate: PAST })

    const { rows } = await listEolAssets(admin)
    expect(rows).toHaveLength(1)
    // 가장 이른 것(지난 것)을 썼으므로 목록에 올라왔다 — 늦게 경고하지 않는다
    expect(rows[0]!.eolDate).toBe(PAST)
    expect(rows[0]!.editionGuessed).toBe(true)
    expect(rows[0]!.osLabel).toBe('Windows 11 26H2')
    // 미확인이면 에디션 보조 글자 대신 "에디션 미확인" 태그(screens/eol "OS 표기")
    expect(rows[0]!.osEditionKind).toBeNull()
  })

  it('에디션이 적혀 있으면 그 갈래만 본다', async () => {
    await pc({ osRelease: '11-26h2', osEdition: 'e' })
    await eolRow({ release: '11-26h2', edition: 'e', eolDate: FUTURE })
    await eolRow({ release: '11-26h2', edition: 'w', eolDate: PAST })
    // e 는 아직 지원 중이므로 오르지 않는다
    expect((await listEolAssets(admin)).rows).toEqual([])
  })

  it('적힌 에디션이 수집분에 없으면 오르지 않는다 — 다른 에디션 날짜를 끌어다 쓰지 않는다', async () => {
    await pc({ osRelease: '11-24h2', osEdition: 'e-lts' })
    await eolRow({ release: '11-24h2', edition: 'e', eolDate: PAST })
    expect((await listEolAssets(admin)).rows).toEqual([])
  })

  it('갈래가 하나뿐이면 추측 표시를 하지 않는다', async () => {
    await pc()
    await eolRow({ eolDate: PAST })
    expect((await listEolAssets(admin)).rows[0]!.editionGuessed).toBe(false)
  })
})

describe('확인 기록', () => {
  it('확인하면 판정·시각이 남는다', async () => {
    const a = await pc()
    await eolRow({ eolDate: PAST })
    await eolRow({ release: '11-24h2', edition: 'w', eolDate: FUTURE })
    await upsertHwSupport(admin, { model: 'Nova T14', maxOs: 'windows 11-24h2' })

    await confirmEol(admin, { assetId: a.id, note: '제조사 문서 확인' })
    const { rows } = await listEolAssets(admin)
    expect(rows[0]!.confirmedAt).not.toBeNull()
    expect(rows[0]!.needsRecheck).toBe(false)

    // 판정은 서버가 다시 계산해 적는다 — 화면이 보낸 값을 믿지 않는다
    const saved = await prisma.eolReview.findFirstOrThrow()
    expect(saved.verdict).toBe('UPGRADE')
    expect(saved.osRelease).toBe('10-22h2')
    expect(saved.note).toBe('제조사 문서 확인')
  })

  it('확인은 eol_review 한 줄이 이력이다 — change_log 를 따로 남기지 않는다 (03-service)', async () => {
    const a = await pc()
    await eolRow({ eolDate: PAST })
    await eolRow({ release: '11-24h2', edition: 'w', eolDate: FUTURE })
    await upsertHwSupport(admin, { model: 'Nova T14', maxOs: 'windows 11-24h2' })
    const logsBefore = await prisma.changeLog.count()

    await confirmEol(admin, { assetId: a.id })
    expect(await prisma.eolReview.count()).toBe(1)
    expect(await prisma.changeLog.count()).toBe(logsBefore)
  })

  it('OS 가 바뀌면 확인이 무효가 되어 재확인 필요가 된다', async () => {
    const a = await pc()
    await eolRow({ eolDate: PAST })
    await eolRow({ release: '11-24h2', edition: 'w', eolDate: FUTURE })
    await upsertHwSupport(admin, { model: 'Nova T14', maxOs: 'windows 11-24h2' })
    await confirmEol(admin, { assetId: a.id })

    // 같은 제품의 다른 릴리스로 올렸고 그것도 종료된 상태
    await prisma.asset.update({ where: { id: a.id }, data: { osRelease: '10-21h1' } })
    await eolRow({ release: '10-21h1', eolDate: PAST })

    const { rows } = await listEolAssets(admin)
    expect(rows[0]!.confirmedAt).toBeNull()
    expect(rows[0]!.needsRecheck).toBe(true)
  })

  // flows/eol "OS 를 변경하지 않은 저장"(13-450 · 리뷰 R-420) — 수정 화면이 선택지로 열어도 OS 를 변경하지 않으면 저장된 글자를 보낸다
  it('OS 를 변경하지 않은 수정은 저장된 글자와 확인 기록을 유지한다', async () => {
    const a = await pc({ osProduct: 'Windows', osRelease: '10 22H2', osEdition: 'Pro' })
    await eolRow({ eolDate: PAST })
    await eolRow({ release: '11-24h2', edition: 'w', eolDate: FUTURE })
    await upsertHwSupport(admin, { model: 'Nova T14', maxOs: 'windows 11-24h2' })
    await confirmEol(admin, { assetId: a.id })

    const choices = buildOsChoices(await prisma.osEol.findMany({ select: { product: true, release: true, edition: true } }))
    const stored = { osProduct: 'Windows', osRelease: '10 22H2', osEdition: 'Pro' }
    const opened = openOs(choices, stored)
    expect(opened).toMatchObject({ mode: 'pick', product: 'windows', release: '10-22h2' })
    // 이름만 변경 — 상세 버전을 입력해도 같은 버전이면 OS 는 변경되지 않은 것이다
    const now = withDetail(choices, opened, '19045.5011')
    const cur = await prisma.asset.findUniqueOrThrow({ where: { id: a.id }, select: { version: true } })
    await updateAsset(admin, {
      id: a.id, version: cur.version, name: '노트북 변경', serial: null, classId: null, attrs: {}, model: 'Nova T14',
      ...osSubmit(opened, now, stored), warrantyUntil: null, eolUntil: null,
    })

    const saved = await prisma.asset.findUniqueOrThrow({ where: { id: a.id }, select: { osProduct: true, osRelease: true, osEdition: true } })
    expect(saved).toEqual(stored)
    const { rows } = await listEolAssets(admin)
    expect(rows[0]!.confirmedAt).not.toBeNull()
    expect(rows[0]!.needsRecheck).toBe(false)
  })

  it('판정 보류는 확인할 수 없다 — 상위 OS 를 먼저 등록해야 한다', async () => {
    const a = await pc()
    await eolRow({ eolDate: PAST })
    await expect(confirmEol(admin, { assetId: a.id })).rejects.toThrow(Invalid)
  })

  it('목록에 없는 자산은 확인할 수 없다', async () => {
    const a = await pc()
    await expect(confirmEol(admin, { assetId: a.id })).rejects.toThrow(NotFound)
  })

  it('일반 사용자는 확인할 수 없고 404 를 받는다 — 403 이면 기능 존재가 드러난다', async () => {
    const a = await pc()
    await eolRow({ eolDate: PAST })
    await expect(confirmEol(user, { assetId: a.id })).rejects.toThrow(NotFound)
  })
})

describe('하드웨어 상위 OS 지원', () => {
  it('등록하고 같은 모델이면 덮어쓴다', async () => {
    await upsertHwSupport(admin, { model: 'Nova T14', maxOs: 'windows 11-24h2' })
    await upsertHwSupport(admin, { model: 'Nova T14', maxOs: 'windows 11-26h2' })
    const rows = await listHwSupport(admin)
    expect(rows).toHaveLength(1)
    expect(rows[0]!.maxOs).toBe('windows 11-26h2')
  })

  it('제품과 릴리스를 함께 적지 않으면 막는다', async () => {
    for (const bad of ['windows', '', '  ']) {
      await expect(upsertHwSupport(admin, { model: 'M', maxOs: bad })).rejects.toThrow(Invalid)
    }
    // 직접 입력한 값의 오류 문장(screens/eol "설치 가능한 최신 OS 의 선택", 13-450 · 리뷰 R-420)
    await expect(upsertHwSupport(admin, { model: 'M', maxOs: 'windows' })).rejects.toThrow('설치 가능한 최신 OS와 버전을 각각 입력하십시오. 예: Windows, 11 24H2')
  })

  it('모델명이 비면 막는다', async () => {
    await expect(upsertHwSupport(admin, { model: '  ', maxOs: 'macos 26' })).rejects.toThrow(Invalid)
  })

  it('삭제하면 판정이 보류로 돌아간다', async () => {
    await pc()
    await eolRow({ eolDate: PAST })
    await eolRow({ release: '11-24h2', edition: 'w', eolDate: FUTURE })
    const hw = await upsertHwSupport(admin, { model: 'Nova T14', maxOs: 'windows 11-24h2' })
    expect((await listEolAssets(admin)).rows[0]!.verdict).toBe('UPGRADE')

    await deleteHwSupport(admin, hw.id, { confirmed: true })
    expect((await listEolAssets(admin)).rows[0]!.verdict).toBe('HOLD')
  })

  it('일반 사용자는 등록·삭제가 404 다', async () => {
    const hw = await upsertHwSupport(admin, { model: 'M', maxOs: 'macos 26' })
    await expect(upsertHwSupport(user, { model: 'X', maxOs: 'macos 26' })).rejects.toThrow(NotFound)
    await expect(deleteHwSupport(user, hw.id)).rejects.toThrow(NotFound)
    // 조회는 전사 공개다
    expect(await listHwSupport(user)).toHaveLength(1)
  })
})

describe('하드웨어 상위 OS 지원 — 변경 이력 (절대 규칙 6)', () => {
  const logs = () =>
    prisma.changeLog.findMany({ where: { entity: 'hw_support' }, orderBy: { at: 'asc' } })

  it('상위 OS 지원 등록·수정·삭제가 change_log 에 남는다', async () => {
    const hw = await upsertHwSupport(admin, { model: 'Nova T14', maxOs: 'windows 11-24h2' })
    await upsertHwSupport(admin, { model: 'Nova T14', maxOs: 'windows 11-26h2' })
    await deleteHwSupport(admin, hw.id)

    const rows = await logs()
    expect(rows.map((r) => [r.type, r.action])).toEqual([
      ['HW_SUPPORT_CREATE', 'CREATE'],
      ['HW_SUPPORT_UPDATE', 'UPDATE'],
      ['HW_SUPPORT_DELETE', 'DELETE'],
    ])
    expect(rows.every((r) => r.entityId === hw.id)).toBe(true)
    expect(rows[1]!.label).toBe('Nova T14 → windows 11-26h2')
    expect((rows[1]!.before as { maxOs: string }).maxOs).toBe('windows 11-24h2')
    expect((rows[1]!.after as { maxOs: string }).maxOs).toBe('windows 11-26h2')
  })

  it('삭제 뒤에도 옛 maxOs 와 지운 사람을 읽을 수 있다 (R-2)', async () => {
    // 행이 사라지면 그 안의 updatedBy 도 사라진다. 이력이 유일한 근거다.
    const other: Ctx = asCtx('u-other-admin', OLD_ADMIN)
    const hw = await upsertHwSupport(admin, { model: 'Nova T14', maxOs: 'windows 11-24h2' })
    await deleteHwSupport(other, hw.id)

    expect(await prisma.hwSupport.count()).toBe(0)
    const del = (await logs()).find((r) => r.type === 'HW_SUPPORT_DELETE')!
    expect(del.actorId).toBe('u-other-admin')
    expect(del.before).toMatchObject({ model: 'Nova T14', maxOs: 'windows 11-24h2', updatedBy: 'u-admin' })
    expect(del.after).toBeNull()
  })

  it('기록이 실패하면 등록도 되돌아간다', async () => {
    logFault.on = true
    await expect(upsertHwSupport(admin, { model: 'Nova T14', maxOs: 'windows 11-24h2' }))
      .rejects.toThrow('이력 기록 실패')
    expect(await prisma.hwSupport.count()).toBe(0)
    expect(await logs()).toEqual([])
  })

  it('기록이 실패하면 수정도 되돌아간다', async () => {
    await upsertHwSupport(admin, { model: 'Nova T14', maxOs: 'windows 11-24h2' })
    logFault.on = true
    await expect(upsertHwSupport(admin, { model: 'Nova T14', maxOs: 'windows 11-26h2' }))
      .rejects.toThrow('이력 기록 실패')
    expect((await listHwSupport(admin))[0]!.maxOs).toBe('windows 11-24h2')
  })

  it('기록이 실패하면 삭제도 되돌아간다 — 판정이 흔적 없이 보류로 떨어지지 않는다', async () => {
    const hw = await upsertHwSupport(admin, { model: 'Nova T14', maxOs: 'windows 11-24h2' })
    logFault.on = true
    await expect(deleteHwSupport(admin, hw.id)).rejects.toThrow('이력 기록 실패')
    expect(await prisma.hwSupport.count()).toBe(1)
    expect((await logs()).map((r) => r.type)).toEqual(['HW_SUPPORT_CREATE'])
  })

  it('없는 행을 지우면 404 이고 이력이 남지 않는다', async () => {
    await expect(deleteHwSupport(admin, '00000000-0000-0000-0000-000000000000')).rejects.toThrow(NotFound)
    expect(await logs()).toEqual([])
  })
})

describe('reads — 만료 알림이 보는 창구', () => {
  it('업그레이드·교체만 올리고 보류는 뺀다', async () => {
    const a = await pc({ name: '보류될 것', model: '모르는 모델' })
    const b = await pc({ name: '업그레이드될 것', model: 'Nova T14' })
    await eolRow({ eolDate: PAST })
    await eolRow({ release: '11-24h2', edition: 'w', eolDate: FUTURE })
    await upsertHwSupport(admin, { model: 'Nova T14', maxOs: 'windows 11-24h2' })

    const due = await listEolDue(admin)
    expect(due.map((d) => d.assetId)).toEqual([b.id])
    expect(due[0]!.verdict).toBe('UPGRADE')
    expect(due[0]!.on).toBe(PAST)
    // 보류는 알림이 아니라 화면에서 등록을 유도할 일이다
    expect(due.find((d) => d.assetId === a.id)).toBeUndefined()
  })
})

describe('요약', () => {
  it('수집일과 상한을 함께 알린다', async () => {
    await pc()
    await eolRow({ eolDate: PAST })
    const { summary } = await listEolAssets(admin)
    expect(summary.fetchedOn).toBe(kstToday())
    expect(summary.total).toBe(1)
    expect(summary.shown).toBe(1)
  })

  it('수집일은 한국 날짜다 — 한국 01:00 수집분은 UTC 로는 전날이다 (R-8)', async () => {
    // 위 테스트는 지금 시각으로 수집하므로 한국 00~09시에만 이 결함을 잡았다.
    // 수집 시각을 그 시간대로 박아 두면 언제 돌려도 같은 것을 본다.
    await pc()
    await prisma.osEol.create({
      data: {
        product: 'windows', release: '10-22h2', edition: '', label: '10 22H2',
        eolDate: new Date(`${PAST}T00:00:00Z`), policyLink: null,
        fetchedAt: new Date('2026-11-06T16:00:00Z'),
      },
    })
    const { summary } = await listEolAssets(admin)
    expect(summary.fetchedOn).toBe('2026-11-07')
  })
})

describe('자산 상세 "끝나는 날" 의 보안 지원 종료 줄(13-97 · R-52)', () => {
  it('목록과 같은 날을 말한다 — 지난 날도, 남은 날도 날짜만 낸다', async () => {
    const past = await pc({ name: '지난 것' })
    const later = await pc({ name: '남은 것', osRelease: '11-24h2' })
    await eolRow({ eolDate: PAST })
    await eolRow({ release: '11-24h2', label: '11 24H2', eolDate: FUTURE })
    expect(await getAssetEos(user, past.id)).toEqual({ state: 'FOUND', eolDate: PAST, editionGuessed: false })
    expect(await getAssetEos(user, later.id)).toEqual({ state: 'FOUND', eolDate: FUTURE, editionGuessed: false })
    // 목록의 그 자산과 같은 날 — 상세와 목록이 다른 날을 말하지 않는다
    const row = (await listEolAssets(admin)).rows.find((r) => r.assetId === past.id)!
    expect(row.eolDate).toBe(PAST)
  })

  it('에디션이 비면 그 릴리스의 가장 이른 날 — "에디션 미확인" 을 붙인다', async () => {
    const a = await pc()
    await eolRow({ edition: 'e', eolDate: FUTURE })
    await eolRow({ edition: 'w', eolDate: PAST })
    expect(await getAssetEos(user, a.id)).toEqual({ state: 'FOUND', eolDate: PAST, editionGuessed: true })
  })

  it('OS 가 비었거나 종료일을 모으기 전이면 날짜 없이 까닭만', async () => {
    const noOs = await registerAsset(admin, {
      name: 'OS 없음', serial: null, classId: null, attrs: {}, model: null,
      osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null,
    })
    const notYet = await pc({ osRelease: '12-26h1' })
    expect(await getAssetEos(user, noOs.id)).toEqual({ state: 'NO_OS', eolDate: null, editionGuessed: false })
    expect(await getAssetEos(user, notYet.id)).toEqual({ state: 'NOT_COLLECTED', eolDate: null, editionGuessed: false })
  })

  it('없는 자산은 404 — 자산은 lifecycle 의 판정으로 읽는다', async () => {
    await expect(getAssetEos(user, '00000000-0000-4000-8000-000000000000')).rejects.toBeInstanceOf(NotFound)
  })
})

describe('상위 OS 삭제 확인 — 판정이 달라지는 자산이 있을 때만(confirm-0101, 03-decisions 13-431 · 리뷰 R-389)', () => {
  it('업그레이드 판정 자산이 있으면 확인 표시 없이는 409 와 영향 줄, 행은 그대로 — 확인하면 삭제하고 이력', async () => {
    await pc()
    await pc({ name: '노트북 2' })
    await eolRow({ eolDate: PAST })
    await eolRow({ release: '11-24h2', edition: 'w', eolDate: FUTURE })
    const hw = await upsertHwSupport(admin, { model: 'Nova T14', maxOs: 'windows 11-24h2' })

    const err = await deleteHwSupport(admin, hw.id).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(NeedsConfirm)
    expect((err as NeedsConfirm).lines).toEqual(['자산 2대가 "판정 보류"로 변경됩니다.'])
    expect(await prisma.hwSupport.count()).toBe(1)
    expect(await prisma.changeLog.count({ where: { type: 'HW_SUPPORT_DELETE' } })).toBe(0)

    await deleteHwSupport(admin, hw.id, { confirmed: true })
    expect(await prisma.hwSupport.count()).toBe(0)
    expect(await prisma.changeLog.count({ where: { type: 'HW_SUPPORT_DELETE' } })).toBe(1)
  })

  it('그 모델의 자산이 없으면 확인 없이 삭제한다', async () => {
    await pc({ model: 'Other X1' })
    await eolRow({ eolDate: PAST })
    const hw = await upsertHwSupport(admin, { model: 'Nova T14', maxOs: 'windows 11-24h2' })
    await deleteHwSupport(admin, hw.id)
    expect(await prisma.hwSupport.count()).toBe(0)
  })
})
