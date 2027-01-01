import { describe, expect, it } from 'vitest'
import { cleanFileName } from './text-normalize'
import { noticeDateOk, noticeFileKind, noticeMissing } from './access-location'

const bytes = (...b: number[]) => new Uint8Array([...b, 0, 0, 0, 0, 0, 0, 0, 0])

describe('접속 위치 기록 켜기 — 공지 세 칸(03-flows 30 "켜기", 13-257 ②)', () => {
  it('셋 다 있어야 켠다 — 빈 칸 이름을 돌려준다', () => {
    expect(noticeMissing({ hasFile: false, hasStoredFile: false, date: null, method: null })).toEqual(['file', 'date', 'method'])
    expect(noticeMissing({ hasFile: true, hasStoredFile: false, date: '2026-12-01', method: 'NOTICE' })).toEqual([])
    expect(noticeMissing({ hasFile: true, hasStoredFile: false, date: '2026/12/01', method: 'FAX' })).toEqual(['date', 'method'])
  })
  it('이미 올린 공지문이 있으면 파일은 비어도 된다(다시 켤 때)', () => {
    expect(noticeMissing({ hasFile: false, hasStoredFile: true, date: '2026-12-01', method: 'MAIL' })).toEqual([])
  })
  it('공지일은 오늘이거나 앞', () => {
    expect(noticeDateOk('2026-12-17', '2026-12-17')).toBe(true)
    expect(noticeDateOk('2026-12-18', '2026-12-17')).toBe(false)
  })
  it('공지문은 PDF · PNG · JPG — 확장자와 첫 바이트가 같아야', () => {
    expect(noticeFileKind('공지.pdf', bytes(0x25, 0x50, 0x44, 0x46))).toBe('pdf')
    expect(noticeFileKind('a.PNG', bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a))).toBe('png')
    expect(noticeFileKind('a.jpeg', bytes(0xff, 0xd8, 0xff))).toBe('jpg')
    expect(noticeFileKind('a.pdf', bytes(0xff, 0xd8, 0xff))).toBeNull()
    expect(noticeFileKind('a.docx', bytes(0x50, 0x4b, 0x03, 0x04))).toBeNull()
  })
  it('파일 이름 — 경로 · 제어 문자를 떼고, 비면 notice', () => {
    expect(cleanFileName('C:\\docs\\공지\u0007.pdf', 'notice')).toBe('공지.pdf')
    expect(cleanFileName('../../x.png', 'notice')).toBe('x.png')
    expect(cleanFileName('/', 'notice')).toBe('notice')
  })
})
