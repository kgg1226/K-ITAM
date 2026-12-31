// endoflife.date v1 파싱. **실제 응답(2026-11-06)에서 가져온 모양**으로 고정한다.
// 받아 보지 않고 쓰면 구 API 의 `eol: false` 같은 것을 놓친다.
import { describe, expect, it } from 'vitest'
import {
  SCHEMA_MAJOR, SchemaChanged, assertSchema, pickPolicyLink, pickReleases, splitEdition,
} from '@/core/app/eol/parse'

describe('splitEdition', () => {
  it.each([
    // Windows 49건에서 나온 접미사 전부
    ['11-26h2-e', '11-26h2', 'e'],
    ['11-26h2-w', '11-26h2', 'w'],
    ['11-24h2-e-lts', '11-24h2', 'e-lts'],
    ['11-24h2-iot-lts', '11-24h2', 'iot-lts'],
    ['10-1507-iot', '10-1507', 'iot'],
    // 접미사가 없는 릴리스 — 11건 있다. 세 값으로 바꿀 수 없는 근거다.
    ['10-22h2', '10-22h2', ''],
    ['10-21h1', '10-21h1', ''],
    ['8.1', '8.1', ''],
    ['5-sp3', '5-sp3', ''],
    // macOS·Ubuntu 는 접미사가 없다
    ['26', '26', ''],
    ['24.04', '24.04', ''],
  ])('%s → %s + %s', (name, release, edition) => {
    expect(splitEdition(name)).toEqual({ release, edition })
  })

  it('긴 접미사를 먼저 뗀다 — e 를 먼저 보면 e-lts 를 놓친다', () => {
    expect(splitEdition('11-24h2-e-lts').edition).toBe('e-lts')
    expect(splitEdition('10-21h2-iot-lts').edition).toBe('iot-lts')
  })

  it('sp1 은 접미사가 아니다', () => {
    expect(splitEdition('7-sp1')).toEqual({ release: '7-sp1', edition: '' })
  })
})

describe('assertSchema', () => {
  it('확인한 버전을 통과시킨다', () => {
    expect(() => assertSchema('1.2.1')).not.toThrow()
  })

  it('minor·patch 가 올라가면 통과한다 — 칸이 늘어나는 변화다', () => {
    expect(() => assertSchema('1.3.0')).not.toThrow()
  })

  it('major 가 바뀌면 던진다 — 조용히 빈 값을 저장하지 않는다', () => {
    expect(() => assertSchema(`${SCHEMA_MAJOR + 1}.0.0`)).toThrow(SchemaChanged)
  })

  it.each([undefined, null, '', 'latest', 1])('읽을 수 없으면 던진다: %s', (v) => {
    expect(() => assertSchema(v)).toThrow(SchemaChanged)
  })
})

/** 실제 v1 응답에서 필요한 부분만 그대로 옮긴 것. */
const WINDOWS = {
  schema_version: '1.2.1',
  result: {
    links: { releasePolicy: 'https://learn.microsoft.com/windows/release-health/' },
    labels: { eol: 'Security Support', eoas: 'Active Support' },
    releases: [
      { name: '11-26h2-e', label: '11 26H2 (E)', eolFrom: '2029-10-09', eoasFrom: '2029-10-09', isEol: false },
      { name: '11-26h2-w', label: '11 26H2 (W)', eolFrom: '2028-10-10', eoasFrom: '2028-10-10', isEol: false },
      { name: '10-22h2', label: '10 22H2', eolFrom: '2025-10-14', eoesFrom: '2028-10-10', isEol: true },
      { name: '11-24h2-e-lts', label: '11 24H2 (E) LTSC', eolFrom: '2034-10-10', isEol: false },
    ],
  },
}

const MACOS = {
  schema_version: '1.2.1',
  result: {
    links: { releasePolicy: 'https://support.apple.com/macos' },
    labels: { eol: 'Service Status' },
    releases: [
      // 종료일이 아직 발표되지 않은 것들. 지원 중이므로 종료일 null 로 남긴다(리뷰 R-373)
      { name: '27', codename: 'Golden Gate', eolFrom: null, isEol: false },
      { name: '26', codename: 'Tahoe', eolFrom: null, isEol: false },
      { name: '14', codename: 'Sonoma', eolFrom: '2026-09-14', isEol: false },
    ],
  },
}

describe('pickReleases', () => {
  it('Windows 를 릴리스와 에디션으로 쪼갠다', () => {
    const rows = pickReleases(WINDOWS)
    expect(rows).toHaveLength(4)
    expect(rows[0]).toEqual({
      release: '11-26h2', edition: 'e', label: '11 26H2 (E)', eolDate: '2029-10-09',
    })
    // 접미사 없는 릴리스도 그대로 들어온다
    expect(rows[2]).toEqual({
      release: '10-22h2', edition: '', label: '10 22H2', eolDate: '2025-10-14',
    })
  })

  it('eolFrom 이 null 인 릴리스는 종료일 null 로 남긴다 — 미수집과 구분한다(리뷰 R-373)', () => {
    const rows = pickReleases(MACOS)
    expect(rows.map((r) => [r.release, r.eolDate])).toEqual([['27', null], ['26', null], ['14', '2026-09-14']])
  })

  it('eolFrom 칸이 아예 없으면 읽을 수 없는 행이라 버린다', () => {
    const rows = pickReleases({ schema_version: '1.2.1', result: { releases: [{ name: '26' }] } })
    expect(rows).toEqual([])
  })

  it('구 API 의 boolean eol 이 들어와도 버린다', () => {
    // `"eol": false` 를 날짜로 읽으면 1970-01-01 이 되어 전부 종료로 판정된다.
    const rows = pickReleases({
      schema_version: '1.2.1',
      result: { releases: [{ name: '26', eolFrom: false }, { name: '15', eolFrom: true }] },
    })
    expect(rows).toEqual([])
  })

  it.each(['2026-9-14', '2026/09/14', 'unknown', ''])('날짜 모양이 아니면 버린다: %s', (v) => {
    const rows = pickReleases({ schema_version: '1.2.1', result: { releases: [{ name: 'x', eolFrom: v }] } })
    expect(rows).toEqual([])
  })

  it('label 이 없으면 name 을 쓴다', () => {
    const rows = pickReleases({
      schema_version: '1.2.1',
      result: { releases: [{ name: '24.04', eolFrom: '2029-04-25' }] },
    })
    expect(rows[0]!.label).toBe('24.04')
  })

  it('releases 가 배열이 아니면 던진다', () => {
    expect(() => pickReleases({ schema_version: '1.2.1', result: {} })).toThrow(SchemaChanged)
  })

  it('schema_version 을 먼저 본다 — 구조가 바뀌면 파싱하지 않는다', () => {
    expect(() => pickReleases({ ...WINDOWS, schema_version: '9.0.0' })).toThrow(SchemaChanged)
  })
})

describe('pickPolicyLink', () => {
  it('releasePolicy 를 꺼낸다', () => {
    expect(pickPolicyLink(WINDOWS)).toMatch(/^https:\/\/learn\.microsoft\.com/)
  })

  it('https 가 아니면 쓰지 않는다 — 화면에 링크로 거는 값이다', () => {
    expect(pickPolicyLink({ result: { links: { releasePolicy: 'javascript:alert(1)' } } })).toBeNull()
    expect(pickPolicyLink({ result: { links: {} } })).toBeNull()
    expect(pickPolicyLink({})).toBeNull()
  })
})
