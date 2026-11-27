// IP 제한 설정 권유(03-flows 2 "설정 권유", 03-decisions ⑩ S-14). 제한이 꺼져 있으면 제한을 맡는 사람에게 **대시보드에서만** 띠로
// 권한다. "표시하지 않기" 는 그 사람의 화면 안내(`user_pref.dismissedGuides`)에 `IP_GUIDE` 를 넣고, 일반 설정 › 화면 안내의
// "IP 제한 안내" 스위치로 다시 켠다. 예전의 "30일 동안 보지 않기"(`ip_setting.noticeMutedAt`, 모두가 함께 쓰는 칸)는 더 쓰지 않는다.

import { prisma } from '@/core/infra/db'
import type { Ctx } from '@/core/domain/auth/ctx'
import { canManageIpGuard } from '@/core/domain/auth/policy'
import { IP_GUIDE, dismissedGuidesOf } from '@/core/app/settings/prefs'

/** 띠를 그릴지 — IP 제한을 맡는 사람이고, 제한이 꺼져 있고, 그 사람이 띠를 닫지 않았을 때. */
export async function shouldSuggestIpGuard(ctx: Ctx | null): Promise<boolean> {
  if (!ctx || !canManageIpGuard(ctx)) return false
  const [s, dismissed] = await Promise.all([
    prisma.ipSetting.findUnique({ where: { id: 1 }, select: { enabled: true } }),
    dismissedGuidesOf(ctx),
  ])
  return !s?.enabled && !dismissed.includes(IP_GUIDE)
}
