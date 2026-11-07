import type { Slot } from '@/core/slots'
import { canManageIpGuard, canSeeAccessLog } from '@/core/domain/auth/policy'

// 층 2 — CLAUDE.md 의 표. 다른 모듈을 읽지 않는다. 표와 집행은 core 에 있다(02-data-model).
export const slot: Slot = {
  id: 'ip-guard',
  layer: 2,
  navs: [
    { label: '접속 기록', href: '/settings/access-log', order: 96, can: canSeeAccessLog },
    // 접근 통제 한 흐름이라 탭으로 묶는다(04-ui "메뉴를 늘리는 대신 탭으로"). 차단을 보다가 목록을 고치러 간다.
    { label: 'IP 제한', href: '/settings/ip', order: 96.1, group: '/settings/access-log', can: canManageIpGuard },
  ],
}
