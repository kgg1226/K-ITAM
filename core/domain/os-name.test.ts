import { describe, expect, it } from 'vitest'
import { maxOsView, normalizeOs, osAlias, osView, splitMaxOs } from './os-name'

describe('normalizeOs', () => {
  it('제품 칸의 버전을 릴리스 앞으로 옮기고 공백을 하이픈으로', () => {
    expect(normalizeOs('Windows 11', '24H2', 'Pro')).toEqual({ product: 'windows', release: '11-24h2', edition: 'w' })
    expect(normalizeOs(' windows ', ' 11  24h2 ', '')).toEqual({ product: 'windows', release: '11-24h2', edition: '' })
  })

  it.each([
    ['home', 'w'], ['Pro', 'w'], ['Pro Education', 'w'], ['pro for workstations', 'w'],
    ['Enterprise', 'e'], ['education', 'e'], ['IoT Enterprise', 'e'],
    ['w', 'w'], ['e', 'e'], ['e-lts', 'e-lts'], ['iot-lts', 'iot-lts'], ['iot', 'iot'],
    ['Starter', 'starter'],
  ])('에디션 %s → %s', (raw, want) => {
    expect(normalizeOs('windows', '11-24h2', raw).edition).toBe(want)
  })

  it('macOS 는 주 버전만 — 10.x 는 두 자리', () => {
    expect(normalizeOs('macOS', '14.6').release).toBe('14')
    expect(normalizeOs('macos', '10.15.7').release).toBe('10.15')
    expect(normalizeOs('macos', '26').release).toBe('26')
  })

  it('Ubuntu 의 점은 그대로', () => {
    expect(normalizeOs('Ubuntu', '24.04')).toEqual({ product: 'ubuntu', release: '24.04', edition: '' })
  })
})

describe('splitMaxOs', () => {
  it.each(['windows 11-23h2', 'windows 11 23h2', 'Windows 11 23H2', 'windows 11-23H2'])('%s', (raw) => {
    expect(splitMaxOs(raw)).toEqual({ product: 'windows', release: '11-23h2' })
  })

  it.each([null, '', 'windows', '   '])('읽을 수 없으면 null: %s', (raw) => {
    expect(splitMaxOs(raw)).toBeNull()
  })
})

describe('화면 표기(screens/eol "OS 표기")', () => {
  it('릴리스를 앞세우고 에디션은 따로', () => {
    expect(osView('windows', '11-24h2', 'pro')).toEqual({ name: 'Windows 11 24H2', edition: 'w' })
    expect(osView('Windows 11', '24H2', 'Enterprise')).toEqual({ name: 'Windows 11 24H2', edition: 'e' })
    expect(osView('macOS', '14.6', '')).toEqual({ name: 'macOS 14', edition: null })
    expect(osView('ubuntu', '24.04', '')).toEqual({ name: 'Ubuntu 24.04', edition: null })
  })

  it('모르는 에디션은 보조 글자가 없다', () => {
    expect(osView('windows', '11-24h2', 'starter')).toEqual({ name: 'Windows 11 24H2', edition: null })
  })

  it('해석할 수 없는 값은 입력한 값 그대로', () => {
    expect(osView('FreeBSD', '14.1', '')).toEqual({ name: 'FreeBSD 14.1', edition: null })
    expect(osView('windows', '', '')).toEqual({ name: 'windows', edition: null })
    expect(osView(null, null, null)).toEqual({ name: '', edition: null })
  })

  it('상위 OS 한 칸', () => {
    expect(maxOsView('windows 11-24h2')).toBe('Windows 11 24H2')
    expect(maxOsView('windows')).toBe('windows')
    expect(maxOsView(null)).toBeNull()
  })

  it('macOS 별칭은 수집한 라벨에서', () => {
    expect(osAlias('macos', '14', '14 Sonoma')).toBe('Sonoma')
    expect(osAlias('macos', '14', '14')).toBeNull()
    expect(osAlias('windows', '11-24h2', '11 24H2 (W)')).toBeNull()
  })
})
