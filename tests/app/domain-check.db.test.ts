// 도메인 · 인증서 만료일 자동 확인(03-flows 33 · 03-decisions 13-283 · 리뷰 R-237). DB 를 쓰는 테스트다.
// 이 컨테이너에서는 바깥으로 나갈 수 없으므로 DNS · TLS · RDAP 응답을 고정한다. 이름 · 주소는 지어낸 값(example 계열)이다.
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb } from '@/tests/db/clean'
import { OLD_ADMIN, asCtx } from '@/tests/ctx'
import { checkDomains, type DomainNet } from '@/core/app/domain-check'
import { countDomainFailed, domainCheckOf, listDomainDue } from '@/core/app/domain-check/read'
import { RDAP_BOOTSTRAP_URL } from '@/core/domain/domain-check'
import { getAsset, listAssets, registerAsset, updateAsset } from '@/modules/lifecycle/service'

const tag = `dom-${Date.now().toString(36)}`
const admin = asCtx(`${tag}-admin`, OLD_ADMIN)
const blank = { serial: null, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null }
const NOW = new Date('2026-12-20T06:30:00+09:00')

const BOOT = { services: [[['example'], ['https://rdap.example/']], [['test'], ['https://rdap.test/v1/']]] }

/** 이름마다 주소 · 인증서 만료 · RDAP 만료를 정한 가짜 네트워크 */
function fakeNet(opt: {
  ips?: Record<string, string[]>; cert?: Record<string, string>; rdap?: Record<string, string | null>; bootFail?: boolean
} = {}) {
  const connected: string[] = []
  const asked: string[] = []
  const net: DomainNet = {
    resolve: vi.fn(async (host: string) => {
      const v = opt.ips?.[host]
      if (!v) throw new Error('NXDOMAIN')
      return v
    }),
    certValidTo: vi.fn(async (ip: string, host: string) => {
      connected.push(ip)
      const v = opt.cert?.[host]
      if (!v) throw new Error('refused')
      return v
    }),
    getJson: vi.fn(async (url: string) => {
      asked.push(url)
      if (url === RDAP_BOOTSTRAP_URL) {
        if (opt.bootFail) throw new Error('down')
        return BOOT
      }
      const name = decodeURIComponent(url.split('/domain/')[1] ?? '')
      if (!(name in (opt.rdap ?? {}))) return null
      const exp = opt.rdap![name]
      return { objectClassName: 'domain', ldhName: name, events: exp ? [{ eventAction: 'expiration', eventDate: exp }] : [] }
    }),
  }
  return { net, connected, asked }
}

async function domainClass() {
  const c = await prisma.classification.create({ data: { level: 1, name: '도메인', code: `D${Date.now().toString(36).slice(-3).toUpperCase()}` } })
  const defs = [
    ['registrar', '등록 기관', 'text'], ['domain_expires', '만료일', 'date'], ['auto_renew', '자동 갱신', 'boolean'],
    ['dns_provider', 'DNS 관리처', 'text'], ['ssl_expires', 'SSL 인증서 만료일', 'date'],
  ] as const
  for (const [i, [key, label, type]] of defs.entries()) await prisma.attrDef.create({ data: { classId: c.id, key, label, type, order: i } })
  return c
}

beforeEach(async () => {
  await cleanDb()
  await prisma.user.deleteMany({ where: { id: { startsWith: tag } } })
})
afterAll(async () => {
  await cleanDb()
  await prisma.user.deleteMany({ where: { id: { startsWith: tag } } })
  await prisma.$disconnect()
})

describe('checkDomains — 매일 확인', () => {
  it('자동 확인 기록이 있는 자산이 없으면 오늘 할 일 칸이 없다(null) — 0건과 나눈다(13-377 ② · 리뷰 430)', async () => {
    expect(await countDomainFailed()).toBeNull()
  })

  it('대상 분류가 없으면 아무것도 부르지 않는다', async () => {
    await registerAsset(admin, { name: 'shop.example', classId: null, attrs: {}, ...blank })
    const { net } = fakeNet()
    expect(await checkDomains(net, NOW)).toEqual({ assets: 0, changed: 0, failed: 0 })
    expect(net.resolve).not.toHaveBeenCalled()
  })

  it('읽은 날짜로 속성을 고치고 이력 DOMAIN_CHECK(수행자 "자동 확인") — 같으면 다시 남기지 않는다', async () => {
    const c = await domainClass()
    const { id } = await registerAsset(admin, { name: 'www.shop.example', classId: c.id, attrs: { auto_renew: true }, ...blank })
    const { net, connected, asked } = fakeNet({
      ips: { 'www.shop.example': ['93.184.216.34', '2606:4700::1'] },
      cert: { 'www.shop.example': 'Jan 10 12:00:00 2027 GMT' },
      rdap: { 'shop.example': '2027-01-05T00:00:00Z' },
    })
    expect(await checkDomains(net, NOW)).toEqual({ assets: 1, changed: 1, failed: 0 })
    // 푼 주소로 접속하고(다시 풀지 않음), 하위 이름은 RDAP 이 없어 한 칸 떼어 다시 조회
    expect(connected).toEqual(['93.184.216.34'])
    expect(asked).toEqual([RDAP_BOOTSTRAP_URL, 'https://rdap.example/domain/www.shop.example', 'https://rdap.example/domain/shop.example'])
    const a = await prisma.asset.findUniqueOrThrow({ where: { id } })
    expect(a.attrs).toMatchObject({ ssl_expires: '2027-01-10', domain_expires: '2027-01-05', auto_renew: true })
    const detail = await getAsset(admin, id)
    const ev = detail.events.find((e) => e.type === 'DOMAIN_CHECK')!
    expect([ev.actor, ev.source]).toEqual(['자동 확인', 'system'])
    expect(detail.domainCheck).toMatchObject({ auto: true, rdap: true, checkedDay: '2026-12-20', fail: null })

    // 이튿날 같은 값 — 이력을 더하지 않는다
    await checkDomains(net, new Date('2026-12-21T06:30:00+09:00'))
    expect(await prisma.assetEvent.count({ where: { assetId: id, type: 'DOMAIN_CHECK' } })).toBe(1)

    // 곧 만료 — 도메인 · 인증서 두 줄, 도메인 줄에 자동 갱신(30일 안)
    const due = await listDomainDue(admin, 30, NOW)
    expect(due.map((d) => [d.kind, d.on, d.autoRenew])).toEqual([['DOMAIN', '2027-01-05', true], ['CERT', '2027-01-10', false]])
  })

  it('사설 주소가 하나라도 섞이면 접속하지 않고 실패(PRIVATE) — 사흘째부터 태그 · 오늘 할 일 · 목록 필터', async () => {
    const c = await domainClass()
    const { id } = await registerAsset(admin, { name: 'intra.shop.example', classId: c.id, attrs: { ssl_expires: '2027-03-01' }, ...blank })
    const { net, connected } = fakeNet({ ips: { 'intra.shop.example': ['93.184.216.34', '10.0.0.5'] }, rdap: { 'shop.example': '2027-05-01T00:00:00Z' } })
    for (const d of ['2026-12-18', '2026-12-19']) await checkDomains(net, new Date(`${d}T06:30:00+09:00`))
    expect(connected).toEqual([])
    const row = await prisma.domainCheck.findUniqueOrThrow({ where: { assetId: id } })
    expect([row.failReason, row.failSince?.toISOString()]).toEqual(['PRIVATE', new Date('2026-12-18T06:30:00+09:00').toISOString()])
    // 둘째 날까지는 태그 없음
    expect((await domainCheckOf(id, c.id, new Date('2026-12-19T12:00:00+09:00')))!.fail).toBeNull()
    expect((await countDomainFailed(new Date('2026-12-19T12:00:00+09:00')))!.count).toBe(0)
    // 사흘째
    const third = new Date('2026-12-20T12:00:00+09:00')
    expect((await domainCheckOf(id, c.id, third))!.fail).toMatchObject({ days: 3, warn: false })
    expect(await countDomainFailed(third)).toEqual({ count: 1, warn: false })
    expect((await countDomainFailed(new Date('2026-12-26T12:00:00+09:00')))!.warn).toBe(true)
    // 인증서는 읽지 못해 비어 있고(등록 때 보낸 값은 켜짐이라 받지 않음), 도메인 만료일은 읽혔다
    const a = await prisma.asset.findUniqueOrThrow({ where: { id } })
    expect(a.attrs).not.toHaveProperty('ssl_expires')
    expect(a.attrs).toMatchObject({ domain_expires: '2027-05-01' })
    // 목록 필터 `domain=fail`
    const rows = await listAssets(admin, { domainFail: true })
    expect(rows.map((r) => r.id)).toEqual([id])

    // 하루라도 모두 성공하면 지운다
    const ok = fakeNet({ ips: { 'intra.shop.example': ['93.184.216.34'] }, cert: { 'intra.shop.example': 'Mar  1 00:00:00 2027 GMT' }, rdap: { 'shop.example': '2027-05-01T00:00:00Z' } })
    await checkDomains(ok.net, third)
    expect((await prisma.domainCheck.findUniqueOrThrow({ where: { assetId: id } })).failSince).toBeNull()
  })

  it('RDAP 없는 최상위 도메인 — 도메인 만료일은 직접 입력(실패 아님), 인증서는 자동', async () => {
    const c = await domainClass()
    const { id } = await registerAsset(admin, { name: 'shop.invalidtld', classId: c.id, attrs: {}, ...blank })
    const { net } = fakeNet({ ips: { 'shop.invalidtld': ['93.184.216.34'] }, cert: { 'shop.invalidtld': 'Feb  1 00:00:00 2027 GMT' } })
    expect(await checkDomains(net, NOW)).toEqual({ assets: 1, changed: 1, failed: 0 })
    const s = (await domainCheckOf(id, c.id, NOW))!
    expect([s.rdap, s.fail]).toEqual([false, null])
    // 사람이 적은 도메인 만료일은 저장되고, 인증서 날짜는 사람 값을 받지 않는다
    const before = await getAsset(admin, id)
    await updateAsset(admin, { id, version: before.version, name: before.name, classId: c.id, ...blank,
      attrs: { ...before.attrs, domain_expires: '2027-02-15', ssl_expires: '2099-01-01' } })
    const a = await prisma.asset.findUniqueOrThrow({ where: { id } })
    expect(a.attrs).toMatchObject({ domain_expires: '2027-02-15', ssl_expires: '2027-02-01' })
  })

  it('이름이 도메인 꼴이 아니면 NAME, 부트스트랩을 못 읽으면 RDAP 로 실패', async () => {
    const c = await domainClass()
    const x = await registerAsset(admin, { name: '회사 대표 도메인', classId: c.id, attrs: {}, ...blank })
    const y = await registerAsset(admin, { name: 'shop.example', classId: c.id, attrs: {}, ...blank })
    const { net } = fakeNet({ ips: { 'shop.example': ['93.184.216.34'] }, cert: { 'shop.example': 'Feb  1 00:00:00 2027 GMT' }, bootFail: true })
    expect(await checkDomains(net, NOW)).toMatchObject({ assets: 2, failed: 2 })
    const r = new Map((await prisma.domainCheck.findMany()).map((d) => [d.assetId, d.failReason]))
    expect([r.get(x.id), r.get(y.id)]).toEqual(['NAME', 'RDAP'])
  })
})

describe('켜고 끄기 — 등록 · 수정', () => {
  it('켜짐이면 화면을 거치지 않은 요청도 자동 칸을 바꾸지 못한다 · 끄면 입력 값을 받고 이력에 domainAuto', async () => {
    const c = await domainClass()
    // 등록에서 켜짐 — 보낸 날짜는 받지 않는다(확인 전)
    const { id } = await registerAsset(admin, { name: 'shop.example', classId: c.id, attrs: { ssl_expires: '2099-01-01' }, ...blank })
    expect((await prisma.asset.findUniqueOrThrow({ where: { id } })).attrs).not.toHaveProperty('ssl_expires')
    // 끈다 — 입력 값을 받는다
    let a = await getAsset(admin, id)
    await updateAsset(admin, { id, version: a.version, name: a.name, classId: c.id, ...blank, attrs: { ssl_expires: '2027-04-01' }, domainAuto: false })
    a = await getAsset(admin, id)
    expect([a.attrs?.ssl_expires, a.domainCheck?.auto]).toEqual(['2027-04-01', false])
    const ev = await prisma.assetEvent.findFirstOrThrow({ where: { assetId: id, type: 'ATTR_CHANGE' } })
    expect([(ev.before as { domainAuto: boolean }).domainAuto, (ev.after as { domainAuto: boolean }).domainAuto]).toEqual([true, false])
    // 끈 자산은 확인하지 않는다 — 직접 입력 날짜로 곧 만료에 든다
    const { net } = fakeNet()
    expect(await checkDomains(net, NOW)).toEqual({ assets: 0, changed: 0, failed: 0 })
    const due = await listDomainDue(admin, 400, NOW)
    expect(due.map((d) => [d.assetId, d.kind, d.on])).toEqual([[id, 'CERT', '2027-04-01']])
  })
})

describe('외부 공개 후보(03-flows 42 · 리뷰 R-271) — 확인한 이름이 가리키는 IP', () => {
  const setFeatures = (ids: string[]) =>
    prisma.appSetting.upsert({ where: { id: 1 }, create: { id: 1, featuresOn: ids }, update: { featuresOn: ids } })

  it('기능이 켜져 있으면 관리 IP 가 같은 서버를 후보로 올리고, 꺼져 있으면 올리지 않는다', async () => {
    const c = await domainClass()
    await registerAsset(admin, { name: 'www.shop.example', classId: c.id, attrs: {}, ...blank })
    const server = await prisma.asset.create({ data: { assetNo: `${tag}-SV`, name: '웹 서버', attrs: { mgmt_ip: '93.184.216.34' } as never } })
    const { net } = fakeNet({ ips: { 'www.shop.example': ['93.184.216.34'] }, cert: { 'www.shop.example': 'Jan 10 12:00:00 2027 GMT' } })

    await setFeatures(['monthly-export'])
    await checkDomains(net, NOW)
    expect(await prisma.publicCandidate.count()).toBe(0)

    await setFeatures(['monthly-export', 'public-servers'])
    await checkDomains(net, new Date('2026-12-21T06:30:00+09:00'))
    expect(await prisma.publicCandidate.findMany({ select: { assetId: true, ip: true, state: true } }))
      .toEqual([{ assetId: server.id, ip: '93.184.216.34', state: 'PENDING' }])
  })
})
