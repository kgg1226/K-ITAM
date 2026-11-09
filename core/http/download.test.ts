import { describe, expect, it } from 'vitest'
import { fileResponse } from './download'

describe('내려받기 응답 — 03-flows 16', () => {
  it('늘 내려받기로 주고 형식을 짐작하지 못하게 한다', () => {
    const r = fileResponse(new Uint8Array([60, 115, 99, 114]), 'x.html')
    expect(r.headers.get('content-disposition')).toMatch(/^attachment;/)
    expect(r.headers.get('content-type')).toBe('application/octet-stream')
    expect(r.headers.get('x-content-type-options')).toBe('nosniff')
    expect(r.headers.get('cache-control')).toBe('private, no-store')
  })

  it('한글 이름은 filename* 로, 따옴표 안에는 ASCII 만', () => {
    const cd = fileResponse('x', '계약서 "최종".pdf').headers.get('content-disposition')!
    expect(cd).toContain(`filename*=UTF-8''${encodeURIComponent('계약서 "최종".pdf')}`)
    const quoted = /filename="([^"]*)"/.exec(cd)![1]!
    expect(quoted).toMatch(/^[\x20-\x7e]+$/)
    expect(quoted).not.toContain('"')
  })

  it('글자는 UTF-8 로 넣고 길이를 적는다', async () => {
    const r = fileResponse('가', 'a.csv', 'text/csv; charset=utf-8')
    expect(r.headers.get('content-length')).toBe('3')
    expect(new TextDecoder().decode(await r.arrayBuffer())).toBe('가')
  })
})
