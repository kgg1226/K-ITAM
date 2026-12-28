// 정기 점검 저장 트랜잭션 안에서 부르는 일(04-architecture `checkCounts`).
// **받은 tx 로만 쓴다** — 이 파일은 prisma 를 부르지 않고, 부르는 service 함수는 `…Tx` 로 끝나며 tx 로만 쓴다(tests/arch/hooks.test.ts).
import type { CheckCounter, CheckDoneHook, CheckItemLoader, CheckPeopleLoader } from '@/core/slots'
import { countInternetControlTx, countWirelessTx, countWorkplaceTx, countPublicServersTx, countRecoveryTx, countInstallLocationsTx, countSiteWorkTx, listInternetControlItemsTx, listInternetNoDevicePeopleTx, listProtectiveItemsTx, listSecuritySystemItemsTx, updateInspectedTx } from './service'

/** 정기 점검 "재해 복구 테스트" 완료 때 남길 건수(03-flows 26 · 13-302 · 리뷰 R-256) — 핵심 자산 · 복구 계획 없음 · 테스트 기록 없음 · 테스트 1년 지남 · 목표 밖 */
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

/** 정기 점검 "보호설비 점검" 완료 창 줄 — 이번 분기에 점검 주기가 돌아온 설비(03-flows 26 · 13-317 · 리뷰 R-269) */
export const protectiveItems: CheckItemLoader = (tx, today) => listProtectiveItemsTx(tx, today)

/** 정기 점검 "보호설비 점검" 완료 뒤 — 그 설비의 마지막 점검일을 완료일로(04-architecture `checkDone`) */
export const protectiveDone: CheckDoneHook = (tx, items, day) => updateInspectedTx(tx, items, day)

/** 정기 점검 "비인가 무선 점검" 완료 때 남길 건수(03-flows 26 · 13-320 · 리뷰 R-272) — 무선 AP · 약한 설정 수와 업무 · 외부인별 수. 완료 창 표도 이 값을 미리 그린다 */
export const wirelessCounts: CheckCounter = (tx) => countWirelessTx(tx)

/** 정기 점검 "업무환경 보안 점검" 완료 때 남길 건수(03-flows 26 · 13-321 · 리뷰 R-273) — 공용 기기 대수와 공용 PC 보안 상태. 완료 창 표도 이 값을 미리 그린다 */
export const workplaceCounts: CheckCounter = (tx) => countWorkplaceTx(tx)

/** 정기 점검 "인터넷 접속 통제 확인" 완료 때 남길 대상자 · 대상 단말 · 단말 없는 대상자 수(03-flows 26 · 13-322 · 리뷰 R-274) */
export const internetControlCounts: CheckCounter = (tx) => countInternetControlTx(tx)

/** 정기 점검 "인터넷 접속 통제 확인" 완료 창에 미리 채울 대상 단말 줄(13-322 · 리뷰 R-274) — 사용자 이름은 화면용 */
export const internetControlItems: CheckItemLoader = (tx) => listInternetControlItemsTx(tx)

/** 정기 점검 "인터넷 접속 통제 확인" 완료 창 "단말 없음 k명" 펼침 목록(13-358 · 리뷰 R-274) — 화면용 */
export const internetControlPeople: CheckPeopleLoader = (tx) => listInternetNoDevicePeopleTx(tx)

/** 정기 점검 "보호구역 작업 기록 검토" 완료 때 남길 건수(03-flows 26 · 13-324 · 리뷰 R-276) — 그 분기의 작업 기록 · 외부 업체 · 종류별 수. 완료 창 표도 줄의 분기로 미리 그린다 */
export const siteWorkCounts: CheckCounter = (tx, period) => countSiteWorkTx(tx, period)
