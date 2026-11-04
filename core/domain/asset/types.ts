// Prisma 가 만든 타입을 쓰지 않는다. 저장소를 바꿔도 이 파일은 그대로 남는다.

export type OpStatus = 'IN_USE' | 'WIPE_PENDING' | 'IN_STOCK' | 'REPAIR' | 'DISPOSED'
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
  attrs: Record<string, unknown>
  opStatus: OpStatus
  incidentStatus: IncidentStatus
  auditFlag: boolean
  holderId: string | null
  cia: Cia
  ciaSource: CiaSource
}

export type AssetEventInput = {
  assetId: string
  type: string
  before: unknown
  after: unknown
  actorId: string | null
  source: 'ui' | 'csv' | 'api' | 'system'
}
