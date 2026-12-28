// PC 보안 상태 매일 수집(03-decisions 13-278 · 리뷰 R-231, 05-operations "외부 연동" · "스케줄 작업").
//
// 설치처 단말 관리 프로그램의 조회 API 에 **읽기 전용 자격**으로 접속해 기기 목록을 받고, 일련번호로 원장 자산과 맞춰
// `endpoint_status` 를 덮어쓰고 OS 칸을 갱신한다. 사람이 파일을 올리는 길은 없다.
//
// 자격(`INTUNE_CLIENT_SECRET` · `JAMF_CLIENT_SECRET` 등)은 `.env` 로만 읽는다. 로그 · 화면 · 오류 메시지 · 기록에 남기지 않는다(절대 규칙 9) —
// 실패는 까닭 코드(`CONFIG` · `AUTH` · `HTTP` · `NETWORK` · `PARSE`)로만 남긴다.

import { prisma } from '@/core/infra/db'
import { reposIn } from '@/core/infra/prisma/asset-repo'
import { log } from '@/core/infra/log'
import { kstToday, shiftDayYears, kstDayStart } from '@/core/domain/day'
import {
  EndpointParseError, isNoncompliant, osFieldsOf, parseIntunePage, parseJamfPage, parseUpgradePage, providerOf, upgradeMetricId,
  type EndpointDevice, type EndpointFailReason, type EndpointProvider, type EndpointUpgrade,
} from '@/core/domain/endpoint/parse'

/** 자산 이력 종류 — 수집이 OS · 암호화를 바꿨다(03-flows 6) */
export const ENDPOINT_EVENT = 'ENDPOINT_SYNC'

/** 요청 한 번 — 테스트가 응답을 흉내 낼 때 바꾼다(환율 `FxFetch` 와 같은 자리). 실패는 `EndpointHttpError` 로 */
export type EndpointFetch = (req: { url: string; method: 'GET' | 'POST'; headers: Record<string, string>; body?: string }) => Promise<unknown>

export class EndpointHttpError extends Error {
  constructor(readonly status: number) { super(`PC 관리 프로그램 응답 ${status}`) }
}

const realFetch: EndpointFetch = async (req) => {
  let res: Response
  try {
    // 리디렉션을 따르지 않는다 — 토큰을 든 요청이 다른 곳으로 가지 않게(메신저 발송과 같은 판단)
    res = await fetch(req.url, { method: req.method, headers: req.headers, body: req.body, redirect: 'error', signal: AbortSignal.timeout(30_000) })
  } catch {
    // fetch 의 오류에는 주소가 섞일 수 있다 — 원인을 넘기지 않는다
    throw new EndpointNetworkError()
  }
  if (!res.ok) throw new EndpointHttpError(res.status)
  return res.json()
}

class EndpointNetworkError extends Error {
  constructor() { super('PC 관리 프로그램에 닿지 못했다') }
}
class EndpointConfigError extends Error {
  constructor() { super('PC 관리 프로그램 설정 값이 비어 있다') }
}

/** 지금 설치처의 공급자 — 비었으면 연동 안 함 */
export function endpointProvider(): EndpointProvider | null {
  return providerOf(process.env.ENDPOINT_PROVIDER)
}

const env = (k: string): string => {
  const v = process.env[k]?.trim()
  if (!v) throw new EndpointConfigError()
  return v
}

/** 한 번의 수집에서 넘지 않는 쪽 수 — 응답이 다음 쪽을 끝없이 주어도 멈춘다(1000쪽 × 100대) */
const MAX_PAGES = 1000

/** 받은 기기 목록과, 업그레이드 가능 여부(Intune 만 — 받지 못한 날 · Jamf Pro 는 null) */
type Fetched = { devices: EndpointDevice[]; upgrades: EndpointUpgrade[] | null }

/**
 * Microsoft Intune — 앱 자격(client credentials)으로 Graph 토큰을 받아 managedDevices 를 쪽마다 읽고, 같은 토큰으로
 * 엔드포인트 분석의 업그레이드 가능 여부(13-366 ① · 리뷰 R-302)를 읽는다. 둘 다 GET 이고 권한은 `DeviceManagementManagedDevices.Read.All` 그대로
 */
async function fetchIntune(f: EndpointFetch): Promise<Fetched> {
  const tenant = env('INTUNE_TENANT_ID')
  const form = new URLSearchParams({
    client_id: env('INTUNE_CLIENT_ID'), client_secret: env('INTUNE_CLIENT_SECRET'),
    scope: 'https://graph.microsoft.com/.default', grant_type: 'client_credentials',
  })
  const tok = await f({
    url: `https://login.microsoftonline.com/${encodeURIComponent(tenant)}/oauth2/v2.0/token`, method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form.toString(),
  }).catch(asAuth)
  const token = (tok as { access_token?: unknown } | null)?.access_token
  if (typeof token !== 'string' || !token) throw new EndpointHttpError(401)
  const select = 'serialNumber,operatingSystem,osVersion,isEncrypted,complianceState,lastSyncDateTime'
  let url: string | null = `https://graph.microsoft.com/v1.0/deviceManagement/managedDevices?$select=${select}&$top=100`
  const out: EndpointDevice[] = []
  for (let i = 0; url && i < MAX_PAGES; i++) {
    // 다음 쪽 주소는 Graph 의 것만 따른다 — 응답이 다른 곳을 가리켜도 토큰을 보내지 않는다
    if (!url.startsWith('https://graph.microsoft.com/')) throw new EndpointParseError()
    const page = parseIntunePage(await f({ url, method: 'GET', headers: { authorization: `Bearer ${token}` } }))
    out.push(...page.devices)
    url = page.next
  }
  return { devices: out, upgrades: await fetchUpgrades(f, token) }
}

const UPGRADE_BASE = 'https://graph.microsoft.com/v1.0/deviceManagement/userExperienceAnalyticsWorkFromAnywhereMetrics'

/**
 * 업그레이드 가능 여부 — 지표 목록에서 id 를 얻고(`allDevices` [불확실 — 문서는 자리 표시만 보인다]) 그 지표의 기기를 쪽마다 읽는다.
 * **이 요청만 실패하면 null** — 보안 상태 수집은 그대로 성공으로 남기고 업그레이드 칸은 건드리지 않는다(13-366 ② "수집이 실패한 날은 판정 그대로").
 * 엔드포인트 분석을 켜지 않은 설치처는 목록이 비어 기기마다 값이 없다(모델 값으로 판정)
 */
async function fetchUpgrades(f: EndpointFetch, token: string): Promise<EndpointUpgrade[] | null> {
  const headers = { authorization: `Bearer ${token}` }
  try {
    const id = upgradeMetricId(await f({ url: UPGRADE_BASE, method: 'GET', headers }))
    if (!id) return []
    let url: string | null = `${UPGRADE_BASE}/${encodeURIComponent(id)}/metricDevices?$top=100`
    const out: EndpointUpgrade[] = []
    for (let i = 0; url && i < MAX_PAGES; i++) {
      if (!url.startsWith('https://graph.microsoft.com/')) throw new EndpointParseError()
      const page = parseUpgradePage(await f({ url, method: 'GET', headers }))
      out.push(...page.devices)
      url = page.next
    }
    return out
  } catch (e) {
    log.warn({ reason: reasonOf(e) }, 'PC 업그레이드 가능 여부 수집 실패 — 지난 값 유지')
    return null
  }
}

/** Jamf Pro — API 클라이언트 자격으로 토큰을 받아 computers-inventory 를 쪽마다 읽는다 */
async function fetchJamf(f: EndpointFetch): Promise<Fetched> {
  const base = env('JAMF_URL').replace(/\/+$/, '')
  if (!base.startsWith('https://')) throw new EndpointConfigError()
  const form = new URLSearchParams({ client_id: env('JAMF_CLIENT_ID'), client_secret: env('JAMF_CLIENT_SECRET'), grant_type: 'client_credentials' })
  const tok = await f({
    url: `${base}/api/oauth/token`, method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form.toString(),
  }).catch(asAuth)
  const token = (tok as { access_token?: unknown } | null)?.access_token
  if (typeof token !== 'string' || !token) throw new EndpointHttpError(401)
  const out: EndpointDevice[] = []
  const size = 100
  for (let page = 0; page < MAX_PAGES; page++) {
    const q = `section=GENERAL&section=HARDWARE&section=OPERATING_SYSTEM&section=DISK_ENCRYPTION&page=${page}&page-size=${size}`
    const r = parseJamfPage(await f({ url: `${base}/api/v4/computers-inventory?${q}`, method: 'GET', headers: { authorization: `Bearer ${token}` } }))
    out.push(...r.devices)
    if ((page + 1) * size >= r.total) break
  }
  return { devices: out, upgrades: null }
}

/** 토큰 요청의 400 · 401 은 자격 문제다 */
function asAuth(e: unknown): never {
  if (e instanceof EndpointHttpError && (e.status === 400 || e.status === 401 || e.status === 403)) throw new EndpointAuthError()
  throw e
}
class EndpointAuthError extends Error {
  constructor() { super('PC 관리 프로그램 자격이 거절되었다') }
}

function reasonOf(e: unknown): EndpointFailReason {
  if (e instanceof EndpointConfigError) return 'CONFIG'
  if (e instanceof EndpointAuthError) return 'AUTH'
  if (e instanceof EndpointHttpError) return e.status === 401 || e.status === 403 ? 'AUTH' : 'HTTP'
  if (e instanceof EndpointParseError) return 'PARSE'
  return 'NETWORK'
}

export type EndpointCollectResult =
  | { skipped: 'no-provider' }
  | { ok: true; devices: number; matched: number; changed: number; noncompliant: number; unmatched: number }
  | { ok: false; reason: EndpointFailReason }

/**
 * 매일 작업 `endpoint-collect`. 공급자가 없으면 아무것도 하지 않는다. 받은 기기를 일련번호로 맞춰 **한 트랜잭션에서**
 * 보안 상태 · OS 칸 · 자산 이력 · 실행 기록을 함께 쓴다(절대 규칙 6). 실패하면 실행 기록만 남기고 운영 경보 한 줄을 보낸다.
 */
export async function collectEndpoints(
  fetchFn: EndpointFetch = realFetch, alert: (text: string) => Promise<void> = defaultAlert, now = new Date(),
): Promise<EndpointCollectResult> {
  const provider = endpointProvider()
  if (!provider) return { skipped: 'no-provider' }

  let devices: EndpointDevice[]
  let upgrades: EndpointUpgrade[] | null
  try {
    ;({ devices, upgrades } = provider === 'INTUNE' ? await fetchIntune(fetchFn) : await fetchJamf(fetchFn))
  } catch (e) {
    const reason = reasonOf(e)
    await prisma.endpointCollectRun.create({ data: { provider, startedAt: now, ok: false, failReason: reason } })
    // 까닭 코드만 남긴다 — 오류 글에 주소 · 응답이 섞일 수 있다(규칙 9)
    log.warn({ provider, reason }, 'PC 보안 상태 수집 실패')
    await alert(`[K-ITAM] PC 보안 상태 수집 실패 — ${provider} · ${reason} · ${kstToday(now)}`).catch(() => {
      log.warn({ provider }, 'PC 보안 상태 수집 실패 경보를 보내지 못했다')
    })
    return { ok: false, reason }
  }

  // 같은 일련번호가 여럿이면 마지막 보고가 늦은 것 하나만(기기를 다시 등록하면 옛 기록이 남는다)
  const bySerial = new Map<string, EndpointDevice>()
  for (const d of devices) {
    const prev = bySerial.get(d.serial)
    if (!prev || (d.lastSeenAt ?? '') > (prev.lastSeenAt ?? '')) bySerial.set(d.serial, d)
  }
  // 업그레이드 값도 일련번호로 — 같은 일련번호가 여럿이면 값이 있는 쪽(capable · notCapable)을 앞세운다
  const upBySerial = new Map<string, EndpointUpgrade>()
  for (const u of upgrades ?? []) {
    const prev = upBySerial.get(u.serial)
    const known = (x: EndpointUpgrade) => x.eligibility === 'capable' || x.eligibility === 'notCapable'
    if (!prev || (!known(prev) && known(u))) upBySerial.set(u.serial, u)
  }

  const result = await prisma.$transaction(async (tx) => {
    const repos = reposIn(tx)
    const candidates = await tx.asset.findMany({
      where: { serial: { in: [...bySerial.keys()], mode: 'insensitive' }, opStatus: { not: 'DISPOSED' } },
      select: { id: true, serial: true, endpoint: { select: { encrypted: true } } },
    })
    let matched = 0
    let changed = 0
    let noncompliant = 0
    const seen = new Set<string>()
    for (const c of candidates) {
      const key = c.serial?.trim().toUpperCase()
      const d = key ? bySerial.get(key) : undefined
      if (!d || !key) continue
      seen.add(key)
      matched++
      if (isNoncompliant(d)) noncompliant++
      const data = {
        provider, osName: d.osName, osVersion: d.osVersion, encrypted: d.encrypted, compliant: d.compliant,
        lastSeenAt: d.lastSeenAt ? new Date(d.lastSeenAt) : null, collectedAt: now,
        // 업그레이드 세 칸 — 받은 날만 덮는다. 받지 못한 날(null)은 지난 값 그대로(13-366 ②). 목록에 없는 기기는 값 없음
        ...(upgrades === null ? {} : (() => {
          const u = upBySerial.get(key)
          return { upgradeEligibility: u?.eligibility ?? null, upgradeFailed: u?.failed ?? [], upgradeAt: u ? now : null }
        })()),
      }
      await tx.endpointStatus.upsert({ where: { assetId: c.id }, create: { assetId: c.id, ...data }, update: data })

      // OS 칸 · 암호화가 바뀌면 자산 이력에 이전 → 새(03-flows 6 `ENDPOINT_SYNC`). 모르는 OS 판은 원장 값을 그대로 둔다
      const before = await repos.asset.findById(c.id)
      if (!before) continue
      const os = osFieldsOf(d.osName, d.osVersion)
      const osChanged = os !== null && (os.osProduct !== before.osProduct || os.osRelease !== before.osRelease)
      const prevEnc = c.endpoint?.encrypted ?? null
      const encChanged = d.encrypted !== null && prevEnc !== d.encrypted
      if (!osChanged && !encChanged) continue
      changed++
      const after = osChanged ? { ...before, ...os } : before
      if (osChanged) await repos.asset.save(after)
      await repos.event.append({
        assetId: c.id, type: ENDPOINT_EVENT,
        before: { ...before, encrypted: prevEnc },
        after: { ...after, version: osChanged ? before.version + 1 : before.version, encrypted: d.encrypted ?? prevEnc },
        actorId: null, source: 'system',
      })
    }
    const unmatched = [...bySerial.keys()].filter((k) => !seen.has(k)).length
    const run = { devices: bySerial.size, matched, changed, noncompliant, unmatched }
    // 원장에 없는 기기는 건수만 — 일련번호 · 이름을 적지 않는다(13-278)
    await tx.endpointCollectRun.create({ data: { provider, startedAt: now, ok: true, ...run } })
    return run
  }, { timeout: 120_000 })
  return { ok: true, ...result }
}

async function defaultAlert(text: string): Promise<void> {
  const { postMessenger } = await import('@/core/app/notify')
  await postMessenger(text)
}

/** 수집 실행 기록의 보관 기간(05-operations "보관 기간 정리 작업") */
const RUN_RETAIN_YEARS = 1

/** `endpoint-run-cleanup` — 1년 지난 실행 기록을 지운다. 건수 · 까닭 코드뿐이라 지운 사실은 남기지 않는다 */
export async function purgeEndpointRuns(now = new Date()): Promise<{ deleted: number }> {
  const before = kstDayStart(shiftDayYears(kstToday(now), -RUN_RETAIN_YEARS))
  const r = await prisma.endpointCollectRun.deleteMany({ where: { startedAt: { lt: before } } })
  return { deleted: r.count }
}
