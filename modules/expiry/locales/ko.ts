import { common } from '@/core/locales/ko'

export const ko = {
  ...common,

  digestTitle: (n: number) => `만료·회수·지원 종료 ${n}건을 확인하세요`,
  digestHead: (on: string) => `${on} 기준으로 챙길 것입니다.`,
  warrantyBlock: '[보증 만료]',
  renewalBlock: '[계약 갱신]',
  reclaimBlock: '[회수 대기]',
  eolBlock: '[보안 지원 종료]',
  none: '없음',
  // 대시보드 "오늘 할 일" 카드(screens.md "대시보드", 단계 U-7)
  expiryTodayLabel: '30일 안에 만료',
  expiryTodayParts: (contracts: number, warranty: number) => `계약 ${contracts} · 보증 ${warranty}`,
} as const
