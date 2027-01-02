// 관리자 설정 화면의 머리(screens.md "관리자 설정", 시안 AdminSettings, 단계 U-6) — 모든 탭이 같은 머리를 쓴다.
// 접속 보안 탭은 ip-guard 모듈의 화면이라, 머리를 만드는 일을 core 에 두고 모듈 화면이 부른다.

import type { Ctx } from '@/core/domain/auth/ctx'
import { isSuperadmin } from '@/core/domain/auth/policy'
import { groupNamesOf } from '@/core/app/access/perms'
import { adminSettingsTabs, settingsOf } from '@/core/slots'
import { ROLE_LABEL } from '@/core/locales/ko'
import { releaseHead, type ReleaseHeadDto } from '@/core/app/release/read'

export type AdminHeadDto = {
  /** 내 권한 그룹. 최고 관리자는 그룹 대신 "최고 관리자" 한 줄이다. */
  groups: string[]
  /** 볼 수 있는 탭. `readOnly` 면 "조회" 꼬리표를 단다. */
  tabs: { href: string; label: string; readOnly: boolean }[]
  /** 설정 검색의 대상 — 권한으로 거른 목록. */
  search: ReturnType<typeof settingsOf>
  /** 설치 버전 · 업데이트 확인 줄(13-315 ③ ④ · 리뷰 R-267) */
  release: ReleaseHeadDto
}

export async function adminSettingsHead(ctx: Ctx): Promise<AdminHeadDto> {
  return {
    groups: isSuperadmin(ctx) ? [ROLE_LABEL.SUPERADMIN] : await groupNamesOf(ctx.userId),
    tabs: adminSettingsTabs(ctx),
    search: settingsOf(ctx),
    release: await releaseHead(),
  }
}
