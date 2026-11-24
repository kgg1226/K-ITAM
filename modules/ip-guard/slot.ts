import type { Slot } from '@/core/slots'
import { canManageIpGuard, canSeeLoginLog } from '@/core/domain/auth/policy'

// 층 2 — CLAUDE.md 의 표. 다른 모듈을 읽지 않는다. 표와 집행은 core 에 있다(02-data-model).
export const slot: Slot = {
  id: 'ip-guard',
  layer: 2,
  navs: [
    { label: '로그인 이력', href: '/settings/login-log', order: 96, can: canSeeLoginLog, icon: 'login' },
    // 접근 통제 한 흐름이라 탭으로 묶는다(04-ui "메뉴를 늘리는 대신 탭으로"). 차단을 보다가 목록을 고치러 간다.
    { label: 'IP 제한', href: '/settings/ip', order: 96.1, group: '/settings/login-log', can: canManageIpGuard },
  ],
  jobs: [
    {
      // login_log 1년(05-operations "보관 기간 정리 작업" · 절대 규칙 9).
      name: 'login-log-cleanup',
      cron: '0 2 * * *',
      run: async () => (await import('./service')).runLoginLogCleanup(),
    },
  ],
}
