// 정기 점검 저장 트랜잭션 안에서 부르는 일(04-architecture `checkCounts`).
// **받은 tx 로만 쓴다** — 이 파일은 prisma 를 부르지 않고, 부르는 service 함수는 `…Tx` 로 끝나며 tx 로만 쓴다(tests/arch/hooks.test.ts).
import type { CheckCounter, CheckItemLoader } from '@/core/slots'
import { countPublicServersTx, countRecoveryTx, countInstallLocationsTx, listSecuritySystemItemsTx } from './service'

/** 정기 점검 "재해 복구 시험" 완료 때 남길 건수(03-flows 26 · 13-302 · 리뷰 R-256) — 핵심 자산 · 복구 계획 없음 · 시험 기록 없음 · 시험 1년 지남 · 목표 밖 */
export const drTestCounts: CheckCounter = (tx) => countRecoveryTx(tx)

/** 정기 점검 "공개 서버 점검" 완료 때 남길 건수(03-flows 26 · 13-319 ④ · 리뷰 R-271) — 외부 공개 자산 · 관리 포트 열림 */
export const publicServerCounts: CheckCounter = (tx) => countPublicServersTx(tx)

/** 정기 점검 "보안시스템 정책 검토" 완료 창 · 저장 맞춤의 대상 자산 줄(03-flows 26 · 13-314 · 리뷰 R-266) */
export const securitySystemItems: CheckItemLoader = (tx) => listSecuritySystemItemsTx(tx)

/** 정기 점검 "설치 위치 현행화" 완료 때 남길 위치별 대수 · 위치 미지정 수(03-flows 26 · 13-316 · 리뷰 R-268). 완료 창 표도 이 값을 미리 그린다 */
export const installLocationCounts: CheckCounter = async (tx) => {
  const c = await countInstallLocationsTx(tx)
  return { locations: c.locations.map((l) => ({ name: l.name, protectedZone: l.protectedZone, count: l.count })), unassigned: c.unassigned }
}
