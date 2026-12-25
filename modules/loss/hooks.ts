// 정기 점검 저장 트랜잭션 안에서 부르는 일(04-architecture `checkCounts`).
// **받은 tx 로만 쓴다** — 이 파일은 prisma 를 부르지 않고, 부르는 service 함수는 `…Tx` 로 끝나며 tx 로만 쓴다(tests/arch/hooks.test.ts).
import type { CheckCounter } from '@/core/slots'
import { countDrillReviewTx, countViolationReviewTx } from './service'

/** 정기 점검 "보안 위반 조치 검토" 완료 때 남길 건수(03-flows 26 · 13-325 ② · 리뷰 R-277) — 그 반기의 종류별 탐지 · 조치 수. 완료 창 표도 줄의 반기로 미리 그린다 */
export const violationCounts: CheckCounter = (tx, period) => countViolationReviewTx(tx, period)

/** 정기 점검 "사고 대응 모의훈련" 완료 때 남길 건수(03-flows 26 · 13-343 ④ · 리뷰 R-289) — 그 해 훈련 수 · 판정 수 · 걸린 시간 합과 표의 줄. 완료 창 표도 줄의 해로 미리 그린다 */
export const drillCounts: CheckCounter = (tx, period) => countDrillReviewTx(tx, period)
