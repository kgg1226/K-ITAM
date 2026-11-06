// 여러 모듈이 함께 쓰는 라벨 — rulebook/04-ui "라벨".
//
// 모듈 locales 는 `...common` 으로 펼쳐 합친다. **여기 있는 열쇠를 모듈에 다시 적지 않는다.**
// 공유할 자리가 없던 동안 같은 열쇠 32개를 모듈이 각자 적었고 그중 13개는 한국어가
// 달랐다(리뷰 01 R-5). `tests/arch/shared.test.ts` 가 막는다.
//
// 값은 docs/review/02-terms.md 의 확정분을 따른다. 미결(M-1~M-5)은 지금 값을 둔다.
// 이 파일은 순수 값만 둔다. 모듈도 외부 라이브러리도 import 하지 않는다.

export const common = {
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
  /** 자산을 쓰는 임직원(holder). `보유자` 는 더 쓰지 않는다(02-terms). */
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
  /** ACTIVE·SUSPENDED 는 02-terms 확정. CLOSED 는 미결 M-2 라 소유 모듈(account)의 지금 값을 둔다. */
  accountStatus: { ACTIVE: '활성', SUSPENDED: '비활성', CLOSED: '해제됨' },
  /** 02-terms 확정 — 코드 이름 `softwareType`, INTERNAL 은 "내부 시스템". */
  softwareType: { SAAS: 'SaaS', INTERNAL: '내부 시스템', PACKAGE: '패키지' },
  /** 02-terms 확정 — 코드 이름 `eolVerdict`, 정의는 한 곳에만. */
  eolVerdict: {
    NONE: '조치 없음',
    UPGRADE: 'OS 업그레이드 필요',
    REPLACE: '기기 교체',
    HOLD: '판정 보류',
  },
} as const
