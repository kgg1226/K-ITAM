// CSV 가져오기 화면이 주고받는 값. 시각은 한국 시각 문자열.

import type { UnknownColumn } from '@/core/domain/csv/header'

export type ImportBatchDto = {
  id: string
  filename: string
  status: 'READY' | 'APPLIED' | 'DISCARDED' | 'REVERTED'
  uploadedAt: string
  appliedAt: string | null
  revertedAt: string | null
  rowCount: number
  created: number | null
  updated: number | null
  unchanged: number | null
  conflict: number | null
  error: number | null
  /** 원본이 아직 있는가 — 1개월이 지나면 지운다. */
  hasOriginal: boolean
  version: number
  /** 시스템 운영자이고 적용 뒤 3개월 안이면 되돌릴 수 있다. */
  revertable: boolean
}

export type PreviewRowDto = {
  rowNo: number
  kind: 'NEW' | 'UPDATE' | 'UNCHANGED' | 'CONFLICT' | 'ERROR'
  assetNo: string | null
  label: string
  /** 바뀌는 칸. `field` 는 칸 코드(속성은 열쇠마다 `attrs.<열쇠>`) — 화면은 `columnOf` 로 CSV 열 이름을 적는다(리뷰 R-80 라). */
  changes: { field: string; oldValue: string; newValue: string }[]
  /** 상태 전이가 있으면 그 동작 이름(배정·회수 등). */
  action: string | null
  conflict: {
    matchType: 'ASSET_NO_ONLY' | 'SERIAL_ONLY' | 'DIFFERENT_ASSETS'
    field: 'serial' | 'assetNo'
    oldValue: string | null
    newValue: string
  } | null
  errors: string[]
  /** 기존 값을 유지한 칸의 회색 한 줄(03-flows 14 "내보낸 파일을 다시 가져올 때", 리뷰 R-355) — 엑셀 지수 표기 · 앞자리 0 */
  notes: string[]
}

export type ImportPreviewDto = {
  batch: ImportBatchDto
  /** 가져오지 않는 칸 — 파일에 있던 열만, 변경할 수 있는 위치별 묶음(03-flows 14 "빼는 칸", 리뷰 R-415) */
  ignored: { where: string; names: string[] }[]
  /** 이름이 다른 열 — 가져오지 않는다. 미리보기가 한 줄로 알린다(리뷰 R-415) */
  unknown: UnknownColumn[]
  counts: { created: number; updated: number; unchanged: number; conflict: number; error: number }
  /** 건너뛴 예시 행 수 — 자산번호가 `예시-` 로 시작한다(03-flows 14 "예시 파일"). 미리보기(READY)일 때만 센다. */
  examples: number
  /** 미리보기(READY)일 때만 있다. */
  rows: PreviewRowDto[]
  /**
   * 적용한(APPLIED) · 되돌린(REVERTED) 묶음의 결과 줄(13-239). 그 밖의 상태는 null.
   * `appliedBy` 는 적용한 사람의 이름, `reverted` 는 되돌린 묶음에서 실제로 되돌린 자산 수(적용한 묶음은 null).
   */
  result: { appliedBy: string; reverted: number | null } | null
  /** 적용한 뒤 남은 충돌 기록. */
  conflicts: { rowNo: number; matchType: string; field: string; oldValue: string | null; newValue: string | null }[]
}

export type RevertPlanDto = {
  revert: { assetId: string; assetNo: string; name: string }[]
  skip: { assetId: string; assetNo: string; name: string; reason: 'CHANGED_LATER' | 'EXPIRED' }[]
}

/** 예시 파일의 분류 한 칸 — 말단 분류를 경로로(05-questions U9-2 (가)). */
export type ImportTemplateClassDto = { id: string; code: string; path: string }

/**
 * CSV 예시 파일 칸(03-flows 14 "예시 파일", screens "CSV 가져오기"). 자산 값은 담지 않는다 — 속성 정의와 예시 값뿐이다.
 * 분류를 고르지 않았으면 `selected` 와 아래 칸이 비고 `filename` 이 null 이다.
 */
export type ImportTemplateDto = {
  /** 고를 수 있는 분류 — 말단만, 트리 순서. */
  choices: ImportTemplateClassDto[]
  /** 고른 분류 — 고른 순서. */
  selected: ImportTemplateClassDto[]
  /** 공통 열 열두 개. */
  common: string[]
  /** 고른 분류의 속성 열 — 같은 열쇠는 한 번. `source` 는 정한 곳(자기 분류 이름 또는 "…에서 물려받음"). */
  attrs: { column: string; label: string; format: string; required: boolean; source: string }[]
  /** 예시 파일 미리보기 — 머리글과 예시 행 하나. */
  header: string[]
  example: string[]
  filename: string | null
}
