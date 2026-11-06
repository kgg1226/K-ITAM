export const ko = {
  digestTitle: (n: number) => `만료·회수·지원 종료 ${n}건을 확인하세요`,
  digestHead: (on: string) => `${on} 기준으로 챙길 것입니다.`,
  warrantyTitle: '[보증 만료]',
  renewalTitle: '[계약 갱신]',
  reclaimTitle: '[회수 대기]',
  eolTitle: '[보안 지원 종료]',
  eolVerdict: { UPGRADE: 'OS 업그레이드 필요', REPLACE: '기기 교체' } as const,
  none: '없음',
} as const
