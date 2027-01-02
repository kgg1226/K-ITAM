// PC 보안 상태 매일 수집(03-decisions 13-278 · 리뷰 R-231, 05-operations "외부 연동" · "스케줄 작업").
//
// 설치처 단말 관리 프로그램의 조회 API 에 **읽기 전용 자격**으로 접속해 기기 목록을 받고, 일련번호로 원장 자산과 맞춰
// `endpoint_status` 를 덮어쓰고 OS 칸을 갱신한다. 사람이 파일을 올리는 길은 없다.
//
// 자격(`INTUNE_CLIENT_SECRET` · `JAMF_CLIENT_SECRET` 등)은 `.env` 에서 읽는다. Intune 은 `.env` 의 `INTUNE_*` 가 모두 비었으면 관리자 설정 ›
// 외부 연동 "Microsoft" 줄에 넣은 연결 정보를 쓴다(03-decisions 13-383 ③ · 리뷰 R-316 — 05-operations "Microsoft 연결 하나"의 순서).
// 자격은 로그 · 화면 · 오류 메시지 · 기록에 남기지 않는다(절대 규칙 9) —
// 실패는 까닭 코드(`CONFIG` · `AUTH` · `HTTP` · `NETWORK` · `PARSE`)로만 남긴다.

import { prisma } from '@/core/infra/db'
import { reposIn } from '@/core/infra/prisma/asset-repo'
import { log } from '@/core/infra/log'
import { openWorkspaceConn } from '@/core/app/workspace/connection'
import type { MsAppCreds } from '@/core/app/workspace/http'
import { kstToday, shiftDayYears, kstDayStart } from '@/core/domain/day'
import {
  EndpointParseError, isNoncompliant, osFieldsOf, parseIntunePage, parseJamfPage, parseUpgradePage, providerOf, upgradeMetricId,
  type EndpointDevice, type EndpointFailReason, type EndpointProvider, type EndpointUpgrade,
} from '@/core/domain/endpoint/parse'
import { sameText } from '@/core/infra/text-match'
import { nextOsDetail, osDetailOfDevice } from '@/core/domain/asset/os-detail'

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

const INTUNE_ENV = ['INTUNE_TENANT_ID', 'INTUNE_CLIENT_ID', 'INTUNE_CLIENT_SECRET'] as const

/** Intune 자격을 어디서 읽는가 — `ENV`(.env) · `SEPARATE`(Intune 다른 앱 등록) · `SHARED`(Microsoft 연결 정보) */
export type IntuneSource = 'ENV' | 'SEPARATE' | 'SHARED'

/** `.env` 에 `INTUNE_*` 가 하나라도 있으면 `.env` 가 먼저다(메신저 주소와 같은 규칙 — 13-383 ③) */
export const intuneEnvSet = (): boolean => INTUNE_ENV.some((k) => !!process.env[k]?.trim())

/**
 * Intune 자격(13-383 ③ · 05-operations "Microsoft 연결 하나") — ① `.env`(셋 중 빈 것이 있으면 CONFIG) ② Intune 다른 앱 등록
 * ③ Microsoft 연결 정보 ④ 없으면 CONFIG. 평문은 이 파일 안의 토큰 요청에만 쓴다
 */
async function intuneCreds(): Promise<{ source: IntuneSource; creds: MsAppCreds }> {
  if (intuneEnvSet()) {
    return { source: 'ENV', creds: { tenantId: env('INTUNE_TENANT_ID'), clientId: env('INTUNE_CLIENT_ID'), clientSecret: env('INTUNE_CLIENT_SECRET') } }
  }
  const conn = await openWorkspaceConn('MICROSOFT')
  if (conn?.provider !== 'MICROSOFT') throw new EndpointConfigError()
  if (conn.intune) return { source: 'SEPARATE', creds: conn.intune }
  return { source: 'SHARED', creds: { tenantId: conn.tenantId, clientId: conn.clientId, clientSecret: conn.clientSecret } }
}

/**
 * 외부 연동 "Microsoft" 줄의 PC 관리 갈래가 보일 것(screens 관리자 설정 › 외부 연동 · 리뷰 R-316) — `.env` 를 쓰는가, Intune 다른 앱 등록의
 * 클라이언트 ID 끝 4자리. 비밀값은 싣지 않는다. Intune 을 쓰지 않는 설치처는 null
 */
export async function intuneSetup(): Promise<{ env: boolean; separate: boolean } | null> {
  if (endpointProvider() !== 'INTUNE') return null
  if (intuneEnvSet()) return { env: true, separate: false }
  const conn = await openWorkspaceConn('MICROSOFT')
  return { env: false, separate: conn?.provider === 'MICROSOFT' && !!conn.intune }
}

/** 토큰 요청 주소와 본문 — 수집과 저장 전 확인이 같은 것을 쓴다 */
function intuneTokenReq(c: MsAppCreds): Parameters<EndpointFetch>[0] {
  const form = new URLSearchParams({
    client_id: c.clientId, client_secret: c.clientSecret, scope: 'https://graph.microsoft.com/.default', grant_type: 'client_credentials',
  })
  return {
    url: `https://login.microsoftonline.com/${encodeURIComponent(c.tenantId)}/oauth2/v2.0/token`, method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form.toString(),
  }
}

const MANAGED_DEVICES = 'https://graph.microsoft.com/v1.0/deviceManagement/managedDevices'
/** 저장 전 확인에서 빠졌다고 보일 권한 이름(05-operations "Microsoft 연결 하나") */
export const INTUNE_PERMISSION = 'DeviceManagementManagedDevices.Read.All'

/**
 * 저장 전 확인(13-383 ③) — 토큰을 받아 managedDevices 를 한 대만 읽어 본다(GET). 권한 없음(401 · 403)은 `denied`, 그 밖의 실패는 `error`.
 * 오류는 상태 코드만 본다 — 업무 도구 요청 창구의 오류(`SeatHttpError`)도 같은 `status` 를 가진다
 */
export async function probeIntune(f: EndpointFetch, c: MsAppCreds): Promise<'ok' | 'denied' | 'error'> {
  const statusOf = (e: unknown): number | null => (typeof (e as { status?: unknown })?.status === 'number' ? (e as { status: number }).status : null)
  try {
    const tok = await f(intuneTokenReq(c))
    const token = (tok as { access_token?: unknown } | null)?.access_token
    if (typeof token !== 'string' || !token) return 'error'
    await f({ url: `${MANAGED_DEVICES}?$select=id&$top=1`, method: 'GET', headers: { authorization: `Bearer ${token}` } })
    return 'ok'
  } catch (e) {
    const s = statusOf(e)
    return s === 401 || s === 403 ? 'denied' : 'error'
  }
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
  const { creds } = await intuneCreds()
  const tok = await f(intuneTokenReq(creds)).catch(asAuth)
  const token = (tok as { access_token?: unknown } | null)?.access_token
  if (typeof token !== 'string' || !token) throw new EndpointHttpError(401)
  const select = 'serialNumber,operatingSystem,osVersion,isEncrypted,complianceState,lastSyncDateTime'
  let url: string | null = `${MANAGED_DEVICES}?$select=${select}&$top=100`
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

  const today = kstToday(now)
  const result = await prisma.$transaction(async (tx) => {
    const repos = reposIn(tx)
    const candidates = await tx.asset.findMany({
      where: { serial: sameText([...bySerial.keys()]), opStatus: { not: 'DISPOSED' } },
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
      // 상세 버전(13-444 · R-414) — Windows · macOS 만. 받은 값이 없거나 같은 값이면 기록일 · 이력을 그대로 둔다
      const detail = osDetailOfDevice(d.osName, d.osVersion, d.osBuild)
      const detailChanged = detail !== null && detail !== before.osDetail
      const prevEnc = c.endpoint?.encrypted ?? null
      const encChanged = d.encrypted !== null && prevEnc !== d.encrypted
      if (!osChanged && !detailChanged && !encChanged) continue
      changed++
      const saved = osChanged || detailChanged
      const after = {
        ...before,
        ...(osChanged ? os : {}),
        ...(detailChanged ? nextOsDetail(before, detail, today) : {}),
      }
      if (saved) await repos.asset.save(after)
      await repos.event.append({
        assetId: c.id, type: ENDPOINT_EVENT,
        before: { ...before, encrypted: prevEnc },
        after: { ...after, version: saved ? before.version + 1 : before.version, encrypted: d.encrypted ?? prevEnc },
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
