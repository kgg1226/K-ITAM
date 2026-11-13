// Prisma 가 만든 타입을 쓰지 않는다. 저장소를 바꿔도 이 파일은 그대로 남는다.

export type OpStatus = 'IN_USE' | 'WIPE_REQUIRED' | 'IN_STOCK' | 'REPAIR' | 'DISPOSED'
export type IncidentStatus = 'NONE' | 'SUSPECT_LOST' | 'INVESTIGATING' | 'LOST'
export type CiaSource = 'INHERITED' | 'MANUAL'

export type Grade = 1 | 2 | 3
export type Cia = { c: Grade; i: Grade; a: Grade }

export type Asset = {
  id: string
  /** 낙관적 잠금용. 저장할 때마다 1 올라간다. */
  version: number
  assetNo: string
  serial: string | null
  name: string
  /** 말단 분류. 속성 입력칸과 자산번호의 {분류} 자리를 정한다. */
  classId: string | null
  attrs: Record<string, unknown>
  opStatus: OpStatus
  incidentStatus: IncidentStatus
  auditUnchecked: boolean
  holderId: string | null
  cia: Cia
  ciaSource: CiaSource
  /** 등급을 물려준 직무. 재고가 되면 비운다. */
  inheritedFrom: string | null
  /** 상태가 아니라 날짜다. 지나도 계속 쓴다. */
  warrantyUntil: string | null
  eolUntil: string | null
  model: string | null
  osProduct: string | null
  osRelease: string | null
  osEdition: string | null
}

export type AssetEventInput = {
  assetId: string
  type: string
  before: unknown
  after: unknown
  actorId: string | null
  source: 'ui' | 'csv' | 'api' | 'system'
  /** CSV 가져오기 묶음. 가져오기와 그 되돌리기만 단다(03-flows 14). */
  batchId?: string | null
  /** 사람이 적은 사유. 분실 신고·판정(03-flows 8). */
  note?: string | null
}
