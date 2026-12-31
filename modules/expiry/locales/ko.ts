import { common } from '@/core/locales/ko'

export const ko = {
  ...common,

  digestTitle: (n: number) => `만료·회수·보안 지원 종료 ${n}건을 확인하십시오`,
  digestHead: (on: string) => `${on} 기준으로 확인할 항목입니다.`,
  // 끝나는 날 이름(03-decisions 13-97 · 리뷰 R-52) — 무엇이 끝나는지 붙인다
  warrantyBlock: '[무상 수리 만료]',
  renewalBlock: '[계약 갱신]',
  reclaimBlock: '[회수 대기]',
  eolBlock: '[보안 지원 종료]',
  none: '없음',
  // 대시보드 "오늘 할 일" 카드(screens.md "대시보드", 단계 U-7)
  expiryTodayLabel: '30일 안에 만료',
  soonTitle: '곧 만료',
  /** 곧 만료 칸 넷(13-193 ③) — 종류 꼬리표 · 대상 · 날짜 · 남은 날("n일 남음 / n일 지남") */
  soonCols: { kind: '종류', target: '대상', on: '날짜', days: '잔여일' },
  soonKind: { WARRANTY: '무상 수리', CONTRACT: '계약 갱신', LOAN: '반납', CARRY: '반입', DOMAIN: '도메인', CERT: '인증서', EXTERNAL: '외부 인력' },
  /** 도메인 줄 대상 끝 — 속성 auto_renew 가 켜짐(03-flows 33) */
  soonAutoRenew: '자동 갱신',
  soonEmpty: '30일 안에 끝나는 무상 수리 · 계약이 없습니다.',
  expiryTodayParts: (contracts: number, warranty: number) => `계약 ${contracts} · 무상 수리 ${warranty}`,
  // 비용 조회 권한이 없을 때 — 계약 수를 보이지 않는다(리뷰 R-63 가)
  expiryTodayWarranty: (warranty: number) => `무상 수리 ${warranty}`,
} as const
