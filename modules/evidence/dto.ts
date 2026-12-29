// 화면으로 보내는 모양. 파일 열쇠·만든 사람 id 는 내려보내지 않는다(절대 규칙 2).

export type ExportOrigin = 'SCHEDULE' | 'CATCH_UP' | 'MANUAL'

export type ExportFileDto = { name: string; rows: number; sha256: string }

export type ExportDto = {
  id: string
  period: string
  generatedAt: string
  origin: ExportOrigin
  files: ExportFileDto[]
  size: number
  /** zip 전체의 SHA-256 앞 12자리. 받은 파일과 맞춰 볼 때 쓴다 */
  sha256Short: string
  /** 이 사람이 받을 수 있는지(canReadExport) */
  canDownload: boolean
}

export type ExportListDto = {
  rows: ExportDto[]
  /** 수동으로 만들 수 있는 지난 달 — 아직 묶음이 없는 달 */
  missing: string[]
  /** 기간 다운로드(13-390 ②) — 이 사람이 받을 수 있는 묶음의 달과, 올해부터 3년 전까지 중 묶음이 있는 해(최근 해부터) */
  range: { periods: string[]; years: { year: number; count: number }[] }
}

// ── 즉시 내보내기 (03-flows 15 "즉시 내보내기", 단계 U-12i) ──

export type InstantTargetKey = 'assets' | 'risk' | 'accounts' | 'changes' | 'logins' | 'audit' | 'software' | 'users' | 'costs' | 'recovery'

/** 새 내보내기의 대상 줄 하나 */
export type InstantTargetDto = {
  key: InstantTargetKey
  label: string
  /** 줄 끝 — "64건" · "1차 실사 · 120건" · "회차 없음" */
  note: string
  /** 이 사람이 이 대상을 만들 수 있는가(그 원장을 볼 권한 · 회차 있음). 아니면 줄을 잠근다 */
  available: boolean
  /** 줄 끝 글의 title — 위험 평가 자료의 칸 목록(isms-ch1-survey 6절 디자인 합의 · 리뷰 R-279). 없으면 붙이지 않는다 */
  title?: string
}

/** 최근 내보낸 기록 한 줄 — 변경 이력의 EXPORT_GENERATED. 파일이 없으므로 받기 칸이 없다 */
export type InstantRecordDto = {
  id: string
  /** KST 'YYYY-MM-DD HH:mm' */
  at: string
  actor: string
  content: string
  rows: number
}

export type InstantExportDto = {
  /** 새 내보내기를 그릴지 — `export` 수정 */
  canGenerate: boolean
  targets: InstantTargetDto[]
  recent: InstantRecordDto[]
  /** 기간 칸의 기본값 — 이번 달 1일 ~ 오늘(한국 날짜 ISO) */
  period: { from: string; to: string }
}

/** 변경 이력 화면의 "이 조건으로 내보내기" 로 들고 온 것(03-decisions 13-32) — 서버가 화면과 같은 판정으로 거른 값 */
export type ChangesPresetDto = {
  entity: string[]
  entityId: string | null
  /** "임직원 한 명" · "대상 종류 분류 · 사용자". 거른 것이 없으면 null(변경 이력 전부) */
  text: string | null
  /** 그 화면의 기간(한국 날짜 ISO). 없거나 틀린 값이면 null — 기본값을 쓴다 */
  from: string | null
  to: string | null
}

/**
 * 자산 목록 화면의 "이 조건으로 내보내기 →" 로 들고 온 것(03-decisions 13-183) — 서버가 자산 목록 화면과 같은 함수로 다시 거른 값.
 * 거른 것이 없으면(모르는 이름 · 받지 않는 값만) 이 값이 없다 — 자산 목록 전체로 연다.
 */
export type AssetsPresetDto = {
  /** 받은 거르기 값만(아는 이름 · id · 코드 · 검색어). 만들 때 그대로 돌려보내고 서버가 다시 거른다 */
  query: Record<string, string[]>
  /** "운영 상태 초기화 필요 · AND 분류가 노트북" — 자산 목록 결과 문장과 같은 말(건수 없이) */
  text: string
  /** 지금 그 조건에 드는 자산 수 */
  count: number
}

/**
 * 로그인 이력 화면의 "내보내기" 로 왔을 때(03-decisions 13-39) — 로그인 이력만 골라 두고 기간 칸에 담을 기간(최근 7일).
 * 거르기는 없다. 없거나 틀린 날은 null — 기본값을 쓴다.
 */
export type LoginsPresetDto = { from: string | null; to: string | null }

/** 만든 뒤 화면의 "생성 결과" — 파일과 함께 응답 머리로 온다(파일을 서버에 두지 않는다) */
export type InstantSummaryDto = {
  filename: string
  /** KST 'YYYY-MM-DD HH:mm' */
  generatedAt: string
  actor: string
  masked: boolean
  /** 자산 목록에서 고른 자산 수 — 고르지 않았으면 null */
  selected: number | null
  /** 자산 목록 화면의 거르기로 내보냈으면 그 자산 수(13-183) — 아니면 null */
  filtered: number | null
  /** `2026/11/01 ~ 2026/11/29` — 기간이 걸리는 대상이 없으면 null */
  period: string | null
  files: { name: string; rows: number; columns: string[] }[]
  /** zip 의 SHA-256 앞 12자리 */
  sha256Short: string
}
