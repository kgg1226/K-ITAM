import type { Asset, AssetEventInput, IncidentStatus, OpStatus } from './types'
import type { NotifyTaskKind } from '../notify/kinds'

/** 반출 칸 — 등록 때는 받지 않는다(반출 기록으로만 채운다, 03-flows 29) */
export type CarryKeys = 'carryOutAt' | 'carryOutReason' | 'carryOutMemo' | 'carryOutApproverId' | 'carryInDueAt'

export interface AssetRepo {
  findById(id: string): Promise<Asset | null>
  findByAssetNo(assetNo: string): Promise<Asset | null>
  /** 시리얼은 비어 있을 수 있으므로 부분 유니크다. 겹침을 미리 보고 사람이 읽을 메시지를 준다. */
  findBySerial(serial: string): Promise<Asset | null>
  /** 구매가 · 취득일은 등록 때 받지 않는다 — `cost` 가 core 창구로 따로 적는다(02-data-model `asset.purchasePrice`). */
  create(asset: Omit<Asset, 'id' | 'version' | 'incidentKind' | 'repairAfterReturn' | 'purchasePrice' | 'purchasedAt' | 'noReplace' | 'loanApproverId' | 'loanReason' | 'loanDueAt' | 'sharedOrgId' | 'osDetail' | 'osDetailAt' | CarryKeys> & Partial<Pick<Asset, 'osDetail' | 'osDetailAt'>>): Promise<Asset>
  /**
   * 그 상태인 자산 수 — **남은 일이 0이 되었는지** 본다(03-flows 17 "처리 완료와 누르면 가는 곳"). 같은 트랜잭션에서
   * 읽어야 방금 바꾼 자산까지 센다.
   */
  count(where: { opStatus?: OpStatus; incidentStatus?: IncidentStatus; notLost?: true }): Promise<number>
  /**
   * 그 사람이 퇴사했는가 — 분실로 확정한 자산을 되찾을 때 운영 상태를 정한다(03-flows loss "분실로 확정한 자산", 13-461 · 리뷰 R-428).
   * 분실 자산은 퇴사를 막지 않으므로 사용자가 그 사이 퇴사했을 수 있다.
   */
  holderLeft(holderId: string): Promise<boolean>
  /** version 이 어긋나면 ConflictError 를 던진다. 뒤에 쓴 쪽이 이기지 않게 한다. */
  save(asset: Asset): Promise<void>
  /** 여러 자산을 한 번에 읽는다 — 대량 작업(실사 마감)이 자산마다 조회하지 않게 한다. 없는 id 는 빠진다. */
  findManyByIds(ids: readonly string[]): Promise<Asset[]>
  /**
   * 실사 미확인 표시를 일괄로 바꾼다(실사 마감, 리뷰 R-380). 자산마다 읽은 version 이 그대로일 때만 바꾸고 version 을 올린다.
   * 하나라도 어긋나면 ConflictError 를 던진다 — `save` 와 같은 낙관적 잠금.
   */
  setAuditUncheckedMany(assets: readonly Pick<Asset, 'id' | 'version'>[], value: boolean): Promise<void>
}

export interface AssetEventRepo {
  append(e: AssetEventInput): Promise<void>
  /** 이력 여러 건을 한 번에 남긴다(대량 작업). 순서와 내용은 `append` 를 차례로 부른 것과 같다. */
  appendMany(es: readonly AssetEventInput[]): Promise<void>
}

/**
 * 자산번호 발급기. 카운터를 올리는 일은 자산을 만드는 트랜잭션 안에 있어야 하므로
 * 트랜잭션 경계가 함께 넘겨준다. 구현은 core/infra 가 한다.
 */
export interface AssetNoIssuer {
  issue(classCode: string | null): Promise<string>
}

/**
 * 트랜잭션 경계. run 안에서 받은 저장소만 쓴다.
 * 상태 변경과 이력 기록이 같은 경계에 들어가도록 강제하는 장치다.
 */
/**
 * 할 일 알림을 처리 완료로 바꾸는 창구(03-decisions 13-28). 자산을 바꾸는 **같은 트랜잭션**에서 부른다 — 일과 표시가
 * 함께 되거나 함께 되돌아간다(절대 규칙 6). `targetId` 가 null 이면 그 종류 전부 — 남은 일이 0일 때만 부른다.
 */
export interface NoticeRepo {
  resolve(kind: NotifyTaskKind, targetId: string | null): Promise<number>
}

export interface UnitOfWork {
  run<T>(
    fn: (repos: {
      asset: AssetRepo
      event: AssetEventRepo
      assetNo: AssetNoIssuer
      notice: NoticeRepo
    }) => Promise<T>,
  ): Promise<T>
}
