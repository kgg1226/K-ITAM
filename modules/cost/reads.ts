// 다른 모듈에 공개하는 읽기 전용 창구. 쓰기는 공개하지 않는다.
// 층 3 의 expiry 가 만료 알림을 만들 때 이것을 부른다.

// 공개 함수가 돌려주는 타입도 여기서 내보낸다. 상대 모듈은 dto.ts 를 직접 보지 않는다.
export type { ContractCycle, CostExportRowDto, MonthlyCostDto, RenewalDto, SoftwareRenewalsDto, TargetCostDto } from './dto'

import { countRenewals, getTargetCosts, listCostsForExport, listMonthlyCosts, listRenewals, listSoftwareRenewals } from './service'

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
