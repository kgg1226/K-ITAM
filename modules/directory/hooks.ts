// 정기 점검 저장 트랜잭션 안에서 부르는 일(04-architecture `checkCounts`).
// **받은 tx 로만 쓴다** — 이 파일은 prisma 를 부르지 않고, 부르는 service 함수는 `…Tx` 로 끝나며 tx 로만 쓴다(tests/arch/hooks.test.ts).
import type { CheckCounter } from '@/core/slots'
import { countKeyRolesTx, countTrainingReviewTx } from './service'

/** 정기 점검 "교육 이수 확인" 완료 때 남길 건수(03-flows 34 · 리뷰 R-238) — 재직자의 올해 이수 · 미이수, 목록 "보안" 필터와 같은 조건 */
export const trainingReviewCounts: CheckCounter = (tx) => countTrainingReviewTx(tx)

/** 정기 점검 "주요 직무자 재검토" 완료 때 남길 건수(03-flows 26 · 13-301 · 리뷰 R-255) — 주요 직무자 수 · 1등급 직무 수 */
export const keyRoleReviewCounts: CheckCounter = (tx) => countKeyRolesTx(tx)
