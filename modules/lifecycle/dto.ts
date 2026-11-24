import type { AttrDefDto } from '@/modules/classification/reads'

export type OpStatus = 'IN_USE' | 'WIPE_REQUIRED' | 'IN_STOCK' | 'REPAIR' | 'DISPOSED'
export type IncidentStatus = 'NONE' | 'SUSPECT_LOST' | 'INVESTIGATING' | 'LOST'
export type Grade = 1 | 2 | 3

/** 목록 한 줄. docs/screens.md 의 열 목록을 그대로 따른다. */
export type AssetRowDto = {
  id: string
  assetNo: string
  name: string
  classPath: string
  /**
   * 사용자 이름. **정보 공개 범위 `asset.holder` 가 숨김이면 칸이 없다**(07-permissions, 단계 U-4) — 없는 것(null)과
   * 숨긴 것(칸 없음)을 가른다. 본인 자산은 늘 온다(05-questions U4-3).
   */
  holderName?: string | null
  opStatus: OpStatus
  incidentStatus: IncidentStatus
  auditUnchecked: boolean
  warrantyUntil: string | null
  /** 보증 만료까지 남은 날. 지난 건은 음수. 없으면 null. */
  warrantyDays: number | null
}

export type AssetEventDto = {
  id: string
  type: string
  at: string
  /** 수행자 표시 — "이름 (이메일)" · "알 수 없음 (앞 8자)" · "시스템"(screens.md "수행자 표시"). ID 는 보내지 않는다. */
  actor: string
  source: string
}

export type AssetDetailDto = {
  id: string
  version: number
  assetNo: string
  /** 일련번호. `asset.serial` 이 숨김이면 칸이 없다(단계 U-4). */
  serial?: string | null
  name: string
  classId: string | null
  classPath: string
  /** 분류별 속성 값. `asset.attrs` 가 숨김이면 칸이 없다(단계 U-4). */
  attrs?: Record<string, unknown>
  /** 상속이 적용된 입력칸 정의. 상세와 수정 화면이 같은 목록을 쓴다. */
  attrDefs: AttrDefDto[]
  opStatus: OpStatus
  incidentStatus: IncidentStatus
  auditUnchecked: boolean
  /** `asset.holder` 가 숨김이면 id 와 이름을 **함께** 뺀다 — id 를 임직원 목록과 맞대 알아내지 못하게(U4-3). 본인 자산은 늘 온다. */
  holderId?: string | null
  holderName?: string | null
  cia: { c: Grade; i: Grade; a: Grade }
  ciaSource: 'INHERITED' | 'MANUAL'
  warrantyUntil: string | null
  eolUntil: string | null
  model: string | null
  osProduct: string | null
  osRelease: string | null
  osEdition: string | null
  /** 다음에 누를 수 있는 동작만 담는다. 화면이 전이표를 다시 알 필요가 없다. */
  allowed: ('ASSIGN' | 'RETURN' | 'WIPE_DONE' | 'REPAIR_IN' | 'REPAIR_OUT' | 'DISPOSE')[]
  events: AssetEventDto[]
}

export type DashboardDto = {
  total: number
  byStatus: { status: OpStatus; count: number }[]
  /** 이번 달 보증 만료 */
  warrantyThisMonth: number
  /** 조치 필요 — 초기화 필요와 실사 미확인 */
  wipeRequired: number
  auditUncheckedCount: number
}

/** 첨부 한 줄(03-flows 16). 열쇠·올린 사람 id 는 내려보내지 않는다. */
export type AttachmentDto = {
  id: string
  filename: string
  size: number
  at: string
}
