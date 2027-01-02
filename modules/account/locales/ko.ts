import { common } from '@/core/locales/ko'

/** 업무 도구 연결 정보 칸 이름(03-flows 41 "연결 정보") */
export const SEAT_CONN_FIELDS: Record<string, string> = {
  serviceAccountKey: '서비스 계정 키 JSON', adminEmail: '대리 관리자 이메일', customerId: '고객 ID',
  tenantId: '테넌트 ID', clientId: '클라이언트 ID', clientSecret: '클라이언트 암호',
}

export const ko = {
  // 업무 안내의 단계 이름(flows/core-common 49 · 리뷰 R-343)
  accTaskStep: { accountAssign: '계정 할당', accountRelease: '계정 해제', softwareRegister: '소프트웨어 등록' },
  /** 대시보드 시작 순서의 단계(flows/core-common 49, screens/lifecycle-dashboard "시작 순서", 리뷰 R-342) */
  softwareStartStep: { label: '소프트웨어', sub: '플랜 · 시트', button: '소프트웨어 등록' },
  ...common,
  /** 소프트웨어의 탭 이름 · 그 화면 제목 — 왼쪽 메뉴의 계정(K-ITAM 로그인 계정)과 구분한다 */
  accountListTitle: '소프트웨어 계정',

  // 소프트웨어
  swTitle: '소프트웨어',
  swEmpty: '등록된 소프트웨어가 없습니다.',

  addShared: '공용 계정 등록',
  pickSoftware: '소프트웨어를 선택해야 합니다.',
  colNote: '메모',

  // 플랜
  planEmpty: '플랜이 없습니다.',
  planName: '플랜 이름',
  // 플랜 단가는 R-38 까지 참고값 — 비용은 계약 금액만 센다(03-decisions 9-3 → 13-74, screens "소프트웨어 상세")
  unitPrice: '시트당 단가',
  // 단가가 비용의 기준이다(03-decisions 13-74 · 13-121, 리뷰 R-38) — 예전 "참고" 를 바꿈
  unitPriceHelp: '단가를 넣으면 비용을 시트 × 단가로 계산합니다 — 이 플랜을 덮는 계약은 비교에만 씁니다',
  planMoveDefault: (n: number) => `기본 플랜의 계정 ${n}개를 이 플랜으로 이동`,
  // 소프트웨어 등록 · 수정 칸의 기본 플랜(03-decisions 13-123, 리뷰 R-38)
  defaultPlanLegend: '기본 플랜 — 시트 · 단가',
  defaultPlanHelp: '플랜을 따로 두지 않는 소프트웨어도 이 상한 · 단가로 계산합니다. 플랜을 추가하면 플랜 요약 표의 "기본 플랜" 줄이 됩니다.',
  defaultPlanFailed: (why: string) => `소프트웨어는 수정했지만 기본 플랜은 수정하지 못했습니다 — ${why}`,
  currency: '통화',
  // 예전에 받은, 고시 환율이 없는 통화가 저장된 플랜(03-decisions 13-176 ③ — 바꾸지 않는다, 리뷰 R-90 라)
  currencyNoFx: '환율 없음 — 비용에 넣지 않습니다',
  seatCap: '시트 상한',
  seatEmptyHelp: '비우면 무제한입니다. 0 과 뜻이 다릅니다.',
  // 플랜 추가 · 수정 · 삭제 칸(03-decisions 13-66, 리뷰 R-37)
  planAdd: '플랜 추가',
  planCreate: '플랜 추가',
  priceBasis: '단가 기준',
  basisMonth: '월',
  basisYear: '연',
  basisOther: '기타',
  basisOtherPick: '기타 단가 기준',
  basisOtherHelp: '기타 — 분기 · 반기 · 2년 … 10년 가운데 하나를 선택합니다.',
  /** 단가 기준의 이름 — 3 분기 · 6 반기 · 24 이상은 n년 */
  basisName: (months: number) => (months === 1 ? '월' : months === 3 ? '분기' : months === 6 ? '반기' : months === 12 ? '연' : `${months / 12}년`),
  monthly: '월로 환산',
  // 단가를 비웠을 때 줄 이름(03-decisions 13-222 ②) — 값은 "—"
  monthlyNone: '월간 비용',
  monthlyCalc: (price: string, months: number) => `${price} ÷ ${months}개월`,
  planDeleteAsk: (name: string) => `"${name}" 플랜을 삭제합니다.`,
  planDeleteHelp: '이 플랜을 쓰는 계정 · 계약 · 직무 기본 라이선스가 있으면 삭제할 수 없습니다. 삭제하면 복원할 수 없습니다.',
  planSaved: '저장했습니다.',

  // 계정
  accountEmpty: '해당하는 계정이 없습니다.',
  /** 거르기가 걸려 0건일 때(리뷰 R-66 다) — 소프트웨어 상세의 계정 목록과 같은 말 */
  accountFilterEmpty: '조건에 맞는 계정이 없습니다.',
  colSoftware: '소프트웨어',
  noPlanOption: '플랜 없음',
  includeReleased: '해제된 계정 포함',
  // 계정 목록 필터 버튼(03-decisions 13-4) — 기본은 확인 필요. 계정 상태는 고르기 칸(기본 해제됨 제외)
  accountViewCheck: '확인 필요',
  accountViewAdmin: '관리 전용',
  accountStatusAll: '전체 (해제됨 포함)',
  // 결과 문장의 줄 이름(R-36) — 조사까지 붙인다
  sentenceStatus: '상태가',
  sentenceSoftware: '소프트웨어가',
  sentencePerson: '사람이',
  shared: '공용',
  manageShared: '공용 계정에서 관리',
  pick: '선택',
  picked: (n: number) => `${n}건 선택됨`,
  releaseMany: (n: number) => `선택한 ${n}개 해제`,
  clearPick: '선택 해제',
  releasedMany: (n: number) => `${n}건을 해제했습니다.`,
  assign: '계정 할당',
  pickPeople: '사람 선택',
  // 할당 칸 위 일괄 버튼(03-decisions 13-367 ⑤) — "전체 선택" 은 검색어가 있을 때 "검색 결과 n명 추가" 로 바뀐다
  pickAll: '전체 선택',
  pickResults: (n: number) => `검색 결과 ${n}명 추가`,
  unpickAll: '전체 해제',
  pickedPeople: (n: number) => `${n}명 선택`,
  pickPerson: '한 명 이상 선택해야 합니다.',
  jobRolePeopleFailed: '직무의 재직자를 불러오지 못했습니다. 잠시 뒤 다시 시도하십시오.',
  assigned: (n: number) => `${n}명에게 할당했습니다.`,
  // 시트 상한 — 넘는 할당은 막는다(03-decisions 13-222 ⑩ · 13-223, 리뷰 R-123). 화면은 글 없이 "{플랜} {사용}/{상한}" 을 붉게 보이고,
  // 같은 뜻은 숫자의 aria-label 과 서버의 거절 문구로 말한다
  seatCapLabel: (plan: string, used: number, total: number) => `${plan} 시트 ${used}/${total}, 상한 초과로 할당 불가`,
  seatAdd: '시트 추가',
  // 서버 거절 문구 — 플랜 이름이 숨김이면 "플랜", 시트 수가 숨김이면 수 없이(07-permissions)
  seatCapPlan: '플랜',
  seatCapHidden: '시트 상한 초과로 할당 불가',

  // 직무로 고르기 — 직무를 그룹으로 쓴다(03-flows 10 "여러 건을 한 번에")
  pickByJobRole: '직무로 선택',
  jobRolePlaceholder: '직무 선택',
  jobRoleOption: (name: string, n: number) => `${name} (재직 ${n}명)`,
  pickJobRole: '선택',
  noJobRole: '재직자가 있는 직무가 없습니다.',
  jobRolePeoplePicked: (name: string, n: number) => `${name} 재직자 ${n}명을 선택했습니다.`,
  jobRolePeopleOutside: (noRole: number, onLeave: number) =>
    `직무로 들어오지 않는 사람 — 직무 없는 재직자 ${noRole}명 · 휴직 ${onLeave}명`,
  jobRoleAccountsPicked: (name: string, n: number) =>
    n > 0 ? `${name} 재직자의 계정 ${n}건을 선택했습니다.` : `${name} 재직자의 계정이 없습니다.`,
  /** 일괄 처리 막대의 덧붙임 — 지금 쪽에 없는 계정을 함께 골랐다(03-decisions 13-82). 세는 말은 막대의 "개" 하나다(13-86) */
  pickedElsewhere: (m: number) => `다른 페이지에서 선택한 ${m}개 포함`,
  /** 여러 명 해제가 막힌 계정이 한 번도 화면에 보인 적이 없을 때 — 가벼운 목록에는 이름이 없다(13-82) */
  elsewhereAccount: '다른 페이지의 계정',

  // 한 사람에게 소프트웨어 여러 개(04-usage-feedback 16)
  assignManySoftware: '소프트웨어 여러 개 할당',
  pickSoftwareFor: (name: string) => `${name}에게 할당할 소프트웨어`,
  searchSoftware: '소프트웨어 이름으로 찾기',
  pickAllSoftware: '보이는 소프트웨어 전체 선택',
  noSoftwareHit: '검색 결과가 없습니다.',
  hasAccount: '계정 있음',
  pickOneSoftware: '소프트웨어를 하나 이상 선택해야 합니다.',
  assignedSoftware: (n: number) => `소프트웨어 ${n}개에 계정을 할당했습니다.`,
  assignManyHelp:
    '소프트웨어마다 플랜을 선택합니다. 관리자 여부와 시트 소비는 일괄 지정합니다. 이미 계정이 있는 소프트웨어도 다른 플랜이면 할당됩니다.',
  // 삭제 칸 설명과 막힐 때의 문장(03-decisions 13-176 ⑦, 리뷰 R-90 다) — 막힐 때는 걸린 것만 한 문장에. 고르는 것은 rules `softwareDeleteBlocked`
  deleteSoftwareHelp: '플랜 · 계정 · 요청 · 직무 기본 · 계약 대상 · 비용 기록이 없는 소프트웨어만 삭제할 수 있습니다. 복원할 수 없습니다.',
  deleteSoftwareBlocked: (parts: string[]) => `삭제할 수 없습니다 — ${parts.join(' · ')}`,
  deleteBlockPlans: (n: number) => `플랜 ${n}개`,
  deleteBlockAccounts: (n: number) => `계정 ${n}개`,
  deleteBlockRequests: (n: number) => `요청 ${n}건`,
  deleteBlockJobDefaults: (n: number) => `직무 기본 ${n}개`,
  deleteBlockTarget: '계약 대상',
  deleteBlockPastCost: '비용 기록',
  yes: '예',
  colAdmin: '관리자',
  colSeatUse: '시트 소비',

  // 공용계정
  colResponsible: '관리 책임자',
  accessList: '접근 가능자',
  sharedEmpty: '등록된 공용 계정이 없습니다.',
  // 담당자가 아니고 맡거나 이관을 기다리는 공용 계정도 없는 사람(01-structure R-25)
  sharedNoneMine: '맡은 공용 계정이 없습니다.',
  // 공용계정 책임자를 바꾸는 길은 최고 관리자 지정 → 받는 사람의 이관 확인 하나다(03-decisions 8-3, 단계 U-5b)
  recordAccess: '명단 기록',
  recordAccessHelp: '지금 이 계정을 쓰는 사람을 선택합니다. 기록은 시점마다 기록되고 지난 명단을 덮어쓰지 않습니다.',
  // 받는 사람 상자의 문장은 지정한 사람을 따른다 — 최고 관리자의 지정 · 공용 계정을 만들며 고른 것(알림 `REASON_SHARED_CREATE` 와
  // 같은 말, 리뷰 R-76 나)
  sharedTransferBody: '최고 관리자가 회원님을 이 공용 계정의 관리 책임자로 지정했습니다. 지금 이 계정을 쓰는 사람(접근 가능자)을 선택하고 확인하면 맡습니다.',
  sharedTransferBodyByCreator: '공용 계정을 등록한 사람이 회원님을 이 공용 계정의 관리 책임자로 지정했습니다. 지금 이 계정을 쓰는 사람(접근 가능자)을 선택하고 확인하면 맡습니다.',
  // 임직원과 이어지지 않았고 최고 관리자도 아닌 계정에게 "공용 계정 등록" 버튼 대신 — 폼을 다 채운 뒤 막지 않는다(03-decisions 13-171 ③).
  // 서버의 막음(`assignAccount`)과 같은 말
  sharedNeedsPerson: '임직원과 연결된 계정만 공용 계정을 등록할 수 있습니다.',
  responsibleRequired: '관리 책임자를 선택해야 합니다.',
  // 공용 계정 등록 칸 — 줄마다 이름과 뜻 한 줄
  sharedNewAccount: '사용할 계정',
  sharedNewAccountHelp: '소프트웨어와 로그인 아이디',
  sharedNewResponsibleHelp: '계정을 관리하는 임직원 1명',
  sharedNewAccessHelp: '함께 로그인하는 임직원',
  sharedNewSoftware: '소프트웨어 선택',
  sharedNewSave: '등록',
  /** 책임자를 선택한 뒤 — 등록하면 무엇이 진행되는지 */
  sharedAsk: (name: string) => `${name} 님에게 확인 알림을 보냅니다. 확인할 때까지는 내가 관리 책임자입니다.`,
  sharedDirect: (name: string) => `등록하면 ${name} 님이 바로 관리 책임자가 되고 알림을 받습니다.`,
  sharedSelf: '등록하면 바로 관리 책임자가 됩니다.',
  accessRequired: '접근 가능자를 한 명 이상 선택해야 합니다.',
  noAccessYet: '아직 기록된 명단이 없습니다.',
  accessHistory: '지난 기록',
  accessHistoryCount: (n: number) => `이전 기록 ${n}건`,

  needNewOwner: '새 관리 책임자 지정 필요',
  // 계정 목록 — 조회 전용 표 · 행 끝 버튼 · 요약 카드(U-12d, 03-decisions ⑩ S-3 · S-6, 정본 Ex04)
  reclaimNeeded: '회수 필요',
  reclaimDone: '회수 완료',
  reclaimDoneHint: '이 계정을 해제합니다. 공급자 쪽 계정을 삭제한 뒤에 누릅니다.',
  // 계정 관리의 일괄 막대 — 회수 필요 줄만 고른다(03-decisions 13-47)
  reclaimMany: (n: number) => `선택한 ${n}건 회수 완료`,
  reclaimedMany: (n: number) => `${n}건을 회수 완료했습니다.`,
  // 계정 관리 머리 "계정 할당" 칸(13-47) — 소프트웨어 → 플랜 → 사용자
  assignNewClose: '할당 칸 닫기',
  pickSoftwareFirst: '소프트웨어를 선택하십시오',
  assignNewHelp: '소프트웨어를 선택하면 플랜과 사용자를 선택하는 칸이 열립니다.',
  pickOwner: '관리 책임자 지정',
  personLeftMark: '(퇴사)',
  rowActionCol: '작업',
  // 소프트웨어 상세 계정 표(03-decisions 13-36, 시안 SoftwareDetail)
  colJob: '직무',
  colAssignedOn: '할당일',
  /** 시트 칸 꼬리표(13-193 ⑤) — 체크 칸이 아니라 꼬리표. 바꾸기는 줄의 ⋯ 안(지금 동작 그대로) */
  seatUse: '시트 사용',
  seatNotUse: '시트 미사용',
  toSeatUse: '시트 사용으로',
  toSeatNotUse: '시트 미사용으로',
  rowMore: (who: string) => `${who} 계정 더 보기`,
  markAdmin: '관리자로 표시',
  unmarkAdmin: '관리자 표시 해제',
  toSuspended: '비활성으로',
  toActive: '활성으로',
  changePlan: '플랜 변경',
  closeRowMore: '접기',
  adminOnlyCount: (n: number) => `관리 전용 계정 ${n}`,

  // 이관 확인 상자의 본문 — 소프트웨어를 맡으면 하는 일(나머지 말은 core 의 managerText, 단계 U-5b)
  transferBody: '최고 관리자가 회원님을 이 소프트웨어의 관리 책임자로 지정했습니다. 확인하면 할당 · 해제와 요청 처리를 맡습니다.',

  // 할당 · 해제 요청(03-flows 21, 단계 U-5)
  requestBoxTitle: (n: number) => `처리 대기 중인 할당·해제 요청 ${n}건`,
  /** `sub` — 같은 이름일 때만 오는 "조직 · 직책"(리뷰 R-57). 괄호 안이라 괄호를 겹치지 않고 " · " 로 잇는다 */
  requestBoxHelp: (name: string | null, sub?: string) =>
    name
      ? `관리 책임자(${sub ? `${name} · ${sub}` : name})가 직접 처리할 수 있습니다. 처리 내역은 최고 관리자에게 알림으로 전달되고 변경 이력에 기록됩니다.`
      : '관리 책임자가 직접 처리하면 처리 내역이 최고 관리자에게 알림으로 전달되고 변경 이력에 기록됩니다.',
  requestKind: { ASSIGN: '할당', RELEASE: '해제' } as Record<string, string>,
  requestStatus: { PENDING: '대기', DONE: '처리 완료', REJECTED: '거절', CANCELLED: '취소' } as Record<string, string>,
  reclaimTag: '퇴사자 회수',
  selfRequest: '자기 요청',
  handleAssign: '할당',
  handleRelease: '해제',
  handleReject: '거절',
  handleNote: '처리 사유',
  handleNoteSelf: '처리 사유 (자기 요청 — 필수)',
  handleLoginHint: '비우면 그 사람의 이메일',
  handleSeat: '시트 소비',
  handleDo: '처리',
  requestUse: '할당 요청',
  requestReturn: '해제 요청',
  requestPlan: '플랜',
  requestPlanAny: '관리 책임자가 선택',
  requestAccount: '해제할 계정',
  requestReason: '사유',
  requestReasonPlaceholder: '예: 신규 프로젝트 디자인 작업',
  requestSend: '요청 보내기',
  requestSent: '요청을 보냈습니다. 관리 책임자가 처리하면 소프트웨어 계정에 반영됩니다.',
  myRequests: '내 요청',
  requestCancel: '요청 취소',

  // 공통
  release: '해제',
  // 퇴사 정리 상자(screens "임직원 상세", 03-decisions 13-161 · 리뷰 R-68) — 해제할 계정 · 맡은 것
  leaveAccountsTitle: '해제할 계정',
  leaveHandoversTitle: '맡은 것',
  leaveAsManager: '관리 책임자',
  leaveAsResponsible: '공용 계정 관리 책임자',
  // 그 일을 넘겨받을 사람을 고른다 — 누구에게 넘기는지가 드러나는 말(13-161)
  handover: '인수자 지정',
  handoverDefaultReason: '퇴사 정리',
  leaveNote: "남은 계정 · 맡은 공용 계정은 퇴사 뒤 소프트웨어 계정 '확인 필요' 에, 맡은 소프트웨어는 소프트웨어 목록 '관리 책임자 재지정 필요' 에 올라갑니다.",
  // 직무 기본 라이선스 · 전사 공통 · 임직원 상세(단계 U-8, 03-decisions 7-9 · 05-questions U8-1 ~ U8-4)
  companyWide: '전사 공통',
  companyWideHelp: '켜면 직무와 상관없이 모든 재직자의 기본 라이선스로 봅니다. 직무 기본 라이선스 목록에서는 빠집니다.',
  jobDefaultTag: '직무 기본 · 자동',
  jobDefaultWho: (job: string | null, on: string | null) => [job, on ? `직무 지정 ${on}` : null].filter(Boolean).join(' · '),
  jobDefaultsTitle: (job: string) => `${job} 기본 라이선스`,
  jobDefaultsEmpty: '기본 라이선스가 없습니다.',
  jobDefaultsCreate: '기본 라이선스 추가',
  jobDefaultsEdit: '기본 라이선스 수정',
  jobDefaultsNoPlan: '첫 플랜',
  jobDefaultsAuto: '이 직무로 입사하거나 직무가 변경된 사람에게는 기본 라이선스마다 할당 요청이 자동으로 만들어져 그 소프트웨어의 관리 책임자에게 전달됩니다.',
  jobDefaultsWideNote: '전 직원이 쓰는 소프트웨어는 "전사 공통" 으로 따로 관리하므로 기본 라이선스에 넣지 않습니다.',
  jobDefaultsSaved: '기본 라이선스를 저장했습니다.',
  // 전사 공통 줄 — 목록에 두되 고를 수 없다(03-decisions 13-92)
  jobDefaultsWideTag: '전사 공통',
  jobDefaultsWideWhy: '모든 재직자의 기본 라이선스입니다',
  // 직무 추가 칸의 기본 라이선스(03-decisions 13-59 · 13-93, 기준 그림 U4)
  jobNewDefaultsLegend: '기본 라이선스',
  jobNewDefaultsHelp: '이 직무로 입사하면 할당을 제안합니다',
  jobNewDefaultsAll: '등록된 소프트웨어 전부 — 계약 · 비용과 상관없이',
  jobNewDefaultsSum: (n: number) =>
    n > 0 ? `직무와 기본 라이선스 ${n}개를 함께 만들고 변경 이력에 남깁니다.` : '기본 라이선스 없이 직무만 만듭니다.',
  jobDefaultsSame: '변경된 것이 없습니다.',
  personLicensesTitle: '보유 계정',
  personLicensesCount: (n: number) => `${n}개`,
  personLicensesEmpty: '보유한 계정이 없습니다.',
  personColSoftware: '소프트웨어',
  personColAssigned: '할당일',
  personColBasis: '할당 근거',
  /** 열 제목의 title — 할당 근거의 정의 한 문장(13-394 ②) */
  personColBasisHelp: '라이선스를 할당한 사유입니다.',
  basisCompany: '전사 공통',
  basisIndividual: '개별 할당',
  basisJob: '직무 기본',
  pickAccount: (software: string) => `${software} 계정 선택`,
  personWaiting: '할당 요청 대기 (직무 기본)',
  grantTitle: '라이선스 할당',
  grantSub: '일괄 할당',
  grantDefaults: (job: string) => `직무 ${job}의 기본 라이선스를 미리 선택해 두었습니다.`,
  grantNoDefaults: (job: string) => `직무 ${job}에는 기본 라이선스가 없습니다.`,
  grantNoJob: '직무가 정해지지 않아 미리 선택한 라이선스가 없습니다.',
  grantDefaultTag: '기본',
  grantFree: (n: number) => `미사용 시트 ${n}`,
  // 선택만으로 부여(03-decisions ⑩ S-8, U-12f)
  alreadyHeld: '이미 보유',
  grantSubmit: (n: number) => `${n}개 할당`,
  // 관리자 설정 › 라이선스(05-questions U8-2 (나), 01-structure R-27)
  adminLicenseTitle: '직무 기본 라이선스 자동 요청',
  adminLicenseHelp: '켜면 그 시각 이후에 입사하거나 직무가 변경된 사람에게, 그 직무의 기본 라이선스마다 할당 요청이 10분 안에 만들어집니다. 할당은 관리 책임자가 확인하고 합니다. 운영 첫 입력 때 사람과 기존 계정을 모두 입력한 뒤에 켜십시오.',
  adminLicenseOn: (at: string) => `켜짐 — ${at} 부터`,
  adminLicenseOff: '꺼짐',
  adminLicenseTurnOn: '켜기',
  adminLicenseTurnOff: '끄기',
  // ── 도입 보안 검토(03-flows 35, 13-285 · 리뷰 R-239, 기준 그림 saas-review-1218) — 화면 글은 13-279 · 06-glossary
  swReviewLabel: '보안 검토',
  swReviewNone: '보안 검토 없음',
  swReviewResult: { APPROVED: '승인', CONDITIONAL: '조건부', ON_HOLD: '보류' } as Record<'APPROVED' | 'CONDITIONAL' | 'ON_HOLD', string>,
  swReviewFileTitle: (day: string) => `${day} 검토 문서 다운로드`,
  swReviewRecord: '보안 검토 기록',
  swReviewDay: '검토일',
  swReviewConclusion: '결론',
  swReviewFile: '검토 문서',
  swReviewSave: '저장',
  swReviewCancel: '취소',
  reviewDayShape: '검토일 형식이 맞지 않습니다.',
  reviewFuture: '검토일은 오늘 이후로 입력할 수 없습니다.',
  reviewEmptyFile: '빈 파일입니다.',
  reviewTooBig: '10MB 까지 받습니다.',
  reviewNeedResult: '결론을 선택해야 합니다.',
  swReviewFilter: '보안 검토',
  swReviewFilterValues: { none: '검토 없음', conditional: '조건부', hold: '보류' } as Record<'none' | 'conditional' | 'hold', string>,
  /** 결과 문장의 말 — "보안 검토 검토 없음" 처럼 겹치지 않게 */
  swReviewSentence: { none: '보안 검토 없음', conditional: '보안 검토 조건부', hold: '보안 검토 보류' } as Record<'none' | 'conditional' | 'hold', string>,
  /** 업무 도구 시트 자동 반영(03-flows 41 · 리뷰 R-293) — 연결 정보 칸이 틀렸을 때. 칸 이름만 담고 값은 담지 않는다 */
  seatConnBadField: (field: string) => `${SEAT_CONN_FIELDS[field] ?? '연결 정보'}의 형식이 올바르지 않습니다.`,
  /** 업무 도구 공급자 · 확인 필요 이유(06-glossary `SeatProvider` · `SeatUnmatchedReason`, 리뷰 R-293) */
  seatProvider: { GOOGLE: 'Google Workspace', MICROSOFT: 'Microsoft 365' } as Record<'GOOGLE' | 'MICROSOFT', string>,
  seatReason: { NO_PERSON: '사람 없음', DUPLICATE: '이메일 중복' } as Record<'NO_PERSON' | 'DUPLICATE', string>,
  seatSkuOption: (name: string, n: number) => `${name} · 할당 ${n}`,
  // 화면(R-293 ② — screens 계정 관리 · 플랜 수정 · 외부 연동)
  seatAuto: '자동',
  seatAutoTitle: (provider: string, at: string | null) => (at ? `${provider} 연동 · ${at}` : `${provider} 연동`),
  seatMissing: '연동에 없음',
  seatMissingTitle: (day: string | null) => (day ? `공급자 할당에 없음 · 마지막 수집 ${day}` : '공급자 할당에 없음'),
  seatUnlinked: (n: number) => `연결 안 된 라이선스 ${n}개`,
  seatLink: '연결',
  seatLinkPerson: '사람',
  seatLinkedOne: '연결했습니다.',
  seatSkuLabel: '연동 라이선스',
  seatSkuNone: '연결 안 함',
  seatSkuTaken: (plan: string) => `${plan} 에 연결됨`,
  seatLastSync: (at: string, assigned: number, released: number) => `마지막 수집 ${at} · 할당 ${assigned} · 해제 ${released}`,
  seatNoRun: '수집 기록 없음',
  seatNone: '연동 안 됨',
  seatFailing: (days: number) => `수집 실패 · ${days}일`,
  seatPartial: '권한 일부 없음',
  seatHintTitle: (at: string, by: string) => `${at} · ${by}`,
  seatMenu: '연결 정보 메뉴',
  seatConnAdd: '연결 정보 입력',
  seatConnChange: '연결 정보 변경',
  seatConnDelete: '연결 정보 삭제',
  seatConnAddTitle: (provider: string) => `${provider} 연결 정보 입력`,
  seatConnChangeTitle: (provider: string) => `${provider} 연결 정보 변경`,
  seatConnDeleteTitle: (provider: string) => `${provider} 연결 정보 삭제`,
  seatConnDeleteLine: '자동 반영이 멈춤',
  seatConnNoSeal: '서버에 암호화 키(DATA_ENCRYPTION_KEY)가 없어 연결 정보를 저장할 수 없습니다.',
  seatConnFile: '파일 선택',
  seatClose: '닫기',
  seatDeleteDo: '삭제',
  seatShow: '보기',
  seatHide: '숨기기',
  seatConnOk: '연결 확인됨',
  seatConnPartial: (perms: string) => `저장함 · 빠진 권한: ${perms}`,
  seatConnUnknown: '저장하지 못했습니다. 잠시 뒤 다시 시도하십시오.',
  /** "Microsoft" 줄 하나(13-383 ③ · 리뷰 R-316, 결정 보드 Q98 1안) */
  msLabel: 'Microsoft',
  msProducts: 'Intune · Microsoft 365',
  msBranch: { pc: 'PC 관리', seat: '시트', unlisted: '등록되지 않은 앱' },
  msLast: (at: string) => `마지막 수집 ${at}`,
  msSeatLast: (at: string, assigned: number, released: number) => `마지막 수집 ${at} · 할당 ${assigned} · 해제 ${released}`,
  intuneAdd: 'Intune 다른 앱 등록',
  intuneChange: 'Intune 다른 앱 등록 변경',
  intuneDelete: 'Intune 다른 앱 등록 삭제',
  intuneAddTitle: 'Intune 다른 앱 등록 입력',
  intuneDeleteLine: '다음 수집부터 Microsoft 연결 정보를 사용',
  /** Microsoft 연결 정보 삭제 창 한 줄 — Intune 이 화면 값을 쓸 때 · 다른 앱 등록도 있을 때(13-383 ③ 보충) */
  msDeleteLinePc: '자동 반영 · PC 관리 수집이 멈춤',
  msDeleteLineSeparate: '자동 반영 · PC 관리 수집이 멈춤 · Intune 다른 앱 등록도 삭제',
  seatReasonLabel: '변경 사유',
  seatReasonMissing: '변경 사유를 입력하십시오.',
  /** 원장에 없는 앱(03-flows 47 · screens "원장에 없는 앱" · 리뷰 R-301) */
  /** 대시보드 오늘 할 일 항목(13-376 ④ · 리뷰 R-308) — 회색, 사유는 둘까지 쓰고 더 있으면 "외 n" */
  todayItems: {
    reclaim: '회수 대기 계정',
    reclaimReason: { LEFT_USER: '퇴사자 사용', LEFT_OWNER: '관리 책임자 퇴사', MISSING: '연동에 없음' } as Record<'LEFT_USER' | 'LEFT_OWNER' | 'MISSING', string>,
    unlisted: '등록되지 않은 앱',
    seat: '시트 확인 필요',
    /** 외부 연동 오류 줄의 짧은 이름(13-376 ⑤) */
    seatError: '업무 도구',
  },
  unlistedApps: {
    summary: (n: number) => `등록되지 않은 앱 ${n}`,
    app: '앱', users: '사용자', firstSeen: '처음 보인 날', provider: '공급자',
    allUsers: '전체',
    providerLabel: { MICROSOFT: 'Microsoft' } as Record<string, string>,
    link: '소프트웨어로 등록', exclude: '대상 아님', restore: '복원',
    excludedToggle: (n: number) => `대상 아님 ${n}`,
    /** 화면 머리 ⋯ 메뉴 — 대상 아님 줄만 펼친다(13-359 ⑦) */
    hiddenMenu: (n: number) => `대상 아님 ${n}개 보기`,
    close: '닫기',
    dialogTitle: (name: string) => `소프트웨어로 등록 — ${name}`,
    pickLabel: '등록된 소프트웨어',
    similar: ' — 이름이 비슷함',
    newOne: '새로 등록',
    connect: '연결',
    cancel: '취소',
    unknown: '모르는 앱입니다.',
    pickSoftware: '연결할 소프트웨어를 선택하십시오.',
    alreadyDecided: '이미 판정한 앱입니다.',
    notExcluded: '대상 아님으로 둔 앱이 아닙니다.',
    failed: '저장하지 못했습니다. 잠시 뒤 다시 시도하십시오.',
  },
} as const
