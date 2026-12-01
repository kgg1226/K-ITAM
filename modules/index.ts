import type { Slot } from '@/core/slots'
import { slot as classification } from './classification/slot'
import { slot as directory } from './directory/slot'
import { slot as lifecycle } from './lifecycle/slot'
import { slot as account } from './account/slot'
import { slot as feedback } from './feedback/slot'
import { slot as cost } from './cost/slot'
import { slot as eol } from './eol/slot'
import { slot as expiry } from './expiry/slot'
import { slot as ipGuard } from './ip-guard/slot'
import { slot as loss } from './loss/slot'
import { slot as inventoryAudit } from './inventory-audit/slot'
import { slot as integrity } from './integrity/slot'
import { slot as evidence } from './evidence/slot'
import { slot as assetMap } from './asset-map/slot'

// 모듈을 추가할 때 여기에 한 줄씩 넣는다. 지울 때도 여기서 한 줄을 뺀다.
// **빠뜨리면 메뉴와 예약 작업이 조용히 사라진다** — evidence 가 단계 8 부터 여기 없어 월간 내보내기가
// 한 번도 예약되지 않았다(리뷰 01 R-14). `tests/arch/jobs.test.ts` 가 slot.ts 를 둔 모듈이 다 있는지 본다.
export const slots: Slot[] = [
  classification, directory, lifecycle, account, feedback, cost, eol, expiry, ipGuard, loss, inventoryAudit, integrity, evidence, assetMap,
]
