import type { Slot } from '@/core/slots'
import { canAddIpAllow, canManageAccessLocation, canReadIpGuard, canSeeAccessLocation, canSeeLoginLog } from '@/core/domain/auth/policy'
import { ko } from './locales/ko'

// 층 2 — CLAUDE.md 의 표. 다른 모듈을 읽지 않는다. 표와 집행은 core 에 있다(02-data-model).
export const slot: Slot = {
  id: 'ip-guard',
  feature: 'access',
  layer: 2,
  // 오늘 할 일의 로그 점검은 core 의 "정기 점검 n건" 하나로 합쳤다(03-flows 26 · 13-249 ⑥, 리뷰 R-188)
  navs: [
    { label: '로그인 이력', href: '/settings/login-log', order: 96, can: canSeeLoginLog, icon: 'login' },
    // 관리자 설정의 접속 보안 탭이다(2026-11-23 — 로그인 이력의 탭에서 옮겼다, rulebook 04-ui · screens.md). URL 은 그대로 둔다.
    { label: '접속 보안', href: '/settings/ip', order: 110.3, group: '/settings/admin', can: canReadIpGuard, edit: canAddIpAllow },
    // 접속 위치 기록(screens "접속 위치", 03-flows 30 · 리뷰 R-195) — 기록 묶음의 탭(로그인 이력 뒤) · 최고 관리자 설정의 탭(권한 변경 기록 뒤)
    { label: '접속 위치', href: '/settings/access-location', order: 96.5, can: canSeeAccessLocation, icon: 'login' },
    { label: '접속 위치', href: '/admin/access-location', order: 120.4, group: '/admin/groups', can: canManageAccessLocation },
  ],
  // 가져오기 종류(flows/integrity 14-0 · 리뷰 R-322) — 접속 위치 기록이 켜져 있을 때만. 접속 위치 ⋯ 가 이 종류로 연결한다
  imports: [{
    kind: 'access', order: 5, label: ko.access.importKind, can: canSeeAccessLocation,
    enabled: async () => (await (await import('@/core/app/settings/access-location')).accessLocationMode()).on,
    load: () => import('./pages/access-import'),
  }],
  panels: [
    // 임직원 · 자산 상세 "접속 위치" 구획(최근 5줄, 0건이면 없음)과 오늘 할 일 "해외 접속 n건" — 로그인 이력 조회 권한일 때만(13-257 ⑤)
    { place: 'person.detail', order: 40, can: canSeeAccessLocation, load: () => import('./pages/access-panel') },
    { place: 'asset.detail', order: 40, can: canSeeAccessLocation, load: () => import('./pages/asset-access') },
  ],
  // 오늘 할 일 "해외 접속 n건"(확인 필요 구역, 13-376 ②)
  today: [{ zone: 'check', order: 45, can: canSeeAccessLocation, load: () => import('./pages/today-access') }],
  // 설정 검색에 오를 항목(screens.md "설정 검색", 단계 U-6). 접속 보안 조회 권한이 없으면 결과에도 없다.
  settings: [
    { label: '허용 IP', path: '관리자 설정 › 접속 보안', description: '접속을 허용할 IP 목록과 IP 제한 켜기 · 끄기', href: '/settings/ip#allow', keywords: ['ip', 'ip 제한', '접속', '허용 목록', 'allowlist'], can: canReadIpGuard },
    { label: '자동 차단', path: '관리자 설정 › 접속 보안', description: '로그인 실패로 막힌 IP 의 해제 · 영구 전환', href: '/settings/ip#blocks', keywords: ['차단', 'block', 'ip'], can: canReadIpGuard },
    { label: '접속 위치 기록', path: '최고 관리자 설정 › 접속 위치', description: '공지 첨부 뒤 켜기 · 근무지 목록 · 도시 판정', href: '/admin/access-location', keywords: ['접속 위치', '근무지', 'vpn', '해외', '재택'], can: canManageAccessLocation },
    { label: '비밀번호 최소 길이', path: '관리자 설정 › 접속 보안', description: '새로 정하거나 변경하는 비밀번호의 최소 길이(8~64, 기본 15)', href: '/settings/ip#password', keywords: ['password', '비밀번호 길이', '패스워드', '최소 길이'], can: canReadIpGuard },
    { label: '세션 정책', path: '관리자 설정 › 접속 보안', description: '세션 만료 8시간 · 유휴 30분(고정, 표시만)', href: '/settings/ip#session', keywords: ['session', '로그인 유지', '자동 로그아웃', '타임아웃', 'timeout'], can: canReadIpGuard },
  ],
  jobs: [
    {
      // login_log 1년(05-operations "보관 기간 정리 작업" · 절대 규칙 9).
      name: 'login-log-cleanup',
      purge: true,
      cron: '0 2 * * *',
      run: async () => (await import('./service')).runLoginLogCleanup(),
    },
    {
      // access_location 1년(05-operations "보관 기간 정리 작업", 13-257 ⑥) — 로그인 이력과 같은 기준 · 같은 시각
      name: 'access-location-cleanup',
      purge: true,
      cron: '0 2 * * *',
      run: async () => (await import('./service')).runAccessLocationCleanup(),
    },
    {
      // device_cookie 마지막 사용 1년 + 하루(03-decisions 13-275 ②, 리뷰 R-225) — 로그인 이력 정리보다 늦은 기준
      name: 'device-cookie-cleanup',
      purge: true,
      cron: '0 2 * * *',
      run: async () => (await import('./service')).runDeviceCookieCleanup(),
    },
    {
      // 해제된 block 1년(03-decisions 13-275 ③, 리뷰 R-225) — 해제되지 않은 차단 · 영구 차단은 남긴다
      name: 'block-cleanup',
      purge: true,
      cron: '0 2 * * *',
      run: async () => (await import('./service')).runBlockCleanup(),
    },
  ],
}
