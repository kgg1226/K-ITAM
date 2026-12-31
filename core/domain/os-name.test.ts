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

describe('공식 이름(flows/eol "입력한 표기의 대조", 13-419)', () => {
  const win = (edition: string) => ({ product: 'windows', release: '11-24h2', edition })

  it('제품 칸의 Windows 에디션은 릴리스에서 빼고, 에디션 칸이 비었을 때만 에디션으로', () => {
    expect(normalizeOs('Windows 11 Pro', '24H2', '')).toEqual(win('w'))
    expect(normalizeOs('Windows 11 Enterprise', '24H2', null)).toEqual(win('e'))
    expect(normalizeOs('Windows 11 Pro for Workstations', '24H2')).toEqual(win('w'))
    expect(normalizeOs('Windows 11 IoT Enterprise', '24H2')).toEqual(win('e'))
    expect(normalizeOs('Windows 11 Pro', '24H2', 'Enterprise')).toEqual(win('e'))
  })

  it('LTSC 가 들어 있으면 변환하지 않는다', () => {
    expect(normalizeOs('Windows 10 Enterprise LTSC', '2021', '')).toEqual({ product: 'windows', release: '10-enterprise-ltsc-2021', edition: '' })
    expect(normalizeOs('Windows 11 Enterprise', 'LTSC 2024', '')).toEqual({ product: 'windows', release: '11-enterprise-ltsc-2024', edition: '' })
  })

  it('앞의 Microsoft 는 뺀다', () => {
    expect(normalizeOs('Microsoft Windows 11 Pro', '24H2', '')).toEqual(win('w'))
    expect(normalizeOs('microsoft windows', '11 24h2', 'pro')).toEqual(win('w'))
  })

  it('두 칸에 같은 주 버전은 한 번만', () => {
    expect(normalizeOs('Windows 11', '11 24H2', '')).toEqual(win(''))
    expect(normalizeOs('Windows 11 Pro', '11-24H2', '')).toEqual(win('w'))
    expect(normalizeOs('macOS 14', '14.6').release).toBe('14')
  })

  it('macOS 의 별칭은 빼고 숫자만', () => {
    expect(normalizeOs('macOS', '14 Sonoma').release).toBe('14')
    expect(normalizeOs('macOS Sonoma', '14.6')).toEqual({ product: 'macos', release: '14', edition: '' })
  })

  it('Ubuntu 는 앞의 두 자리만 — LTS 와 세 번째 자리는 뺀다', () => {
    expect(normalizeOs('Ubuntu', '22.04 LTS').release).toBe('22.04')
    expect(normalizeOs('Ubuntu', '20.04.6').release).toBe('20.04')
    expect(normalizeOs('Ubuntu 22.04 LTS', '').release).toBe('22.04')
  })

  it('줄여 쓴 이름 · 한글 이름 · 버전을 생략한 값은 인식하지 않는다', () => {
    expect(osView('win11', '24H2', '')).toEqual({ name: 'win11 24H2', edition: null })
    expect(osView('윈도우 11', '24H2', '')).toEqual({ name: '윈도우 11 24H2', edition: null })
    expect(normalizeOs('Windows 11 Pro', '', '')).toEqual({ product: 'windows', release: '11', edition: 'w' })
  })

  it('상위 OS · 화면 표기에도 같은 결과', () => {
    expect(splitMaxOs('Microsoft Windows 11 Pro 24H2')).toEqual({ product: 'windows', release: '11-24h2' })
    expect(splitMaxOs('Ubuntu 22.04 LTS')).toEqual({ product: 'ubuntu', release: '22.04' })
    expect(splitMaxOs('macOS Sonoma 14')).toEqual({ product: 'macos', release: '14' })
    expect(osView('Microsoft Windows 11 Pro', '24H2', '')).toEqual({ name: 'Windows 11 24H2', edition: 'w' })
    expect(osView('macOS Sonoma', '14.6', '')).toEqual({ name: 'macOS 14', edition: null })
    expect(maxOsView('Windows 11 Enterprise 23H2')).toBe('Windows 11 23H2')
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
