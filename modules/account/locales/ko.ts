export const ko = {
  // 소프트웨어
  swTitle: '소프트웨어',
  swEmpty: '등록된 소프트웨어가 없습니다.',
  colVendor: '공급자',
  colType: '종류',
  swType: { SAAS: 'SaaS', INTERNAL: '내부 시스템', PACKAGE: '패키지' },

  // 플랜
  planTitle: '플랜',
  colSeat: '좌석',
  seatUnlimited: '무제한',
  seatOver: '초과',

  // 계정
  accountTitle: '계정',
  colHolder: '보유자',
  colAdmin: '관리자',
  colSeatUse: '좌석 소비',
  colLoginId: '계정 식별자',
  colStatus: '상태',
  accountStatus: { ACTIVE: '사용 중', SUSPENDED: '정지', CLOSED: '해제됨' },

  // 공용계정
  sharedTitle: '공용계정',
  colOwner: '책임자',
  accessList: '접근 가능자',
  accessNeeded: '책임자를 바꿀 때는 접근 가능자 명단을 함께 적어야 합니다.',

  // 회수 대기
  reclaimTitle: '회수 대기',
  reclaimEmpty: '회수 대기 중인 계정이 없습니다.',
  reclaimReason: { HOLDER_LEFT: '보유자 퇴사', OWNER_LEFT: '책임자 퇴사' },

  // 공통
  add: '추가',
  save: '저장',
  cancel: '취소',
  edit: '수정',
  remove: '삭제',
  release: '해제',
  failed: '처리에 실패했습니다.',
} as const
