import type { Asset, AssetEventInput } from './types'

export interface AssetRepo {
  findById(id: string): Promise<Asset | null>
  findByAssetNo(assetNo: string): Promise<Asset | null>
  /** 시리얼은 비어 있을 수 있으므로 부분 유니크다. 겹침을 미리 보고 사람이 읽을 메시지를 준다. */
  findBySerial(serial: string): Promise<Asset | null>
  /** 구매가 · 취득일은 등록 때 받지 않는다 — `cost` 가 core 창구로 따로 적는다(02-data-model `asset.purchasePrice`). */
  create(asset: Omit<Asset, 'id' | 'version' | 'purchasePrice' | 'purchasedAt'>): Promise<Asset>
  /** version 이 어긋나면 ConflictError 를 던진다. 뒤에 쓴 쪽이 이기지 않게 한다. */
  save(asset: Asset): Promise<void>
}

export interface AssetEventRepo {
  append(e: AssetEventInput): Promise<void>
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
export interface UnitOfWork {
  run<T>(
    fn: (repos: {
      asset: AssetRepo
      event: AssetEventRepo
      assetNo: AssetNoIssuer
    }) => Promise<T>,
  ): Promise<T>
}
