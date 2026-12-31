// 대시보드 "최근 변경" 을 섞고 묶는 규칙(screens.md "대시보드", 05-questions U7-7, 단계 U-7b). 순수 함수만 둔다.

/** 섞기 전의 한 건 — 자산 이력(lifecycle)이나 소프트웨어 할당 · 해제(account) */
export type RecentEvent = {
  id: string
  at: Date
  kind: 'ASSIGN' | 'RETURN' | 'LOST_REPORT' | 'SEAT_ASSIGN' | 'SEAT_RELEASE'
  /** 자산 id 또는 소프트웨어 id */
  targetId: string | null
  target: string
  /** 사용자 이름 — 가진 모듈이 공개 범위로 거른 값. 숨김이면 undefined, 없으면 null */
  user?: string | null
  /** 사용자 id — 이름과 같은 판정으로 온다(이름이 보일 때만). 같은 이름 판정에만 쓴다(리뷰 R-57) */
  userId?: string | null
  actorId: string | null
  /** 분실 외 사고 신고의 종류(13-412 · 리뷰 R-366) — 분실이면 없다 */
  incidentKind?: string
}

/** 묶은 뒤의 한 줄. `count` 가 2 이상이면 "· N명" 이다 */
export type RecentLine = RecentEvent & { count: number }

/** 같은 수행자가 같은 소프트웨어를 이 시간 안에 여러 명에게 할당했으면 한 줄로(screens.md) */
export const GROUP_WINDOW_MS = 60_000

/**
 * 최근 순으로 섞고, 같은 수행자 · 같은 소프트웨어 · 1분 안의 할당은 한 줄로 묶어 앞의 `limit` 줄을 낸다.
 * 묶음의 시각은 그 가운데 가장 최근 것이다. 수행자를 모르는 할당(시스템)은 묶지 않는다.
 */
export function mergeRecent(events: readonly RecentEvent[], limit: number): RecentLine[] {
  const sorted = [...events].sort((a, b) => b.at.getTime() - a.at.getTime() || a.id.localeCompare(b.id))
  const out: RecentLine[] = []
  for (const e of sorted) {
    if (e.kind === 'SEAT_ASSIGN' && e.actorId && e.targetId) {
      const g = out.find((l) =>
        l.kind === 'SEAT_ASSIGN' && l.actorId === e.actorId && l.targetId === e.targetId &&
        l.at.getTime() - e.at.getTime() <= GROUP_WINDOW_MS)
      if (g) {
        g.count += 1
        continue
      }
    }
    out.push({ ...e, count: 1 })
  }
  return out.slice(0, limit)
}

// ── 네트워크 구성도(03-flows 27, 03-decisions 13-253, 리뷰 R-191) ─────────

/** 파일 형식 — PNG · PDF 는 미리보기, draw.io 는 내려받기만 */
export type MapFileKind = 'png' | 'pdf' | 'drawio'

/** 바뀐 점 길이 상한(02-data-model `network_map_version.note`) */
export const MAP_NOTE_MAX = 200

/** 한 파일 10MB — 첨부(03-flows 16)와 같은 값 */
export const MAP_FILE_MAX_BYTES = 10 * 1024 * 1024

/** 본문 상한 — 첨부와 같은 11MB(nginx `client_max_body_size` · next.config 와 같은 값, 03-decisions 13-176 ①) */
export const MAP_BODY_MAX_BYTES = 11 * 1024 * 1024

const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
const PDF_MAGIC = [0x25, 0x50, 0x44, 0x46, 0x2d] // %PDF-

const startsWith = (bytes: Uint8Array, magic: number[]) => magic.every((b, i) => bytes[i] === b)

/**
 * 파일 이름의 확장자와 내용이 같은 형식일 때만 그 형식이다. 확장자만 믿으면 HTML 을 `.png` 로 올려 미리보기로 열 수 있다 —
 * 미리보기는 형식을 머리에 적어 내려주므로 내용도 확인한다. draw.io 는 XML 글(`<mxfile` · `<?xml`)이다. 아니면 null.
 */
export function mapFileKind(filename: string, bytes: Uint8Array): MapFileKind | null {
  const ext = /\.([A-Za-z0-9]+)$/.exec(filename)?.[1]?.toLowerCase()
  if (ext === 'png') return startsWith(bytes, PNG_MAGIC) ? 'png' : null
  if (ext === 'pdf') return startsWith(bytes, PDF_MAGIC) ? 'pdf' : null
  if (ext === 'drawio') {
    const head = new TextDecoder('utf-8', { fatal: false }).decode(bytes.subarray(0, 512)).trimStart() // trimStart 는 바이트 순서 표시도 지운다
    return head.startsWith('<mxfile') || head.startsWith('<?xml') ? 'drawio' : null
  }
  return null
}

/** 저장된 판의 형식 — 올릴 때 내용까지 확인했으므로 이름만 본다 */
export function storedKind(filename: string): MapFileKind {
  const ext = /\.([A-Za-z0-9]+)$/.exec(filename)?.[1]?.toLowerCase()
  return ext === 'png' ? 'png' : ext === 'pdf' ? 'pdf' : 'drawio'
}

/** 바뀐 점 확인 — 앞뒤 공백을 뺀 값으로. 맞으면 null */
export function mapNoteError(note: string): 'required' | 'tooLong' | null {
  const v = note.trim()
  if (v === '') return 'required'
  if (v.length > MAP_NOTE_MAX) return 'tooLong'
  return null
}

/** 다음 판 번호 — 지금 가장 큰 번호 + 1. 판이 없으면 1 */
export function nextMapVersion(latest: number | null): number {
  return (latest ?? 0) + 1
}

/**
 * 경로를 떼고 보이지 않는 글자를 지워 200자로 — 목록과 내려받기 이름에 그대로 나간다(첨부와 같은 꼴). 형식은 확장자로 가르므로
 * 길면 확장자 앞을 자른다.
 */
export function cleanMapName(name: string): string {
  const base = (name.split(/[\\/]/).pop() ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim()
  if (base.length <= 200) return base || 'file'
  const ext = /\.[A-Za-z0-9]{1,10}$/.exec(base)?.[0] ?? ''
  return base.slice(0, 200 - ext.length) + ext
}
