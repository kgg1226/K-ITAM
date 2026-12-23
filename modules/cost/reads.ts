// 다른 모듈에 공개하는 읽기 전용 창구. 쓰기는 공개하지 않는다.
// 층 3 의 expiry 가 만료 알림을 만들 때 이것을 부른다.

// 공개 함수가 돌려주는 타입도 여기서 내보낸다. 상대 모듈은 dto.ts 를 직접 보지 않는다.
export type { ContractCycle, ContractYearDto, CostExportDto, CostExportRowDto, MonthlyCostDto, RenewalDto, SoftwareRenewalsDto, TargetCostDto } from './dto'

import type { Ctx } from '@/core/domain/auth/ctx'
import type { AssetDay } from '@/core/slots'
import { ko } from './locales/ko'
import { countRenewals, countUnlinkedCloudAccounts, getAssetPurchaseInfo, getTargetCosts, listContractYears, listCostsForExport, listMonthlyCosts, listRenewals, listSoftwareRenewals } from './service'

/** 갱신이 다가온 계약. 해지·보관된 계약은 들어가지 않는다. */
export { listRenewals }

/** 갱신 건수. 알림이 쓰는 숫자는 목록 상한과 무관해야 한다. */
export { countRenewals }

/** 대상별 이번 달 비용과 가장 이른 갱신일. 일회성 몫은 따로 온다. */
export { getTargetCosts }

/** 한 달의 계약·월 환산·결제. 월간 내보내기의 넷째 파일(evidence, 단계 8). */
export { listMonthlyCosts }

/** 즉시 내보내기 "비용" — 기간 안에 걸친 계약마다 한 줄과 기간 합(evidence, 03-decisions 13-108) */
export { listCostsForExport }

/** 소프트웨어 · 플랜의 갱신일 — 즉시 내보내기 "소프트웨어" 의 갱신일 칸(evidence, 03-decisions 13-109) */
export { listSoftwareRenewals }

/**
 * 계약 하나가 든 갱신 사슬의 연도별 비용 — 오래된 순, 원화 금액 · 전년 대비 %(03-decisions 13-166 ③, 리뷰 R-72). 계약 상세 "연도별 비용" 이
 * 쓰고, 재무 숫자 "마"(내년 예상 금액)를 고르면 같은 함수를 쓴다. 비용 조회 권한 — 없으면 404.
 */
export { listContractYears }

/**
 * 자산 상세 "라이프사이클" 축의 취득일(core `assetDays`, 03-decisions 13-252 · 리뷰 R-190) — "구매 정보" 조각과 같은 값 · 같은 판정
 * (계약 연동 → 개별 입력). 이 사람에게 구매 정보가 숨김이면 날을 돌려주지 않고, 보이지만 비어 있으면 null(머리의 "미입력")
 */
export async function assetAcquiredDays(ctx: Ctx, assetId: string): Promise<AssetDay[]> {
  const p = await getAssetPurchaseInfo(ctx, assetId)
  if (!p) return []
  // 구매가 없이 취득일만 적은 자산도 취득일이 있다 — 계약 연동이면 계약의 날, 아니면 개별 입력 칸의 날
  return [{ key: 'acquired', role: 'start', label: ko.lifeAcquiredLabel, day: p.day ?? p.manual?.day ?? null }]
}

/** 연결할 계약이 없는 클라우드 계정 수 — 일반 설정 외부 연동 "AWS 읽기 연결" 줄 아래 한 줄(13-342 · 리뷰 R-288) */
export { countUnlinkedCloudAccounts }
