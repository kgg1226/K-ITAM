import { AcquiredOnField } from './acquired-on-field'

/**
 * 자산 등록 칸의 "취득일"(core 의 조각 자리 `asset.new`, screens "다른 화면에 더하는 칸", 03-decisions 13-198 · 리뷰 R-112). 자산 상세 "구매 정보" 의
 * 입력 칸과 같은 판정(`canWritePurchase`)일 때만 등록돼 있다(`slot.ts` 의 `can`). 서버도 같은 판정으로 막는다(`recordNewAssetPurchaseTx`).
 */
export default function AssetNewAcquired() {
  return <AcquiredOnField />
}
