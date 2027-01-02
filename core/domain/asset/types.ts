// Prisma 가 만든 타입을 쓰지 않는다. 저장소를 바꿔도 이 파일은 그대로 남는다.

export type OpStatus = 'IN_USE' | 'WIPE_REQUIRED' | 'IN_STOCK' | 'REPAIR' | 'DISPOSED'
export type IncidentStatus = 'NONE' | 'SUSPECT_LOST' | 'INVESTIGATING' | 'LOST'
/** 보안 사고 종류(03-flows 8, 03-decisions 13-286). 사고 상태가 NONE 이면 비어 있다. */
export type IncidentKind = 'LOSS' | 'MALWARE' | 'LEAK' | 'CARRY' | 'OTHER'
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
  /** 사고 종류 — 신고 때 채우고 NONE 으로 돌아가면 비운다(리뷰 R-240) */
  incidentKind: IncidentKind | null
  auditUnchecked: boolean
  /**
   * 회수한 뒤 수리 중(02-data-model `asset.repairAfterReturn`, 03-decisions 13-435 · 리뷰 R-394). 초기화 필요에서 수리 입고하면 참,
   * 수리를 완료하면 거짓이다. 수리 중이 아닌 자산에서는 참일 수 없다(DB 검사 제약).
   */
  repairAfterReturn: boolean
  holderId: string | null
  /**
   * 공용 자산의 사용 조직(02-data-model `asset.sharedOrgId`, 03-decisions 13-321 · 리뷰 R-273). `holderId` 와 함께 찰 수 없다.
   * 회수 접수 때는 두고 초기화 완료 · 폐기 때 비운다(03-flows 6 "공용 배정").
   */
  sharedOrgId: string | null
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
  /**
   * OS 상세 버전(빌드 번호)과 기록일(YYYY-MM-DD, 02-data-model `asset.osDetail`, 03-decisions 13-444 · 리뷰 R-414). 함께 있거나 함께
   * 비어 있다. 기록일은 값이 변경될 때 서버가 정한다(`core/domain/asset/os-detail.ts` `nextOsDetail`).
   */
  osDetail: string | null
  osDetailAt: string | null
  /**
   * 개별 구매가(원, 정수 문자열)와 취득일 — 연동한 일회성 계약이 없을 때만 쓴다(02-data-model `asset.purchasePrice`,
   * 03-decisions 7-3). 쓰는 것은 `cost` 가 core 창구(`core/app/asset/purchase.ts`)로만 한다. 이력의 전 · 후에 자산 전체를
   * 담으므로 문자열로 둔다 — bigint 는 JSON 으로 바뀌지 않는다.
   */
  purchasePrice: string | null
  purchasedAt: string | null
  /** 교체 안 함 — 재무 "교체 예상가" 에서만 뺀다(02-data-model `asset.noReplace`, 03-decisions 13-187, 리뷰 R-99) */
  noReplace: boolean
  /**
   * 지금 대여(02-data-model `asset.loan*`, 03-decisions 13-255, 리뷰 R-193) — 보조저장매체 표시 분류의 자산을 배정할 때
   * 채우고 회수할 때 비운다. 승인자는 임직원 id, 반납 예정일은 YYYY-MM-DD.
   */
  loanApproverId: string | null
  loanReason: string | null
  loanDueAt: string | null
  /**
   * 지금 반출(02-data-model `asset.carryOut*`, 03-decisions 13-256, 리뷰 R-194) — 반출 기록 때 채우고 반입 기록 때 비운다. 운영 상태와 무관.
   * 날짜는 YYYY-MM-DD, 승인자는 임직원 id. 메모는 사유가 기타일 때 필수(다른 사유면 비어 있어도 된다).
   */
  carryOutAt: string | null
  carryOutReason: CarryOutReason | null
  carryOutMemo: string | null
  carryOutApproverId: string | null
  carryInDueAt: string | null
}

/** 반출 사유(03-flows 29) — 수리 맡김 · 외부 설치 · 출장/행사 · 기타 */
export type CarryOutReason = 'REPAIR' | 'INSTALL' | 'TRIP' | 'OTHER'

/** 반출 기록 때 받는 칸(03-flows 29) */
export type AssetCarry = { outAt: string; reason: CarryOutReason; memo: string | null; approverId: string; dueAt: string }

/** 대여 배정 때 받는 세 칸(03-flows 28) */
export type AssetLoan = { approverId: string; reason: string; dueAt: string }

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
