import { describe, expect, it } from 'vitest'
import { crc32, storeZip } from './zip'

const enc = new TextEncoder()

/** 끝머리에서 중앙 목록을 따라가 이름과 내용을 꺼낸다 — 쓰기와 다른 길로 읽어 본다. */
function readZip(z: Uint8Array): { name: string; text: string }[] {
  const v = new DataView(z.buffer, z.byteOffset, z.byteLength)
  const endAt = z.length - 22
  expect(v.getUint32(endAt, true)).toBe(0x06054b50)
  const count = v.getUint16(endAt + 10, true)
  let p = v.getUint32(endAt + 16, true)
  const out: { name: string; text: string }[] = []
  for (let i = 0; i < count; i++) {
    expect(v.getUint32(p, true)).toBe(0x02014b50)
    const crc = v.getUint32(p + 16, true)
    const size = v.getUint32(p + 24, true)
    const nameLen = v.getUint16(p + 28, true)
    const local = v.getUint32(p + 42, true)
    const name = new TextDecoder().decode(z.subarray(p + 46, p + 46 + nameLen))
    expect(v.getUint32(local, true)).toBe(0x04034b50)
    const dataAt = local + 30 + v.getUint16(local + 26, true)
    const bytes = z.subarray(dataAt, dataAt + size)
    expect(crc32(bytes)).toBe(crc)
    out.push({ name, text: new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes) }) // BOM 을 떼지 않고 읽는다
    p += 46 + nameLen
  }
  return out
}

describe('zip 쓰기 — 저장 방식(06-tech-choices)', () => {
  it('CRC-32 는 표준 검사값과 같다', () => {
    expect(crc32(enc.encode('123456789')).toString(16)).toBe('cbf43926')
    expect(crc32(new Uint8Array(0))).toBe(0)
  })

  it('한글 이름과 내용이 그대로 돌아온다', () => {
    const z = storeZip([
      { name: '자산 현황.csv', bytes: enc.encode('﻿"자산번호"\r\n') },
      { name: '목록.txt', bytes: enc.encode('기간 2026-10') },
    ], new Date('2026-11-01T09:00:00Z'))
    expect(readZip(z)).toEqual([
      { name: '자산 현황.csv', text: '﻿"자산번호"\r\n' },
      { name: '목록.txt', text: '기간 2026-10' },
    ])
  })

  it('이름이 UTF-8 이라는 표시를 켠다', () => {
    const z = storeZip([{ name: '가.txt', bytes: enc.encode('x') }], new Date('2026-11-01T00:00:00Z'))
    expect(new DataView(z.buffer).getUint16(6, true) & 0x0800).toBe(0x0800)
  })
})
