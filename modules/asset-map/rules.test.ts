import { describe, expect, it } from 'vitest'
import { cleanFileName } from '@/core/domain/text-normalize'
import { MAP_NOTE_MAX, mapFileKind, mapNoteError, mergeRecent, nextMapVersion, storedKind, type RecentEvent } from './rules'

const t0 = Date.UTC(2026, 10, 24, 9, 0, 0)
const ev = (id: string, sec: number, p: Partial<RecentEvent> = {}): RecentEvent => ({
  id, at: new Date(t0 + sec * 1000), kind: 'ASSIGN', targetId: `a-${id}`, target: `NB-${id}`, actorId: 'u1', ...p,
})
const seat = (id: string, sec: number, p: Partial<RecentEvent> = {}) =>
  ev(id, sec, { kind: 'SEAT_ASSIGN', targetId: 'sketchline', target: 'Sketchline', ...p })

describe('최근 변경 — 섞고 묶기(단계 U-7b)', () => {
  it('자산 이력과 소프트웨어 할당이 시각 순으로 섞여 앞의 다섯 줄', () => {
    const lines = mergeRecent([ev('a', 10), seat('s', 50), ev('b', 30, { kind: 'RETURN' }), ev('c', 5), ev('d', 1), ev('e', 0)], 5)
    expect(lines.map((l) => l.id)).toEqual(['s', 'b', 'a', 'c', 'd'])
  })
  it('같은 수행자 · 같은 소프트웨어 · 1분 안의 할당 셋은 "· 3명" 한 줄', () => {
    const lines = mergeRecent([seat('1', 0), seat('2', 20), seat('3', 55), ev('x', 30)], 5)
    expect(lines.map((l) => [l.id, l.count])).toEqual([['3', 3], ['x', 1]])
  })
  it('1분을 넘거나 · 다른 수행자 · 다른 소프트웨어 · 수행자 없음은 묶지 않는다', () => {
    const lines = mergeRecent([
      seat('1', 0), seat('2', 61), seat('3', 70, { actorId: 'u2' }), seat('4', 75, { targetId: 'talkbase' }),
      seat('5', 80, { actorId: null }), seat('6', 81, { actorId: null }),
    ], 10)
    expect(lines.map((l) => l.count)).toEqual([1, 1, 1, 1, 1, 1])
  })
  it('해제는 묶지 않는다', () => {
    expect(mergeRecent([seat('1', 0, { kind: 'SEAT_RELEASE' }), seat('2', 10, { kind: 'SEAT_RELEASE' })], 5)).toHaveLength(2)
  })
})

describe('네트워크 구성도 — 버전 번호 · 변경된 점 · 파일 형식(03-flows 27, 리뷰 R-191)', () => {
  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0])
  const PDF = new TextEncoder().encode('%PDF-1.7\n')
  const DRAWIO = new TextEncoder().encode('\uFEFF  <mxfile host="example.com"><diagram/></mxfile>')
  const HTML = new TextEncoder().encode('<html><script>alert(1)</script></html>')

  it('판 번호는 지금 가장 큰 번호 + 1, 판이 없으면 1', () => {
    expect(nextMapVersion(null)).toBe(1)
    expect(nextMapVersion(1)).toBe(2)
    expect(nextMapVersion(41)).toBe(42)
  })

  it('바뀐 점은 필수이고 200자까지 — 앞뒤 공백은 세지 않는다', () => {
    expect(mapNoteError('')).toBe('required')
    expect(mapNoteError('   ')).toBe('required')
    expect(mapNoteError('DB 서버 추가')).toBeNull()
    expect(mapNoteError(` ${'가'.repeat(MAP_NOTE_MAX)} `)).toBeNull()
    expect(mapNoteError('가'.repeat(MAP_NOTE_MAX + 1))).toBe('tooLong')
  })

  it('PNG · PDF · .drawio 는 이름과 내용이 같을 때만 받는다', () => {
    expect(mapFileKind('망 구성.png', PNG)).toBe('png')
    expect(mapFileKind('망 구성.PNG', PNG)).toBe('png')
    expect(mapFileKind('망 구성.pdf', PDF)).toBe('pdf')
    expect(mapFileKind('망 구성.drawio', DRAWIO)).toBe('drawio')
    expect(mapFileKind('망 구성.drawio', new TextEncoder().encode('<?xml version="1.0"?><mxfile/>'))).toBe('drawio')
  })

  it('다른 형식 · 이름만 바꾼 파일은 거절한다 — HTML 을 .png 로 올려 미리보기로 열 수 없다', () => {
    expect(mapFileKind('망 구성.png', HTML)).toBeNull()
    expect(mapFileKind('망 구성.pdf', PNG)).toBeNull()
    expect(mapFileKind('망 구성.drawio', HTML)).toBeNull()
    expect(mapFileKind('망 구성.svg', HTML)).toBeNull()
    expect(mapFileKind('망 구성.html', HTML)).toBeNull()
    expect(mapFileKind('망 구성', PNG)).toBeNull()
    expect(mapFileKind('망 구성.vsdx', PNG)).toBeNull()
  })

  it('이름은 경로를 떼고, 길면 확장자 앞을 잘라 형식을 지킨다', () => {
    expect(cleanFileName('C:\\도면\\망 구성.png')).toBe('망 구성.png')
    const long = cleanFileName(`${'가'.repeat(300)}.drawio`)
    expect(long).toHaveLength(200)
    expect(storedKind(long)).toBe('drawio')
    expect(storedKind('a.pdf')).toBe('pdf')
  })
})
