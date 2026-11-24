import type { Slot } from '@/core/slots'
import { canAddIpAllow, canReadIpGuard, canSeeLoginLog } from '@/core/domain/auth/policy'

// 층 2 — CLAUDE.md 의 표. 다른 모듈을 읽지 않는다. 표와 집행은 core 에 있다(02-data-model).
export const slot: Slot = {
  id: 'ip-guard',
  layer: 2,
  navs: [
    { label: '로그인 이력', href: '/settings/login-log', order: 96, can: canSeeLoginLog, icon: 'login' },
    // 관리자 설정의 접속 보안 탭이다(2026-11-23 — 로그인 이력의 탭에서 옮겼다, rulebook 04-ui · screens.md). URL 은 그대로 둔다.
    { label: '접속 보안', href: '/settings/ip', order: 110.3, group: '/settings/admin', can: canReadIpGuard, edit: canAddIpAllow },
  ],
  // 설정 검색에 오를 항목(screens.md "설정 검색", 단계 U-6). 접속 보안 조회 권한이 없으면 결과에도 없다.
  settings: [
    { label: '허용 IP', path: '관리자 설정 › 접속 보안', description: '접속을 허용할 IP 목록과 IP 제한 켜기 · 끄기', href: '/settings/ip#allow', keywords: ['ip', 'ip 제한', '접속', '허용 목록', 'allowlist'], can: canReadIpGuard },
    { label: '자동 차단', path: '관리자 설정 › 접속 보안', description: '로그인 실패로 막힌 IP 의 해제 · 영구 전환', href: '/settings/ip#blocks', keywords: ['차단', 'block', 'ip'], can: canReadIpGuard },
    // 세션 정책 줄과 "세션" 검색 항목은 U-6a(세션 설정을 코드에 넣는 작업) 뒤에 더한다(05-questions U6-4 (가), step-U).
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
