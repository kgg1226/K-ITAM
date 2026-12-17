// 접속 위치 기록 켜기 조건(03-flows 30, 03-decisions 13-257 · 리뷰 R-195). 순수 함수만 둔다 — 외부 라이브러리를 쓰지 않는다(절대 규칙 5).

/** 공지 방법(02-data-model `app_setting.accessLocationNoticeMethod`) — 사내 공지 · 메일 · 서명 동의 · 기타 */
export const NOTICE_METHODS = ['NOTICE', 'MAIL', 'SIGNED', 'OTHER'] as const
export type NoticeMethod = (typeof NOTICE_METHODS)[number]

/** 공지문 한 파일 10MB — 첨부(03-flows 16)와 같은 값 */
export const NOTICE_MAX_BYTES = 10 * 1024 * 1024
/** 본문 상한 — 첨부와 같은 11MB(nginx `client_max_body_size` 와 같은 값, 03-decisions 13-176 ①) */
export const NOTICE_BODY_MAX_BYTES = 11 * 1024 * 1024

export type NoticeKind = 'pdf' | 'png' | 'jpg'

const starts = (b: Uint8Array, magic: readonly number[]) => magic.every((x, i) => b[i] === x)

/**
 * 공지문 형식 — PDF · 이미지(PNG · JPEG). 이름의 확장자와 내용의 첫 바이트가 같아야 한다(네트워크 구성도 판과 같은 꼴).
 * 맞지 않으면 null.
 */
export function noticeFileKind(filename: string, bytes: Uint8Array): NoticeKind | null {
  const ext = /\.([a-z0-9]+)$/i.exec(filename)?.[1]?.toLowerCase()
  if (ext === 'pdf' && starts(bytes, [0x25, 0x50, 0x44, 0x46])) return 'pdf'
  if (ext === 'png' && starts(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'png'
  if ((ext === 'jpg' || ext === 'jpeg') && starts(bytes, [0xff, 0xd8, 0xff])) return 'jpg'
  return null
}

/** 저장할 파일 이름 — 경로를 떼고 제어 문자를 뺀 200자 */
export function cleanNoticeName(filename: string): string {
  // eslint-disable-next-line no-control-regex
  const base = filename.split(/[\\/]/).pop()!.replace(/[\u0000-\u001f\u007f]/g, '').trim()
  return (base || 'notice').slice(0, 200)
}

/** 켜기 칸 셋 — 공지문 파일 · 공지일 · 공지 방법(03-flows 30 "켜기") */
export type NoticeField = 'file' | 'date' | 'method'

/**
 * 켜기 입력에서 빈 칸. **모두 있어야 켠다.** 이미 올린 공지문이 있으면(`hasStoredFile`) 파일 칸은 비어도 된다.
 */
export function noticeMissing(
  input: { hasFile: boolean; hasStoredFile: boolean; date: string | null; method: string | null },
): NoticeField[] {
  const out: NoticeField[] = []
  if (!input.hasFile && !input.hasStoredFile) out.push('file')
  if (!input.date || !/^\d{4}-\d{2}-\d{2}$/.test(input.date)) out.push('date')
  if (!input.method || !(NOTICE_METHODS as readonly string[]).includes(input.method)) out.push('method')
  return out
}

/** 공지일은 오늘 또는 앞이어야 한다(03-flows 30) — `YYYY-MM-DD` 문자열 비교 */
export const noticeDateOk = (date: string, today: string) => date <= today
