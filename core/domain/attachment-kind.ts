// 첨부 허용 형식(03-flows 16, 03-decisions 13-310 · 리뷰 R-262). 순수 함수만 둔다 — 외부 라이브러리를 쓰지 않는다(절대 규칙 5).
//
// 확장자와 파일 앞부분(매직 바이트)이 **함께** 맞아야 받는다. 목록 밖 형식 · 매크로가 든 오피스 문서 · 실행 파일은 거절한다.
// 거절 사유는 나누지 않는다 — 화면에는 "받지 않는 형식입니다 · 파일 이름" 하나만 보인다(사유를 나누면 우회 단서가 된다).
// 허용 목록의 정본은 05-operations "첨부 허용 형식" 이다. 바꾸면 그 표와 이 파일을 함께 고친다(tests/arch 가 본다).

/** 거절 말의 앞부분 — 서버가 "받지 않는 형식입니다 · 파일 이름" 으로 내고, 화면은 이 앞부분으로 형식 거절을 알아본다(받는 형식 title) */
export const ATTACHMENT_REJECTED = '받지 않는 형식입니다'

export type AttachmentKind = 'pdf' | 'image' | 'office' | 'csv' | 'zip'

/** 받는 확장자 — 05-operations "첨부 허용 형식" 표와 같은 순서 */
export const ATTACHMENT_EXTENSIONS: Readonly<Record<AttachmentKind, readonly string[]>> = {
  pdf: ['pdf'],
  image: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'heic'],
  office: ['docx', 'xlsx', 'pptx'],
  csv: ['csv'],
  zip: ['zip'],
}

/** 파일 선택 창의 accept 값 — `.pdf,.png,…` */
export const ATTACHMENT_ACCEPT = Object.values(ATTACHMENT_EXTENSIONS).flat().map((e) => `.${e}`).join(',')

/**
 * zip 안에 있으면 zip 째 거절하는 이름(끝 확장자). 실행 파일 · 스크립트 · 바로 가기 · 디스크 이미지 · 매크로 오피스.
 * 오피스 문서 안의 매크로 본체(`vbaProject.bin`)는 이름으로 따로 본다.
 */
export const ZIP_BLOCKED_EXTENSIONS: readonly string[] = [
  'exe', 'dll', 'com', 'scr', 'pif', 'cpl', 'msi', 'msp', 'msix', 'appx', 'bat', 'cmd', 'ps1', 'psm1', 'vbs', 'vbe', 'js', 'jse',
  'wsf', 'wsh', 'hta', 'lnk', 'url', 'reg', 'jar', 'sh', 'app', 'dmg', 'pkg', 'apk', 'iso', 'img', 'vhd', 'vhdx',
  'docm', 'dotm', 'xlsm', 'xltm', 'xlam', 'pptm', 'potm', 'ppsm',
]

const starts = (b: Uint8Array, magic: readonly number[], at = 0) => magic.every((x, i) => b[at + i] === x)
const ascii = (b: Uint8Array, from: number, len: number) => String.fromCharCode(...b.subarray(from, from + len))
const u16 = (b: Uint8Array, i: number) => b[i]! | (b[i + 1]! << 8)
const u32 = (b: Uint8Array, i: number) => (b[i]! | (b[i + 1]! << 8) | (b[i + 2]! << 16) | (b[i + 3]! << 24)) >>> 0

const ZIP_LOCAL = [0x50, 0x4b, 0x03, 0x04]
const ZIP_EMPTY = [0x50, 0x4b, 0x05, 0x06]

/** 이름의 끝 확장자(소문자). 없으면 null — `계약서.pdf.exe` 는 exe */
export function extensionOf(filename: string): string | null {
  return /\.([a-z0-9]+)$/i.exec(filename.trim())?.[1]?.toLowerCase() ?? null
}

/**
 * zip 중앙 목록의 파일 이름들. 끝 레코드(EOCD)를 찾아 중앙 목록을 차례로 읽는다.
 * 읽지 못하면(깨졌거나 zip 이 아님) null — **판정하지 못한 입력은 거절이다**(07-pitfalls 56).
 */
export function zipEntryNames(b: Uint8Array): string[] | null {
  const EOCD = 0x06054b50
  const CEN = 0x02014b50
  const min = Math.max(0, b.length - 22 - 0xffff)
  // 끝 레코드는 주석 길이가 정확히 파일 끝에 닿는 것이고, 그런 것이 **하나뿐**이어야 한다. 주석 안에 가짜 끝 레코드를 숨기면
  // 풀어 주는 프로그램마다 다른 목록을 볼 수 있다 — 둘 이상이면 판정하지 못한 것으로 거절한다
  const ends: number[] = []
  for (let i = b.length - 22; i >= min; i--) {
    if (u32(b, i) === EOCD && i + 22 + u16(b, i + 20) === b.length) ends.push(i)
  }
  if (ends.length !== 1) return null
  const end = ends[0]!
  const count = u16(b, end + 10)
  let at = u32(b, end + 16)
  const names: string[] = []
  for (let n = 0; n < count; n++) {
    if (at + 46 > b.length || u32(b, at) !== CEN) return null
    const nameLen = u16(b, at + 28)
    const extraLen = u16(b, at + 30)
    const commentLen = u16(b, at + 32)
    if (at + 46 + nameLen > b.length) return null
    names.push(new TextDecoder().decode(b.subarray(at + 46, at + 46 + nameLen)))
    at += 46 + nameLen + extraLen + commentLen
  }
  return names
}

const blockedInZip = (name: string) => {
  const base = name.split('/').pop() ?? ''
  if (base.toLowerCase() === 'vbaproject.bin') return true
  const ext = extensionOf(base)
  return ext !== null && ZIP_BLOCKED_EXTENSIONS.includes(ext)
}

/** 글자 파일인가 — 앞 8KB 에 NUL 이 없고, 실행 파일 · 압축 · PDF · 옛 오피스 머리로 시작하지 않는다 */
function looksText(b: Uint8Array): boolean {
  if (b.length === 0) return false
  if (starts(b, [0x4d, 0x5a]) || starts(b, [0x7f, 0x45, 0x4c, 0x46]) || starts(b, ZIP_LOCAL) || starts(b, [0x25, 0x50, 0x44, 0x46])
    || starts(b, [0xd0, 0xcf, 0x11, 0xe0]) || starts(b, [0xca, 0xfe, 0xba, 0xbe]) || starts(b, [0xcf, 0xfa, 0xed, 0xfe])) return false
  const head = b.subarray(0, 8192)
  return !head.includes(0)
}

function imageOk(ext: string, b: Uint8Array): boolean {
  if (ext === 'png') return starts(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  if (ext === 'jpg' || ext === 'jpeg') return starts(b, [0xff, 0xd8, 0xff])
  if (ext === 'gif') return ascii(b, 0, 6) === 'GIF87a' || ascii(b, 0, 6) === 'GIF89a'
  if (ext === 'webp') return ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP'
  if (ext === 'heic') return ascii(b, 4, 4) === 'ftyp' && ['heic', 'heix', 'hevc', 'hevx', 'mif1', 'msf1'].includes(ascii(b, 8, 4))
  return false
}

/**
 * 첨부 형식 판정. 받으면 그 종류, 아니면 null.
 *
 * - pdf · 이미지: 확장자와 첫 바이트가 같은 형식
 * - 오피스(docx · xlsx · pptx): zip 이고 `[Content_Types].xml` 이 있으며 매크로 본체(`vbaProject.bin`)가 없다
 * - csv: 글자 파일(앞 8KB 에 NUL 없음 · 실행 파일 머리 아님). 인코딩은 따지지 않는다(엑셀이 저장한 CP949 도 받는다)
 * - zip: zip 이고 안의 파일 이름에 실행 파일 · 매크로 오피스가 없다. zip 안의 zip 은 열어 보지 않는다
 *
 * 매크로 오피스 확장자(docm · xlsm …)와 옛 오피스(doc · xls · ppt · hwp — 매크로를 가려낼 수 없음)는 목록에 없어 거절된다.
 */
export function attachmentKind(filename: string, bytes: Uint8Array): AttachmentKind | null {
  const ext = extensionOf(filename)
  if (!ext) return null
  const kind = (Object.keys(ATTACHMENT_EXTENSIONS) as AttachmentKind[]).find((k) => ATTACHMENT_EXTENSIONS[k].includes(ext))
  if (!kind) return null
  switch (kind) {
    case 'pdf':
      return starts(bytes, [0x25, 0x50, 0x44, 0x46]) ? 'pdf' : null
    case 'image':
      return imageOk(ext, bytes) ? 'image' : null
    case 'csv':
      return looksText(bytes) ? 'csv' : null
    case 'office': {
      if (!starts(bytes, ZIP_LOCAL)) return null
      const names = zipEntryNames(bytes)
      if (!names || !names.includes('[Content_Types].xml') || names.some(blockedInZip)) return null
      return 'office'
    }
    case 'zip': {
      if (!starts(bytes, ZIP_LOCAL) && !starts(bytes, ZIP_EMPTY)) return null
      const names = zipEntryNames(bytes)
      if (!names || names.some(blockedInZip)) return null
      return 'zip'
    }
  }
}
