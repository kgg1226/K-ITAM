// zip 쓰기. 순수 함수 — 라이브러리를 쓰지 않는다(core/domain, 절대 규칙 5).
//
// **압축하지 않는 저장 방식(method 0)** 만 쓴다(06-tech-choices "엑셀·zip 라이브러리").
// 월간 내보내기의 파일은 KB 단위라 압축 이득이 작다. 그러면 필요한 것은 CRC-32 와 머리 두 종류,
// 끝머리 하나뿐이다(PKWARE APPNOTE 4.3). 이름은 UTF-8 이고 그 표시(비트 11)를 켠다.

export type ZipEntry = { name: string; bytes: Uint8Array }

const CRC_TABLE = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()

/** CRC-32 (IEEE 802.3). zip 이 파일마다 적는 검사값이다. */
export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]!) & 0xff]! ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

/** MS-DOS 날짜·시각. zip 머리의 시각 칸은 이 모양이다(2초 단위, 지역 시각). */
function dosTime(d: Date): { time: number; date: number } {
  return {
    time: (d.getUTCHours() << 11) | (d.getUTCMinutes() << 5) | Math.floor(d.getUTCSeconds() / 2),
    date: ((d.getUTCFullYear() - 1980) << 9) | ((d.getUTCMonth() + 1) << 5) | d.getUTCDate(),
  }
}

const UTF8_FLAG = 0x0800

/**
 * 파일 여럿을 zip 하나로. `at` 은 머리에 적을 시각이다 — 넘기는 쪽이 한국 시각으로 옮겨 넘긴다
 * (zip 의 시각 칸은 시간대가 없다).
 */
export function storeZip(entries: ZipEntry[], at: Date): Uint8Array {
  const enc = new TextEncoder()
  const { time, date } = dosTime(at)
  const locals: Uint8Array[] = []
  const centrals: Uint8Array[] = []
  let offset = 0

  for (const e of entries) {
    const name = enc.encode(e.name)
    const crc = crc32(e.bytes)
    const size = e.bytes.length

    const local = new Uint8Array(30 + name.length)
    const lv = new DataView(local.buffer)
    lv.setUint32(0, 0x04034b50, true) // 지역 머리 표지
    lv.setUint16(4, 20, true)          // 풀 때 필요한 판
    lv.setUint16(6, UTF8_FLAG, true)
    lv.setUint16(8, 0, true)           // 저장 방식
    lv.setUint16(10, time, true)
    lv.setUint16(12, date, true)
    lv.setUint32(14, crc, true)
    lv.setUint32(18, size, true)       // 압축한 크기 = 원래 크기
    lv.setUint32(22, size, true)
    lv.setUint16(26, name.length, true)
    lv.setUint16(28, 0, true)
    local.set(name, 30)

    const central = new Uint8Array(46 + name.length)
    const cv = new DataView(central.buffer)
    cv.setUint32(0, 0x02014b50, true) // 중앙 목록 머리 표지
    cv.setUint16(4, 20, true)          // 만든 판
    cv.setUint16(6, 20, true)
    cv.setUint16(8, UTF8_FLAG, true)
    cv.setUint16(10, 0, true)
    cv.setUint16(12, time, true)
    cv.setUint16(14, date, true)
    cv.setUint32(16, crc, true)
    cv.setUint32(20, size, true)
    cv.setUint32(24, size, true)
    cv.setUint16(28, name.length, true)
    cv.setUint32(42, offset, true)     // 지역 머리의 자리
    central.set(name, 46)

    locals.push(local, e.bytes)
    centrals.push(central)
    offset += local.length + size
  }

  const centralSize = centrals.reduce((a, c) => a + c.length, 0)
  const end = new Uint8Array(22)
  const ev = new DataView(end.buffer)
  ev.setUint32(0, 0x06054b50, true) // 끝머리 표지
  ev.setUint16(8, entries.length, true)
  ev.setUint16(10, entries.length, true)
  ev.setUint32(12, centralSize, true)
  ev.setUint32(16, offset, true)

  const out = new Uint8Array(offset + centralSize + end.length)
  let at2 = 0
  for (const part of [...locals, ...centrals, end]) { out.set(part, at2); at2 += part.length }
  return out
}
