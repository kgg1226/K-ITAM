// 만든 뒤 같은 트랜잭션에서 잇는 일(04-architecture `onCreate`, 03-service, 03-decisions 13-198 · 리뷰 R-112).
// **받은 tx 로만 쓴다** — 이 파일은 prisma 를 부르지 않고, 부르는 service 함수는 `…Tx` 로 끝나며 tx 로만 쓴다(tests/arch/hooks.test.ts).
import type { CheckCounter, CreateHook } from '@/core/slots'
import { countVendorSecurityTx, recordNewAssetPurchaseTx } from './service'

/**
 * 자산을 만들면 등록 칸의 "취득일"(조각 `asset.new`)을 같은 트랜잭션에서 그 자산의 개별 취득일로 쓴다(screens "다른 화면에 더하는 칸").
 * 권한 · 모양은 `recordNewAssetPurchaseTx` 가 본다 — 던지면 자산도 남지 않는다.
 */
export const onAssetCreate: CreateHook = async (tx, ctx, id, extra) => {
  await recordNewAssetPurchaseTx(tx, ctx, id, extra)
}

/** 외부자 보안 이행 점검(03-flows 26 · 44, 리뷰 R-275) — 유효 계약 · 결과별 · 확인 1년 지남 수. 받은 tx 로만 센다 */
export const vendorSecurityCounts: CheckCounter = (tx) => countVendorSecurityTx(tx)
