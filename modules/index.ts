import type { Slot } from '@/core/slots'
import { slot as classification } from './classification/slot'
import { slot as directory } from './directory/slot'
import { slot as lifecycle } from './lifecycle/slot'
import { slot as account } from './account/slot'
import { slot as cost } from './cost/slot'
import { slot as eol } from './eol/slot'
import { slot as expiry } from './expiry/slot'
import { slot as ipGuard } from './ip-guard/slot'
import { slot as loss } from './loss/slot'
import { slot as inventoryAudit } from './inventory-audit/slot'
import { slot as integrity } from './integrity/slot'

// 모듈을 추가할 때 여기에 한 줄씩 넣는다. 지울 때도 여기서 한 줄을 뺀다.
export const slots: Slot[] = [classification, directory, lifecycle, account, cost, eol, expiry, ipGuard, loss, inventoryAudit, integrity]
