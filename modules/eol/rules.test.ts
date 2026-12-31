import { describe, expect, it } from 'vitest'
import { decide, parseMaxOs, pickEol, reasonLine, upgradeReasons } from './rules'
import { ko } from './locales/ko'

const T = '2026-11-06'

describe('decide', () => {
  it('종료일이 미수집이면 조치 없음 — 모르는 것을 종료로 보지 않는다', () => {
    expect(decide({ eolDate: null, maxOsEolDate: null, modelKnown: false }, T)).toBe('NONE')
  })

  it('아직 지원 중이면 조치 없음', () => {
    expect(decide({ eolDate: '2029-10-09', maxOsEolDate: null, modelKnown: false }, T)).toBe('NONE')
  })

  it('종료일이 오늘이면 종료로 본다 — 그날부터 패치가 오지 않는다', () => {
    expect(decide({ eolDate: T, maxOsEolDate: null, modelKnown: false }, T)).toBe('HOLD')
  })

  it('모델이 hw_support 에 없으면 보류 — 등록을 안 했다고 예산을 잡지 않는다', () => {
    expect(decide({ eolDate: '2025-10-14', maxOsEolDate: null, modelKnown: false }, T)).toBe('HOLD')
  })

  it('상위 OS 가 지원 중이면 업그레이드', () => {
    expect(decide({ eolDate: '2025-10-14', maxOsEolDate: '2029-10-09', modelKnown: true }, T))
      .toBe('UPGRADE')
  })

  it('상위 OS 도 끝났으면 교체', () => {
    expect(decide({ eolDate: '2025-10-14', maxOsEolDate: '2026-01-01', modelKnown: true }, T))
      .toBe('REPLACE')
  })

  it('상위 OS 의 종료일이 미수집이면 업그레이드로 본다 — 수집 공백으로 교체 예산을 잡지 않는다', () => {
    expect(decide({ eolDate: '2025-10-14', maxOsEolDate: null, modelKnown: true }, T))
      .toBe('UPGRADE')
  })
})

describe('parseMaxOs', () => {
  it.each([
    ['windows 11-24h2', { product: 'windows', release: '11-24h2' }],
    ['macos 26', { product: 'macos', release: '26' }],
    ['  Windows   11-24h2  ', { product: 'windows', release: '11-24h2' }],
    // 공백 · 대소문자가 달라도 같은 릴리스로 읽는다(flows/eol "입력한 표기의 대조", 리뷰 R-372)
    ['windows 11 24h2', { product: 'windows', release: '11-24h2' }],
  ])('%s', (raw, want) => {
    expect(parseMaxOs(raw)).toEqual(want)
  })

  it.each([null, '', 'windows'])('읽을 수 없으면 null: %s', (raw) => {
    expect(parseMaxOs(raw)).toBeNull()
  })
})

const ROWS = [
  { edition: 'e', eolDate: '2029-10-09', label: '11 26H2 (E)', policyLink: null },
  { edition: 'w', eolDate: '2028-10-10', label: '11 26H2 (W)', policyLink: null },
]

describe('pickEol', () => {
  it('에디션이 적혀 있으면 그것을 쓴다', () => {
    expect(pickEol(ROWS, 'e')).toMatchObject({ eolDate: '2029-10-09', guessed: false })
    expect(pickEol(ROWS, 'w')).toMatchObject({ eolDate: '2028-10-10', guessed: false })
  })

  it('에디션이 비면 가장 이른 종료일 — 늦게 경고하는 쪽이 위험하다', () => {
    expect(pickEol(ROWS, '')).toMatchObject({ eolDate: '2028-10-10', guessed: true })
  })

  it('갈래가 하나뿐이면 추측이 아니다', () => {
    const one = [{ edition: '', eolDate: '2025-10-14', label: '10 22H2', policyLink: null }]
    expect(pickEol(one, '')).toMatchObject({ eolDate: '2025-10-14', guessed: false })
  })

  it('적힌 에디션이 수집분에 없으면 null — 다른 에디션 날짜를 끌어다 쓰지 않는다', () => {
    expect(pickEol(ROWS, 'e-lts')).toBeNull()
  })

  it('수집분이 없으면 null', () => {
    expect(pickEol([], 'e')).toBeNull()
  })

  it('종료일 미발표(null)는 발표된 날보다 뒤로 본다 — 가장 이른 것은 발표된 날(리뷰 R-373)', () => {
    const mixed = [
      { edition: 'w', eolDate: null, label: '11 26H2 (W)', policyLink: null },
      { edition: 'e', eolDate: '2029-10-09', label: '11 26H2 (E)', policyLink: null },
    ]
    expect(pickEol(mixed, '')).toMatchObject({ eolDate: '2029-10-09', guessed: true })
    expect(pickEol(mixed, 'w')).toMatchObject({ eolDate: null, guessed: false })
    const none = [{ edition: '', eolDate: null, label: '26', policyLink: null }]
    expect(pickEol(none, '')).toMatchObject({ eolDate: null, guessed: false })
  })

  it('그 릴리스에 에디션 구분이 없으면 적은 에디션은 무시한다(리뷰 R-372)', () => {
    const one = [{ edition: '', eolDate: '2025-10-14', label: '10 22H2', policyLink: null }]
    expect(pickEol(one, 'w')).toMatchObject({ eolDate: '2025-10-14', guessed: false })
    expect(pickEol(one, 'home')).toMatchObject({ eolDate: '2025-10-14', guessed: false })
  })

  it('수집한 값이 아닌 에디션은 모르는 것으로 보고 가장 이른 종료일 — 미확인(리뷰 R-372)', () => {
    expect(pickEol(ROWS, 'starter')).toMatchObject({ eolDate: '2028-10-10', guessed: true })
  })
})

describe('판정하지 못한 자산의 줄(03-decisions 13-152 ①, 리뷰 R-63 바)', () => {
  it('한 번도 수집하지 않았으면 "아직 수집하지 않아" — 범위 밖이 아니라 아직 안 모은 것이다', () => {
    expect(ko.notCollectedCount(3, null)).toBe('아직 OS 릴리스를 수집하지 않아 자산 3건을 판정하지 못했습니다.')
    expect(ko.notCollectedCount(3, null)).not.toContain('수집 범위 밖')
  })

  it('수집한 뒤에는 "수집 범위 밖"', () => {
    expect(ko.notCollectedCount(2, '2026-12-01')).toBe('OS 릴리스가 수집 범위 밖인 자산 2건이 있습니다. 판정하지 못했습니다.')
  })
})

// 기기 값 판정(03-decisions 13-366 ② ③ · 리뷰 R-302)
describe('decide — 기기 값이 모델 값보다 앞선다', () => {
  const ended = { eolDate: '2025-10-14' }
  it('capable 은 업그레이드 — 모델 값이 교체여도', () => {
    expect(decide({ ...ended, maxOsEolDate: '2026-01-01', modelKnown: true, device: 'capable' }, T)).toBe('UPGRADE')
  })
  it('notCapable 은 교체 — 모델 값이 업그레이드여도, 모델이 없어도', () => {
    expect(decide({ ...ended, maxOsEolDate: '2029-10-09', modelKnown: true, device: 'notCapable' }, T)).toBe('REPLACE')
    expect(decide({ ...ended, maxOsEolDate: null, modelKnown: false, device: 'notCapable' }, T)).toBe('REPLACE')
  })
  it('unknown · upgraded · 없음(macOS 포함)은 모델 값으로, 모델 값도 없으면 보류', () => {
    for (const device of ['unknown', 'upgraded', null, undefined]) {
      expect(decide({ ...ended, maxOsEolDate: '2029-10-09', modelKnown: true, device }, T)).toBe('UPGRADE')
      expect(decide({ ...ended, maxOsEolDate: null, modelKnown: false, device }, T)).toBe('HOLD')
    }
  })
  it('아직 지원 중이면 기기 값이 있어도 조치 없음', () => {
    expect(decide({ eolDate: '2029-10-09', maxOsEolDate: null, modelKnown: false, device: 'notCapable' }, T)).toBe('NONE')
  })
})

describe('불가 이유', () => {
  it('프로세서 네 항목은 하나로, 정한 순서로, 모르는 칸은 버린다', () => {
    expect(upgradeReasons(['processorSpeedCheckFailed', 'tpmCheckFailed', 'processor64BitCheckFailed', 'processorCoreCountCheckFailed', 'processorFamilyCheckFailed', 'ramCheckFailed', 'unknownCheck']))
      .toEqual(['RAM', 'PROCESSOR', 'TPM'])
    expect(upgradeReasons(['osCheckFailed', 'secureBootCheckFailed', 'storageCheckFailed'])).toEqual(['STORAGE', 'SECURE_BOOT', 'OS'])
    expect(upgradeReasons([])).toEqual([])
  })
  it('화면 말은 06-glossary 여섯 명사구', () => {
    expect(Object.values(ko.upgradeReason)).toEqual(['메모리 부족', '저장 공간 부족', '프로세서 미지원', '보안 칩 미지원', '보안 부팅 미지원', '현재 OS 미지원'])
  })
  it('둘까지는 " · " 로 잇고, 셋 이상이면 앞 둘 뒤 "외 n" · 전체는 title', () => {
    const L = (ks: ReturnType<typeof upgradeReasons>) => reasonLine(ks.map((k) => ko.upgradeReason[k]), ko.reasonMore)
    expect(L(['TPM', 'PROCESSOR'])).toEqual({ line: '보안 칩 미지원 · 프로세서 미지원', full: '보안 칩 미지원 · 프로세서 미지원' })
    expect(L(['RAM', 'PROCESSOR', 'TPM', 'OS'])).toEqual({ line: '메모리 부족 · 프로세서 미지원 외 2', full: '메모리 부족 · 프로세서 미지원 · 보안 칩 미지원 · 현재 OS 미지원' })
    expect(L([])).toBeNull()
  })
})
