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
}
