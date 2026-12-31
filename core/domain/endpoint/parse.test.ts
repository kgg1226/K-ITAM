// PC 관리 프로그램 응답 읽기(03-decisions 13-278 · 리뷰 R-231). 모의 응답의 일련번호 · 이름은 지어낸 값이다.
import { describe, expect, it } from 'vitest'
import { isNoncompliant, osFieldsOf, parseIntunePage, parseJamfPage, parseUpgradePage, providerOf, serialKey, upgradeMetricId } from './parse'

describe('공급자 · 일련번호', () => {
  it('ENDPOINT_PROVIDER 는 intune · jamf 만 — 비었거나 모르는 값은 연동 안 함', () => {
    expect([providerOf('intune'), providerOf(' JAMF '), providerOf(''), providerOf(undefined), providerOf('kandji')]).toEqual(['INTUNE', 'JAMF', null, null, null])
  })
  it('일련번호는 대문자 · 공백 제거로 맞추고 제조사 자리 표시는 대조하지 않는다', () => {
    expect([serialKey(' sn-ex-0001 '), serialKey('0'), serialKey('To be filled by O.E.M.'), serialKey(''), serialKey(null)]).toEqual(['SN-EX-0001', null, null, null, null])
  })
})

describe('Intune managedDevices', () => {
  it('준수 · 암호화 · 마지막 보고를 맞추고 다음 쪽 주소를 준다', () => {
    const r = parseIntunePage({
      value: [
        { serialNumber: 'EXW-1001', operatingSystem: 'Windows', osVersion: '10.0.26100.2605', isEncrypted: true, complianceState: 'compliant', lastSyncDateTime: '2026-12-19T22:00:00Z', userPrincipalName: 'kim@example.com' },
        { serialNumber: 'EXW-1002', operatingSystem: 'Windows', osVersion: '10.0.19045.5247', isEncrypted: false, complianceState: 'noncompliant', lastSyncDateTime: '0001-01-01T00:00:00Z' },
        { serialNumber: 'EXW-1003', operatingSystem: 'Windows', osVersion: '10.0.22631.1', complianceState: 'unknown' },
        { serialNumber: '', operatingSystem: 'Windows' },
      ],
      '@odata.nextLink': 'https://graph.microsoft.com/v1.0/deviceManagement/managedDevices?$skiptoken=x',
    })
    expect(r.next).toContain('$skiptoken')
    expect(r.devices).toEqual([
      { serial: 'EXW-1001', osName: 'Windows', osVersion: '10.0.26100.2605', encrypted: true, compliant: true, lastSeenAt: '2026-12-19T22:00:00.000Z' },
      { serial: 'EXW-1002', osName: 'Windows', osVersion: '10.0.19045.5247', encrypted: false, compliant: false, lastSeenAt: null },
      { serial: 'EXW-1003', osName: 'Windows', osVersion: '10.0.22631.1', encrypted: null, compliant: null, lastSeenAt: null },
    ])
    // 사용자 이름 · 이메일 칸은 읽지 않는다
    expect(JSON.stringify(r)).not.toContain('example.com')
  })
  it('모양이 다르면 던진다', () => {
    expect(() => parseIntunePage({ error: { code: 'x' } })).toThrow()
  })
})

describe('Jamf Pro v4 computers-inventory', () => {
  it('FileVault 상태로 암호화를 정하고 준수 판정은 비운다', () => {
    const r = parseJamfPage({
      totalCount: 3,
      results: [
        { general: { lastContact: '2026-12-18T01:00:00Z' }, hardware: { serialNumber: 'EXM-2001' }, operatingSystem: { name: 'macOS', version: '15.2' }, diskEncryption: { bootPartitionEncryptionDetails: { partitionFileVault2State: 'ENCRYPTED' } } },
        { hardware: { serialNumber: 'EXM-2002' }, operatingSystem: { name: 'macOS', version: '14.7.1' }, diskEncryption: { bootPartitionEncryptionDetails: { partitionFileVault2State: 'NOT_ENCRYPTED' } } },
        { hardware: { serialNumber: 'EXM-2003' }, operatingSystem: { name: 'macOS', version: '10.15.7' }, diskEncryption: { bootPartitionEncryptionDetails: { partitionFileVault2State: 'UNKNOWN' } } },
      ],
    })
    expect(r.total).toBe(3)
    expect(r.devices.map((d) => [d.serial, d.encrypted, d.compliant, d.lastSeenAt])).toEqual([
      ['EXM-2001', true, null, '2026-12-18T01:00:00.000Z'],
      ['EXM-2002', false, null, null],
      ['EXM-2003', null, null, null],
    ])
  })
  it('마지막 보고 시각은 v4 칸 lastContact 에서만 읽는다 — v1 칸 lastContactTime 만 있으면 빈 값', () => {
    const r = parseJamfPage({ totalCount: 1, results: [{ general: { lastContactTime: '2026-12-18T01:00:00Z' }, hardware: { serialNumber: 'EXM-2004' } }] })
    expect(r.devices[0].lastSeenAt).toBeNull()
  })
})

describe('OS 칸 · 미준수', () => {
  it('Windows 빌드 · macOS 판을 원장 OS 두 칸으로 — 모르는 빌드는 null(원장 값을 지우지 않는다)', () => {
    expect(osFieldsOf('Windows', '10.0.26100.2605')).toEqual({ osProduct: 'windows', osRelease: '11-24h2' })
    expect(osFieldsOf('Windows', '10.0.19045.5247')).toEqual({ osProduct: 'windows', osRelease: '10-22h2' })
    expect(osFieldsOf('macOS', '15.2')).toEqual({ osProduct: 'macos', osRelease: '15' })
    expect(osFieldsOf('macOS', '10.15.7')).toEqual({ osProduct: 'macos', osRelease: '10.15' })
    expect([osFieldsOf('Windows', '10.0.99999.1'), osFieldsOf('Android', '14'), osFieldsOf('Windows', null)]).toEqual([null, null, null])
  })
  it.each([
    ['14393', '10-1607'], ['17763', '10-1809'], ['18362', '10-1903'], ['18363', '10-1909'],
    ['19041', '10-2004'], ['26300', '11-26h2'], ['28000', '11-26h1'],
  ])('추가한 빌드 %s → %s(flows/eol "Windows 빌드 번호")', (build, release) => {
    expect(osFieldsOf('Windows', `10.0.${build}.1`)).toEqual({ osProduct: 'windows', osRelease: release })
  })
  it('미준수는 암호화 안 됨 또는 판정 어김 — 모름은 세지 않는다', () => {
    expect([
      isNoncompliant({ encrypted: false, compliant: null }), isNoncompliant({ encrypted: true, compliant: false }),
      isNoncompliant({ encrypted: null, compliant: null }), isNoncompliant({ encrypted: true, compliant: true }),
    ]).toEqual([true, true, false, false])
  })
})

// 업그레이드 가능 여부(13-366 ① · 리뷰 R-302) — 모양은 Graph v1.0 metricDevices 문서의 응답 예시
describe('Intune metricDevices', () => {
  it('upgradeEligibility 와 참인 …CheckFailed 칸만 받는다', () => {
    const r = parseUpgradePage({
      value: [
        { serialNumber: 'sn-ex-0112', upgradeEligibility: 'notCapable', ramCheckFailed: false, tpmCheckFailed: true, processorFamilyCheckFailed: true, workFromAnywhereScore: 7 },
        { serialNumber: 'SN-EX-0140', upgradeEligibility: 'capable' },
        { serialNumber: 'SN-EX-0150', upgradeEligibility: 'somethingNew' },
        { serialNumber: '0', upgradeEligibility: 'capable' },
      ],
      '@odata.nextLink': 'https://graph.microsoft.com/v1.0/next',
    })
    expect(r.devices).toEqual([
      { serial: 'SN-EX-0112', eligibility: 'notCapable', failed: ['tpmCheckFailed', 'processorFamilyCheckFailed'] },
      { serial: 'SN-EX-0140', eligibility: 'capable', failed: [] },
      { serial: 'SN-EX-0150', eligibility: null, failed: [] },
    ])
    expect(r.next).toBe('https://graph.microsoft.com/v1.0/next')
  })
  it('지표 id 는 allDevices 를 앞세우고 없으면 첫 id, 모양이 다르면 오류', () => {
    expect(upgradeMetricId({ value: [{ id: 'x' }, { id: 'allDevices' }] })).toBe('allDevices')
    expect(upgradeMetricId({ value: [{ id: 'x' }] })).toBe('x')
    expect(upgradeMetricId({ value: [] })).toBeNull()
    expect(() => upgradeMetricId({})).toThrow()
    expect(() => parseUpgradePage(null)).toThrow()
  })
})
