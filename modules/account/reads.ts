// 다른 모듈에 공개하는 읽기 전용 창구. 쓰기는 공개하지 않는다.
// 층 2 의 cost 가 소프트웨어 현황 화면을 그릴 때 이 넷만 부른다.
import type { Ctx } from '@/core/domain/auth/ctx'

// 공개 함수가 돌려주는 타입도 여기서 내보낸다. 상대 모듈은 dto.ts 를 직접 보지 않는다.
export type {
  AccountDto, AccountStatus, PlanDto, ReclaimRowDto, SeatCountDto, SoftwareDto, SoftwareType,
} from './dto'
import type { SeatCountDto } from './dto'

import {
  countReclaimPending, getSoftware, listAccounts, listReclaimPending, listSoftware,
  listSoftwareNames,
} from './service'

/** 소프트웨어 목록. 플랜별 좌석까지 들어 있다. 계약 대상 고르기와 현황 화면이 쓴다. */
export { listSoftware }

/** 소프트웨어 한 건. 계약 목록이 대상 이름을 보여줄 때 쓴다. */
export { getSoftware }

/** 계정 목록. 소프트웨어 상세의 계정 블록이 쓴다. */
export { listAccounts }

/** 퇴사자가 아직 들고 있는 계정. 만료 알림이 날마다 함께 센다. */
export { listReclaimPending, countReclaimPending }

/**
 * 여러 소프트웨어의 이름을 한 번에. 계약 목록이 대상 이름을 채울 때 쓴다.
 * 건마다 getSoftware 를 부르면 계약 50건에 질의가 150번 돈다.
 */
export { listSoftwareNames }

/** 그 소프트웨어의 플랜별 좌석. 현황 화면의 좌석 막대가 쓴다. */
export async function countSeats(ctx: Ctx, softwareId: string): Promise<SeatCountDto[]> {
  const sw = await getSoftware(ctx, softwareId)
  return sw.plans.map((p) => ({
    planId: p.id, name: p.name, seatTotal: p.seatTotal, used: p.used, over: p.over,
  }))
}
