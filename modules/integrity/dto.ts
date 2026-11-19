// CSV 가져오기 화면이 주고받는 값. 시각은 한국 시각 문자열.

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
}

export type ImportPreviewDto = {
  batch: ImportBatchDto
  /** 가져오지 않는 칸 — 열이 있었다(03-flows 14 "빼는 칸"). */
  ignored: { column: string; reason: string }[]
  /** 모르는 열. 무시한다. */
  unknown: string[]
  counts: { created: number; updated: number; unchanged: number; conflict: number; error: number }
  /** 미리보기(READY)일 때만 있다. */
  rows: PreviewRowDto[]
  /** 적용한 뒤 남은 충돌 기록. */
  conflicts: { rowNo: number; matchType: string; field: string; oldValue: string | null; newValue: string | null }[]
}

export type RevertPlanDto = {
  revert: { assetId: string; assetNo: string; name: string }[]
  skip: { assetId: string; assetNo: string; name: string; reason: 'CHANGED_LATER' | 'EXPIRED' }[]
}
