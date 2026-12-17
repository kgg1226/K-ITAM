import { describe, expect, it } from 'vitest'
import { geoRow, lookupGeo } from './ip-geo'

// 문서용 주소(RFC 5737 · 3849)만 쓴다 — 실제 위치 DB 의 값이 아니다
const CITY = [
  '198.51.100.0,198.51.100.255,AS,KR,Seoul,Seoul,37.5,127.0',
  '203.0.113.0,203.0.113.127,AS,JP,Tokyo,"Minato, Tokyo",35.6,139.7',
  '203.0.113.128,203.0.113.255,ZZ,ZZ,,,0,0',
  '2001:db8::,2001:db8::ffff,AS,KR,Seoul,Busan,35.1,129.0',
]

describe('IP 위치 DB 한 줄(06-tech-choices "IP 위치 DB", 리뷰 R-195)', () => {
  it('도시판 — 넷째 칸이 나라, 여섯째 칸이 도시(따옴표 안 쉼표를 지킨다)', () => {
    expect(geoRow(CITY[0]!)?.geo).toEqual({ country: 'KR', city: 'Seoul' })
    expect(geoRow(CITY[1]!)?.geo).toEqual({ country: 'JP', city: 'Minato, Tokyo' })
  })
  it('국가판 — 셋째 칸이 나라, 도시 없음', () => {
    expect(geoRow('198.51.100.0,198.51.100.255,kr')).toMatchObject({ v: 4, geo: { country: 'KR', city: null } })
  })
  it('나라를 모르는 줄(ZZ) · 잘못된 줄 · 갈래가 다른 범위는 버린다', () => {
    expect(geoRow(CITY[2]!)).toBeNull()
    expect(geoRow('a,b,KR')).toBeNull()
    expect(geoRow('198.51.100.0,2001:db8::1,KR')).toBeNull()
  })
})

describe('여러 IP 를 한 번에 찾는다', () => {
  it('범위 안이면 위치, 밖이면 열쇠가 없다. 받은 문자열을 그대로 열쇠로', async () => {
    const m = await lookupGeo(['198.51.100.20', '203.0.113.5', '203.0.113.200', '192.0.2.1', '2001:db8::7', '::ffff:198.51.100.9', 'nope'], CITY)
    expect(m.get('198.51.100.20')).toEqual({ country: 'KR', city: 'Seoul' })
    expect(m.get('203.0.113.5')).toEqual({ country: 'JP', city: 'Minato, Tokyo' })
    expect(m.get('2001:db8::7')).toEqual({ country: 'KR', city: 'Busan' })
    expect(m.get('::ffff:198.51.100.9')).toEqual({ country: 'KR', city: 'Seoul' })
    expect(m.has('203.0.113.200')).toBe(false)
    expect(m.has('192.0.2.1')).toBe(false)
    expect(m.has('nope')).toBe(false)
  })
})
