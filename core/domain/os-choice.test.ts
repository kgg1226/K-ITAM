// OS 선택지와 폼 상태 — docs/flows/eol.md "OS 선택지", 03-decisions 13-450 · 리뷰 R-420
import { describe, expect, it } from 'vitest'
import {
  EMPTY_OS, buildOsChoices, compareRelease, detailMismatch, openOs, osSubmit, releaseOfDetail, showsEdition,
  switchProduct, toFree, withDetail, withProduct, withRelease, type OsChoiceRow,
} from './os-choice'

const rows: OsChoiceRow[] = [
  // endoflife.date windows 응답의 일부(릴리스 이름을 에디션과 나눈 값)
  { product: 'windows', release: '10-2004', edition: '' },
  { product: 'windows', release: '10-20h2', edition: 'w' },
  { product: 'windows', release: '10-20h2', edition: 'e' },
  { product: 'windows', release: '10-22h2', edition: '' },
  { product: 'windows', release: '11-24h2', edition: 'iot-lts' },
  { product: 'windows', release: '11-24h2', edition: 'e-lts' },
  { product: 'windows', release: '11-24h2', edition: 'e' },
  { product: 'windows', release: '11-24h2', edition: 'w' },
  { product: 'windows', release: '11-25h2', edition: 'w' },
  { product: 'windows', release: '11-25h2', edition: 'e' },
  { product: 'windows', release: '11-26h1', edition: 'w' },
  { product: 'windows', release: '11-26h2', edition: 'w' },
  { product: 'windows', release: '8.1', edition: '' },
  { product: 'windows', release: '7-sp1', edition: '' },
  { product: 'ubuntu', release: '22.04', edition: '' },
  { product: 'ubuntu', release: '24.04', edition: '' },
  { product: 'macos', release: '10.15', edition: '' },
  { product: 'macos', release: '14', edition: '' },
  { product: 'macos', release: '26', edition: '' },
  { product: 'rhel', release: '9', edition: '' },
]
const choices = buildOsChoices(rows)

describe('선택지', () => {
  it('제품은 Windows · macOS · Ubuntu 순서이고 표에 없는 제품은 빠진다', () => {
    expect(choices.map((c) => c.name)).toEqual(['Windows', 'macOS', 'Ubuntu'])
  })
  it('버전은 최신부터 — 주 버전 → 연도 버전. 20H2 가 2004 보다 앞이고 26H2 가 26H1 보다 앞이다', () => {
    expect(choices[0]!.versions.map((v) => v.name)).toEqual([
      '11 26H2', '11 26H1', '11 25H2', '11 24H2', '10 22H2', '10 20H2', '10 2004', '8.1', '7 SP1',
    ])
    expect(choices[1]!.versions.map((v) => v.release)).toEqual(['26', '14', '10.15'])
    expect(choices[2]!.versions.map((v) => v.release)).toEqual(['24.04', '22.04'])
    expect(compareRelease('10-20h2', '10-2004')).toBeGreaterThan(0)
  })
  it('에디션은 그 버전의 행에 있는 것만, 수집한 값의 순서로', () => {
    expect(choices[0]!.versions.find((v) => v.release === '11-24h2')!.editions).toEqual(['w', 'e', 'e-lts', 'iot-lts'])
    expect(choices[0]!.versions.find((v) => v.release === '10-22h2')!.editions).toEqual([])
  })
})

describe('상세 버전 → 버전', () => {
  it('Windows 는 빌드 번호 표, macOS 는 주 버전, Ubuntu 는 앞의 두 자리', () => {
    expect(releaseOfDetail('windows', '26100.10253')).toBe('11-24h2')
    expect(releaseOfDetail('windows', '10.0.19042.1')).toBe('10-20h2')
    expect(releaseOfDetail('windows', '99999.1')).toBeNull()
    expect(releaseOfDetail('macos', '26.2')).toBe('26')
    expect(releaseOfDetail('macos', '10.15.3 (19D2064)')).toBe('10.15')
    expect(releaseOfDetail('ubuntu', '24.04.1')).toBe('24.04')
  })
  it('상세 버전을 입력하면 버전을 자동 선택하고, 그 버전에 없는 에디션은 비운다', () => {
    const s = withProduct(choices, 'windows', '26100.10253')
    expect(s).toMatchObject({ release: '11-24h2', auto: true })
    const t = withDetail(choices, { ...s, edition: 'e-lts' }, '26200.1')
    expect(t).toMatchObject({ release: '11-25h2', edition: '', auto: true })
  })
  it('변환할 수 없으면 현재 버전을 유지하고, 직접 선택한 뒤에는 변경하지 않는다', () => {
    const s = withRelease(choices, withProduct(choices, 'windows', ''), '11-25h2')
    expect(withDetail(choices, s, '26100.1')).toMatchObject({ release: '11-25h2', manual: true, auto: false })
    const a = withProduct(choices, 'windows', '26100.1')
    expect(withDetail(choices, a, '99999')).toMatchObject({ release: '11-24h2', auto: false })
    expect(withDetail(choices, a, '')).toMatchObject({ release: '11-24h2', auto: false })
  })
  it('두 값이 다르면 상세 버전이 가리키는 버전을 준다', () => {
    const s = withRelease(choices, withProduct(choices, 'windows', ''), '11-25h2')
    expect(detailMismatch(choices, s, '26100.10253')?.name).toBe('11 24H2')
    expect(detailMismatch(choices, s, '26200.1')).toBeNull()
  })
})

describe('저장된 값을 여는 상태', () => {
  it('표기가 달라도 대조 규칙으로 선택한다 — Windows 11 · 24H2 · Pro', () => {
    expect(openOs(choices, { osProduct: 'Windows', osRelease: '11 24H2', osEdition: 'Pro' }))
      .toMatchObject({ mode: 'pick', product: 'windows', release: '11-24h2', edition: 'w', manual: false })
    expect(openOs(choices, { osProduct: 'macos', osRelease: '14.6', osEdition: null }))
      .toMatchObject({ mode: 'pick', product: 'macos', release: '14' })
  })
  it('선택지에 없는 제품 · 버전, 해석할 수 없는 에디션은 직접 입력으로 열고 값을 유지한다', () => {
    expect(openOs(choices, { osProduct: 'Rocky Linux', osRelease: '9.4', osEdition: null }))
      .toMatchObject({ mode: 'free', product: 'Rocky Linux', release: '9.4' })
    expect(openOs(choices, { osProduct: 'windows', osRelease: '11-19h9', osEdition: '' }).mode).toBe('free')
    expect(openOs(choices, { osProduct: 'windows', osRelease: '11-24h2', osEdition: 'Starter' }))
      .toMatchObject({ mode: 'free', edition: 'Starter' })
  })
  it('빈 값은 선택하기 전 상태다', () => {
    expect(openOs(choices, { osProduct: null, osRelease: null, osEdition: null })).toEqual(EMPTY_OS)
  })
  it('OS 를 변경하지 않으면 저장된 글자를 그대로 보낸다', () => {
    const stored = { osProduct: 'Windows', osRelease: '11 24H2', osEdition: 'Pro' }
    const opened = openOs(choices, stored)
    expect(osSubmit(opened, withDetail(choices, opened, '26100.1'), stored)).toEqual(stored)
    expect(osSubmit(opened, withRelease(choices, opened, '11-25h2'), stored))
      .toEqual({ osProduct: 'windows', osRelease: '11-25h2', osEdition: 'w' })
  })
  it('직접 입력으로 바꾸면 버전 · 에디션을 유지하고 OS 이름은 비운다', () => {
    expect(toFree({ ...EMPTY_OS, product: 'windows', release: '11-24h2', edition: 'w' }))
      .toMatchObject({ mode: 'free', product: '', release: '11-24h2', edition: 'w' })
  })
  it('에디션 칸 — macOS · 에디션 구분이 없는 버전은 표시하지 않는다', () => {
    expect(showsEdition(choices, { ...EMPTY_OS, product: 'macos' })).toBe(false)
    expect(showsEdition(choices, { ...EMPTY_OS, product: 'windows', release: '10-22h2' })).toBe(false)
    expect(showsEdition(choices, { ...EMPTY_OS, product: 'windows' })).toBe(true)
  })
})

// 다른 OS 로 변경할 때 상세 버전을 함께 비우고, 다시 선택하면 그 OS 의 값을 다시 표시한다(screens/lifecycle "OS 선택", 기획 2027/01/02)
describe('switchProduct', () => {
  const choices = buildOsChoices(rows)
  const win = () => {
    const s = switchProduct(choices, EMPTY_OS, 'windows', '')
    const d = '26100.10253'
    return { pick: { ...withDetail(choices, s.pick, d), edition: 'w' }, detail: d }
  }

  it('Windows → Ubuntu → Windows: 비웠다가 입력한 값을 다시 표시한다', () => {
    const w = win()
    expect(w.pick).toMatchObject({ release: '11-24h2', auto: true })
    const u = switchProduct(choices, w.pick, 'ubuntu', w.detail)
    expect(u.detail).toBe('')
    expect(u.pick).toMatchObject({ product: 'ubuntu', release: '', edition: '', auto: false })
    const back = switchProduct(choices, u.pick, 'windows', u.detail)
    expect(back.detail).toBe('26100.10253')
    expect(back.pick).toMatchObject({ mode: 'pick', product: 'windows', release: '11-24h2', edition: 'w', auto: true })
  })

  it('Windows → "—" → Windows: "—" 로 변경해도 비우고 다시 표시한다', () => {
    const w = win()
    const none = switchProduct(choices, w.pick, '', w.detail)
    expect(none.detail).toBe('')
    expect(none.pick).toMatchObject({ product: '', release: '', edition: '', auto: false })
    const back = switchProduct(choices, none.pick, 'windows', none.detail)
    expect(back).toMatchObject({ detail: '26100.10253', pick: { release: '11-24h2', edition: 'w' } })
  })

  it('"—" 에서 입력한 상세 버전은 유지하고 그 값으로 버전을 선택한다', () => {
    const s = switchProduct(choices, EMPTY_OS, 'windows', '26100.10253')
    expect(s.detail).toBe('26100.10253')
    expect(s.pick).toMatchObject({ product: 'windows', release: '11-24h2', auto: true })
  })

  it('직접 입력으로 변경하면 값을 유지하고, 직접 입력에서 다른 OS 를 선택하면 비운다', () => {
    const w = win()
    const f = toFree(w.pick, w.detail)
    expect(f).toMatchObject({ mode: 'free', release: '11-24h2', edition: 'w' })
    const u = switchProduct(choices, { ...f, product: 'CentOS' }, 'ubuntu', w.detail)
    expect(u.detail).toBe('')
    expect(u.pick).toMatchObject({ product: 'ubuntu', release: '', edition: '', auto: false })
  })

  it('Windows → 직접 입력 → Windows: 남겨 둔 값을 다시 표시한다', () => {
    const w = win()
    const f = toFree(w.pick, w.detail)
    const back = switchProduct(choices, f, 'windows', '')
    expect(back.detail).toBe('26100.10253')
    expect(back.pick).toMatchObject({ mode: 'pick', product: 'windows', release: '11-24h2', edition: 'w', auto: true })
  })

  it('직접 입력으로 열린 Windows 자산에서 Windows 를 선택하면 상세 버전을 유지하고 그 값으로 버전을 선택한다', () => {
    const opened = openOs(choices, { osProduct: 'Windows', osRelease: '11 23H2', osEdition: 'Pro' })
    expect(opened.mode).toBe('free')
    const s = switchProduct(choices, opened, 'windows', '26100.10253')
    expect(s.detail).toBe('26100.10253')
    expect(s.pick).toMatchObject({ mode: 'pick', product: 'windows', release: '11-24h2', auto: true })
  })
})
