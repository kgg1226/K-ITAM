import { common } from '@/core/locales/ko'

export const ko = {
  ...common,

  // 소프트웨어
  swTitle: '소프트웨어',
  swEmpty: '등록된 소프트웨어가 없습니다.',

  addSoftware: '소프트웨어 등록',
  addShared: '공용계정 등록',
  pickSoftware: '소프트웨어를 골라야 합니다.',
  colNote: '메모',

  // 플랜
  planEmpty: '플랜이 없습니다.',
  planName: '플랜 이름',
  unitPrice: '단가',
  currency: '통화',
  seatEmptyHelp: '비우면 상한이 없습니다. 0 과 뜻이 다릅니다.',

  // 계정
  accountHelp: '소프트웨어별 사용자 계정을 관리합니다. 퇴사자 계정을 우선 표시합니다.',
  accountHelpUser: '내게 할당된 계정입니다.',
  accountEmpty: '해당하는 계정이 없습니다.',
  colSoftware: '소프트웨어',
  noPlanOption: '플랜 없음',
  includeReleased: '해제된 계정 포함',
  shared: '공용',
  pick: '선택',
  picked: (n: number) => `${n}건 선택됨`,
  releaseMany: '선택 해제 처리',
  clearPick: '선택 비우기',
  releasedMany: (n: number) => `${n}건을 해제했습니다.`,
  assign: '계정 할당',
  pickPeople: '사람 고르기',
  searchPeople: '이름으로 찾기',
  pickAll: '보이는 사람 전체 선택',
  unpickAll: '전체 해제',
  noSearchHit: '이름이 맞는 사람이 없습니다.',
  pickPerson: '한 명 이상 골라야 합니다.',
  noPeople: '등록된 임직원이 없습니다.',
  assignHelp: '여러 명을 한 번에 붙일 수 있습니다. 관리자 여부와 좌석 소비는 별개로 켭니다. 좌석을 넘겨도 막지 않고 알려줍니다.',
  assigned: (n: number) => `${n}명에게 붙였습니다.`,
  assignedOver: (n: number, over: number) => `${n}명에게 붙였습니다. 좌석을 ${over} 넘겼습니다.`,

  // 직무로 고르기 — 직무를 그룹으로 쓴다(03-flows 10 "여러 건을 한 번에")
  pickByJobRole: '직무로 고르기',
  jobRolePlaceholder: '직무 고르기',
  jobRoleOption: (name: string, n: number) => `${name} (재직 ${n}명)`,
  pickJobRole: '고르기',
  noJobRole: '재직자가 있는 직무가 없습니다.',
  jobRolePeoplePicked: (name: string, n: number) => `${name} 재직자 ${n}명을 골랐습니다.`,
  jobRolePeopleOutside: (noRole: number, onLeave: number) =>
    `직무로 들어오지 않는 사람 — 직무 없는 재직자 ${noRole}명 · 휴직 ${onLeave}명. 이름으로 찾아 더할 수 있습니다.`,
  jobRoleAccountsPicked: (name: string, n: number) =>
    n > 0 ? `${name} 재직자의 계정 ${n}건을 골랐습니다.` : `${name} 재직자가 든 계정이 없습니다.`,
  jobRoleAccountsOutside: (n: number) =>
    `직무로 고를 수 없는 계정 ${n}건 — 직무가 없거나 재직 중이 아닌 사람의 계정입니다.`,

  // 한 사람에게 소프트웨어 여러 개(04-usage-feedback 16)
  assignManySoftware: '소프트웨어 여러 개 할당',
  pickSoftwareFor: (name: string) => `${name}에게 할당할 소프트웨어`,
  searchSoftware: '소프트웨어 이름으로 찾기',
  pickAllSoftware: '보이는 소프트웨어 전체 선택',
  noSoftwareHit: '이름이 맞는 소프트웨어가 없습니다.',
  hasAccount: '계정 있음',
  pickOneSoftware: '소프트웨어를 하나 이상 골라야 합니다.',
  assignedSoftware: (n: number) => `소프트웨어 ${n}개에 계정을 할당했습니다.`,
  assignedSoftwareOver: (n: number, where: string) =>
    `소프트웨어 ${n}개에 계정을 할당했습니다. 좌석을 넘긴 곳: ${where}`,
  assignManyHelp:
    '소프트웨어마다 플랜을 고릅니다. 관리자 여부와 좌석 소비는 한 번에 정합니다. 이미 계정이 있는 소프트웨어도 다른 플랜이면 할당됩니다.',
  narrowToAssign:
    '소프트웨어나 사람으로 좁히면 여러 건을 한 번에 할당·해제할 수 있습니다. 직무로 해제하려면 소프트웨어로 좁히세요.',
  deleteSoftwareHelp: '계정과 계약이 없는 소프트웨어만 지울 수 있습니다. 되돌릴 수 없습니다.',
  yes: '예',
  seatNote: '좌석 집계는 "좌석" 이 켜진 계정만 셉니다. 관리자 여부와는 별개입니다.',
  colAdmin: '관리자',
  colSeatUse: '좌석 소비',

  // 공용계정
  colResponsible: '책임자',
  accessList: '접근 가능자',
  accessNeeded: '책임자를 바꿀 때는 접근 가능자 명단을 함께 적어야 합니다.',
  sharedEmpty: '등록된 공용계정이 없습니다.',
  changeOwner: '책임자 변경',
  responsibleRequired: '책임자를 골라야 합니다.',
  accessRequired: '접근 가능자를 한 명 이상 골라야 합니다.',
  noAccessYet: '아직 기록된 명단이 없습니다.',
  accessHistory: '지난 기록',
  accessHistoryCount: (n: number) => `이전 기록 ${n}건`,

  // 회수 대기
  reclaimTitle: '회수 대기',
  reclaimEmpty: '회수 대기 중인 계정이 없습니다.',
  reclaimReason: { HOLDER_LEFT: '사용자 퇴사', RESPONSIBLE_LEFT: '책임자 퇴사' },
  holderLeft: '퇴사자가 들고 있는 계정입니다. 해제하면 좌석이 돌아옵니다.',
  responsibleLeft: '책임자가 퇴사한 공용계정입니다. 새 책임자를 지정해야 합니다.',
  needNewOwner: '새 책임자 지정 필요',

  // 관리 책임자 · 이관 확인(03-flows 21 "관리 책임자 지정과 이관 확인", 단계 U-5)
  managerLabel: '관리 책임자',
  managerNone: '없음',
  managerChange: '변경',
  managerLeft: '관리 책임자 재지정 필요',
  managerPending: (name: string) => `이관 대기 — ${name}`,
  managerPick: '맡길 사람',
  managerPickNone: '고르십시오',
  managerPickHelp: '로그인 계정이 이어진 재직 · 휴직자만 고를 수 있습니다. 받는 사람이 "이관 확인" 을 눌러야 맡습니다.',
  managerReason: '사유 (필수)',
  managerReasonPlaceholder: '예: 디자인팀 도구 담당 변경',
  managerAssign: '지정',
  managerCancel: '이관 취소',
  managerCancelReason: '취소 사유 (필수)',
  transferTitle: '관리 책임 이관 요청',
  transferBody: '최고 관리자가 회원님을 이 소프트웨어의 관리 책임자로 지정했습니다. 확인하면 할당 · 해제와 요청 처리를 맡습니다.',
  transferAccept: '이관 확인',
  transferReject: '거절',
  transferRejectNote: '거절 사유 (선택)',

  // 할당 · 해제 요청(03-flows 21, 단계 U-5)
  requestBoxTitle: (n: number) => `처리 대기 중인 할당·해제 요청 ${n}건`,
  requestBoxEmpty: '처리 대기 중인 요청이 없습니다.',
  requestBoxHelp: (name: string | null) =>
    name
      ? `관리 책임자(${name})가 직접 처리할 수 있습니다. 처리 내역은 최고 관리자에게 알림으로 전달되고 변경 이력에 기록됩니다.`
      : '관리 책임자가 직접 처리하면 처리 내역이 최고 관리자에게 알림으로 전달되고 변경 이력에 기록됩니다.',
  requestKind: { ASSIGN: '할당', RELEASE: '해제' } as Record<string, string>,
  requestStatus: { PENDING: '대기', DONE: '처리됨', REJECTED: '거절', CANCELLED: '취소' } as Record<string, string>,
  reclaimTag: '퇴사자 회수',
  selfRequest: '자기 요청',
  handleAssign: '할당',
  handleRelease: '해제',
  handleReject: '거절',
  handleNote: '처리 사유',
  handleNoteSelf: '처리 사유 (자기 요청 — 필수)',
  handleLogin: '로그인 아이디',
  handleLoginHint: '비우면 그 사람의 이메일',
  handleSeat: '좌석 소비',
  handleDo: '처리',
  requestUse: '사용 요청',
  requestReturn: '반납 요청',
  requestPlan: '플랜',
  requestPlanAny: '관리 책임자가 고름',
  requestAccount: '반납할 계정',
  requestReason: '사유',
  requestReasonPlaceholder: '예: 신규 프로젝트 디자인 작업',
  requestSend: '요청 보내기',
  requestSent: '요청을 보냈습니다. 관리 책임자가 처리하면 계정 목록에 반영됩니다.',
  myRequests: '내 요청',
  requestCancel: '요청 취소',

  // 공통
  release: '해제',
} as const
