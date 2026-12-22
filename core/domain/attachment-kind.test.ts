import { describe, expect, it } from 'vitest'
import { ATTACHMENT_ACCEPT, attachmentKind, extensionOf, zipEntryNames } from './attachment-kind'

const bytes = (...xs: number[]) => new Uint8Array(xs)
const text = (s: string) => new TextEncoder().encode(s)

/** 압축하지 않은 zip — 이름만 맞으면 된다(판정은 CRC 를 보지 않는다) */
function zip(names: string[]): Uint8Array {
  const enc = new TextEncoder()
  const local: number[] = []
  const central: number[] = []
  const u16 = (n: number) => [n & 0xff, (n >> 8) & 0xff]
  const u32 = (n: number) => [n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, (n >>> 24) & 0xff]
  for (const name of names) {
    const nb = [...enc.encode(name)]
    const data = [...enc.encode('x')]
    const offset = local.length
    local.push(...u32(0x04034b50), ...u16(20), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(data.length), ...u32(data.length), ...u16(nb.length), ...u16(0), ...nb, ...data)
    central.push(...u32(0x02014b50), ...u16(20), ...u16(20), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(data.length), ...u32(data.length), ...u16(nb.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(offset), ...nb)
  }
  const end = [...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(names.length), ...u16(names.length), ...u32(central.length), ...u32(local.length), ...u16(0)]
  return new Uint8Array([...local, ...central, ...end])
}

const OOXML = ['[Content_Types].xml', '_rels/.rels', 'word/document.xml']
const MZ = bytes(0x4d, 0x5a, 0x90, 0x00, 0x03)

describe('첨부 허용 형식(13-310)', () => {
  it('pdf · 이미지 — 확장자와 파일 앞부분이 같으면 받는다', () => {
    expect(attachmentKind('견적서.PDF', text('%PDF-1.7\n'))).toBe('pdf')
    expect(attachmentKind('a.png', bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a))).toBe('image')
    expect(attachmentKind('a.jpeg', bytes(0xff, 0xd8, 0xff, 0xe0))).toBe('image')
    expect(attachmentKind('a.gif', text('GIF89a....'))).toBe('image')
    expect(attachmentKind('a.webp', text('RIFF\0\0\0\0WEBPVP8 '))).toBe('image')
    expect(attachmentKind('사진.heic', text('\0\0\0\x18ftypheic\0\0\0\0'))).toBe('image')
  })

  it('오피스 문서 — zip 이고 [Content_Types].xml 이 있으면 받는다', () => {
    expect(attachmentKind('사양서.docx', zip(OOXML))).toBe('office')
    expect(attachmentKind('a.xlsx', zip(['[Content_Types].xml', 'xl/workbook.xml']))).toBe('office')
  })

  it('csv — 글자 파일이면 받는다(CP949 처럼 UTF-8 이 아니어도)', () => {
    expect(attachmentKind('목록.csv', text('이름,번호\n가,1\n'))).toBe('csv')
    expect(attachmentKind('목록.csv', bytes(0xc0, 0xcc, 0xb8, 0xa7, 0x2c, 0x31, 0x0a))).toBe('csv')
  })

  it('zip — 안에 실행 파일이 없으면 받는다', () => {
    expect(attachmentKind('사진 모음.zip', zip(['a.jpg', 'b/c.pdf']))).toBe('zip')
    expect(attachmentKind('빈.zip', bytes(0x50, 0x4b, 0x05, 0x06, ...new Array(18).fill(0)))).toBe('zip')
  })

  it('이중 확장자 — 끝 확장자로 본다(계약서.pdf.exe 는 exe)', () => {
    expect(extensionOf('계약서 사본.pdf.exe')).toBe('exe')
    expect(attachmentKind('계약서 사본.pdf.exe', MZ)).toBeNull()
    expect(attachmentKind('계약서 사본.pdf.exe', text('%PDF-1.7'))).toBeNull()
  })

  it('위장 파일 — 확장자는 맞고 내용이 다르면 거절한다', () => {
    expect(attachmentKind('견적서.pdf', MZ)).toBeNull()
    expect(attachmentKind('사진.jpg', MZ)).toBeNull()
    expect(attachmentKind('사진.png', bytes(0xff, 0xd8, 0xff))).toBeNull()
    expect(attachmentKind('사양서.docx', MZ)).toBeNull()
    expect(attachmentKind('목록.csv', MZ)).toBeNull()
    expect(attachmentKind('목록.csv', bytes(0x7f, 0x45, 0x4c, 0x46, 0x02))).toBeNull()
    expect(attachmentKind('목록.csv', bytes(0x61, 0x00, 0x62))).toBeNull()
    expect(attachmentKind('묶음.zip', MZ)).toBeNull()
    expect(attachmentKind('사양서.docx', zip(['word/document.xml']))).toBeNull()
  })

  it('매크로 오피스 — 확장자로도, 안의 매크로 본체로도 거절한다', () => {
    expect(attachmentKind('a.xlsm', zip(['[Content_Types].xml', 'xl/vbaProject.bin']))).toBeNull()
    expect(attachmentKind('a.docm', zip(OOXML))).toBeNull()
    expect(attachmentKind('a.xlsx', zip(['[Content_Types].xml', 'xl/vbaProject.bin']))).toBeNull()
  })

  it('옛 오피스 · 목록 밖 형식 · 확장자 없음은 거절한다', () => {
    const ole = bytes(0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1)
    for (const name of ['a.doc', 'a.xls', 'a.ppt', 'a.hwp']) expect(attachmentKind(name, ole), name).toBeNull()
    expect(attachmentKind('a.html', text('<html>'))).toBeNull()
    expect(attachmentKind('a.svg', text('<svg>'))).toBeNull()
    expect(attachmentKind('README', text('hello'))).toBeNull()
  })

  it('zip 안에 실행 파일 · 스크립트 · 매크로 오피스가 있으면 zip 째 거절한다', () => {
    expect(attachmentKind('a.zip', zip(['ok.pdf', 'setup.EXE']))).toBeNull()
    expect(attachmentKind('a.zip', zip(['run.ps1']))).toBeNull()
    expect(attachmentKind('a.zip', zip(['report.xlsm']))).toBeNull()
    expect(attachmentKind('a.zip', zip(['x/vbaProject.bin']))).toBeNull()
  })

  it('깨진 zip(끝 레코드 없음)은 판정하지 못해 거절한다', () => {
    const z = zip(['a.pdf'])
    expect(zipEntryNames(z.subarray(0, z.length - 22))).toBeNull()
    expect(attachmentKind('a.zip', z.subarray(0, z.length - 22))).toBeNull()
  })

  it('zip 주석 안에 가짜 끝 레코드를 숨기면(끝 레코드 후보가 둘) 판정하지 못해 거절한다', () => {
    const bad = zip(['setup.exe'])
    const fake = zip(['ok.pdf'])
    // 진짜 끝 레코드의 주석 길이를 늘려 가짜 zip 을 주석으로 붙인다
    const out = new Uint8Array([...bad, ...fake])
    const end = bad.length - 22
    out[end + 20] = fake.length & 0xff
    out[end + 21] = (fake.length >> 8) & 0xff
    expect(zipEntryNames(out)).toBeNull()
    expect(attachmentKind('a.zip', out)).toBeNull()
  })

  it('파일 선택 창의 accept 는 받는 확장자 전부', () => {
    expect(ATTACHMENT_ACCEPT).toBe('.pdf,.png,.jpg,.jpeg,.gif,.webp,.heic,.docx,.xlsx,.pptx,.csv,.zip')
  })
})
