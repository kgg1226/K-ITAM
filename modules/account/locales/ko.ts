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
  accountHelp: '소프트웨어로도 사람으로도 좁혀 볼 수 있습니다. 관리자 여부와 좌석 소비는 따로 켭니다.',
  accountHelpUser: '내게 할당된 계정입니다.',
  accountEmpty: '해당하는 계정이 없습니다.',
  colSoftware: '소프트웨어',
  colPerson: '사용자',
  colPlan: '플랜',
  noPlanOption: '플랜 없음',
  includeClosed: '해제된 계정 포함',
  shared: '공용',
  yes: '예',
  seatNote: '좌석 집계는 "좌석" 이 켜진 계정만 셉니다. 관리자 여부와는 별개입니다.',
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
  sharedEmpty: '등록된 공용계정이 없습니다.',
  changeOwner: '책임자 변경',
  ownerRequired: '책임자를 골라야 합니다.',
  accessRequired: '접근 가능자를 한 명 이상 골라야 합니다.',
  noAccessYet: '아직 기록된 명단이 없습니다.',

  // 회수 대기
  reclaimTitle: '회수 대기',
  reclaimEmpty: '회수 대기 중인 계정이 없습니다.',
  reclaimReason: { HOLDER_LEFT: '보유자 퇴사', OWNER_LEFT: '책임자 퇴사' },
  holderLeft: '퇴사자가 들고 있는 계정입니다. 해제하면 좌석이 돌아옵니다.',
  ownerLeft: '책임자가 퇴사한 공용계정입니다. 새 책임자를 지정해야 합니다.',
  needNewOwner: '새 책임자 지정 필요',

  filterAll: '전체',
  apply: '적용',

  // 공통
  add: '추가',
  save: '저장',
  cancel: '취소',
  edit: '수정',
  remove: '삭제',
  release: '해제',
  failed: '처리에 실패했습니다.',
} as const
