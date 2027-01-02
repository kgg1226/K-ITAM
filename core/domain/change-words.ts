/**
 * 변경 이력의 **작업명**과 **대상 종류의 말**(rulebook 06-glossary "변경 이력의 작업명", step-U U-12g · 03-decisions ⑩ S-9 · 13-70 · 13-100 · 13-101).
 * 영문 이벤트 코드(`change_log.type`)를 화면에 보이지 않는다. 정본은 06-glossary 의 두 표이고 `tests/arch/change-words.test.ts` 가
 * 표 · 이 파일 · 기록하는 곳(`writeChangeLog` 의 `type` · `entity`) · 03-flows 6 의 목록을 맞댄다. 외부 라이브러리를 쓰지 않는다(절대 규칙 5).
 */

/**
 * **작업명 열 가지**(03-decisions 13-70 · 13-100, 리뷰 R-44) — 변경 이력 · 자산 이력의 작업 칸은 이 가운데 하나다.
 * 이벤트의 고유한 말(해지 · 퇴사 처리 …)은 `CHANGE_TYPE_DETAILS` 이고 화면은 "내용" 칸 맨 앞에 붙인다.
 */
export const CHANGE_WORKS = ['생성', '수정', '할당', '회수', '이동', '삭제', '폐기', '해제', '시스템', '로그인'] as const
export type ChangeWork = (typeof CHANGE_WORKS)[number]

/** 꼬리표 색의 묶음 다섯(design-system "작업명 꼬리표") — 만듦 초록 · 고침 파랑 · 옮김 보라 · 없앰 빨강 · 그 밖 회색 */
export type ChangeWorkGroup = 'make' | 'change' | 'move' | 'remove' | 'other'
export const CHANGE_WORK_GROUP: Readonly<Record<ChangeWork, ChangeWorkGroup>> = {
  생성: 'make', 수정: 'change', 할당: 'move', 회수: 'move', 이동: 'move',
  삭제: 'remove', 폐기: 'remove', 해제: 'remove', 시스템: 'other', 로그인: 'other',
}
/** 범례의 묶음 순서와 이름(변경 이력 머리 줄 — 그림 U6) */
export const CHANGE_WORK_LEGEND: readonly { group: ChangeWorkGroup; label: string }[] = [
  { group: 'make', label: '생성' }, { group: 'change', label: '수정' }, { group: 'move', label: '할당 · 회수 · 이동' },
  { group: 'remove', label: '삭제 · 폐기 · 해제' }, { group: 'other', label: '시스템 · 로그인' },
]

/** 이벤트 → 작업명(열 가지, 06-glossary "작업명" 표의 둘째 칸) */
export const CHANGE_TYPE_WORDS: Readonly<Record<string, ChangeWork>> = {
  ACCOUNT_ASSIGN: '할당',
  ACCOUNT_UPDATE: '수정',
  ACCOUNT_RELEASE: '해제',
  ACCOUNT_REQUEST_CREATE: '생성',
  ACCOUNT_REQUEST_REJECT: '수정',
  ACCOUNT_REQUEST_CANCEL: '삭제',
  ACCRUAL_ADJUST: '수정',
  // 클라우드 사용료 자동 반영(03-flows 38 · 13-342 · 리뷰 R-288) — 수행자는 "자동 수집"
  ACCRUAL_AUTO: '수정',
  ACCRUAL_AUTO_OVERRIDE: '수정',
  ASSET_EVENT_PURGE: '시스템',
  CHANGE_LOG_PURGE: '시스템',
  LOGIN_LOG_PURGE: '시스템',
  PI_ACCESS_PURGE: '시스템',
  LOG_REVIEW: '생성',
  // 운영 배포 기록(03-flows 6 · 13-304 · 리뷰 R-258) — 수행자는 "자동 배포"
  DEPLOY: '시스템',
  PERIODIC_CHECK: '생성',
  ACCESS_LOCATION_IMPORT: '생성',
  ACCESS_LOCATION_REVIEW: '수정',
  ACCESS_LOCATION_PURGE: '시스템',
  SESSION_PURGE: '시스템',
  DEVICE_COOKIE_PURGE: '시스템',
  BLOCK_PURGE: '시스템',
  DEVICE_CODE_ISSUE: '로그인',
  DEVICE_REGISTER: '로그인',
  DEVICE_REVOKE: '로그인',
  NETWORK_MAP_UPLOAD: '생성',
  NOTIFICATION_PURGE: '시스템',
  IMPORT_PURGE: '시스템',
  EXPORT_PURGE: '시스템',
  ATTACHMENT_ADD: '생성',
  ATTACHMENT_DELETE: '삭제',
  FEEDBACK_SUBMITTED: '생성',
  FEEDBACK_STATUS_CHANGED: '수정',
  FEEDBACK_ISSUE_LINKED: '수정',
  FEEDBACK_PURGE: '시스템',
  ATTR_CREATE: '생성',
  ATTR_UPDATE: '수정',
  ATTR_DELETE: '삭제',
  AUDIT_ROUND_OPEN: '생성',
  AUDIT_ROUND_CLOSE: '수정',
  BLOCK_RELEASE: '로그인',
  BLOCK_PERMANENT: '로그인',
  CLASS_CREATE: '생성',
  CLASS_UPDATE: '수정',
  CLASS_DELETE: '삭제',
  CLASS_MOVE: '이동',
  CONTRACT_CREATE: '생성',
  CONTRACT_UPDATE: '수정',
  CONTRACT_TERMINATE: '해제',
  CONTRACT_ARCHIVE: '수정',
  CONTRACT_DELETE: '삭제',
  CONTRACT_SECURITY: '생성',
  SITE_WORK: '생성',
  VIOLATION_ACTION: '수정',
  INCIDENT_DRILL_REPORT: '생성',
  INCIDENT_DRILL_JUDGE: '수정',
  INCIDENT_DRILL_TO_REAL: '수정',
  INCIDENT_DRILL_FROM_REAL: '생성',
  EXPORT_CREATE: '생성',
  EXPORT_GENERATED: '시스템',
  HW_SUPPORT_CREATE: '생성',
  HW_SUPPORT_UPDATE: '수정',
  HW_SUPPORT_DELETE: '삭제',
  IMPORT_UPLOAD: '생성',
  IMPORT_APPLY: '생성',
  IMPORT_DISCARD: '삭제',
  IMPORT_REVERT: '삭제',
  IP_GUARD_UPDATE: '수정',
  IP_GUARD_CONFIRM: '수정',
  IP_ALLOW_ADD: '생성',
  IP_ALLOW_REMOVE: '삭제',
  JOB_DEFAULT_UPDATE: '수정',
  LOGIN_LOCK: '로그인',
  LOGIN_UNLOCK: '로그인',
  LOGIN_MASK: '로그인',
  PASSWORD_RESET: '로그인',
  USER_CREATE: '생성',
  USER_DELETE: '삭제',
  USER_PASSWORD_REISSUE: '로그인',
  NOTIFICATION_RECEIVER_CHANGE: '수정',
  ORG_CREATE: '생성',
  ORG_UPDATE: '수정',
  ORG_DELETE: '삭제',
  PAYMENT_CREATE: '생성',
  PAYMENT_UPDATE: '수정',
  PAYMENT_DELETE: '삭제',
  PERMISSION_CHANGE: '수정',
  PERSON_CREATE: '생성',
  PERSON_UPDATE: '수정',
  PERSON_STATUS: '수정',
  PERSON_LEFT: '수정',
  PERSON_DISPOSE: '폐기',
  PERSON_DELETE: '삭제',
  PERSON_PLEDGE: '생성',
  TRAINING_IMPORT: '생성',
  TRAINING_SYNC: '생성',
  PLEDGE_SYNC: '생성',
  PLAN_CREATE: '생성',
  PLAN_UPDATE: '수정',
  PLAN_DELETE: '삭제',
  ROLE_CREATE: '생성',
  ROLE_UPDATE: '수정',
  ROLE_DELETE: '삭제',
  SETTING_UPDATE: '수정',
  SHARED_ACCESS_RECORD: '생성',
  SHARED_RESPONSIBLE_CHANGE: '이동',
  SOFTWARE_MANAGER_CHANGE: '이동',
  SW_CREATE: '생성',
  SW_UPDATE: '수정',
  SW_REVIEW: '생성',
  SW_DELETE: '삭제',
  UNLISTED_APP_LINK: '수정',
  UNLISTED_APP_EXCLUDE: '수정',
  UNLISTED_APP_RESTORE: '수정',
}

/** 이벤트 → 고유한 말(06-glossary "작업명" 표의 셋째 칸) — 작업명만으로 무엇을 했는지 가를 수 없을 때. "내용" 칸 맨 앞에 붙인다 */
export const CHANGE_TYPE_DETAILS: Readonly<Record<string, string>> = {
  ACCOUNT_REQUEST_CREATE: '요청',
  ACCOUNT_REQUEST_REJECT: '거절',
  ACCOUNT_REQUEST_CANCEL: '요청 취소',
  ACCRUAL_ADJUST: '조정',
  ACCRUAL_AUTO: '자동 수집',
  ACCRUAL_AUTO_OVERRIDE: '자동 값 덮어씀',
  FEEDBACK_SUBMITTED: '의견 접수',
  FEEDBACK_STATUS_CHANGED: '상태',
  FEEDBACK_ISSUE_LINKED: '이슈 주소',
  FEEDBACK_PURGE: '보관 기간 정리',
  ASSET_EVENT_PURGE: '보관 기간 정리',
  CHANGE_LOG_PURGE: '보관 기간 정리',
  LOGIN_LOG_PURGE: '보관 기간 정리',
  PI_ACCESS_PURGE: '보관 기간 정리',
  LOG_REVIEW: '로그 점검',
  PERIODIC_CHECK: '정기 점검',
  ACCESS_LOCATION_IMPORT: '접속 위치 가져오기',
  ACCESS_LOCATION_REVIEW: '접속 위치 확인',
  ACCESS_LOCATION_PURGE: '보관 기간 정리',
  SESSION_PURGE: '보관 기간 정리',
  DEVICE_COOKIE_PURGE: '보관 기간 정리',
  BLOCK_PURGE: '보관 기간 정리',
  DEVICE_CODE_ISSUE: '기기 등록 코드 발급',
  DEVICE_REGISTER: '기기 등록',
  DEVICE_REVOKE: '기기 해제',
  NETWORK_MAP_UPLOAD: '네트워크 구성도 새 버전',
  NOTIFICATION_PURGE: '보관 기간 정리',
  IMPORT_PURGE: '보관 기간 정리',
  EXPORT_PURGE: '보관 기간 정리',
  ATTACHMENT_ADD: '첨부',
  AUDIT_ROUND_OPEN: '시작',
  AUDIT_ROUND_CLOSE: '마감',
  BLOCK_RELEASE: '차단 해제',
  BLOCK_PERMANENT: '영구 차단',
  CONTRACT_TERMINATE: '해지',
  CONTRACT_ARCHIVE: '보관',
  IMPORT_UPLOAD: '업로드',
  IMPORT_APPLY: '적용',
  IMPORT_DISCARD: '버리기',
  IMPORT_REVERT: '취소',
  IP_GUARD_CONFIRM: '확정',
  LOGIN_LOCK: '로그인 차단',
  LOGIN_UNLOCK: '로그인 차단 해제',
  LOGIN_MASK: '마스킹',
  PASSWORD_RESET: '비밀번호 재설정',
  USER_PASSWORD_REISSUE: '임시 비밀번호 재발급',
  NOTIFICATION_RECEIVER_CHANGE: '수신 계정 변경',
  PERMISSION_CHANGE: '권한 변경',
  PERSON_STATUS: '상태 변경',
  PERSON_LEFT: '퇴사 처리',
  PERSON_DISPOSE: '파기',
  PERSON_DELETE: '대상 아님',
  PERSON_PLEDGE: '보안 서약',
  SW_REVIEW: '보안 검토',
  CONTRACT_SECURITY: '보안 조항',
  SITE_WORK: '작업 기록',
  VIOLATION_ACTION: '위반 조치',
  INCIDENT_DRILL_REPORT: '훈련 신고',
  INCIDENT_DRILL_JUDGE: '훈련 판정',
  INCIDENT_DRILL_TO_REAL: '실제 사고로 변경',
  INCIDENT_DRILL_FROM_REAL: '훈련으로 변경',
  TRAINING_IMPORT: '교육 이수 가져오기',
  TRAINING_SYNC: '교육 이수 자동 수집',
  PLEDGE_SYNC: '보안 서약 자동 수집',
  SHARED_ACCESS_RECORD: '접근 가능자 기록',
  SHARED_RESPONSIBLE_CHANGE: '관리 책임자 이관',
  SOFTWARE_MANAGER_CHANGE: '관리 책임자 이관',
  UNLISTED_APP_LINK: '등록되지 않은 앱 연결',
  UNLISTED_APP_EXCLUDE: '대상 아님',
  UNLISTED_APP_RESTORE: '복원',
}

/**
 * 자산 이력 종류(`asset_event.type`) → 작업명 · 고유한 말(06-glossary "자산 이력의 작업명", 03-decisions 13-101). 자산 상세 "이력" 이 쓴다.
 * 종류의 이름(`eventType` locale)이 따로 있고, 고유한 말이 null 이면 작업명만으로 충분하다(등록 → 생성 · 할당 · 폐기 · 정보 수정).
 */
export const ASSET_EVENT_WORKS: Readonly<Record<string, { work: ChangeWork; detail: string | null }>> = {
  REGISTER: { work: '생성', detail: null },
  ASSIGN: { work: '할당', detail: null },
  RETURN: { work: '회수', detail: '회수 접수' },
  WIPE_DONE: { work: '수정', detail: '초기화 완료' },
  REPAIR_IN: { work: '수정', detail: '수리 입고' },
  REPAIR_OUT: { work: '수정', detail: '수리 완료' },
  DISPOSE: { work: '폐기', detail: null },
  LOST_REPORT: { work: '수정', detail: '분실 신고' },
  LOST_CONFIRM: { work: '수정', detail: '분실 확정' },
  LOST_DISMISS: { work: '수정', detail: '분실 종결' },
  LOST_TO_DRILL: { work: '수정', detail: '훈련으로 변경' },
  AUDIT_CHECK: { work: '수정', detail: '실사 확인' },
  AUDIT_MISS: { work: '수정', detail: '실사 미확인' },
  AUDIT_ESCALATE: { work: '수정', detail: '실사 조사 대상' },
  GRADE_CHANGE: { work: '수정', detail: '등급 변경' },
  ATTR_CHANGE: { work: '수정', detail: '속성 변경' },
  FIELD_CHANGE: { work: '수정', detail: null },
  ASSET_NO_CHANGE: { work: '수정', detail: '자산번호 변경' },
  MANAGER_CHANGE: { work: '이동', detail: '관리 책임자 변경' },
  IMPORT_UPDATE: { work: '수정', detail: 'CSV 가져오기' },
  REVERT: { work: '수정', detail: '가져오기 취소' },
  // 보조저장매체 대여 연장(03-flows 28, 03-decisions 13-255)
  LOAN_EXTEND: { work: '수정', detail: '대여 연장' },
  // 기기 반출입(03-flows 29, 03-decisions 13-256)
  CARRY_OUT: { work: '수정', detail: '반출' },
  CARRY_IN: { work: '수정', detail: '반입' },
  CARRY_EXTEND: { work: '수정', detail: '반입 연장' },
  // 핵심 자산 복구 계획(03-flows 40, 03-decisions 13-302 · 리뷰 R-256)
  RECOVERY_PLAN: { work: '수정', detail: '복구 계획 변경' },
  RECOVERY_TEST: { work: '수정', detail: '복구 테스트 기록' },
  // 서버 · 네트워크 작업 기록(03-flows 45, 03-decisions 13-324 · 리뷰 R-276)
  SITE_WORK: { work: '수정', detail: '작업 기록' },
  // PC 보안 상태 수집(03-flows 6, 03-decisions 13-278)
  ENDPOINT_SYNC: { work: '수정', detail: '보안 상태 수집' },
  // 도메인 · 인증서 만료일 자동 확인(03-flows 33 · 리뷰 R-237) — 수행자는 "자동 확인"
  DOMAIN_CHECK: { work: '수정', detail: '자동 확인' },
  // 외부 공개 서버(03-flows 42, 03-decisions 13-319 · 리뷰 R-271) — 판정은 수행자 "자동 확인", 후보 답은 누른 사람
  PUBLIC_EXPOSURE: { work: '수정', detail: '외부 공개 판정' },
  PUBLIC_CANDIDATE: { work: '수정', detail: '외부 공개 후보' },
  // 보호설비 점검 주기 필수 전환 때 마이그레이션이 빈 값을 "분기" 로 채운 줄(03-decisions 13-354 · 리뷰 R-298) — 수행자 시스템
  INSPECT_CYCLE_DEFAULT: { work: '수정', detail: '점검 주기 기본값 적용' },
}

/** 기록의 대상(`change_log.entity`) → 대상 종류의 말 */
export const CHANGE_ENTITY_WORDS: Readonly<Record<string, string>> = {
  account_request: '할당·해제 요청',
  app_setting: '설정',
  asset_event: '자산 이력',
  attachment: '첨부자료',
  attr_def: '속성 정의',
  audit_round: '실사 회차',
  block: '자동 차단',
  device_cookie: '신뢰된 기기',
  device_key: '등록 기기',
  device_code: '기기 등록 코드',
  session: '로그인 세션',
  change_log: '변경 이력',
  classification: '분류',
  contract: '계약',
  site_work: '작업 기록',
  violation_case: '보안 위반',
  unlisted_app: '등록되지 않은 앱',
  incident_drill: '모의훈련',
  deploy: '배포',
  cost_accrual: '월간 비용',
  export_snapshot: '월간 내보내기',
  feedback: '의견',
  hw_support: '모델별 설치 가능한 최신 OS',
  import_batch: 'CSV 가져오기',
  instant_export: '즉시 내보내기',
  ip_allowlist: 'IP 허용목록',
  ip_setting: 'IP 제한',
  job_default_plan: '직무 기본 라이선스',
  job_role: '직무',
  license_plan: '플랜',
  login_log: '로그인 이력',
  log_review: '로그 점검',
  pi_access_log: '개인정보 접속기록',
  periodic_check: '정기 점검',
  access_location: '접속 위치',
  work_location: '근무지',
  install_location: '설치 위치',
  network_map_version: '네트워크 구성도',
  notification_log: '알림 이력',
  notification_receiver: '알림 수신 계정',
  org: '조직',
  payment: '결제',
  person: '임직원',
  training_completion: '교육 이수',
  security_pledge: '보안 서약',
  software: '소프트웨어',
  software_account: '계정',
  user: '로그인 계정',
}

/** 목록에 없는 값 — 가드가 막지만, 옛 기록 · 지운 이벤트가 남아 있을 수 있어 영문을 보이지 않고 이 말을 쓴다 */
export const UNKNOWN_CHANGE_WORD = '기타'

export function changeTypeWord(type: string): string {
  return Object.hasOwn(CHANGE_TYPE_WORDS, type) ? CHANGE_TYPE_WORDS[type]! : UNKNOWN_CHANGE_WORD
}

/** 이벤트의 고유한 말 — 없으면 null(작업명으로 충분) */
export function changeTypeDetail(type: string): string | null {
  return Object.hasOwn(CHANGE_TYPE_DETAILS, type) ? CHANGE_TYPE_DETAILS[type]! : null
}

/** 작업명의 꼬리표 묶음 — 모르는 말(옛 기록)은 그 밖 */
export function changeWorkGroup(work: string): ChangeWorkGroup {
  return Object.hasOwn(CHANGE_WORK_GROUP, work) ? CHANGE_WORK_GROUP[work as ChangeWork] : 'other'
}

/** 자산 이력 종류 → 작업명 · 고유한 말. 모르는 종류는 작업명 "수정" 에 종류 그대로를 고유한 말로(영문이면 부르는 쪽이 이름을 바꾼다) */
export function assetEventWork(type: string): { work: ChangeWork; detail: string | null } {
  return Object.hasOwn(ASSET_EVENT_WORKS, type) ? ASSET_EVENT_WORKS[type]! : { work: '수정', detail: null }
}

export function changeEntityWord(entity: string): string {
  return Object.hasOwn(CHANGE_ENTITY_WORDS, entity) ? CHANGE_ENTITY_WORDS[entity]! : UNKNOWN_CHANGE_WORD
}

/**
 * 펼친 행의 항목별 전 · 후 표와 "변경 내용" 한 줄의 **항목 이름**(06-glossary "항목 이름", 03-decisions 13-25). 기록의 `before` · `after`
 * 윗단 칸 열쇠 → 화면의 말. 표에 없는 칸은 열쇠 그대로 보인다(값을 숨기지 않는다).
 */
export const CHANGE_FIELD_WORDS: Readonly<Record<string, string>> = {
  access: '접근 가능자',
  accountId: '계정',
  accounts: '계정 수',
  adminOnly: '관리 전용 수',
  amount: '금액',
  amountForeign: '외화 금액',
  amountKrw: '원화 금액',
  appliedAt: '적용 시각',
  appliedBy: '적용한 사람',
  archived: '보관 여부',
  archivedAt: '보관 시각',
  assetId: '자산',
  assetNoFormat: '자산번호 양식',
  assets: '자산',
  merged: '합친 위치',
  at: '시각',
  attrDefs: '속성 정의',
  autoRenew: '자동 갱신',
  blockedAt: '차단 시각',
  carryInDueAt: '반입 예정일',
  carryOutApproverId: '반출 승인자',
  carryOutAt: '반출일',
  carryOutMemo: '반출 메모',
  carryOutReason: '반출 사유',
  changes: '변경 이력 필터',
  checkedOn: '확인일',
  content: '내용',
  approverId: '승인자',
  vendorName: '외부 업체',
  workedOn: '작업일',
  workerId: '작업자',
  action: '조치',
  actionOn: '조치일',
  children: '하위 분류',
  ciaA: '가용성 점수',
  ciaC: '기밀성 점수',
  ciaI: '무결성 점수',
  ciaCriteria: 'CIA 점수 기준',
  cidr: 'IP 대역',
  classId: '분류',
  closedAt: '마감 시각',
  closedBy: '마감한 사람',
  code: '코드',
  commit: '커밋',
  companyName: '회사명',
  companyWide: '전사 공통',
  confirmedAt: '확정 시각',
  conflictCount: '충돌 건수',
  consumesSeat: '시트 사용',
  contractId: '계약',
  createdCount: '생성 건수',
  currency: '통화',
  cycle: '주기',
  deploys: '배포 기록 수',
  email: '이메일',
  enabled: '켜짐',
  excluded: '대상 아님',
  endDate: '종료일',
  errorCount: '오류 건수',
  expectedRaisePct: '내년 예상 인상률',
  filename: '파일 이름',
  files: '파일',
  fxAuto: '환율 자동',
  fxRate: '환율',
  fxSource: '환율 출처',
  handledAt: '처리 시각',
  handledBy: '처리한 사람',
  handleNote: '처리 사유',
  headId: '조직장',
  internetControlExporters: '마스킹 없는 내보내기 권한자',
  internetControlKeyRoles: '1등급 직무',
  ip: 'IP',
  isAdmin: '관리자',
  isShared: '공용 계정',
  itemCount: '항목 수',
  items: '항목',
  jobAssignedAt: '직무 지정일',
  jobDefaultRequestsFrom: '자동 요청 시작',
  jobRoleId: '직무',
  keptPaid: '남긴 결제',
  key: '키',
  issueUrl: '이슈 주소',
  kind: '종류',
  label: '라벨',
  level: '단계',
  loanApproverId: '대여 승인자',
  loanDueAt: '반납 예정일',
  loanReason: '대여 사유',
  loginId: '로그인 아이디',
  managerId: '관리 책임자',
  managerPendingId: '이관 대기 관리 책임자',
  masked: '마스킹',
  memo: '메모',
  multiDevice: '멀티 디바이스',
  maxOs: '설치 가능한 최신 OS',
  method: '방식',
  model: '모델',
  months: '개월 수',
  month: '대상 월',
  mustChangePassword: '비밀번호 변경 필요',
  name: '이름',
  needsCheck: '확인 필요 수',
  // 정기 점검 "서버 OS 업데이트" 완료 때 함께 남기는 그 달 적용 기록(13-312 · 리뷰 R-264)
  osFrom: '적용 전 버전',
  osTo: '적용 후 버전',
  osResult: '적용 결과',
  newlyRequired: '새로 필수',
  note: '메모',
  notifyChannels: '메신저 발송 종류',
  // 메신저 칸(13-281, 리뷰 R-234). 웹훅 주소 값은 이력에 남기지 않는다 — 칸 이름만
  messenger: '메신저',
  messengerWebhookUrl: '웹훅 주소',
  // 칸은 지웠지만(리뷰 R-170) 지난 변경 이력에 이 열쇠가 남아 있을 수 있어 이름표는 둔다.
  noticeMutedAt: '안내 끈 시각',
  // 자산의 교체 안 함 · 분류의 내용연수(02-data-model, 리뷰 R-99)
  noReplace: '교체 안 함',
  // 자동 확인 켜고 끄기(03-flows 33) — 수정 이력 스냅숏 칸
  domainAuto: '자동 확인',
  openedAt: '연 시각',
  openedBy: '연 사람',
  options: '선택지',
  order: '순서',
  orgId: '조직',
  origin: '출처',
  paidAt: '결제일',
  parentId: '상위',
  parentPath: '상위 경로',
  pendingUntil: '유예 기한',
  period: '기간',
  permanent: '영구',
  personId: '임직원',
  planId: '플랜',
  pr: 'PR',
  previousId: '이전 계약',
  reason: '사유',
  releasedAt: '해제 시각',
  releasedBy: '해제한 사람',
  removed: '삭제한 것',
  renewDate: '갱신일',
  requestedAt: '요청 시각',
  requestedBy: '요청한 사람',
  required: '필수',
  restored: '이전 버전 복귀',
  result: '결과',
  retainUntil: '파기 예정일',
  revertedAt: '취소 시각',
  revertedBy: '취소한 사람',
  reviewedOn: '검토일',
  role: '사용자 종류',
  rowCount: '줄 수',
  scope: '범위',
  seatTotal: '시트 수',
  selected: '선택한 건수',
  serial: '시리얼',
  sha256: '파일 지문',
  sharedAccountResponsibleId: '관리 책임자',
  sharedAccountResponsiblePendingId: '이관 대기 관리 책임자',
  size: '크기',
  slack: '메신저',
  // Slack 발송 채널(13-389 · 리뷰 R-326) — 채널 이름의 전후와 토큰 변경 여부만. 토큰 값은 이력에 남기지 않는다
  slackChannel: '발송 채널',
  slackToken: 'Slack 토큰',
  software: '소프트웨어',
  softwareId: '소프트웨어',
  sortOrder: '순서',
  source: '출처',
  stage: '실패 단계',
  startDate: '시작일',
  rejectReason: '반려 사유',
  status: '상태',
  targets: '대상',
  // 정기 점검의 업무(03-flows 26, 리뷰 R-188)
  task: '업무',
  // 네트워크 구성도의 판 번호(03-flows 27, 리뷰 R-191) — `version` 은 낙관적 잠금 칸이라 숨기므로 이름을 달리한다
  versionNo: '버전 번호',
  template: '양식',
  terminatedAt: '해지일',
  // 사람의 직책(02-data-model person.title, 리뷰 R-54)
  title: '직책',
  type: '종류',
  typeChanged: '종류 변경',
  unchangedCount: '그대로인 건수',
  unitPrice: '단가',
  unitPriceMonths: '단가 기준(개월)',
  updatedCount: '수정 건수',
  uploadedAt: '업로드 시각',
  uploadedBy: '업로드한 사람',
  usefulLifeYears: '내용연수(년)',
  removableMedia: '보조저장매체',
  mediaReviewCycle: '보조저장매체 실태 점검 주기',
  userId: '로그인 계정',
  userIds: '로그인 계정',
  vendor: '공급자',
  zeroed: '0으로 만든 것',
  // 접속 위치 기록 · 근무지(03-flows 30, 리뷰 R-195)
  accessLocationOn: '접속 위치 기록',
  noticeDate: '공지일',
  noticeMethod: '공지 방법',
  noticeFile: '공지문 파일',
  cityCheck: '도시도 판정',
  reviewResult: '확인 결과',
  reviewMemo: '확인 메모',
  region: '지역',
  added: '넣은 건수',
  domestic: '국내',
  abroad: '해외',
  unregistered: '미등록',
  error: '오류',
  unconfirmed: '미확인',
  country: '국가',
  city: '도시',
  workLocationId: '근무지',
  // 외부 인력(03-flows 39 · 리뷰 R-254) — 소속 업체는 대상마다 다른 이름(아래)
  employment: '고용 형태',
  endsOn: '종료 예정일',
  unlistedApp: '등록되지 않은 앱',
  // 이름이 없던 칸(13-413 ② · 리뷰 R-367, docs/screens/core-settings.md "항목 이름이 없던 칸")
  protectedZone: '보호구역',
  securitySystem: '보안시스템',
  cloudAccountId: '연동 계정',
  isDefault: '기본 플랜',
  autoProvider: '자동 반영 출처',
  autoOff: '자동 반영 중지',
  sessionsEnded: '로그아웃된 접속 수',
  featuresOn: '켜진 기능',
  assetQuery: '자산 조건',
  // 업무 도구 연결 정보 저장의 빠진 권한 — 기록 키 대조 테스트가 찾음(화면의 같은 말, account seatConnPartial)
  missing: '빠진 권한',
}

/** 기술 칸 — 표에도 한 줄에도 나오지 않는다(06-glossary "보이지 않는 칸"). 내보내기에는 그대로 들어간다 */
export const CHANGE_HIDDEN_FIELDS: ReadonlySet<string> = new Set(['_count', 'byManager', 'createdAt', 'createdBy', 'fileKey', 'id', 'noticeFileKey', 'path', 'requestId', 'updatedAt', 'updatedBy', 'version', 'via',
  // 연동이 쓰는 시각(13-413 ② · 리뷰 R-367) — 화면에는 보이지 않고 내보내기에는 들어간다
  'autoSyncedAt', 'autoMissingAt', 'syncCreatedAt'])

/**
 * 대상마다 다른 항목 이름(06-glossary "항목 이름" 아래 줄, "화면 표기 단어집") — 속성 정의의 값 형식은 **타입**이다(13-61, 리뷰 R-44).
 * 다른 대상의 `type`(소프트웨어 종류 · 알림 종류 …)은 위 표의 "종류" 그대로다.
 */
export const CHANGE_FIELD_WORDS_BY_ENTITY: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  attr_def: { type: '타입' },
  // 임직원의 `vendor` 는 소속 업체(리뷰 R-254) — 소프트웨어 · 계약의 공급사와 다르다
  person: { vendor: '소속 업체' },
}

export function changeFieldWord(key: string, entity?: string): string {
  const own = entity !== undefined && Object.hasOwn(CHANGE_FIELD_WORDS_BY_ENTITY, entity) ? CHANGE_FIELD_WORDS_BY_ENTITY[entity]! : null
  if (own && Object.hasOwn(own, key)) return own[key]!
  return Object.hasOwn(CHANGE_FIELD_WORDS, key) ? CHANGE_FIELD_WORDS[key]! : key
}

/**
 * **열거값의 축**(06-glossary "열거값의 축", 03-decisions 13-27). 같은 칸 이름이라도 대상마다 축이 달라 `대상.칸` 으로 찾는다.
 * 값의 화면 말은 아래 `CHANGE_ENUM_WORDS`(06-glossary "상태값" 표 — 화면의 말이 `—` 인 값은 싣지 않는다).
 * 모듈의 locale 을 읽지 않는다(절대 규칙 4) — 가드가 두 표와 이 파일을 맞댄다.
 */
export const CHANGE_ENUM_AXES: Readonly<Record<string, string>> = {
  'account_request.kind': 'AccountRequestKind',
  'account_request.source': 'AccountRequestSource',
  'account_request.status': 'AccountRequestStatus',
  'contract.cycle': 'ContractCycle',
  // 운영 배포 기록(리뷰 R-258)
  'deploy.result': 'DeployResult',
  'deploy.stage': 'DeployStage',
  'export_snapshot.origin': 'ExportOrigin',
  'feedback.kind': 'FeedbackKind',
  'feedback.status': 'FeedbackStatus',
  'log_review.result': 'LogReviewResult',
  'periodic_check.result': 'LogReviewResult',
  'periodic_check.task': 'PeriodicCheckTask',
  'periodic_check.osResult': 'OsUpdateResult',
  'access_location.status': 'AccessLocationStatus',
  'access_location.reviewResult': 'AccessReviewResult',
  'app_setting.noticeMethod': 'AccessNoticeMethod',
  'app_setting.mediaReviewCycle': 'MediaReviewCycle',
  'import_batch.status': 'ImportStatus',
  'person.status': 'PersonStatus',
  'person.employment': 'PersonEmployment',
  'software.type': 'SoftwareType',
  // 보안 검토 기록(SW_REVIEW)의 결론(리뷰 R-239)
  'software.result': 'SoftwareReviewResult',
  // 보안 조항 확인 기록(CONTRACT_SECURITY)의 결과(리뷰 R-275)
  'contract.result': 'ContractSecurityResult',
  // 서버 · 네트워크 작업 기록(SITE_WORK)의 작업 종류(리뷰 R-276)
  'site_work.kind': 'SiteWorkKind',
  // 보안 위반 조치 기록(VIOLATION_ACTION)의 조치 구분(리뷰 R-277)
  'violation_case.action': 'ViolationAction',
  // 사고 대응 모의훈련(INCIDENT_DRILL_REPORT · INCIDENT_DRILL_JUDGE)의 종류 · 판정(리뷰 R-289)
  'incident_drill.kind': 'IncidentKind',
  'incident_drill.result': 'IncidentDrillResult',
  'software_account.status': 'AccountStatus',
  // 실사 회차의 상태(13-413 ② · 리뷰 R-367)
  'audit_round.status': 'AuditRoundStatus',
  'user.role': 'Role',
}

/** 축 → 값 → 화면의 말(06-glossary "상태값"). `CHANGE_ENUM_AXES` 가 쓰는 축만 */
export const CHANGE_ENUM_WORDS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  AccountRequestKind: { ASSIGN: '할당', RELEASE: '해제' },
  AccountRequestSource: { SELF: '본인 요청', JOB_DEFAULT: '직무 기본 · 자동' },
  AccountRequestStatus: { PENDING: '대기', DONE: '처리 완료', REJECTED: '거절', CANCELLED: '취소' },
  ContractCycle: { ANNUAL: '연 결제', MONTHLY: '월 결제', ONETIME: '일회성' },
  DeployResult: { OK: '성공', FAIL: '실패' },
  DeployStage: { ROLES: 'DB 역할', MIGRATE: '마이그레이션', HEALTH: '새 버전 헬스체크', NGINX: '전환 뒤 헬스체크' },
  ExportOrigin: { SCHEDULE: '자동', CATCH_UP: '보정', MANUAL: '수동' },
  FeedbackKind: { BUG: '버그', DEFECT: '결함', FEATURE: '기능 요청', SECURITY: '보안' },
  FeedbackStatus: { RECEIVED: '접수', REVIEWING: '검토 중', GIT_REGISTERED: 'Git 작업 등록', DONE: '완료', REJECTED: '반려' },
  ImportStatus: { READY: '미리보기', APPLIED: '적용함', DISCARDED: '버림', REVERTED: '취소됨' },
  LogReviewResult: { OK: '이상 없음', ISSUE: '이상 있음' },
  OsUpdateResult: { OK: '성공', FAIL: '실패' },
  AccessLocationStatus: { OK: '정상', UNCONFIRMED: '미확인', UNKNOWN: '알 수 없음', REVIEWED: '확인함' },
  AccessReviewResult: { APPROVED: '업무 승인됨', ISSUE: '이상 있음' },
  AccessNoticeMethod: { NOTICE: '사내 공지', MAIL: '이메일', SIGNED: '서명 동의', OTHER: '기타' },
  PeriodicCheckTask: {
    MONTHLY_EXPORT: '월간 내보내기 확인', RESTORE_REHEARSAL: '복구 리허설', CLOUD_REVIEW: '클라우드 보안 설정 점검',
    ASSET_AUDIT: '자산 실사', PERMISSION_REVIEW: '권한 검토', SECRET_ROTATION: '비밀 값 교체',
    NETWORK_MAP_REVIEW: '구성도 현행화', REMOVABLE_MEDIA_REVIEW: '보조저장매체 실태 점검',
    CARRY_REVIEW: '반출입 이력 점검',
    ACCOUNT_REVIEW: '계정 검토', OPS_ACCESS_REVIEW: '운영 권한 목록 확인', TRAINING_REVIEW: '교육 이수 확인',
    SOFTWARE_REVIEW: '도입 소프트웨어 재검토', SERVER_OS_UPDATE: '서버 OS 업데이트', KEY_ROLE_REVIEW: '주요 직무자 재검토', DR_TEST: '재해 복구 테스트', PUBLIC_SERVER_REVIEW: '공개 서버 점검', SECURITY_SYSTEM_REVIEW: '보안시스템 정책 검토', INSTALL_LOCATION_REVIEW: '설치 위치 현행화', PROTECTIVE_EQUIPMENT_REVIEW: '보호설비 점검', SEGREGATION_REVIEW: '직무 분리 보완 검토', WIRELESS_REVIEW: '비인가 무선 점검', WORKPLACE_REVIEW: '업무환경 보안 점검', INTERNET_CONTROL_REVIEW: '인터넷 접속 통제 확인', VENDOR_SECURITY_REVIEW: '외부자 보안 이행 점검', SITE_WORK_REVIEW: '보호구역 작업 기록 검토', VIOLATION_REVIEW: '보안 위반 조치 검토', INCIDENT_DRILL_REVIEW: '사고 대응 모의훈련',
  },
  MediaReviewCycle: { QUARTER: '분기', HALF: '반기', YEAR: '연 1회' },
  PersonStatus: { ACTIVE: '재직', ON_LEAVE: '휴직', LEFT: '퇴사' },
  PersonEmployment: { EMPLOYEE: '임직원', EXTERNAL: '외부 인력' },
  SoftwareType: { SAAS: 'SaaS', INTERNAL: '내부 시스템', PACKAGE: '패키지' },
  SoftwareReviewResult: { APPROVED: '승인', CONDITIONAL: '조건부', ON_HOLD: '보류' },
  ContractSecurityResult: { INCLUDED: '포함', GENERAL: '일반 조항만', NONE: '없음', NOT_NEEDED: '해당 없음' },
  SiteWorkKind: { INSPECT: '점검', PART: '부품 교체', CONFIG: '설정 변경', INSTALL: '설치', OTHER: '기타' },
  IncidentDrillResult: { CONFIRMED: '확정', DISMISSED: '종결' },
  IncidentKind: { LOSS: '분실', MALWARE: '악성코드', LEAK: '유출 의심', CARRY: '무단 반출', OTHER: '기타' },
  ViolationAction: { NOTICE: '안내', EXPLAINED: '소명 받음', HR_NOTIFIED: '인사 통보', NOT_APPLICABLE: '해당 없음' },
  AccountStatus: { ACTIVE: '활성', SUSPENDED: '비활성', RELEASED: '해제됨' },
  AuditRoundStatus: { OPEN: '진행 중', CLOSED: '마감' },
  Role: { SUPERADMIN: '최고 관리자', USER: '일반 사용자' },
}

/**
 * **문자열 칸의 값**(06-glossary "문자열 칸의 값", 리뷰 R-44) — enum 이 아닌 문자열 칸인데 값이 정해진 칸. `대상.칸` → 값 → 화면의 말.
 * 속성 정의의 타입은 속성 정의 화면(classification locale `attrTplType`)과 같은 말이다 — 가드가 셋을 맞댄다.
 */
export const CHANGE_TEXT_VALUE_WORDS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  'attr_def.type': { text: '텍스트', number: '숫자', date: '날짜', boolean: '예 / 아니요', select: '선택 목록' },
}

/** 대상 · 칸의 열거값 → 화면의 말. 축 표 · 문자열 칸의 값 표에 없는 칸이거나 모르는 값이면 null(부르는 쪽이 값 그대로 보인다) */
export function changeEnumWord(entity: string, key: string, value: unknown): string | null {
  if (typeof value !== 'string') return null
  const id = `${entity}.${key}`
  const words = Object.hasOwn(CHANGE_ENUM_AXES, id) ? CHANGE_ENUM_WORDS[CHANGE_ENUM_AXES[id]!]
    : Object.hasOwn(CHANGE_TEXT_VALUE_WORDS, id) ? CHANGE_TEXT_VALUE_WORDS[id] : undefined
  return words && Object.hasOwn(words, value) ? words[value]! : null
}

/** 대상 종류 필터 버튼 하나 */
export type ChangeEntityChoice = { value: string; label: string; count: number }

/**
 * 대상 종류 필터 버튼(screens "필터 버튼" — 리뷰 59). **지금 조건으로 기록이 1건 이상인 종류만**, 건수가 많은 순(같으면 06-glossary 표 순서).
 * 고른 종류는 0건이어도 남긴다 — 고른 것을 풀 버튼이 사라지지 않게. 표에 없는 종류는 버튼이 되지 않는다("전체" 에만 셈).
 */
export function changeEntityChoices(byEntity: Readonly<Record<string, number>>, selected: readonly string[]): ChangeEntityChoice[] {
  const known = Object.keys(CHANGE_ENTITY_WORDS)
  const countOf = (e: string) => (Object.hasOwn(byEntity, e) ? byEntity[e]! : 0)
  return known
    .filter((e) => countOf(e) > 0 || selected.includes(e))
    .map((e, i) => ({ value: e, label: CHANGE_ENTITY_WORDS[e]!, count: countOf(e), i }))
    .sort((a, b) => b.count - a.count || a.i - b.i)
    .map(({ value, label, count }) => ({ value, label, count }))
}
