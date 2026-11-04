import type { Asset, AssetEventInput } from './types'

export interface AssetRepo {
  findById(id: string): Promise<Asset | null>
  findByAssetNo(assetNo: string): Promise<Asset | null>
  create(asset: Omit<Asset, 'id' | 'version'>): Promise<Asset>
  /** version 이 어긋나면 ConflictError 를 던진다. 뒤에 쓴 쪽이 이기지 않게 한다. */
  save(asset: Asset): Promise<void>
}

export interface AssetEventRepo {
  append(e: AssetEventInput): Promise<void>
}

/**
 * 트랜잭션 경계. run 안에서 받은 저장소만 쓴다.
 * 상태 변경과 이력 기록이 같은 경계에 들어가도록 강제하는 장치다.
 */
export interface UnitOfWork {
  run<T>(
    fn: (repos: { asset: AssetRepo; event: AssetEventRepo }) => Promise<T>,
  ): Promise<T>
}
