// 수집기. 이 컨테이너에서는 외부 네트워크로 나갈 수 없으므로 `fetch` 를 고정한다.
// 응답 모양은 실제로 받아 본 것(2026-11-06)과 같다 — 그래서 고정값이 진짜와 같다.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { prisma } from '@/core/infra/db'
import { collectOsEol, collectOsEolIfEmpty, listOsChoices } from '@/core/app/eol'
import { cleanDb } from '../db/clean'

function reply(body: unknown, ok = true) {
  return { ok, status: ok ? 200 : 500, json: async () => body } as Response
}

const WINDOWS = {
  schema_version: '1.2.1',
  result: {
    links: { releasePolicy: 'https://learn.microsoft.com/windows/release-health/' },
    releases: [
      { name: '11-26h2-e', label: '11 26H2 (E)', eolFrom: '2029-10-09' },
      { name: '11-26h2-w', label: '11 26H2 (W)', eolFrom: '2028-10-10' },
      { name: '10-22h2', label: '10 22H2', eolFrom: '2025-10-14' },
    ],
  },
}
const MACOS = {
  schema_version: '1.2.1',
  result: {
    links: { releasePolicy: 'https://support.apple.com/macos' },
    releases: [
      { name: '27', eolFrom: null },
      { name: '14', label: '14 Sonoma', eolFrom: '2026-09-14' },
    ],
  },
}

beforeEach(async () => { await cleanDb() })
afterEach(() => { vi.unstubAllGlobals() })

describe('collectOsEol', () => {
  it('받은 릴리스를 저장하고 종료일 미발표(null)는 null 로 저장한다(리뷰 R-373)', async () => {
    vi.stubGlobal('fetch', vi.fn(async (u: string) =>
      reply(u.includes('windows') ? WINDOWS : MACOS)))

    const r = await collectOsEol(['windows', 'macos'])
    expect(r.failed).toEqual([])
    expect(r.saved).toBe(5)   // windows 3 + macos 2 (27 은 eolFrom 이 null — 미발표로 저장)

    const rows = await prisma.osEol.findMany({
      select: { product: true, release: true, edition: true, eolDate: true, policyLink: true },
      orderBy: [{ product: 'asc' }, { release: 'asc' }, { edition: 'asc' }],
    })
    expect(rows.map((x) => `${x.product}/${x.release}/${x.edition}`)).toEqual([
      'macos/14/', 'macos/27/', 'windows/10-22h2/', 'windows/11-26h2/e', 'windows/11-26h2/w',
    ])
    expect(rows.find((x) => x.release === '27')!.eolDate).toBeNull()
    // 에디션만 다른 두 행이 각기 다른 날짜를 갖는다 — 이것이 edition 칸을 둔 이유다
    const e = rows.find((x) => x.edition === 'e')!
    const w = rows.find((x) => x.edition === 'w')!
    expect(e.eolDate!.toISOString().slice(0, 10)).toBe('2029-10-09')
    expect(w.eolDate!.toISOString().slice(0, 10)).toBe('2028-10-10')
    expect(e.policyLink).toMatch(/^https:\/\/learn\.microsoft\.com/)
  })

  it('두 번 돌려도 쌓이지 않고 덮지도 않는다', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => reply(WINDOWS)))
    await collectOsEol(['windows'])
    const first = await prisma.osEol.findMany({ select: { id: true, fetchedAt: true } })

    const second = await collectOsEol(['windows'])
    expect(second.saved).toBe(0)
    const after = await prisma.osEol.findMany({ select: { id: true, fetchedAt: true } })
    expect(after).toHaveLength(first.length)
    // 한 번 적용한 종료일이 바뀌면 그 날짜로 세운 예산을 소명할 수 없다
    expect(after.map((x) => x.id).sort()).toEqual(first.map((x) => x.id).sort())
  })

  it('미발표였던 종료일이 발표되면 null 인 행만 채우고, 이미 저장된 날짜는 변경하지 않는다(리뷰 R-373)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => reply(MACOS)))
    await collectOsEol(['macos'])
    const before = await prisma.osEol.findMany({ select: { id: true, release: true, eolDate: true } })

    // 다음 달 응답 — 27 의 날짜가 발표되고, 14 의 날짜가 바뀌어 온다
    const NEXT = { ...MACOS, result: { ...MACOS.result, releases: [
      { name: '27', label: '27', eolFrom: '2029-09-15' },
      { name: '14', label: '14 Sonoma', eolFrom: '2026-11-30' },
    ] } }
    vi.stubGlobal('fetch', vi.fn(async () => reply(NEXT)))
    const r = await collectOsEol(['macos'])
    expect(r.saved).toBe(1)   // 새 행 0 + null 을 채운 1

    const after = await prisma.osEol.findMany({ select: { id: true, release: true, eolDate: true } })
    const day = (rel: string) => after.find((x) => x.release === rel)!.eolDate?.toISOString().slice(0, 10)
    expect(day('27')).toBe('2029-09-15')
    expect(day('14')).toBe('2026-09-14')   // 이미 저장된 날짜는 그대로
    expect(after.map((x) => x.id).sort()).toEqual(before.map((x) => x.id).sort())
  })

  it('스키마가 바뀌면 그 제품만 멈추고 나머지는 저장한다', async () => {
    vi.stubGlobal('fetch', vi.fn(async (u: string) =>
      reply(u.includes('windows') ? { ...WINDOWS, schema_version: '9.0.0' } : MACOS)))

    const r = await collectOsEol(['windows', 'macos'])
    expect(r.saved).toBe(2)
    expect(r.failed.map((f) => f.product)).toEqual(['windows'])
    expect(r.failed[0]!.why).toContain('9.0.0')
    // windows 행은 하나도 들어가지 않았다 — 조용히 빈 값을 넣지 않는다
    expect(await prisma.osEol.count({ where: { product: 'windows' } })).toBe(0)
  })

  it('스키마가 바뀌면 알림을 남긴다 — 코드를 고쳐야 하는 일이다', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => reply({ ...WINDOWS, schema_version: '9.0.0' })))
    await collectOsEol(['windows'])

    const n = await prisma.notificationLog.findMany({
      where: { kind: 'EOL_SCHEMA' }, select: { title: true, result: true },
    })
    expect(n).toHaveLength(1)
    expect(n[0]!.title).toContain('windows')
    expect(n[0]!.result).toBe('PENDING')
  })

  it('같은 날 두 번 실패해도 알림은 한 통이다', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => reply({ ...WINDOWS, schema_version: '9.0.0' })))
    await collectOsEol(['windows'])
    await collectOsEol(['windows'])
    expect(await prisma.notificationLog.count({ where: { kind: 'EOL_SCHEMA' } })).toBe(1)
  })

  it('하루는 한국 하루다 — 오전 9시를 사이에 둔 두 실패도 한 통이다 (R-6 나)', async () => {
    // UTC 로 자르던 동안 한국 08:30 과 10:00 의 실패가 UTC 날짜가 달라 두 통이 됐다.
    vi.stubGlobal('fetch', vi.fn(async () => reply({ ...WINDOWS, schema_version: '9.0.0' })))
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      vi.setSystemTime(new Date('2026-11-06T23:30:00Z'))   // 한국 11-07 08:30
      await collectOsEol(['windows'])
      vi.setSystemTime(new Date('2026-11-07T01:00:00Z'))   // 한국 11-07 10:00
      await collectOsEol(['windows'])
    } finally {
      vi.useRealTimers()
    }
    const n = await prisma.notificationLog.findMany({
      where: { kind: 'EOL_SCHEMA' }, select: { dedupeKey: true },
    })
    expect(n.map((x) => x.dedupeKey)).toEqual(['EOL_SCHEMA:windows:2026-11-07'])
  })

  it('HTTP 가 실패하면 그 제품만 실패로 남는다', async () => {
    vi.stubGlobal('fetch', vi.fn(async (u: string) =>
      u.includes('windows') ? reply({}, false) : reply(MACOS)))

    const r = await collectOsEol(['windows', 'macos'])
    expect(r.saved).toBe(2)   // macos 14 + 27(미발표)
    expect(r.failed[0]!.why).toContain('500')
    // HTTP 실패는 코드 문제가 아니라 일시적인 것이라 알림을 남기지 않는다
    expect(await prisma.notificationLog.count({ where: { kind: 'EOL_SCHEMA' } })).toBe(0)
  })

  it('받은 릴리스가 0건이면 실패로 본다 — 빈 응답을 성공으로 넘기지 않는다', async () => {
    vi.stubGlobal('fetch', vi.fn(async () =>
      reply({ schema_version: '1.2.1', result: { releases: [] } })))

    const r = await collectOsEol(['ubuntu'])
    expect(r.saved).toBe(0)
    expect(r.failed).toHaveLength(1)
  })
})

// 첫 수집과 선택지 — docs/flows/eol.md "첫 수집" · "OS 선택지", 03-decisions 13-450 · 리뷰 R-420. 외부에 연결하지 않는다(fetch 고정)
describe('첫 수집 · 선택지', () => {
  it('표가 비어 있으면 한 번 수집하고, 행이 있으면 수집하지 않는다', async () => {
    const f = vi.fn(async (u: string) => reply(u.includes('windows') ? WINDOWS : MACOS))
    vi.stubGlobal('fetch', f)
    const run = async () => { await collectOsEol(['windows', 'macos']) }
    expect(await collectOsEolIfEmpty(run)).toBe(true)
    expect(f).toHaveBeenCalledTimes(2)
    expect(f.mock.calls.every(([u]) => String(u).startsWith('https://endoflife.date/api/v1/products/'))).toBe(true)
    expect(await prisma.osEol.count()).toBe(5)
    expect(await collectOsEolIfEmpty(run)).toBe(false)
    expect(f).toHaveBeenCalledTimes(2)
  })

  it('선택지는 수집한 표에서 만든다 — 제품 순서 · 최신부터 · 버전별 에디션', async () => {
    vi.stubGlobal('fetch', vi.fn(async (u: string) => reply(u.includes('windows') ? WINDOWS : MACOS)))
    await collectOsEol(['windows', 'macos'])
    const c = await listOsChoices()
    expect(c.map((p) => p.product)).toEqual(['windows', 'macos'])
    expect(c[0]!.versions).toEqual([
      { release: '11-26h2', name: '11 26H2', editions: ['w', 'e'] },
      { release: '10-22h2', name: '10 22H2', editions: [] },
    ])
    expect(c[1]!.versions.map((v) => v.release)).toEqual(['27', '14'])
  })

  it('표가 비어 있으면 선택지도 비어 있다', async () => {
    expect(await listOsChoices()).toEqual([])
  })
})
