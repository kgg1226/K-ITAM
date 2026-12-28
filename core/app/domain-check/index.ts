// 도메인 · 인증서 만료일 매일 자동 확인(03-flows 33 · 03-decisions 13-283 · 리뷰 R-237, 05-operations "스케줄 작업").
//
// 자산 이름(도메인)을 DNS 로 풀어 **모든 주소가 공인일 때만** 접속한다(서버 내부 요청 위조 방지). 인증서는 푼 주소 443 에 TLS 로 붙어
// 만료일만 읽고, 도메인은 IANA RDAP 부트스트랩이 가리키는 서버에서 `expiration` 을 읽는다. 자격이 필요 없는 공개 조회다.
// 실패는 사유 코드(`NAME` · `PRIVATE` · `DNS` · `TLS` · `RDAP` · `PARSE`)로만 남긴다 — 주소 · 응답을 로그에 적지 않는다(절대 규칙 9).
import { prisma } from '@/core/infra/db'
import { reposIn } from '@/core/infra/prisma/asset-repo'
import { log } from '@/core/infra/log'
import {
  DOMAIN_EVENT, DOMAIN_EXPIRES_KEY, DomainParseError, RDAP_BOOTSTRAP_URL, SSL_EXPIRES_KEY, allPublic, certDay, dayValue, hostnameOf, parentNames,
  rdapExpiration, rdapServerFor, type DomainFailReason,
} from '@/core/domain/domain-check'
import { domainClassKeys } from './read'
import { featuresNow } from '@/core/app/settings/features'
import { proposePublicCandidates } from '@/core/app/asset/public'

const TIMEOUT_MS = 10_000
const MAX_REDIRECTS = 3

/** 네트워크 세 가지 — 테스트가 흉내 낸다. 실패는 throw */
export type DomainNet = {
  /** 이름 → 모든 주소(IPv4 · IPv6) */
  resolve(host: string): Promise<string[]>
  /** 주소 443 에 TLS(SNI = host)로 붙어 받은 인증서의 valid_to */
  certValidTo(ip: string, host: string): Promise<string>
  /** https GET → JSON. 404 는 null */
  getJson(url: string): Promise<unknown>
}

class StepError extends Error {
  constructor(readonly reason: DomainFailReason) { super(reason) }
}

const realNet: DomainNet = {
  async resolve(host) {
    const { promises: dns } = await import('node:dns')
    const all = await dns.lookup(host, { all: true, verbatim: true })
    return all.map((a) => a.address)
  },
  async certValidTo(ip, host) {
    const tls = await import('node:tls')
    return new Promise<string>((resolve, reject) => {
      // 검증 실패여도 만료일은 읽는다(만료된 인증서를 알리는 기능이다). 본문은 보내지 않는다
      const sock = tls.connect({ host: ip, port: 443, servername: host, rejectUnauthorized: false, timeout: TIMEOUT_MS }, () => {
        const cert = sock.getPeerCertificate()
        sock.destroy()
        if (cert?.valid_to) resolve(cert.valid_to)
        else reject(new StepError('TLS'))
      })
      sock.on('timeout', () => { sock.destroy(); reject(new StepError('TLS')) })
      sock.on('error', () => reject(new StepError('TLS')))
    })
  },
  async getJson(url) {
    let at = url
    for (let i = 0; i <= MAX_REDIRECTS; i++) {
      if (!at.startsWith('https://')) throw new StepError('RDAP')
      let res: Response
      try {
        res = await fetch(at, { redirect: 'manual', headers: { accept: 'application/rdap+json, application/json' }, signal: AbortSignal.timeout(TIMEOUT_MS) })
      } catch {
        throw new StepError('RDAP')
      }
      if (res.status >= 300 && res.status < 400) {
        const next = res.headers.get('location')
        if (!next) throw new StepError('RDAP')
        at = new URL(next, at).toString()
        continue
      }
      if (res.status === 404) return null
      if (!res.ok) throw new StepError('RDAP')
      try { return await res.json() } catch { throw new StepError('PARSE') }
    }
    throw new StepError('RDAP')
  },
}

/** 자산 하나를 확인한 결과 — 읽은 값만 담는다(못 읽은 칸은 없음) */
export type DomainProbe = {
  values: Partial<Record<typeof SSL_EXPIRES_KEY | typeof DOMAIN_EXPIRES_KEY, string>>
  /** RDAP 서버가 있는 최상위 도메인인가. 부트스트랩을 못 읽었거나 도메인 칸이 없으면 null */
  rdap: boolean | null
  fail: DomainFailReason | null
  /** 이름을 풀어 얻은 공인 IP(인증서 확인을 한 자산만) — 외부 공개 후보(03-flows 42 · 리뷰 R-271). 원장 · 로그에는 남기지 않는다 */
  ips?: string[]
}

/** 네트워크만 — DB 를 만지지 않는다. 부트스트랩은 실행마다 한 번 읽어 넘긴다(못 읽었으면 undefined) */
export async function probeDomain(
  name: string, keys: ReadonlySet<string>, net: DomainNet, bootstrap: unknown | undefined,
): Promise<DomainProbe> {
  const host = hostnameOf(name)
  if (!host) return { values: {}, rdap: null, fail: 'NAME' }
  const values: DomainProbe['values'] = {}
  let fail: DomainFailReason | null = null
  let rdap: boolean | null = null
  let resolved: string[] | undefined

  if (keys.has(SSL_EXPIRES_KEY)) {
    try {
      let ips: string[]
      try { ips = await net.resolve(host) } catch { throw new StepError('DNS') }
      if (!allPublic(ips)) throw new StepError('PRIVATE')
      resolved = ips
      const day = certDay(await net.certValidTo(ips[0]!, host).catch(() => { throw new StepError('TLS') }))
      if (!day) throw new StepError('PARSE')
      values[SSL_EXPIRES_KEY] = day
    } catch (e) {
      fail = e instanceof StepError ? e.reason : 'TLS'
    }
  }

  if (keys.has(DOMAIN_EXPIRES_KEY)) {
    try {
      if (bootstrap === undefined) throw new StepError('RDAP')
      let server: string | null
      try { server = rdapServerFor(bootstrap, host) } catch { throw new StepError('PARSE') }
      rdap = server !== null
      if (server) {
        let day: string | null = null
        for (const n of parentNames(host)) {
          const json = await net.getJson(`${server}domain/${encodeURIComponent(n)}`)
          if (json === null) continue
          day = rdapExpiration(json)
          if (!day) throw new StepError('PARSE')
          break
        }
        if (!day) throw new StepError('RDAP')
        values[DOMAIN_EXPIRES_KEY] = day
      }
    } catch (e) {
      fail ??= e instanceof StepError ? e.reason : e instanceof DomainParseError ? 'PARSE' : 'RDAP'
    }
  }
  return { values, rdap, fail, ...(resolved ? { ips: resolved } : {}) }
}

/**
 * 확인 결과 하나를 원장에 — 자산 하나가 트랜잭션 하나다(절대 규칙 6). 읽은 날짜가 원장 값과 다르면 속성을 고치고
 * `DOMAIN_CHECK` 이력(source system, 수행자 없음 → 화면 "자동 확인")을 남긴다. 같으면 이력 없이 확인 시각만.
 * 그 사이 사람이 자동 확인을 껐으면 아무것도 쓰지 않는다.
 */
export async function applyDomainProbe(assetId: string, probe: DomainProbe, now = new Date()): Promise<{ changed: boolean } | null> {
  return prisma.$transaction(async (tx) => {
    const prev = await tx.domainCheck.findUnique({ where: { assetId } })
    if (prev && !prev.auto) return null
    const repos = reposIn(tx)
    const before = await repos.asset.findById(assetId)
    if (!before) return null
    const attrs = { ...before.attrs }
    let changed = false
    for (const [k, v] of Object.entries(probe.values)) {
      // RDAP 없는 도메인 만료일은 사람이 적는다 — 그 칸은 손대지 않는다(probe 가 값을 내지 않음)
      if (v && dayValue(attrs[k]) !== v) { attrs[k] = v; changed = true }
    }
    if (changed) {
      const after = { ...before, attrs }
      await repos.asset.save(after)
      await repos.event.append({
        assetId, type: DOMAIN_EVENT, before, after: { ...after, version: before.version + 1 }, actorId: null, source: 'system',
      })
    }
    const ok = probe.fail === null
    const data = {
      rdap: probe.rdap ?? prev?.rdap ?? null,
      checkedAt: now,
      okAt: ok ? now : prev?.okAt ?? null,
      failSince: ok ? null : prev?.failSince ?? now,
      failReason: ok ? null : probe.fail,
    }
    await tx.domainCheck.upsert({ where: { assetId }, create: { assetId, auto: true, ...data }, update: data })
    return { changed }
  })
}

export type DomainCheckResult = { assets: number; changed: number; failed: number }

/** 매일 작업 `domain-check`(06:30). 대상 분류가 없으면 아무것도 하지 않는다 */
export async function checkDomains(net: DomainNet = realNet, now = new Date()): Promise<DomainCheckResult> {
  const classes = await domainClassKeys()
  if (classes.size === 0) return { assets: 0, changed: 0, failed: 0 }
  const assets = await prisma.asset.findMany({
    where: { classId: { in: [...classes.keys()] }, opStatus: { not: 'DISPOSED' }, OR: [{ domainCheck: null }, { domainCheck: { auto: true } }] },
    select: { id: true, name: true, classId: true },
    orderBy: { id: 'asc' },
  })
  if (assets.length === 0) return { assets: 0, changed: 0, failed: 0 }
  const keysOf = (classId: string | null) => classes.get(classId ?? '') ?? new Set<string>()
  const needsRdap = assets.some((a) => keysOf(a.classId).has(DOMAIN_EXPIRES_KEY))
  const bootstrap = needsRdap ? await net.getJson(RDAP_BOOTSTRAP_URL).catch(() => undefined) ?? undefined : undefined
  let changed = 0
  let failed = 0
  const seen = new Set<string>()
  for (const a of assets) {
    const probe = await probeDomain(a.name, keysOf(a.classId), net, bootstrap)
    for (const ip of probe.ips ?? []) seen.add(ip)
    try {
      const r = await applyDomainProbe(a.id, probe, now)
      if (r?.changed) changed++
      if (r && probe.fail) failed++
    } catch {
      // 그 사이 사람이 고쳐 판이 어긋났으면 이 자산은 내일 다시 본다
      log.warn({ assetId: a.id }, '도메인 자동 확인 결과를 쓰지 못했다')
    }
  }
  if (failed > 0) log.info({ assets: assets.length, failed }, '도메인 자동 확인 실패가 있다')
  // 외부 공개 후보(03-flows 42 · 리뷰 R-271) — 기능이 켜졌을 때만. 실패해도 만료일 확인 결과는 그대로다
  if (seen.size > 0 && (await featuresNow()).has('public-servers')) {
    await proposePublicCandidates(seen, now).catch(() => log.warn({ ips: seen.size }, '외부 공개 후보를 등록하지 못했다'))
  }
  return { assets: assets.length, changed, failed }
}
