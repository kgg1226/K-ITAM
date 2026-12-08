import { common } from '@/core/locales/ko'

export const ko = {
  ...common,

  // 소프트웨어
  swTitle: '소프트웨어',
  swEmpty: '등록된 소프트웨어가 없습니다.',

  addShared: '공용계정 등록',
  pickSoftware: '소프트웨어를 골라야 합니다.',
  colNote: '메모',

  // 플랜
  planEmpty: '플랜이 없습니다.',
  planName: '플랜 이름',
  // 플랜 단가는 R-38 까지 참고값 — 비용은 계약 금액만 센다(03-decisions 9-3 → 13-74, screens "소프트웨어 상세")
  unitPrice: '시트당 단가',
  // 단가가 비용의 기준이다(03-decisions 13-74 · 13-121, 리뷰 R-38) — 예전 "참고" 를 바꿈
  unitPriceHelp: '단가를 넣으면 비용을 시트 × 단가로 셉니다 — 이 플랜을 덮는 계약은 비교에만 씁니다',
  planMoveDefault: (n: number) => `기본 플랜의 계정 ${n}개를 이 플랜으로 옮기기`,
  // 소프트웨어 등록 · 수정 칸의 기본 플랜(03-decisions 13-123, 리뷰 R-38)
  defaultPlanLegend: '기본 플랜 — 시트 · 단가',
  defaultPlanHelp: '플랜을 따로 두지 않는 소프트웨어도 이 상한 · 단가로 셉니다. 플랜을 더하면 플랜 요약 표의 "기본 플랜" 줄이 됩니다.',
  defaultPlanFailed: (why: string) => `소프트웨어는 고쳤지만 기본 플랜은 고치지 못했습니다 — ${why}`,
  currency: '통화',
  // 예전에 받은, 고시 환율이 없는 통화가 저장된 플랜(03-decisions 13-176 ③ — 바꾸지 않는다, 리뷰 R-90 라)
  currencyNoFx: '환율 없음 — 비용에 넣지 않습니다',
  seatCap: '시트 상한',
  seatEmptyHelp: '비우면 무제한입니다. 0 과 뜻이 다릅니다.',
  // 플랜 추가 · 수정 · 삭제 칸(03-decisions 13-66, 리뷰 R-37)
  planAdd: '플랜 추가',
  planCreate: '플랜 만들기',
  priceBasis: '단가 기준',
  basisMonth: '월',
  basisYear: '연',
  basisOther: '기타',
  basisOtherPick: '기타 단가 기준',
  basisOtherHelp: '기타 — 분기 · 반기 · 2년 … 10년 가운데 하나를 고릅니다.',
  /** 단가 기준의 이름 — 3 분기 · 6 반기 · 24 이상은 n년 */
  basisName: (months: number) => (months === 1 ? '월' : months === 3 ? '분기' : months === 6 ? '반기' : months === 12 ? '연' : `${months / 12}년`),
  monthly: '월로 환산',
  monthlyCalc: (price: string, months: number) => `${price} ÷ ${months}개월`,
  planDeleteAsk: (name: string) => `"${name}" 플랜을 삭제합니다.`,
  planDeleteHelp: '이 플랜을 쓰는 계정 · 계약 · 직무 기본 라이선스가 있으면 삭제할 수 없습니다. 삭제하면 되돌릴 수 없습니다.',
  planSaved: '저장했습니다.',

  // 계정
  accountHelp: '소프트웨어별 사용자 계정을 관리합니다. 퇴사자 계정을 우선 표시합니다.',
  accountHelpUser: '내게 할당된 계정입니다.',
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
  assignHelp: '여러 명을 한 번에 붙일 수 있습니다. 관리자 여부와 시트 소비는 별개로 켭니다. 시트를 넘겨도 막지 않고 알려줍니다.',
  assigned: (n: number) => `${n}명에게 붙였습니다.`,
  assignedOver: (n: number, over: number) => `${n}명에게 붙였습니다. 시트를 ${over} 넘겼습니다.`,
  // 좌석 초과 경고 상자(03-decisions 13-65 · 13-88 · 13-89, 리뷰 R-48) — 할당하면 상한을 넘게 될 때만 보내기 전에 묻는다.
  // 숫자 바로 뒤에 "로" · "으로" 를 붙이지 않는다 — 끝자리에 따라 갈린다(13-173 · 13-171 ④, 리뷰 R-83). 조사는 고정된 말 "좌석이" · "석이" 에 붙는다
  seatOverLine: (plan: string, o: { used: number; total: number; after: number; over: number }) =>
    o.used >= o.total
      ? `${plan} 시트 ${o.total}시트를 모두 쓰고 있습니다. 할당하면 쓰는 시트가 ${o.after}시트가 되어 ${o.over}시트 초과됩니다.`
      : `${plan} 시트 ${o.total}시트 가운데 ${o.used}시트를 쓰고 있습니다. 할당하면 쓰는 시트가 ${o.after}시트가 되어 ${o.over}시트 초과됩니다.`,
  seatOverHelp: '공급사에서 시트를 늘렸다면 시트 상한을 먼저 고치십시오.',
  seatOverFix: '시트 상한 고치기',
  seatOverGo: '그래도 할당',
  // 단가 플랜일 때만(13-88, 리뷰 R-38) — 금액은 그 플랜의 통화. 단가 없는 플랜은 비용이 계약이라 이 문장이 없다
  seatOverCost: (seats: number, monthly: string) => `그래도 할당하면 비용도 ${seats}시트(월 ${monthly})로 셉니다.`,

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
  /** 일괄 처리 막대의 덧붙임 — 지금 쪽에 없는 계정을 함께 골랐다(03-decisions 13-82). 세는 말은 막대의 "개" 하나다(13-86) */
  pickedElsewhere: (m: number) => `다른 쪽에서 고른 ${m}개 포함`,
  /** 여러 명 해제가 막힌 계정이 한 번도 화면에 보인 적이 없을 때 — 가벼운 목록에는 이름이 없다(13-82) */
  elsewhereAccount: '다른 쪽의 계정',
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
    `소프트웨어 ${n}개에 계정을 할당했습니다. 시트를 넘긴 곳: ${where}`,
  assignManyHelp:
    '소프트웨어마다 플랜을 고릅니다. 관리자 여부와 시트 소비는 한 번에 정합니다. 이미 계정이 있는 소프트웨어도 다른 플랜이면 할당됩니다.',
  // 삭제 칸 설명과 막힐 때의 문장(03-decisions 13-176 ⑦, 리뷰 R-90 다) — 막힐 때는 걸린 것만 한 문장에. 고르는 것은 rules `softwareDeleteBlocked`
  deleteSoftwareHelp: '플랜 · 계정 · 계약 대상 · 지난 달 비용 기록이 없는 소프트웨어만 지울 수 있습니다. 되돌릴 수 없습니다.',
  deleteSoftwareBlocked: (parts: string[]) => `지울 수 없습니다 — ${parts.join(' · ')}`,
  deleteBlockPlans: (n: number) => `플랜 ${n}개`,
  deleteBlockAccounts: (n: number) => `계정 ${n}개`,
  deleteBlockTarget: '계약 대상',
  deleteBlockPastCost: '지난 달 비용 기록',
  yes: '예',
  seatNote: '시트 집계는 "시트" 가 켜진 계정만 셉니다. 관리자 여부와는 별개입니다.',
  colAdmin: '관리자',
  colSeatUse: '시트 소비',

  // 공용계정
  colResponsible: '책임자',
  accessList: '접근 가능자',
  accessNeeded: '책임자가 바뀔 때는 맡는 사람이 이관 확인에서 접근 가능자 명단을 함께 적어야 합니다.',
  sharedEmpty: '등록된 공용계정이 없습니다.',
  // 담당자가 아니고 맡거나 이관을 기다리는 공용 계정도 없는 사람(01-structure R-25)
  sharedNoneMine: '맡은 공용 계정이 없습니다.',
  // 공용계정 책임자를 바꾸는 길은 최고 관리자 지정 → 받는 사람의 이관 확인 하나다(03-decisions 8-3, 단계 U-5b)
  recordAccess: '명단 기록',
  recordAccessHelp: '지금 이 계정을 쓰는 사람을 고릅니다. 기록은 시점마다 쌓이고 지난 명단을 덮어쓰지 않습니다(03-flows 11).',
  // 받는 사람 상자의 문장은 지정한 사람을 따른다 — 최고 관리자의 지정 · 공용 계정을 만들며 고른 것(알림 `REASON_SHARED_CREATE` 와
  // 같은 말, 리뷰 R-76 나)
  sharedTransferBody: '최고 관리자가 회원님을 이 공용 계정의 책임자로 지정했습니다. 지금 이 계정을 쓰는 사람(접근 가능자)을 고르고 확인하면 맡습니다.',
  sharedTransferBodyByCreator: '공용 계정을 만든 사람이 회원님을 이 공용 계정의 책임자로 지정했습니다. 지금 이 계정을 쓰는 사람(접근 가능자)을 고르고 확인하면 맡습니다.',
  // 임직원과 이어지지 않은 계정(설치 때의 기본 계정)에게 "공용계정 등록" 단추 대신 — 폼을 다 채운 뒤 막지 않는다(03-decisions 13-171 ③).
  // 서버의 막음(`assignAccount`)과 같은 말
  sharedNeedsPerson: '임직원과 이어진 계정만 공용 계정을 만들 수 있습니다.',
  responsibleRequired: '책임자를 골라야 합니다.',
  sharedMakerHolds: '다른 사람을 고르면 그 사람이 이관 확인할 때까지 내가 맡습니다',
  accessRequired: '접근 가능자를 한 명 이상 골라야 합니다.',
  noAccessYet: '아직 기록된 명단이 없습니다.',
  accessHistory: '지난 기록',
  accessHistoryCount: (n: number) => `이전 기록 ${n}건`,

  needNewOwner: '새 책임자 지정 필요',
  // 계정 목록 — 조회 전용 표 · 행 끝 버튼 · 요약 카드(U-12d, 03-decisions ⑩ S-3 · S-6, 정본 Ex04)
  reclaimNeeded: '회수 필요',
  reclaimDone: '회수 완료',
  reclaimDoneHint: '이 계정을 해제합니다. 공급자 쪽 계정을 지운 뒤에 누릅니다.',
  // 계정 관리의 일괄 막대 — 회수 필요 줄만 고른다(03-decisions 13-47)
  reclaimMany: (n: number) => `고른 ${n}건 회수 완료`,
  reclaimedMany: (n: number) => `${n}건을 회수 완료했습니다.`,
  // 계정 관리 머리 "계정 할당" 칸(13-47) — 소프트웨어 → 플랜 → 사용자
  assignNewClose: '할당 칸 닫기',
  pickSoftwareFirst: '소프트웨어를 고르십시오',
  assignNewHelp: '소프트웨어를 고르면 플랜과 사용자를 고르는 칸이 열립니다.',
  pickOwner: '책임자 지정',
  personLeftMark: '(퇴사)',
  rowActionCol: '처리',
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
  changePlan: '플랜 바꾸기',
  closeRowMore: '접기',
  adminOnlyCount: (n: number) => `관리 전용 계정 ${n}`,
  readOnlyNote: '이 목록은 조회 전용입니다. 플랜 · 관리자 · 시트 · 상태는 소프트웨어 상세에서 바꿉니다. 관리 전용은 플랜 없이 시트를 쓰지 않는 관리용 계정입니다. 퇴사한 사람의 계정은 "회수 필요" 로 보이고, 해제하면 목록에서 빠집니다.',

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
  requestStatus: { PENDING: '대기', DONE: '처리됨', REJECTED: '거절', CANCELLED: '취소' } as Record<string, string>,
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
  // 퇴사 정리 상자(screens "임직원 상세", 03-decisions 13-161 · 리뷰 R-68) — 해제할 계정 · 맡은 것
  leaveAccountsTitle: '해제할 계정',
  leaveHandoversTitle: '맡은 것',
  leaveAsManager: '관리 책임자',
  leaveAsResponsible: '공용계정 책임자',
  // 그 일을 넘겨받을 사람을 고른다 — 누구에게 넘기는지가 드러나는 말(13-161)
  handover: '인수자 지정',
  handoverDefaultReason: '퇴사 정리',
  leaveNote: "남은 계정 · 맡은 공용계정은 퇴사 뒤 계정 관리 '확인 필요' 에, 맡은 소프트웨어는 소프트웨어 목록 '관리 책임자 재지정 필요' 에 올라갑니다.",
  // 직무 기본 라이선스 · 전사 공통 · 임직원 상세(단계 U-8, 03-decisions 7-9 · 05-questions U8-1 ~ U8-4)
  companyWide: '전사 공통',
  // 내년 예상 인상률(screens "다른 화면에 더하는 칸", 03-decisions 13-189, 리뷰 R-101)
  raiseLabel: '내년 예상 인상률(%)',
  companyWideHelp: '켜면 직무와 상관없이 모든 재직자의 기본 라이선스로 봅니다. 직무 기본 라이선스 목록에서는 빠집니다.',
  jobDefaultTag: '직무 기본 · 자동',
  jobDefaultWho: (job: string | null, on: string | null) => [job, on ? `직무 지정 ${on}` : null].filter(Boolean).join(' · '),
  jobDefaultsTitle: (job: string) => `${job} 기본 라이선스`,
  jobDefaultsEmpty: '기본 라이선스가 없습니다.',
  jobDefaultsCreate: '기본 라이선스 만들기',
  jobDefaultsEdit: '기본 구성 수정',
  jobDefaultsNoPlan: '첫 플랜',
  jobDefaultsAuto: '이 직무로 입사하거나 직무가 바뀐 사람에게는 기본 라이선스마다 할당 요청이 자동으로 만들어져 그 소프트웨어의 관리 책임자에게 전달됩니다.',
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
  jobDefaultsSame: '바뀐 것이 없습니다.',
  personLicensesTitle: '보유 계정',
  personLicensesCount: (n: number) => `${n}개`,
  personLicensesEmpty: '가진 계정이 없습니다.',
  personColSoftware: '소프트웨어',
  personColAssigned: '할당일',
  personColBasis: '부여 근거',
  basisCompany: '전사 공통',
  basisIndividual: '개별 부여',
  basisJob: '직무 기본',
  pickAccount: (software: string) => `${software} 계정 고르기`,
  personPlanNote: '플랜은 소프트웨어 상세에서 바꿉니다 — 플랜 이름을 누르면 그 화면으로 갑니다.',
  personLicensesNote: '부여 근거는 라이선스를 부여한 사유입니다. 퇴사 처리하면 부여 근거와 관계없이 모든 계정이 회수 대기로 올라옵니다.',
  personWaiting: '할당 요청 대기 (직무 기본)',
  grantTitle: '라이선스 부여',
  grantSub: '여러 개를 한 번에',
  grantDefaults: (job: string) => `직무 ${job}의 기본 라이선스를 미리 골라 두었습니다.`,
  grantNoDefaults: (job: string) => `직무 ${job}에는 기본 라이선스가 없습니다.`,
  grantNoJob: '직무가 정해지지 않아 미리 고른 라이선스가 없습니다.',
  grantDefaultTag: '기본',
  grantFree: (n: number) => `빈 시트 ${n}`,
  // 선택만으로 부여(03-decisions ⑩ S-8, U-12f)
  alreadyHeld: '이미 보유',
  grantPickOnlyHelp: '플랜은 직무 기본 플랜, 없으면 유일한 플랜, 여럿이면 첫 플랜으로 붙습니다. 다른 플랜은 부여 뒤 소프트웨어 상세에서 바꿉니다.',
  grantSubmit: (n: number) => `${n}개 부여`,
  // 관리자 설정 › 라이선스(05-questions U8-2 (나), 01-structure R-27)
  adminLicenseTitle: '직무 기본 라이선스 자동 요청',
  adminLicenseHelp: '켜면 그 시각 이후에 입사하거나 직무가 바뀐 사람에게, 그 직무의 기본 라이선스마다 할당 요청이 10분 안에 만들어집니다. 할당은 관리 책임자가 확인하고 합니다. 운영 첫 입력 때 사람과 기존 계정을 모두 적은 뒤에 켜십시오.',
  adminLicenseOn: (at: string) => `켜짐 — ${at} 부터`,
  adminLicenseOff: '꺼짐',
  adminLicenseTurnOn: '켜기',
  adminLicenseTurnOff: '끄기',
} as const
