/**
 * 기능이 대상을 고르는 데 쓰는 속성 키(03-decisions 13-431 · 리뷰 R-389 "영향의 집계"). 이 키의 속성 정의를 삭제하면 그 분류의 자산이
 * 알림 · 점검 · 자동 확인의 대상에서도 빠진다 — 속성 삭제 확인 창의 둘째 줄이 이 목록을 본다. 대상을 고르는 코드(`listClassIdsWithAttrIn` ·
 * `domainClassKeys` · 클라우드 `resource_id`)의 키와 `tests/arch/feature-attr-keys.test.ts` 가 대조한다.
 */
export const FEATURE_ATTR_KEYS: readonly string[] = [
  'install_location', // 설치 위치(정기 점검 · 실사)
  'wifi_encryption', // 무선 암호화(정기 점검)
  'inspect_cycle', // 점검 주기(정기 점검)
  'mdm', // PC 관리 도구(정기 점검)
  'disk_enc', // 디스크 암호화(정기 점검)
  'rack', // 랙(네트워크 구성도)
  'ssl_expires', // 인증서 만료일(자동 확인 · 곧 만료)
  'domain_expires', // 도메인 만료일(자동 확인 · 곧 만료)
  'resource_id', // 클라우드 리소스 ID(클라우드 연결)
]
