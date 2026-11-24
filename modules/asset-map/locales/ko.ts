import { common } from '@/core/locales/ko'

export const ko = {
  ...common,
  // 대시보드 "최근 변경"(screens.md "대시보드", 단계 U-7b)
  recentTitle: '최근 변경',
  recentEmpty: '최근 변경이 없습니다.',
  recentKind: { ASSIGN: '할당', RETURN: '반납', LOST_REPORT: '분실 신고', SEAT_ASSIGN: '할당', SEAT_RELEASE: '해제' },
  recentPeople: (n: number) => `${n}명`,
} as const
