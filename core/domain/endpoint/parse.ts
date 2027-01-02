// PC 관리 프로그램 응답을 읽는 순수 부분(03-decisions 13-278 · 리뷰 R-231). **DB · 네트워크를 import 하지 않는다**.
// 공급자마다 응답을 같은 모양 `EndpointDevice` 로 맞춘다 — 대조 · 판정은 이 모양만 본다.

import { INTEGRATION_FAIL_WARN_DAYS } from '../integration'

/** 설치처가 고르는 공급자(`.env` `ENDPOINT_PROVIDER`). 소문자로 받아 대문자로 적는다 */
export const ENDPOINT_PROVIDERS = ['INTUNE', 'JAMF'] as const
export type EndpointProvider = (typeof ENDPOINT_PROVIDERS)[number]

/** 실패 까닭 코드 — 응답 본문 · 주소 · 자격은 담지 않는다(절대 규칙 9) */
export const ENDPOINT_FAIL_REASONS = ['CONFIG', 'AUTH', 'HTTP', 'NETWORK', 'PARSE'] as const
export type EndpointFailReason = (typeof ENDPOINT_FAIL_REASONS)[number]

/** 기기 한 대 — 일련번호 · OS · 암호화 · 준수 · 마지막 보고. 모르는 값은 null */
export type EndpointDevice = {
  serial: string
  osName: string | null
  osVersion: string | null
  /** macOS 빌드(Jamf `operatingSystem.build`) — 상세 버전의 괄호 안(13-444 · R-414). Intune 은 비움 */
  osBuild?: string | null
  encrypted: boolean | null
  compliant: boolean | null
  /** ISO 시각 */
  lastSeenAt: string | null
}

/** `ENDPOINT_PROVIDER` 값 → 공급자. 비었거나 모르는 값이면 null(연동 안 함) */
export function providerOf(raw: string | undefined | null): EndpointProvider | null {
  const v = (raw ?? '').trim().toUpperCase()
  return (ENDPOINT_PROVIDERS as readonly string[]).includes(v) ? (v as EndpointProvider) : null
}

/** 일련번호 대조 열쇠 — 앞뒤 공백을 떼고 대문자로. 빈 값 · 제조사 자리 표시("0", "To be filled by O.E.M." 등)는 대조하지 않는다 */
export function serialKey(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const v = raw.trim().toUpperCase()
  if (v.length < 3 || /^0+$/.test(v) || /TO BE FILLED|DEFAULT STRING|SYSTEM SERIAL/.test(v)) return null
  return v
}

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null)
const iso = (v: unknown): string | null => {
  const s = str(v)
  if (!s) return null
  const t = Date.parse(s)
  // Graph 는 보고한 적 없는 기기에 0001-01-01 을 준다 — 값이 없는 것으로 본다
  return Number.isNaN(t) || t < Date.UTC(2000, 0, 1) ? null : new Date(t).toISOString()
}

/**
 * Microsoft Graph `deviceManagement/managedDevices` 한 쪽. 칸 이름은 managedDevice 리소스 문서 기준
 * (serialNumber · operatingSystem · osVersion · isEncrypted · complianceState · lastSyncDateTime). 다음 쪽은 `@odata.nextLink`.
 * 준수 — compliant 만 지킴, noncompliant · conflict · error · inGracePeriod 는 어김, 나머지(unknown · configManager)는 모름.
 */
export function parseIntunePage(body: unknown): { devices: EndpointDevice[]; next: string | null } {
  const b = body as { value?: unknown; '@odata.nextLink'?: unknown } | null
  if (!b || !Array.isArray(b.value)) throw new EndpointParseError()
  const devices: EndpointDevice[] = []
  for (const raw of b.value as Record<string, unknown>[]) {
    const serial = serialKey(raw?.serialNumber)
    if (!serial) continue
    const state = str(raw.complianceState)
    devices.push({
      serial,
      osName: str(raw.operatingSystem),
      osVersion: str(raw.osVersion),
      encrypted: typeof raw.isEncrypted === 'boolean' ? raw.isEncrypted : null,
      compliant: state === 'compliant' ? true : state && ['noncompliant', 'conflict', 'error', 'inGracePeriod'].includes(state) ? false : null,
      lastSeenAt: iso(raw.lastSyncDateTime),
    })
  }
  return { devices, next: str(b['@odata.nextLink']) }
}

/**
 * Jamf Pro API `v4/computers-inventory`(Jamf Pro 11.30 이상, 03-decisions 13-373 — v1 은 2025-06-30 사용 중단, 섹션 GENERAL · HARDWARE · OPERATING_SYSTEM · DISK_ENCRYPTION) 한 쪽.
 * 암호화 — 시동 디스크 FileVault 상태 ENCRYPTED 만 됨, UNKNOWN · 빈 값은 모름, 나머지(암호화 중 · 해제 중 · 안 됨)는 아님.
 * Jamf Pro 에는 준수 판정이 없다 — compliant 는 늘 null(화면은 암호화 · 마지막 확인만 본다).
 */
export function parseJamfPage(body: unknown): { devices: EndpointDevice[]; total: number } {
  const b = body as { results?: unknown; totalCount?: unknown } | null
  if (!b || !Array.isArray(b.results)) throw new EndpointParseError()
  const devices: EndpointDevice[] = []
  for (const raw of b.results as Record<string, Record<string, unknown> | undefined>[]) {
    const serial = serialKey(raw?.hardware?.serialNumber)
    if (!serial) continue
    const fv = str((raw.diskEncryption?.bootPartitionEncryptionDetails as Record<string, unknown> | undefined)?.partitionFileVault2State)
    devices.push({
      serial,
      osName: str(raw.operatingSystem?.name),
      osVersion: str(raw.operatingSystem?.version),
      osBuild: str(raw.operatingSystem?.build),
      encrypted: !fv || fv === 'UNKNOWN' ? null : fv === 'ENCRYPTED',
      compliant: null,
      lastSeenAt: iso(raw.general?.lastContact),
    })
  }
  return { devices, total: typeof b.totalCount === 'number' ? b.totalCount : devices.length }
}

/** 업그레이드 가능 여부(03-decisions 13-366 ① · 리뷰 R-302) — Intune 엔드포인트 분석 `upgradeEligibility` 그대로 */
export const UPGRADE_ELIGIBILITIES = ['capable', 'notCapable', 'unknown', 'upgraded'] as const
export type UpgradeEligibility = (typeof UPGRADE_ELIGIBILITIES)[number]

/** 불가 항목 — 응답의 `…CheckFailed` 칸 이름 그대로. 이 아홉만 받는다(다른 칸 이름은 적지 않는다) */
export const UPGRADE_CHECKS = [
  'ramCheckFailed', 'storageCheckFailed', 'processorCoreCountCheckFailed', 'processorSpeedCheckFailed',
  'tpmCheckFailed', 'secureBootCheckFailed', 'processorFamilyCheckFailed', 'processor64BitCheckFailed', 'osCheckFailed',
] as const
export type UpgradeCheck = (typeof UPGRADE_CHECKS)[number]

/** 기기 한 대의 업그레이드 가능 여부. 모르는 값이면 eligibility 가 null */
export type EndpointUpgrade = { serial: string; eligibility: UpgradeEligibility | null; failed: UpgradeCheck[] }

/**
 * Graph `userExperienceAnalyticsWorkFromAnywhereMetrics/{id}/metricDevices` 한 쪽(v1.0, 칸 이름은
 * userExperienceAnalyticsWorkFromAnywhereDevice 리소스 문서 기준). 다음 쪽은 `@odata.nextLink`.
 */
export function parseUpgradePage(body: unknown): { devices: EndpointUpgrade[]; next: string | null } {
  const b = body as { value?: unknown; '@odata.nextLink'?: unknown } | null
  if (!b || !Array.isArray(b.value)) throw new EndpointParseError()
  const devices: EndpointUpgrade[] = []
  for (const raw of b.value as Record<string, unknown>[]) {
    const serial = serialKey(raw?.serialNumber)
    if (!serial) continue
    const e = str(raw.upgradeEligibility)
    devices.push({
      serial,
      eligibility: e && (UPGRADE_ELIGIBILITIES as readonly string[]).includes(e) ? (e as UpgradeEligibility) : null,
      failed: UPGRADE_CHECKS.filter((k) => raw[k] === true),
    })
  }
  return { devices, next: str(b['@odata.nextLink']) }
}

/** 지표 목록(`userExperienceAnalyticsWorkFromAnywhereMetrics`)에서 기기 목록을 읽을 지표 id — `allDevices` 가 있으면 그것, 없으면 첫 id */
export function upgradeMetricId(body: unknown): string | null {
  const b = body as { value?: unknown } | null
  if (!b || !Array.isArray(b.value)) throw new EndpointParseError()
  const ids = (b.value as Record<string, unknown>[]).map((r) => str(r?.id)).filter((v): v is string => v !== null)
  return ids.find((v) => v === 'allDevices') ?? ids[0] ?? null
}

export class EndpointParseError extends Error {
  constructor() { super('PC 관리 프로그램 응답 모양이 다르다') }
}

/**
 * Windows 빌드 번호 → 원장 OS 판(`os_eol` 의 릴리스 이름, 에디션 접미사 없이). 표에 없는 빌드는 모름 — OS 칸을 바꾸지 않는다.
 * 빌드 번호는 Microsoft 릴리스 정보 기준(19041 은 10 2004, 22000 부터 11).
 */
export const WINDOWS_BUILDS: Readonly<Record<string, string>> = {
  '14393': '10-1607', '17763': '10-1809', '18362': '10-1903', '18363': '10-1909',
  '19041': '10-2004', '19042': '10-20h2', '19043': '10-21h1', '19044': '10-21h2', '19045': '10-22h2',
  '22000': '11-21h2', '22621': '11-22h2', '22631': '11-23h2', '26100': '11-24h2', '26200': '11-25h2',
  // 26H1 은 새 기기 전용이고 빌드 번호가 26H2 보다 크다 — 번호의 크기로 버전 순서를 판단하지 않는다
  '26300': '11-26h2', '28000': '11-26h1',
}

/**
 * 관리 프로그램의 OS 이름 · 판 → 원장 OS 두 칸(`osProduct` · `osRelease`, 02-data-model). 모르면 null — 원장 값을 지우지 않는다.
 * macOS 는 11 부터 큰 번호가 판(`14.5` → `14`), 10.x 는 두 자리(`10.15.7` → `10.15`).
 */
export function osFieldsOf(osName: string | null, osVersion: string | null): { osProduct: string; osRelease: string } | null {
  const name = (osName ?? '').toLowerCase()
  const ver = (osVersion ?? '').trim()
  if (!ver) return null
  if (name.startsWith('mac')) {
    const m = /^(\d+)(?:\.(\d+))?/.exec(ver)
    if (!m) return null
    return { osProduct: 'macos', osRelease: m[1] === '10' && m[2] ? `10.${m[2]}` : m[1]! }
  }
  if (name.startsWith('windows')) {
    const m = /^10\.0\.(\d+)/.exec(ver)
    const rel = m ? WINDOWS_BUILDS[m[1]!] : undefined
    return rel ? { osProduct: 'windows', osRelease: rel } : null
  }
  return null
}

/** 보안 미준수 — 암호화 안 됨 또는 관리 프로그램 판정 어김. 모름(null)은 미준수로 세지 않는다 */
export function isNoncompliant(s: { encrypted: boolean | null; compliant: boolean | null }): boolean {
  return s.encrypted === false || s.compliant === false
}

/** 마지막 확인이 이 일수를 넘으면 화면이 "확인 90일 지남"(13-278 ④) */
export const ENDPOINT_STALE_DAYS = 90
/** 수집 실패가 이 일수를 넘으면 외부 연동 줄이 주황 · 오늘 할 일 원(13-278 ④ — Q44 자동 확인 실패와 같은 규칙) */
export const ENDPOINT_FAIL_WARN_DAYS = INTEGRATION_FAIL_WARN_DAYS
