import type { NotifyKind } from '@/core/domain/notify/kinds'
// 여러 모듈이 함께 쓰는 라벨 — rulebook/04-ui "라벨".
//
// 모듈 locales 는 `...common` 으로 펼쳐 합친다. **여기 있는 열쇠를 모듈에 다시 적지 않는다.**
// 공유할 자리가 없던 동안 같은 열쇠 32개를 모듈이 각자 적었고 그중 13개는 한국어가
// 달랐다(리뷰 01 R-5). `tests/arch/shared.test.ts` 가 막는다.
//
// 값은 docs/review/02-terms.md 의 확정분을 따른다. 미결(M-1~M-5)은 지금 값을 둔다.
// 이 파일은 순수 값만 둔다. 모듈도 외부 라이브러리도 import 하지 않는다.

export const common = {
  /** 화면 조각 하나를 불러오지 못했을 때 그 자리에 둔다(05-questions U2-1). 나머지 화면은 그대로다. */
  panelFailed: '불러오지 못했습니다.',
  /** 보안 등급의 화면 말(03-decisions 7-2). 점수와 합계는 보이지 않는다. */
  securityGrade: (g: 1 | 2 | 3) => `${g}등급`,
  // ── 동작 ──────────────────────────────────────────
  add: '추가',
  save: '저장',
  cancel: '취소',
  edit: '수정',
  remove: '삭제',
  apply: '적용',
  up: '위로',
  down: '아래로',

  // ── 표 머리글·필터 ─────────────────────────────────
  actions: '동작',
  filterAll: '전체',
  colName: '이름',
  colStatus: '상태',
  /** 소프트웨어 종류. 분류의 속성 타입은 classification 의 `colAttrType` 이다. */
  colType: '종류',
  /** 자산을 쓰는 임직원(holder). 화면·문서의 말은 "사용자" 하나다 — "보유자" 는 쓰지 않는다(06-glossary). */
  colHolder: '사용자',
  /** 계정을 쓰는 임직원(software_account.personId). 02-terms 에서 holder 와 같은 말로 정했다. */
  colPerson: '사용자',
  colClass: '분류',
  colVendor: '공급자',
  colPlan: '플랜',
  colSeat: '좌석',
  colLoginId: '계정 식별자',

  // ── 공통 메시지 ───────────────────────────────────
  /** 서버가 이유를 돌려주지 않았을 때만 쓴다. 이유가 있으면 그것을 보여준다. */
  failed: '요청이 처리되지 않았습니다. 잠시 뒤 다시 시도하세요.',

  // ── 여러 모듈이 보여주는 이름 ──────────────────────
  accountTitle: '계정',
  planTitle: '플랜',
  sharedTitle: '공용계정',
  /** 좌석 상한이 null 이다. 0 과 뜻이 다르다(03-flows 10). */
  seatUnlimited: '무제한',
  seatOver: '초과',

  // ── 여러 모듈이 보여주는 값 라벨 ───────────────────
  /** 계정 상태. RELEASED 는 단추 "해제"·동작 `releaseAccount` 와 같은 말이다 — 전에는 CLOSED 였다(2026-11-13, 06-glossary "이름은 뜻을 담는다"). */
  accountStatus: { ACTIVE: '활성', SUSPENDED: '비활성', RELEASED: '해제됨' },
  /** 02-terms 확정 — 코드 이름 `softwareType`, INTERNAL 은 "내부 시스템". */
  softwareType: { SAAS: 'SaaS', INTERNAL: '내부 시스템', PACKAGE: '패키지' },
  /** 운영 상태. 자산 화면과 CSV 가져오기(열 값으로 읽음)가 함께 쓴다(단계 7). */
  opStatus: {
    IN_USE: '사용 중', WIPE_REQUIRED: '초기화 필요', IN_STOCK: '재고',
    REPAIR: '수리 중', DISPOSED: '폐기',
  } as Record<string, string>,
  /** 사고 상태. 자산 화면과 분실 처리 화면이 함께 보여 준다(단계 7). NONE 은 표시하지 않는다. */
  incidentStatus: {
    NONE: '', SUSPECT_LOST: '분실 의심', INVESTIGATING: '조사 중', LOST: '분실',
  } as Record<string, string>,
  /** 계약 주기. 계약 화면과 월간 내보내기의 계약·비용 파일이 함께 쓴다(단계 8 에서 cost 에서 올렸다). */
  contractCycle: { ANNUAL: '연간', MONTHLY: '월간', ONETIME: '일회성' } as Record<string, string>,
  /**
   * asset_event.type 의 이름(03-flows 6 의 목록 전부). 자산 상세의 이력과 월간 내보내기의 변동 이력이
   * 같은 말을 쓴다(단계 8 에서 lifecycle 에서 올렸다 — 07-pitfalls 52).
   */
  eventType: {
    REGISTER: '등록', ASSIGN: '할당', RETURN: '회수 접수', WIPE_DONE: '초기화 완료',
    REPAIR_IN: '수리 입고', REPAIR_OUT: '수리 완료', DISPOSE: '폐기',
    LOST_REPORT: '분실 신고', LOST_CONFIRM: '분실 확정', LOST_DISMISS: '분실 종결',
    AUDIT_CHECK: '실사 확인', AUDIT_MISS: '실사 미확인', AUDIT_ESCALATE: '실사 조사 대상',
    GRADE_CHANGE: '등급 변경', ATTR_CHANGE: '속성 변경', FIELD_CHANGE: '정보 수정', ASSET_NO_CHANGE: '자산번호 변경',
    IMPORT_UPDATE: 'CSV 가져오기 수정', REVERT: '되돌리기',
  } as Record<string, string>,
  /** 변경 이력의 동작. 화면의 말은 06-glossary 의 "상태값" 표와 같다(생성 · 편집 · 삭제). */
  changeAction: { CREATE: '생성', UPDATE: '편집', DELETE: '삭제' } as Record<string, string>,
  /**
   * 알림 종류의 화면 말(03-flows 17 의 표). 알림함 · 받는 계정 정하기 · Slack 글이 같은 말을 쓴다.
   * 정본은 03-flows 17 이고 tests/app 이 그 표와 맞댄다.
   */
  notifyKind: {
    LOST_REPORTED: '분실 신고',
    WIPE_REQUIRED: '초기화 필요',
    AUDIT_ESCALATED: '실사 조사 대상',
    IP_BLOCKED: 'IP 자동 차단',
    NEW_DEVICE: '새 기기 로그인',
    EXPORT_FAILED: '월간 내보내기 실패',
    EOL_SCHEMA: 'OS 종료일 수집 실패',
    EXPIRY_DAILY: '만료 알림',
    EXPORT_READY: '월간 내보내기 준비됨',
    PERSON_RETENTION: '보유기간 경과',
  } satisfies Record<NotifyKind, string>,
  /** 02-terms 확정 — 코드 이름 `eolVerdict`, 정의는 한 곳에만. */
  eolVerdict: {
    NONE: '조치 없음',
    UPGRADE: 'OS 업그레이드 필요',
    REPLACE: '기기 교체',
    HOLD: '판정 보류',
  },
} as const

/**
 * 로그인·비밀번호 변경 화면과 접속 차단 응답. 모듈이 아닌 코어 화면이라 여기 둔다.
 * 실패 사유를 구체적으로 알리지 않는다 — 없는 계정과 틀린 비밀번호는 같은 문구다(screens).
 */
export const authText = {
  wrongCredentials: '아이디 또는 비밀번호가 올바르지 않습니다.',
  wrongCurrentPassword: '현재 비밀번호가 올바르지 않습니다.',
  /** 403. 차단된 IP 의 모든 요청과, 목록 밖 시스템 운영자 로그인에 같은 문구로 답한다(03-flows 2). */
  denied: '접속이 허용되지 않은 네트워크입니다.',
  /** 403 · `INVALID_ORIGIN` — 접속 주소가 `BETTER_AUTH_URL` 과 다르다. 사용자가 할 일이 없는 설정 문제다(R-21). */
  serverConfig: '서버 설정 문제로 로그인할 수 없습니다. 관리자에게 알려 주십시오.',
  /** 가를 수 없는 403. 모르는 것을 IP 탓으로 돌리지 않는다(R-21). */
  cannotSignIn: '로그인할 수 없습니다.',
  /** 429 — 속도 제한(03-flows 1 "로그인 속도"). 남은 초를 세어 보여 준다. "먹통" 으로 읽히지 않게. */
  tooMany: (sec: number) => `시도가 잦아 잠시 막혔습니다. ${sec}초 뒤에 다시 시도할 수 있습니다.`,
  waitButton: (sec: number) => `${sec}초 뒤 다시 시도`,
} as const

/** 역할의 화면 말(06-glossary "사람과 조직"). 받는 계정 정하기 · 프로필 메뉴가 같은 말을 쓴다. */
export const ROLE_LABEL: Record<string, string> = { ADMIN: '자산 담당자', SUPERADMIN: '최고 관리자', USER: '일반 사용자' }

/**
 * 우상단 — 알림 종 버튼과 프로필 메뉴(screens.md "공통 뼈대", rulebook 04-ui). 모듈이 아닌 코어 조각이라 여기 둔다.
 */
export const topBarText = {
  bell: (n: number) => (n > 0 ? `알림, 안 읽음 ${n}건` : '알림'),
  bellTitle: '알림',
  unread: (n: number) => `안 읽음 ${n}`,
  unreadMark: '안 읽음',
  bellEmpty: '받은 알림이 없습니다.',
  bellAll: '알림함에서 전체 보기 →',
  profileTitle: '내 메뉴',
  password: '비밀번호 변경',
  logout: '로그아웃',
} as const

/**
 * 알림함 화면(03-flows 17 · screens.md "알림함"). 모듈이 아닌 코어 화면이라 여기 둔다.
 * 화면의 말은 06-glossary "알림" 표대로 — 알림함 · 받는 계정 · 읽음.
 */
export const inboxText = {
  title: '알림함',
  help: '처리가 필요한 알림을 모아 표시합니다. 긴급 알림은 Slack으로도 발송됩니다.',
  unread: (n: number) => `안 읽음 ${n}`,
  filterKind: '종류',
  filterAll: '전체',
  unreadOnly: '안 읽은 것만',
  apply: '적용',
  readAll: '모두 읽음',
  read: '읽음',
  empty: '받은 알림이 없습니다.',
  slack: 'Slack',
  slackHelp: 'Slack 에는 종류 · 건수 · 이 화면 주소만 갑니다.',
  failed: '처리하지 못했습니다.',
  // 받는 계정 정하기 — 시스템 운영자에게만 보인다(E-6)
  receiversTitle: '받는 계정 정하기',
  receiversHelp:
    '알림 종류마다 받을 계정을 고릅니다. 그 알림을 볼 권한이 있는 역할의 계정만 고를 수 있습니다. 저장하면 다음 알림부터 새 계정이 받고, 이미 들어간 알림은 그대로입니다.',
  colKind: '종류',
  colRoles: '받을 수 있는 역할',
  colReceivers: '받는 계정',
  role: ROLE_LABEL,
  fallback: '아무도 고르지 않으면 최고 관리자가 받습니다.',
  fallbackNow: '지금은 최고 관리자가 받습니다.',
  noCandidate: '받을 수 있는 계정이 없습니다.',
  save: '저장',
  saved: '저장했습니다. 다음 알림부터 적용됩니다.',
} as const

