import type { NotifyKind } from '@/core/domain/notify/kinds'
import type { Area, Level, Role } from '@/core/domain/auth/ctx'
import type { OsEdition } from '@/core/domain/os-name'
import type { UnknownColumn } from '@/core/domain/csv/header'
import { countText } from '@/core/domain/money-view'
// 여러 모듈이 함께 쓰는 라벨 — rulebook/04-ui "라벨".
//
// 모듈 locales 는 `...common` 으로 펼쳐 합친다. **여기 있는 열쇠를 모듈에 다시 적지 않는다.**
// 공유할 자리가 없던 동안 같은 열쇠 32개를 모듈이 각자 적었고 그중 13개는 한국어가
// 달랐다(리뷰 01 R-5). `tests/arch/shared.test.ts` 가 막는다.
//
// 값은 docs/records/02-terms.md 의 확정분을 따른다. 미결(M-1~M-5)은 지금 값을 둔다.
// 이 파일은 순수 값만 둔다. 모듈도 외부 라이브러리도 import 하지 않는다.

/** 보안 사고 종류의 화면 말(06-glossary `IncidentKind`) */
const INCIDENT_KIND: Record<string, string> = { LOSS: '분실', MALWARE: '악성코드', LEAK: '유출 의심', CARRY: '무단 반출', OTHER: '기타' }

/** 사고 상태의 화면 말(06-glossary `IncidentStatus`). 종류가 분실일 때만 쓴다(13-412). NONE 은 표시하지 않는다 */
const INCIDENT_STATUS: Record<string, string> = { NONE: '', SUSPECT_LOST: '분실 의심', INVESTIGATING: '조사 중', LOST: '분실' }

/** 분실 외 사고의 이력 이름(13-412 ② · 리뷰 R-366) — 뒤에 " · 종류" 를 붙인다 */
const INCIDENT_EVENT_OTHER: Record<string, string> = { LOST_REPORT: '사고 신고', LOST_CONFIRM: '조치 완료', LOST_DISMISS: '사고 종결' }

/** 분실 외 종류인가 — 종류가 없는 이전 기록은 분실이다(core/domain `incidentKindOf`, 02-data-model `asset.incidentKind`) */
const otherKind = (kind: string | null | undefined): kind is string => Boolean(kind) && kind !== 'LOSS' && Object.hasOwn(INCIDENT_KIND, kind!)

/**
 * 사고 태그 한 곳(03-decisions 13-412 · 리뷰 R-366) — 종류가 분실이면 사고 상태 말("분실 의심" · "조사 중" · "분실"), 그 외는
 * "사고 · 악성코드". 사고가 없으면 ''. 자산 목록 · 자산 상세 · 거절 안내 · 자산 현황 / 변동 이력 CSV 가 같이 쓴다.
 */
export function incidentTag(status: string, kind: string | null | undefined): string {
  if (!status || status === 'NONE') return ''
  return otherKind(kind) ? `사고 · ${INCIDENT_KIND[kind]}` : (INCIDENT_STATUS[status] ?? '')
}

/**
 * 사고 이력의 이름(13-412 ② · 리뷰 R-366) — 분실 외 종류의 신고 · 확정 · 종결이면 "사고 신고 · 악성코드" · "조치 완료 · 악성코드" ·
 * "사고 종결 · 악성코드", 아니면 null(부르는 쪽의 이벤트 이름을 그대로 쓴다). 자산 이력 · 변동 이력 CSV 의 "무엇" 이 쓴다.
 */
export function incidentEventName(type: string, kind: string | null | undefined): string | null {
  return otherKind(kind) && Object.hasOwn(INCIDENT_EVENT_OTHER, type) ? `${INCIDENT_EVENT_OTHER[type]} · ${INCIDENT_KIND[kind]}` : null
}

/** 목적격 조사 을/를 — 마지막 글자에 받침이 있으면 "을". 한글이 아니면 "를"(영문 · 숫자 이름은 드물다) */
function objectJosa(word: string): string {
  const c = word.charCodeAt(word.length - 1)
  if (c < 0xac00 || c > 0xd7a3) return '를'
  return (c - 0xac00) % 28 === 0 ? '를' : '을'
}

/** 기간 칸의 오류 문구 원문(13-425) — `common.periodProblemText` 가 읽는다. 날짜 칸은 06-glossary endDate = 종료일 */
const PERIOD_TEXT = {
  day: '종료일이 시작일보다 앞섭니다.',
  month: '종료 월이 시작 월보다 앞섭니다.',
  tooLong: '기간은 100년 이하로 입력하십시오.',
} as const

/**
 * "n대(폐기 m대 포함)" — 자산이 있어 거절하는 분류 · 설치 위치 문장이 함께 쓴다(flows/lifecycle 6 "조직 · 직무 · 분류 · 설치 위치를 삭제할 때",
 * 리뷰 R-424 · R-425). 폐기가 없으면 괄호를 붙이지 않는다. 화면 숫자는 폐기를 빼므로 괄호가 그 차이를 설명한다.
 */
export function assetHeldText(c: { total: number; disposed: number }): string {
  return c.disposed > 0 ? `${countText(c.total)}대(폐기 ${countText(c.disposed)}대 포함)` : `${countText(c.total)}대`
}

export const common = {
  /** 주소 조건 결과 문장 끝 링크(13-356 ③ · 리뷰 R-270) */
  workConditionClear: '필터 해제',
  /** 변경 이력 자동 수집 접힌 줄(13-349 ⑥) */
  collectFold: (assigned: number, released: number, joined = 0) =>
    ['자동 수집', ...(joined > 0 ? [`입사 ${joined}명`] : []), ...(assigned + released > 0 || joined === 0 ? [`할당 ${assigned} · 해제 ${released}`] : [])].join(' · '),
  // ── 점검 기록 창(03-flows 25 · 26, 03-decisions 13-241 · 13-249) — 로그인 이력 점검 한 줄(ip-guard)과 정기 점검 탭(core)이 같은 창을 쓴다
  reviewPending: '미완료',
  reviewAuto: (day: string, who: string) => `점검일 ${day} · 점검자 ${who} (자동 입력)`,
  reviewResultLabel: '결과',
  logReviewResult: { OK: '이상 없음', ISSUE: '이상 있음' },
  reviewMemoLabel: '메모 (이상 있음일 때 필수)',
  reviewMemoPlaceholder: '확인한 내용과 조치',
  reviewMemoRequired: '이상 있음이면 메모를 입력해야 합니다.',
  reviewMemoTooLong: '메모는 500자까지입니다.',
  reviewCancel: '취소',
  reviewSave: '저장',
  reviewDone: '이미 점검 기록이 있습니다.',
  /** 정기 점검 탭 · 오늘 할 일(screens "정기 점검", 03-flows 26 · 13-249). 업무 이름은 06-glossary "상태값" `PeriodicCheckTask` 와 같다 */
  checks: {
    title: '정기 점검',
    cycle: { MONTHLY: '매월', QUARTERLY: '분기', HALF: '반기', YEARLY: '연 1회' },
    task: {
      LOG_REVIEW: '로그 점검',
      MONTHLY_EXPORT: '월간 내보내기 확인',
      SERVER_OS_UPDATE: '서버 OS 업데이트',
      RESTORE_REHEARSAL: '복구 리허설',
      CLOUD_REVIEW: '클라우드 보안 설정 점검',
      ASSET_AUDIT: '자산 실사',
      PERMISSION_REVIEW: '권한 검토',
      SECRET_ROTATION: '비밀 값 교체',
      NETWORK_MAP_REVIEW: '구성도 현행화',
      REMOVABLE_MEDIA_REVIEW: '보조저장매체 실태 점검',
      CARRY_REVIEW: '반출입 이력 점검',
      ACCOUNT_REVIEW: '계정 검토',
      OPS_ACCESS_REVIEW: '운영 권한 목록 확인',
      TRAINING_REVIEW: '교육 이수 확인',
      SOFTWARE_REVIEW: '도입 소프트웨어 재검토',
      KEY_ROLE_REVIEW: '주요 직무자 재검토',
      DR_TEST: '재해 복구 테스트',
      PUBLIC_SERVER_REVIEW: '공개 서버 점검',
      SECURITY_SYSTEM_REVIEW: '보안시스템 정책 검토',
      INSTALL_LOCATION_REVIEW: '설치 위치 현행화',
      PROTECTIVE_EQUIPMENT_REVIEW: '보호설비 점검',
      SEGREGATION_REVIEW: '직무 분리 보완 검토',
      WIRELESS_REVIEW: '비인가 무선 점검',
      WORKPLACE_REVIEW: '업무환경 보안 점검',
      INTERNET_CONTROL_REVIEW: '인터넷 접속 통제 확인',
      VENDOR_SECURITY_REVIEW: '외부자 보안 이행 점검',
      SITE_WORK_REVIEW: '보호구역 작업 기록 검토',
      VIOLATION_REVIEW: '보안 위반 조치 검토',
      INCIDENT_DRILL_REVIEW: '사고 대응 모의훈련',
    },
    /** 업무 이름의 title — 확인 대상을 줄 글자로 늘어놓지 않는다(design-system v3.9, 13-274) */
    taskTitle: { OPS_ACCESS_REVIEW: '확인 대상 · AWS · GitHub · 서버 접속 · 최고 관리자' } as Partial<Record<string, string>>,
    colTask: '업무',
    colPeriod: '대상 기간',
    colState: '상태',
    colAction: '작업',
    overdue: (deadline: string) => `기한 지남 · ${deadline}`,
    done: (day: string, who: string) => `완료 · ${day} · ${who}`,
    open: '완료 기록',
    /** 계정 검토 완료 상태 뒤 한 줄(13-259 ②) */
    accountCounts: { accounts: '계정', adminOnly: '관리 전용', needsCheck: '확인 필요' },
    /** 교육 이수 확인 완료 상태 뒤 한 줄(13-284 · 리뷰 R-238) */
    trainingCounts: { completed: '이수', missing: '미이수' },
    // 상태 뒤 지금의 건수(04-architecture `checkNotes` · 13-290 ④ · 리뷰 R-244) — 숫자만 주황
    notes: { unknownEmails: '등록되지 않은 이메일', unlistedApps: '등록되지 않은 앱' },
    /** 도입 소프트웨어 재검토 완료 상태 뒤 한 줄(13-285 ④ · 리뷰 R-239) */
    softwareCounts: { software: '소프트웨어', noReview: '검토 없음', conditional: '조건부', apps: '등록되지 않은 앱', undecided: '판정 안 함' },
    /** 주요 직무자 재검토 완료 상태 뒤 한 줄 · 완료 창 링크(13-301 · 리뷰 R-255, 기준 그림 key-roles-1222) */
    keyRoleCounts: { people: (n: number) => `주요 직무자 ${n}명`, roles: (n: number) => `직무 ${n}개`, download: '주요 직무자 명단 다운로드' },
    /** 재해 복구 테스트 완료 상태 뒤 한 줄(13-302 · 리뷰 R-256, 기준 그림 recovery-plan-1220) — 뒤 넷은 0 이 아니면 숫자만 주황 */
    drCounts: { core: '핵심 자산', none: '복구 계획 없음', untested: '테스트 기록 없음', stale: '테스트 1년 지남', over: '목표 밖' },
    /** 공개 서버 점검 완료 상태 뒤 한 줄 · 완료 창 표(13-319 ④ · 리뷰 R-271, 기준 그림 public-servers-1222) — 뒤 숫자는 0 이 아니면 주황 */
    publicCounts: { servers: '외부 공개', wide: '관리 포트 열림' },
    /** 보안시스템 정책 검토 완료 상태 뒤 한 줄 · 완료 창 표(13-314 · 리뷰 R-266, 기준 그림 security-systems-1222) — 뒤 숫자는 0 이 아니면 주황 */
    securityCounts: { assets: '자산', issues: '이상 있음' },
    securityTable: {
      caption: '보안시스템 자산', assetNo: '자산번호', name: '이름', result: '이상 유무', memo: '메모',
      memoLabel: (no: string) => `${no} 메모`, locked: '이상 있음 줄이 있어 결과가 이상 있음으로 정해집니다',
      memoRequired: (no: string) => `${no} — 이상 있음이면 메모를 입력하십시오.`, changed: '그 사이 대상 자산이 변경되었습니다. 창을 닫고 다시 여십시오.',
    },
    /** 보호설비 점검 완료 창 표(13-317 · 리뷰 R-269, 기준 그림 protective-equipment-1222) — 보안시스템 정책 검토와 같은 표에 종류 열 */
    protectiveTable: { caption: '보호설비', kind: '종류', cycleTitle: (cycle: string) => `점검 주기 ${cycle}` },
    /** 자동 완료 표시(13-385 ② · 리뷰 R-317, 기준 그림 periodic-auto-1229) — "완료 · 날짜 · 점검자" 뒤 회색 태그, title 은 출처와 날짜 */
    auto: {
      tag: '자동',
      title: {
        AUDIT: (day: string) => `실사 회차 마감으로 기록 · ${day}`,
        NETWORK_MAP: (day: string) => `구성도 새 버전 저장으로 기록 · ${day}`,
        TRAINING_IMPORT: (day: string) => `교육 이수 가져오기로 기록 · ${day}`,
      },
    },
    /** 대상 설비는 있으나 이번 분기에 주기가 돌아온 설비가 없을 때 상태 칸(무채색, 완료 기록 없음) */
    nothingDue: '대상 없음',
    /** 설치 위치 현행화 완료 상태 뒤 한 줄 · 완료 창 표(13-316 · 리뷰 R-268, 기준 그림 system-location-1222) — 위치 미지정은 0 이 아니면 주황 */
    locationCounts: { locations: '위치', unassigned: '위치 미지정' },
    /** 비인가 무선 점검(13-320 · 리뷰 R-272, 기준 그림 wireless-1222) — 완료 줄 · 완료 창 표 */
    wirelessCounts: { aps: 'AP', weak: '약한 설정' },
    wirelessTable: { caption: '무선 AP 현황(자동)', kind: '구분', aps: '등록 AP', weak: '약한 설정', work: '업무', guest: '외부인', total: '합계' },
    /** 업무환경 보안 점검(13-321 · 리뷰 R-273, 기준 그림 shared-devices-1222) — 완료 줄 · 완료 창 표 · 결과 세그먼트 */
    workplaceCounts: { devices: '공용 기기', uncollected: '미수집', noncompliant: '미준수' },
    workplaceTable: { caption: '공용 기기 현황(자동)', kind: '구분', count: '대수', uncollected: '보안 상태 미수집', noncompliant: '미준수', pc: '공용 PC', printer: '복합기', other: '그 밖의 공용 기기', total: '합계' },
    workplaceResult: { OK: '준수', ISSUE: '미준수 있음' },
    /** 보호구역 작업 기록 검토(13-324 ② · 리뷰 R-276) — 출입 대장 대조 결과 */
    siteWorkResult: { OK: '일치', ISSUE: '불일치 있음' },
    /** 보안 위반 조치 검토(13-325 ② · 리뷰 R-277) — 완료 줄 · 자동 줄 · 표 */
    violationCounts: { detected: '탐지', open: '미조치' },
    violationLine: (n: number, m: number) => `반기 탐지 ${n}건 · 미조치 ${m}건`,
    violationTable: {
      caption: '종류별 위반 · 조치(자동)', kind: '종류', detected: '탐지', acted: '조치', open: '미조치', list: '목록', view: '보기 →', total: '합계',
      kinds: { ENDPOINT: 'PC 보안 미준수', CARRY_OVERDUE: '반입 예정일 지남', LOAN_OVERDUE: '매체 반납 지남', PLEDGE_TRAINING: '서약 · 교육 미이수' } as Record<string, string>,
    },
    /** 사고 대응 모의훈련(13-343 ④ · 리뷰 R-289) — 완료 창 표 · 0건 줄 · 완료 줄 · 메모 칸 이름 */
    drillTable: {
      caption: '올해 훈련 기록(자동)', kind: '종류', reported: '신고 시각', judged: '판정 시각', took: '걸린 시간', checks: '확인 항목',
      none: '올해 훈련 기록 없음', locked: '훈련 기록이 없어 이상 있음으로 남깁니다',
    },
    drillCounts: (n: number) => `훈련 ${n}건`,
    drillMemoLabel: '개선 사항',
    siteWorkCounts: { works: '작업', vendor: '외부 업체' },
    siteWorkLine: (n: number, m: number) => `분기 작업 ${n}건 · 외부 업체 ${m}건`,
    siteWorkTable: {
      caption: '작업 종류별 건수(자동)', kind: '작업 종류', count: '건수', vendor: '외부 업체', list: '목록', view: '보기 →', total: '합계',
    },
    /** 인터넷 접속 통제 확인(13-322 · 리뷰 R-274, 기준 그림 internet-control-1222) — 완료 줄 · 완료 창 자동 입력 줄 · 표 열 */
    internetCounts: { devices: '단말', noDevice: '단말 없음' },
    internetLine: { head: (people: number, devices: number) => `대상 ${people}명 · 단말 ${devices}대`, noDevice: '단말 없음', people: (n: number) => `${n}명`, peopleCaption: '단말 없는 대상자', peopleHead: ['이름', '조직', '대상 사유'] as [string, string, string], noOrg: '—' },
    /** 외부자 보안 이행 점검(13-323 · 리뷰 R-275, 기준 그림 vendor-contracts-1222) — 완료 줄 · 완료 창 자동 줄 · 결과별 표 */
    vendorCounts: { contracts: '계약', none: '없음', unrecorded: '기록 없음', stale: '1년 지남' },
    vendorLine: {
      head: (n: number, m: number) => `유효 계약 ${n}건 · 일회 구매 ${m}건 제외`,
      headTitle: '일회 구매 · 해지 · 보관 · 갱신한 이전 계약은 세지 않습니다',
      stale: '확인 1년 지남', count: (n: number) => `${n}건`,
    },
    vendorTable: {
      caption: '보안 조항 확인 결과(자동)', result: '결과', count: '계약 수', list: '목록', view: '보기 →', total: '합계',
      rows: { INCLUDED: '포함', GENERAL: '일반 조항만', NOT_NEEDED: '해당 없음', NONE: '없음', UNRECORDED: '기록 없음' } as Record<string, string>,
    },
    internetTable: { caption: '인터넷 통제 대상 단말', asset: '자산', user: '사용자', reason: '대상 사유' },
    locationTable: { caption: '설치 위치별 대수(자동)', location: '설치 위치', zone: '보호구역', count: '대수', zoneTag: '보호구역', needsCheck: '확인 필요', unassigned: '위치 미지정' },
    /** 직무 분리 보완 검토 완료 창(13-318 · 리뷰 R-270, 기준 그림 segregation-1222 · segregation-survey 6절) */
    segregation: {
      line: (n: number, period: string) => `최고 관리자 ${n}명 · ${period}`,
      caption: '최고 관리자 전용 작업(자동)', kindHead: '작업 종류', countHead: '건수', actorHead: '수행자', listHead: '목록', view: '보기',
      kind: { DISPOSE: '폐기', PERMISSION: '권한 변경', LEFT: '퇴사 처리', PURGE: '파기', IMPORT_REVERT: '가져오기 취소', SELF_REQUEST: '자기 요청 처리' } as Record<string, string>,
      reviewer: '검토자', reviewerNone: '선택',
      reviewerRequired: '검토자를 선택하십시오.', reviewerBad: '검토자로 선택할 수 없는 사람입니다.',
    },
    publicTable: { caption: '공개 서버(자동)', asset: '자산', address: '공인 IP', ports: '열린 포트', at: '판정 시각', more: (n: number) => `외 ${n}대` },
    dialogTitle: (task: string, period: string) => `${task} · ${period} 완료 기록`,
    /** 서버 OS 업데이트 줄(13-312 · 리뷰 R-264) — 그 달 적용 기록이 없을 때(주황) · 완료 창의 자동 줄. 결과 말은 06-glossary `OsUpdateResult` */
    osUpdate: {
      missing: '적용 기록 없음',
      autoLabel: '적용 결과(자동)',
      result: { OK: '성공', FAIL: '실패' } as Record<string, string>,
    },
    /** 앱 안 업무의 줄 끝 링크 — 가는 화면 이름(screens "정기 점검" 업무(고정)) */
    link: { LOG_REVIEW: '로그인 이력', MONTHLY_EXPORT: '내보내기', ASSET_AUDIT: '실사', PERMISSION_REVIEW: '권한 내보내기', NETWORK_MAP_REVIEW: '네트워크 구성도', REMOVABLE_MEDIA_REVIEW: '보조저장매체 목록', CARRY_REVIEW: '반출 자산 목록', ACCOUNT_REVIEW: '소프트웨어 계정', OPS_ACCESS_REVIEW: '권한 내보내기', TRAINING_REVIEW: '임직원 목록', SOFTWARE_REVIEW: '소프트웨어 목록', KEY_ROLE_REVIEW: '임직원 목록', DR_TEST: '자산 목록', PUBLIC_SERVER_REVIEW: '자산 목록', SECURITY_SYSTEM_REVIEW: '자산 목록', INSTALL_LOCATION_REVIEW: '설치 위치', PROTECTIVE_EQUIPMENT_REVIEW: '자산 목록', INTERNET_CONTROL_REVIEW: '자산 목록', VENDOR_SECURITY_REVIEW: '계약 목록', SITE_WORK_REVIEW: '변경 이력', VIOLATION_REVIEW: '조치 필요', INCIDENT_DRILL_REVIEW: '보안 사고' },
    todayLabel: '정기 점검',
    todayOverdue: (n: number) => `기한 지남 ${n}`,
    todayOpen: '미완료',
    /** 대시보드 원이 세는 기준(13-326 ③ · 리뷰 R-278) — 카드 title */
    todayTitle: '기한이 지났거나 14일 안에 기한인 미완료 점검',
    /** 구획 아래 접힌 줄(13-326 ① ② · 리뷰 R-278) */
    foldDone: (n: number) => `완료 ${n}건`,
    foldNoTarget: (n: number) => `대상 없음 ${n}건`,
    /** 대상 없음 사유 — 업무마다(core `TARGETED_CHECKS`, 04-architecture `checkTargets`) */
    noTarget: { REMOVABLE_MEDIA_REVIEW: '보조저장매체 표시 분류 없음', KEY_ROLE_REVIEW: '주요 직무자 없음', DR_TEST: '핵심 자산 없음', PUBLIC_SERVER_REVIEW: '외부 공개 서버 없음', SECURITY_SYSTEM_REVIEW: '보안시스템 분류 자산 없음', INSTALL_LOCATION_REVIEW: '설치 위치 목록 없음', PROTECTIVE_EQUIPMENT_REVIEW: '보호설비 없음', WIRELESS_REVIEW: '무선 AP 분류 없음', INTERNET_CONTROL_REVIEW: '인터넷 통제 대상자 없음', VENDOR_SECURITY_REVIEW: '보안 조항 대상 계약 없음', SITE_WORK_REVIEW: '서버 · 네트워크 분류 없음' },
    /** 대상이 이번 기간 안에 생긴 업무의 사유(13-346 ③) */
    noTargetNext: '다음 기간부터',
  },
  /** 보조저장매체 실태 점검 주기(06-glossary "상태값" `MediaReviewCycle`, 13-255) — 관리자 설정 › 회사 정보의 고르기 칸 */
  mediaCycle: { QUARTER: '분기', HALF: '반기', YEAR: '연 1회' } as Record<string, string>,
  mediaCycleLabel: '보조저장매체 실태 점검 주기',
  /** 비밀번호 최소 길이(03-decisions 13-338 · 리뷰 R-285) — 변경 이력의 대상 이름 · 저장 오류 */
  passwordLength: {
    label: '비밀번호 최소 길이',
    range: (min: number, max: number) => `${min}~${max} 사이로 입력`,
    reasonMissing: '변경 사유를 입력해야 합니다.',
    reasonTooLong: (n: number) => `변경 사유는 ${n}자까지입니다.`,
  },
  /** 인터넷 접속 통제 대상 기준(03-flows 26 "인터넷 접속 통제 확인 줄", 13-322 · 리뷰 R-274) — 변경 이력의 대상 이름 · 저장 오류 · 기준 이름 */
  internetControl: {
    label: '인터넷 접속 통제 대상 기준',
    reasonMissing: '변경 사유를 입력해야 합니다.',
    reasonTooLong: (n: number) => `변경 사유는 ${n}자까지입니다.`,
    /** 기준 이름 — 설정 체크 칸 · 태그 title(대상 이유) · 완료 창 대상 이유 칸 */
    keyRoles: '1등급 직무',
    exporters: '마스킹 없는 내보내기 권한자',
    reason: { keyRoles: '1등급 직무', exporters: '내보내기 권한' },
  },
  /** 멀티 디바이스 · 등록 기기(03-flows 1 "동시 로그인 · 멀티 디바이스", 13-348 · 리뷰 R-292) — 변경 이력의 대상 이름 · 저장 오류 */
  multiDevice: {
    label: '멀티 디바이스',
    labelBySystem: '멀티 디바이스 — 서버 명령으로 끔',
    reasonMissing: '변경 사유를 입력해야 합니다.',
    reasonTooLong: (n: number) => `변경 사유는 ${n}자까지입니다.`,
    registerFirst: '이 기기를 먼저 등록해야 켤 수 있습니다.',
    lockedAccount: '로그인이 차단된 계정에는 기기 등록 코드를 발급할 수 없습니다.',
    registered: (label: string) => `기기 등록 — ${label}`,
    revoked: (label: string) => `기기 해제 — ${label}`,
    codeIssued: (who: string) => `기기 등록 코드 발급(${who})`,
  },
  /** 기능 켜고 끄기(03-flows 37, 03-decisions 13-341 · 리뷰 R-287) — 변경 이력의 대상 이름 · 저장 오류. 기능 이름 · 탭 글은 탭 화면 PR 이 더한다 */
  features: {
    label: '기능',
    /** 묶음 이름 — 기준 그림 feature-toggle-1222 그대로 */
    group: { BASIC: '기본 — 항상 켬', OPS: '운영', AUDIT: '보안과 심사 — 처음 설치 때 꺼짐' },
    /** 기능 이름(13-339 ②). 열쇠는 core/domain/features.ts */
    name: {
      asset: '자산', 'csv-upload': 'CSV 가져오기', classification: '분류', people: '임직원', software: '소프트웨어', account: '소프트웨어 계정',
      cost: '비용', contract: '계약', renewal: '갱신 알림', access: '접속 보안', incident: '보안 사고',
      'monthly-export': '월간 내보내기', 'inventory-audit': '자산 실사', eol: '보안 지원 종료', 'network-map': '네트워크 구성도', feedback: '의견함',
      'training-sync': '보안 교육 · 서약 자동 수집',
      'seat-sync': '업무 도구 시트 자동 반영',
      'people-sync': '임직원 자동 반영',
      'unlisted-apps': '등록되지 않은 업무 도구 찾기',
      'key-roles': '주요 직무자',
      'recovery-plan': '핵심 자산 복구 계획',
      'public-servers': '외부 공개 서버',
      'cloud-map': '클라우드 구성도',
      'security-systems': '보안시스템',
      'location-review': '설치 위치 현행화',
      'protective-equipment': '보호설비',
      'segregation-review': '직무 분리 보완 검토',
      'wireless-check': '무선 AP 점검',
      'workplace-check': '업무환경 보안 점검',
      'internet-control': '인터넷 접속 통제',
      'vendor-security': '외부 계약 보안 조항',
      'site-work': '서버 · 네트워크 작업 기록',
      'violation-action': '보안 위반 조치',
      'incident-drill': '사고 대응 모의훈련',
      'risk-export': '위험 평가 자료',
    } as Record<string, string>,
    /** 체크박스의 title — 그 기능이 무엇을 하는지 한 줄 */
    desc: {
      asset: '자산 목록 · 할당 · 회수 · 폐기', 'csv-upload': '자산 · 임직원 CSV 일괄 등록', classification: '분류 · 속성 정의', people: '임직원 · 조직도 · 직무',
      software: '소프트웨어 현황 · 플랜', account: '소프트웨어 계정 · 공용 계정', cost: '월간 비용 · 재무 상세', contract: '계약 · 갱신일',
      renewal: '만료 · 갱신 알림', access: '허용 IP · 로그인 이력 · 비밀번호 정책', incident: '분실 · 보안 사고 신고와 판정',
      'monthly-export': '매월 1일 증적 묶음 자동 생성 · 월간 내보내기 점검 줄', 'inventory-audit': '자산 실사 회차 · 오늘 할 일 실사 · 연 1회 실사 점검 줄',
      eol: '보안 지원 종료 화면 · 자산 상세 종료일', 'network-map': '네트워크 구성도 파일 버전 관리 · 연 1회 구성도 점검 줄', feedback: '의견 보내기 버튼 · 의견함',
      'training-sync': '교육 플랫폼 · 전자서명 서비스에서 이수 · 서약 기록을 매일 받음 · 외부 연동 두 줄',
      'seat-sync': 'Google Workspace · Microsoft 365 라이선스 할당을 매일 읽어 시트 할당에 반영 · 처음 설치 때 꺼짐',
      'people-sync': '회사 계정 사용자 목록을 매일 읽어 입사자 등록 · 공급자에서 정지된 재직자를 확인 필요로 · 처음 설치 때 꺼짐',
      'unlisted-apps': '회사 Microsoft 365 계정으로 승인된 외부 앱 중 K-ITAM 에 등록되지 않은 것을 매일 모아 소프트웨어 목록 위에 보임 · 처음 설치 때 꺼짐',
      'key-roles': '임직원 목록 보안 등급 필터 · 연 1회 주요 직무자 재검토 줄 · 명단 다운로드',
      'recovery-plan': '가용성 3 자산의 복구 목표 · 담당 · 테스트 기록 · 복구 계획 내보내기 · 연 1회 재해 복구 테스트 줄',
      'public-servers': '클라우드 서버의 외부 공개 자동 판정 · 클라우드 밖 공개 후보 · 분기 공개 서버 점검 줄',
      'security-systems': '분류 화면 보안시스템 표시 · 분기 보안시스템 정책 검토 줄',
      'location-review': '연 1회 설치 위치 현행화 줄(위치별 대수 자동)',
      'protective-equipment': '분기 보호설비 점검 줄(주기가 돌아온 설비만) · 자산 상세 점검 기한 지남 표시',
      'segregation-review': '반기 직무 분리 보완 검토 줄(최고 관리자 전용 동작 건수 자동 · 검토자 기록)',
      'wireless-check': '무선 AP 약한 설정 표시 · 반기 비인가 무선 점검 줄(용도별 AP 수 자동)',
      'workplace-check': '분기 업무환경 보안 점검 줄(공용 기기 대수 · 공용 PC 보안 상태 자동)',
      'internet-control': '접속 보안 탭 대상 기준 · 대상 PC "인터넷 통제" 태그 · 분기 인터넷 접속 통제 확인 줄',
      'vendor-security': '계약 상세 · 목록 "보안 조항" · 확인 기록 · 연 1회 외부자 보안 이행 점검 줄',
      'site-work': '서버 · 네트워크 자산 "작업 기록" · 목록 일괄 기록 · 분기 보호구역 작업 기록 검토 줄',
      'incident-drill': '보안 사고 신고 "훈련" 체크 · "훈련 신고" · 판정 대기 표의 훈련 행 · 연 1회 사고 대응 모의훈련 줄',
      'violation-action': '풀리지 않은 보안 위반을 자산 화면 "조치 필요" 탭에 모아 조치 기록 · 오늘 할 일 원 · 반기 보안 위반 조치 검토 줄',
      'risk-export': '즉시 내보내기 "위험 평가 자료" — 자산마다 자동 칸과 비워 둔 판단 칸 넷(위협 · 취약성 · 위험도 · 보호대책)',
      'cloud-map': 'AWS 읽기 연결로 VPC · 서브넷 · 서버 배치를 매일 읽어 네트워크 구성도 클라우드 탭에 그림 · 처음 설치 때 꺼짐',
    } as Record<string, string>,
    /** 보관 기간 정리 작업이 있는 기능 — 확인 창 안내 줄의 title(13-345 ②) */
    purge: { 'monthly-export': '월간 묶음 5년 뒤 삭제', feedback: '닫힌 의견 3년 뒤 삭제' } as Record<string, string>,
    basicTitle: '기본 기능은 끌 수 없음',
    usedTitle: (by: string) => `${by}에서 쓰고 있어 끌 수 없음`,
    offTitle: (name: string) => `${name}${objectJosa(name)} 끕니다`,
    onTitle: (name: string) => `${name}${objectJosa(name)} 켭니다`,
    counts: (c: { menus: number; tabs: number; checks: number; assetParts: number; cards: number }) =>
      `메뉴 ${c.menus} · 탭 ${c.tabs} · 정기 점검 ${c.checks}줄 · 자산 상세 구획 ${c.assetParts} · 대시보드 카드 ${c.cards}`,
    keep: '데이터는 보관 기간 동안 남음 · 다시 켜면 그대로 돌아옵니다.',
    reason: '변경 사유',
    reasonPlaceholder: '필수',
    cancel: '취소',
    off: '끄기',
    on: '켜기',
    unknown: '없는 기능입니다.',
    basic: '기본 기능은 끌 수 없습니다.',
    used: '다른 켜진 기능이 쓰고 있어 끌 수 없습니다.',
    reasonMissing: '변경 사유를 입력해야 합니다.',
    reasonTooLong: (n: number) => `변경 사유는 ${n}자까지입니다.`,
    firstConfirm: '처음 켤 때는 등록 예정 목록을 확인해야 합니다.',
    /** "임직원 자동 반영" 을 처음 켤 때의 확인 창(screens 관리자 설정 기능 예외, 03-flows 14-3 · 리뷰 R-300) */
    syncCounts: (create: number, noOrg: number) => `등록 예정 ${create}명 · 조직 없음 ${noOrg}명`,
    syncMore: (n: number) => `외 ${n}명`,
    syncNoOrg: '조직 없음',
    syncDownload: '목록 다운로드',
    syncRegister: '등록',
    syncLoading: '회사 계정 목록을 읽는 중',
    syncNoConn: '업무 도구 연결 정보가 없어 켤 수 없습니다.',
    syncFailed: '회사 계정 목록을 읽지 못해 켤 수 없습니다.',
  },
  /** 접속 위치 기록(03-flows 30, 03-decisions 13-257 · 리뷰 R-195) — 변경 이력의 대상 이름 · 켜기 오류 */
  accessLocation: {
    label: '접속 위치 기록',
    noticeMissing: '공지문 파일 · 공지일 · 공지 방법이 모두 있어야 켤 수 있습니다.',
    noticeDateFuture: '공지일 — 미래 날짜 불가',
    noticeKind: 'PDF · PNG · JPG 파일만 업로드할 수 있습니다.',
    noticeTooBig: '공지문은 10MB까지입니다.',
    offReasonMissing: '끄는 사유를 입력해야 합니다.',
    offReasonTooLong: '사유는 200자까지입니다.',
    alreadyOff: '이미 꺼져 있습니다.',
  },
  /** 내년 예상 인상률 입력 칸의 이름 — 소프트웨어 수정 칸(account, 리뷰 R-101)과 상세 요약 줄의 입력 칸(cost, 13-225 · 리뷰 R-125)이 같은 말을 쓴다 */
  raiseLabel: '내년 예상 인상률(%)',
  /**
   * 남은 날 글자의 사건(03-decisions 13-104, `daysLeftText`) — "갱신 31일 전" · "오늘 만료" · "유예 마감 3일 지남". 사건의 말은 여기 한 곳이다 —
   * 보증 이름을 바꿀 때(R-52) 이 줄만 고친다.
   */
  dayEvent: { renew: '갱신', expire: '만료', grace: '유예 마감' },
  /** 화면 조각 하나를 불러오지 못했을 때 그 자리에 둔다(05-questions U2-1). 나머지 화면은 그대로다. */
  panelFailed: '불러오지 못했습니다.',
  /**
   * 대시보드 "오늘 할 일" 구역(03-decisions 13-376 · 리뷰 R-308) — core 가 아는 말은 구역 이름 셋과 줄 모양뿐이다. 항목 이름은 각 모듈 locale.
   * 사유 · 이름이 둘을 넘으면 "외 n"(13-376 ④)
   */
  today: {
    zone: { action: '조치 필요', check: '확인 필요' },
    errors: (n: number, names: string) => `외부 연동 오류 ${n}건 · ${names}`,
    more: (n: number) => `외 ${n}`,
    /** 일곱째 자리 — 누르면 그 구역이 펼쳐진다(13-358 숫자 펼침과 같은 aria-expanded) */
    fold: (n: number) => `+${n}`,
    /** 접힌 것이 모두 0건일 때(13-378) — "+n" 만 있으면 할 일이 더 있는 것으로 읽힌다 */
    foldZero: (n: number) => `0건 항목 ${n}개`,
  },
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
  actions: '작업',
  filterAll: '전체',
  /** 거르기가 걸려 0건일 때(리뷰 R-66 다) — 기록이 하나도 없을 때의 말은 화면마다 둔다 */
  filterEmpty: '조건에 맞는 기록이 없습니다.',
  filterReset: '필터 해제',
  /** 기간 필터 묶음 이름 · 날짜 칸 둘(변경 이력 · 개인정보 열람 기록) */
  periodFilterLabel: '기간',
  dateFrom: '시작일',
  dateTo: '종료일',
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
  colSeat: '시트',
  /** 그 서비스에 들어가는 이름 — 화면의 말은 "로그인 아이디" 하나다(06-glossary, 리뷰 R-65 차). "계정 식별자" 는 쓰지 않는다 */
  colLoginId: '로그인 아이디',

  // ── 공통 메시지 ───────────────────────────────────
  /** 서버가 이유를 돌려주지 않았을 때만 쓴다. 이유가 있으면 그것을 보여준다. */
  failed: '요청이 처리되지 않았습니다. 잠시 뒤 다시 시도하십시오.',
  /**
   * 낙관적 잠금이 막은 저장(다른 사람이 먼저 고친 줄) — 여러 모듈 service 와 자산 저장소가 함께 쓴다(리뷰 R-67).
   * 동사가 다른 안내("다시 옮기십시오" 등)는 그 자리에 둔다.
   */
  stale: '다른 사람이 먼저 수정했습니다. 새로 불러온 뒤 다시 저장하십시오.',

  // ── 여러 모듈이 보여주는 이름 ──────────────────────
  accountTitle: '계정',
  /** 소프트웨어 현황 머리의 주 버튼(S-2) — 폼은 account 의 SoftwareNew 가 그린다. 두 모듈이 함께 쓴다 */
  addSoftware: '소프트웨어 등록',
  planTitle: '플랜',
  sharedTitle: '공용 계정',
  // 소프트웨어 상세 머리의 더 보기(⋯) — 메뉴(cost 의 화면)와 열리는 칸(account 의 조각)이 같은 말을 쓴다(03-decisions 13-35)
  editSoftware: '소프트웨어 수정',
  deleteSoftware: '소프트웨어 삭제',
  /** 좌석 상한이 null 이다. 0 과 뜻이 다르다(03-flows 10). */
  seatUnlimited: '무제한',
  // 플랜 수정 · 삭제 — 소프트웨어 상세의 요약 표 ⋯(cost)와 그 칸(account)이 같은 말을 쓴다(리뷰 R-37)
  planEdit: '플랜 수정',
  planDelete: '플랜 삭제',
  /** 좌석 상태(⑩ 용어, 06-glossary) — 쓰는 좌석 > 보유 좌석이면 "좌석 초과"("1석 초과"). 같은 것은 알리지 않는다(03-decisions 13-65). */
  seatOverName: '시트 초과',
  /**
   * 시트 칸(03-decisions 13-193 ① · 13-194, screens "표기 다듬기") — 분수 대신 "사용 n시트" 와 막대. **넘을 때만** "n시트 초과",
   * **남을 때만** "미사용 n시트". 상한 숫자는 적지 않는다(rulebook 04-ui "적게 적는다"). 플랜 요약 표 · 비교 탭 범례가 같이 쓴다
   */
  seatUsed: (n: number) => `사용 ${n}시트`,
  seatOver: (n: number) => `${n}시트 초과`,
  seatIdle: (n: number) => `미사용 ${n}시트`,

  // ── 날짜 입력 칸(03-decisions 9-5 · S-15 — 국문 예시 문구, yyyy/mm/dd) ──
  /** 화면 머리의 더 보기(⋯, 03-decisions S-2) */
  more: '더 보기',
  /** 플랜이 여럿인 줄 — "{첫 플랜} 외 n"(소프트웨어 목록 · 임직원 상세 부여 칸이 함께 쓴다) */
  planMore: (first: string, n: number) => `${first} 외 ${n}`,
  /** 필터 버튼 줄의 ⋯ — 0건인 버튼을 접어 둔 곳(03-decisions 13-2) */
  moreFilters: '0건인 필터 더 보기',
  /** 필터 줄의 접는 단추(03-decisions 13-118, 리뷰 R-47) — 720px 아래에서만 보인다. 고른 칸 수는 숫자로 붙이고 읽기 프로그램에는 말로 */
  filterFold: '필터',
  filterFoldPicked: (n: number) => `선택한 조건 ${n}개`,
  /**
   * 필터 여러 개 고르기(03-decisions 13-7, R-36) — 말은 AND · OR 그대로(06-glossary), 처음 보이는 곳에 뜻을 붙인다.
   * 줄 끝 전환 · 잠근 줄 · 체크 펼침 목록 · 결과 문장이 쓴다.
   */
  /** 결과 문장의 검색어 줄(R-36) — 예: '검색어 "abc"' */
  sentenceSearch: '검색어',
  filterOp: {
    group: '묶음',
    orName: 'OR — 하나라도 맞음',
    andName: 'AND — 모두 맞음',
    andLockedName: 'AND — 값이 하나뿐인 줄이라 쓸 수 없음',
    help: '여러 개를 선택하면 OR(하나라도 맞음) 또는 AND(모두 맞음)로 묶습니다. 줄과 줄 사이는 항상 AND 입니다.',
    lockedHelp: '한 건이 값을 하나만 가지는 줄이라 OR(하나라도 맞음)로 묶습니다. AND 면 항상 0건입니다.',
    menuNote: '여러 개를 선택하면 OR(하나라도 맞음)로 묶습니다.',
    menuMore: (first: string, rest: number) => `${first} 외 ${rest}`,
    sentenceLabel: '선택한 조건',
  },
  /** 검색형 사람 선택(core/ui/person-pick.tsx, 03-decisions 13-362 · 리뷰 R-280) */
  personPick: {
    search: '이름 · 조직 검색',
    empty: '결과 없음',
    clear: (name: string) => `${name} 선택 해제`,
    remove: (name: string) => `${name} 선택 해제`,
    results: '후보',
    /** 폼 안 여러 사람 칸 — 칩 10명을 넘으면(13-365 ②) */
    more: (n: number) => `외 ${n}명`,
  },
  /** 쪽 이동(core/ui/pager.tsx, 03-decisions S-5 · step-U U-12c) — 시안 Ex02 "24건 중 1–8 · 이전 1 2 3 다음" */
  pagerLabel: '페이지 이동',
  /** 한 쪽 건수 고르기(03-decisions 13-13) — 쪽 번호 옆 고르기 칸 */
  pageSizeLabel: '페이지당 건수',
  pageSizeOption: (n: number) => `${n}건씩`,
  pagePrev: '이전',
  pageNext: '다음',
  pageSummary: (total: string, from: number, to: number) => `${total}건 중 ${from}–${to}`,
  pageN: (n: number) => `${n}페이지`,
  /** 일괄 처리 막대(core/ui/bulk-bar.tsx, 03-decisions S-5) — 시안 Ex02 "2개 선택" */
  bulkPicked: (n: number) => `${n}개 선택`,
  bulkLabel: '선택한 항목 일괄 처리',
  bulkClear: '선택 해제',
  datePlaceholder: '예: 2026/11/25',
  dateMonthPlaceholder: '예: 2026/11',
  dateInvalid: '날짜는 2026/11/25 형식으로 입력하십시오.',
  /**
   * 기간 칸의 오류 문구(03-decisions 13-425 ② ③ · 리뷰 R-382) — `core/domain/day.ts` 의 `periodProblem` 결과마다 한 번만 둔다.
   * 날짜 칸은 "종료일", 월 칸은 "종료 월". 월별 비용 · 기간 다운로드 · 폐기 목록 · 변경 이력 · 개인정보 접속기록 · 내보내기가 같은 글을 쓴다
   */
  periodProblemText: (problem: 'reversed' | 'tooLong', month: boolean) =>
    problem === 'tooLong' ? PERIOD_TEXT.tooLong : month ? PERIOD_TEXT.month : PERIOD_TEXT.day,
  // 변경 이력의 기간 버튼(03-decisions 13-232) — 앞의 셋은 내보내기의 기간 버튼(13-107)과 같은 말
  changePeriods: { thisMonth: '이번 달', lastMonth: '지난달', thisYear: '올해', all: '전체 기간' },
  changePeriodsLabel: '기간 빠르게 선택',
  // 개인정보 접속기록(03-flows 36, 13-289 · 리뷰 R-243) — 06-glossary 상태값 PiAccessKind · PiExportReason 과 같은 말
  piAccess: {
    title: '개인정보 접속기록',
    kind: { PEOPLE_LIST: '열람', PERSON_DETAIL: '열람', EXPORT: '내보내기' } as Record<'PEOPLE_LIST' | 'PERSON_DETAIL' | 'EXPORT', string>,
    reason: { AUDIT: '심사 제출', HR: '인사 요청', ASSET_AUDIT: '자산 실사', OTHER: '기타' } as Record<'AUDIT' | 'HR' | 'ASSET_AUDIT' | 'OTHER', string>,
    detail: '임직원 상세',
    list: '임직원 목록',
    all: '전체',
    unmasked: '마스킹 끔',
    columns: { at: '시각', actor: '접속자', target: '대상', action: '행위', reason: '사유' },
    actorFilter: '접속자',
    actorAll: '전체',
    reasonLabel: '내보내기 사유',
    reasonPick: '선택',
    memoLabel: '메모',
    reasonMissing: '마스킹을 끈 내보내기는 사유를 선택하십시오.',
    memoMissing: '기타를 선택하면 메모를 입력하십시오.',
    memoLong: '메모는 500자까지 입력할 수 있습니다.',
    empty: '아직 개인정보 접속기록이 없습니다.',
    tableLabel: '개인정보 접속기록 목록',
  },
  dateMonthInvalid: '월은 2026/11 형식으로 입력하십시오.',
  // 금액 칸의 틀림 — 무엇이 틀렸는지 가른다(03-decisions 13-176 ④, 리뷰 R-90 마). 까닭은 core/domain/money-input `moneyProblem`, 문장을 고르는 것은 core/http/zod `zMoney`
  moneyNegative: '금액은 0 이상으로 입력하십시오.',
  moneyTooBig: '금액은 999,999,999,999 까지 입력할 수 있습니다.',
  moneyFraction: '소수점은 두 자리까지입니다.',
  /** 저장 요청 본문의 글자에 널 문자(U+0000) · 짝이 없는 유니코드 글자가 있을 때(03-decisions 13-427 · 리뷰 R-384) — PostgreSQL 이 거부해 500 이 되던 값 */
  badCharacter: '사용할 수 없는 글자가 있습니다. 붙여 넣은 값을 삭제하고 직접 입력하십시오.',
  moneyNotNumber: '금액은 숫자로 입력하십시오.',
  // 단가 칸이 받는 통화 밖(03-decisions 13-176 ③, 리뷰 R-90 라) — 목록은 core/domain/price-currency
  priceCurrencyOnly: (codes: readonly string[]) => `통화는 ${codes.join(' · ')} 가운데 하나로 선택하십시오.`,
  // 날짜 칸 옆 달력 단추(03-decisions 13-57, 리뷰 R-40) — 칸 이름을 앞에 붙여 읽는다(같은 폼의 시작 · 끝 날짜를 가르게)
  datePick: (field: string) => (field ? `${field} 달력에서 선택` : '달력에서 선택'),

  // ── 여러 모듈이 보여주는 값 라벨 ───────────────────
  /** 계정 상태. RELEASED 는 단추 "해제"·동작 `releaseAccount` 와 같은 말이다 — 전에는 CLOSED 였다(2026-11-13, 06-glossary "이름은 뜻을 담는다"). */
  accountStatus: { ACTIVE: '활성', SUSPENDED: '비활성', RELEASED: '해제됨' },
  /** 실사 항목의 결과 — 실사 화면과 즉시 내보내기 "자산 실사 결과" 가 같이 쓴다(06-glossary "상태값" `AuditItemStatus`) */
  auditStatus: { PENDING: '아직', CHECKED: '확인함', MISSING: '미확인 · 유예 중', ESCALATED: '조사 대상' } as Record<string, string>,
  /** 할당 · 해제 요청(06-glossary 상태값, 단계 U-5) */
  accountRequestKind: { ASSIGN: '할당', RELEASE: '해제' },
  accountRequestStatus: { PENDING: '대기', DONE: '처리 완료', REJECTED: '거절', CANCELLED: '취소' },
  accountRequestSource: { SELF: '본인 요청', JOB_DEFAULT: '직무 기본 · 자동' },
  /** 02-terms 확정 — 코드 이름 `softwareType`, INTERNAL 은 "내부 시스템". */
  softwareType: { SAAS: 'SaaS', INTERNAL: '내부 시스템', PACKAGE: '패키지' },
  /** 운영 상태. 자산 화면과 CSV 가져오기(열 값으로 읽음)가 함께 쓴다(단계 7). */
  opStatus: {
    IN_USE: '사용 중', WIPE_REQUIRED: '초기화 필요', IN_STOCK: '재고',
    REPAIR: '수리 중', DISPOSED: '폐기',
  } as Record<string, string>,
  /**
   * 임직원 재직 상태(06-glossary `PersonStatus`). 임직원 화면과 상태 전이 문구(`transitionText`, core/http)가 함께 쓴다 —
   * 리뷰 50 에서 directory 의 `statusLabel` 을 올렸다. core 는 모듈 locales 를 읽지 못한다.
   */
  personStatus: { ACTIVE: '재직', ON_LEAVE: '휴직', LEFT: '퇴사' } as Record<string, string>,
  /** 사고 상태. 자산 화면과 보안 사고 화면이 함께 보여 준다(단계 7). NONE 은 표시하지 않는다. */
  incidentStatus: INCIDENT_STATUS,
  /** 계약 결제 주기(13-217 — "월간 비용" 과 겹치지 않게 "월 결제 · 연 결제"). 계약 화면과 월간 내보내기의 계약·비용 파일이 함께 쓴다(단계 8 에서 cost 에서 올렸다). */
  contractCycle: { ANNUAL: '연 결제', MONTHLY: '월 결제', ONETIME: '일회성' } as Record<string, string>,
  /** 보안 사고 종류(03-flows 8, 03-decisions 13-286 · 리뷰 R-240). 보안 사고 탭 · 신고 화면 · 자산 상세 머리가 같은 말을 쓴다 */
  incidentKind: INCIDENT_KIND,
  /** 자산 상세 머리의 분실 외 사고 태그(13-286 ②) — "사고 · 악성코드" */
  incidentKindTag: (k: string) => `사고 · ${INCIDENT_KIND[k] ?? k}`,
  /**
   * asset_event.type 의 이름(03-flows 6 의 목록 전부). 자산 상세의 이력과 월간 내보내기의 변동 이력이
   * 같은 말을 쓴다(단계 8 에서 lifecycle 에서 올렸다 — 07-pitfalls 52).
   */
  eventType: {
    REGISTER: '등록', ASSIGN: '할당', RETURN: '회수 접수', WIPE_DONE: '초기화 완료',
    REPAIR_IN: '수리 입고', REPAIR_OUT: '수리 완료', DISPOSE: '폐기',
    LOST_REPORT: '분실 신고', LOST_CONFIRM: '분실 확정', LOST_DISMISS: '분실 종결',
    AUDIT_CHECK: '실사 확인', AUDIT_MISS: '실사 미확인', AUDIT_ESCALATE: '실사 조사 대상',
    GRADE_CHANGE: '등급 변경', ATTR_CHANGE: '속성 변경', FIELD_CHANGE: '정보 수정', ASSET_NO_CHANGE: '자산번호 변경', MANAGER_CHANGE: '관리 책임자 변경',
    IMPORT_UPDATE: 'CSV 가져오기 수정', REVERT: '가져오기 취소', LOAN_EXTEND: '대여 연장',
    CARRY_OUT: '반출', CARRY_IN: '반입', CARRY_EXTEND: '반입 연장',
    RECOVERY_PLAN: '복구 계획 변경', RECOVERY_TEST: '복구 테스트 기록',
    ENDPOINT_SYNC: '보안 상태 수집',
    DOMAIN_CHECK: '자동 확인',
    INSPECT_CYCLE_DEFAULT: '점검 주기 기본값 적용',
    SITE_WORK: '작업 기록',
  } as Record<string, string>,
  /** 변경 이력의 작업 기록 조건(03-flows 45 "변경 이력" · 리뷰 R-276) — "작업 종류: 부품 교체 · 작업일 2026년 4분기" */
  siteWorkKindLabel: '작업 종류',
  siteWorkQuarter: (period: string) => `작업일 ${period}`,
  /** 변경 이력의 동작. 화면의 말은 06-glossary 의 "상태값" 표와 같다(생성 · 수정 · 삭제). */
  changeAction: { CREATE: '생성', UPDATE: '수정', DELETE: '삭제' } as Record<string, string>,
  /**
   * 알림 종류의 화면 말(03-flows 17 의 표). 알림함 · 수신 계정 변경 · Slack 글이 같은 말을 쓴다.
   * 정본은 03-flows 17 이고 tests/app 이 그 표와 맞댄다.
   */
  notifyKind: {
    LOST_REPORTED: '보안 사고 신고',
    WIPE_REQUIRED: '초기화 필요',
    AUDIT_ESCALATED: '실사 조사 대상',
    IP_BLOCKED: 'IP 자동 차단',
    NEW_DEVICE: '새 기기 로그인',
    EXPORT_FAILED: '월간 내보내기 실패',
    EOL_SCHEMA: 'OS 종료일 수집 실패',
    EXPIRY_DAILY: '만료 알림',
    EXPORT_READY: '월간 내보내기 준비됨',
    PERSON_RETENTION: '보유기간 경과',
    ACCOUNT_REQUEST: '할당·해제 요청',
    MANAGER_ACTION: '관리 책임자 처리 내역',
    MANAGER_TRANSFER: '관리 책임 이관 요청',
    FEEDBACK_NEW: '새 의견',
    FEEDBACK_SECURITY: '보안 의견',
    FEEDBACK_STATUS: '의견 처리',
    PRIVILEGE_RAISED: '권한 상승',
    UNMASKED_EXPORT: '마스킹 해제 내보내기',
    LOGIN_SPRAY: '분산 대입 의심',
  } satisfies Record<NotifyKind, string>,
  /** 02-terms 확정 — 코드 이름 `eolVerdict`, 정의는 한 곳에만. */
  eolVerdict: {
    NONE: '조치 없음',
    UPGRADE: 'OS 업그레이드 필요',
    REPLACE: '기기 교체',
    HOLD: '판정 보류',
  },
  /** 계약 갱신 링크 · 단추(03-decisions 13-166, 리뷰 R-72) — 대시보드 곧 만료(expiry) · 갱신 카드 · 계약 목록 · 계약 상세(cost)가 같이 쓴다 */
  renew: '갱신',
  /** 나무 목록(core/ui/tree-list.tsx, 03-decisions 13-192) — 분류 목록 · 조직도가 같이 쓴다 */
  treeExpandAll: '모두 펼치기',
  treeCollapseAll: '모두 접기',
  treeExpand: (name: string) => `${name} 펼치기`,
  treeCollapse: (name: string) => `${name} 접기`,
} as const

/** 전이가 막혔을 때 "무엇을" 의 동사 — 자산은 동작 단추(06-glossary "할당"), 임직원은 바꾸려던 상태 */
const TRANSITION_DO: Record<'asset' | 'person', Record<string, string>> = {
  asset: {
    ASSIGN: '할당할', RETURN: '회수 접수할', WIPE_DONE: '초기화 완료로 기록할',
    REPAIR_IN: '수리 입고할', REPAIR_OUT: '수리 완료로 기록할', DISPOSE: '폐기할', LOAN_EXTEND: '대여 연장할',
    CARRY_OUT: '반출 기록할', CARRY_IN: '반입 기록할', CARRY_EXTEND: '반입 연장할',
  },
  person: { ACTIVE: '재직으로 돌릴', ON_LEAVE: '휴직으로 변경할', LEFT: '퇴사 처리할' },
}

/**
 * 상태 전이가 막혔을 때 화면에 보이는 문장 — 이 문구를 모으는 한 곳(리뷰 50).
 *
 * "무엇을 할 수 있는 상태인지" 와 "지금 무슨 상태인지" 를 화면의 말로 적는다. 영문 상태 코드를 내보내지 않는다.
 * core/domain 은 이 파일을 읽지 못하므로 `TransitionDenied`(core/domain/errors)에 코드만 싣고,
 * api 의 응답 한 곳(core/http/respond.ts)이 이 함수로 문장을 만든다. 모르는 코드는 코드 대신 뭉뚱그린 말로 적는다.
 *
 * 예: 재고인 자산만 할당할 수 있습니다. 지금 상태는 사용 중입니다.
 */
export function transitionText(d: {
  subject: 'asset' | 'person'; action: string; from: string; allowed: readonly string[]; incident: string | null; incidentKind?: string | null
}): string {
  const status = d.subject === 'asset' ? common.opStatus : common.personStatus
  const name = (s: string) => status[s] ?? '다른 상태'
  const verb = TRANSITION_DO[d.subject][d.action] ?? '처리할'
  if (d.incident && d.incident !== 'NONE') {
    return `${incidentTag(d.incident, d.incidentKind) || '사고'} 상태인 자산은 ${verb} 수 없습니다. 보안 사고 판정을 먼저 끝내십시오.`
  }
  // 퇴사는 상태 바꾸기로 되돌리지 않는다 — 임직원 상세의 "퇴사 되돌리기"(03-flows 18, R-23)
  if (d.subject === 'person' && d.from === 'LEFT') {
    return '퇴사한 사람의 상태는 변경하지 않습니다. 파기 전이면 임직원 상세의 "퇴사 취소"를 쓰십시오.'
  }
  const now = `지금 상태는 ${name(d.from)}입니다.`
  const who = d.subject === 'asset' ? '자산' : '사람'
  if (d.allowed.length === 0) return `이 ${who}은 ${verb} 수 없습니다. ${now}`
  return `${d.allowed.map(name).join(' · ')}인 ${who}만 ${verb} 수 있습니다. ${now}`
}

/**
 * 로그인·비밀번호 변경 화면과 접속 차단 응답. 모듈이 아닌 코어 화면이라 여기 둔다.
 * 실패 사유를 구체적으로 알리지 않는다 — 없는 계정과 틀린 비밀번호는 같은 문구다(screens).
 */
export const authText = {
  wrongCredentials: '아이디 또는 비밀번호가 올바르지 않습니다.',
  wrongCurrentPassword: '현재 비밀번호가 올바르지 않습니다.',
  /** 비밀번호 변경 — 새 비밀번호가 내장 목록에 있다(03-decisions 13-305). 저장을 누른 뒤에만 */
  commonPassword: '자주 쓰이거나 유출된 비밀번호입니다',
  /** 비밀번호 변경 — 새 비밀번호가 관리자가 정한 최소 길이보다 짧다(03-decisions 13-338). 숫자는 그때의 설정값 */
  shortPassword: (n: number) => `비밀번호는 ${n}자 이상이어야 합니다.`,
  /** 비밀번호 변경 화면 — `mustChangePassword` 가 참일 때만(강제로 온 사람). 스스로 들어온 사람에게는 문장이 없다(리뷰 R-80 다). */
  mustChangePassword: '최초 로그인입니다. 비밀번호를 변경해야 다음으로 넘어갑니다.',
  /** 403. 차단된 IP 의 모든 요청과, 목록 밖 시스템 운영자 로그인에 같은 문구로 답한다(03-flows 2). */
  denied: '접속이 허용되지 않은 네트워크입니다.',
  /** 403 · `INVALID_ORIGIN` — 접속 주소가 `BETTER_AUTH_URL` 과 다르다. 사용자가 할 일이 없는 설정 문제다(R-21). */
  serverConfig: '서버 설정 문제로 로그인할 수 없습니다. 관리자에게 문의하십시오.',
  /** 가를 수 없는 403. 모르는 것을 IP 탓으로 돌리지 않는다(R-21). */
  cannotSignIn: '로그인할 수 없습니다.',
  /** 회사 계정 로그인 거절 · 오류(03-flows 32, 13-282 ②) — 명단 밖 · 휴직 · 퇴사 · 잠김을 가리지 않는 한 문장. 사유는 로그인 이력에만 */
  companyDenied: '이 계정으로는 로그인할 수 없습니다. 관리자에게 문의하십시오.',
  /** 429 — 속도 제한(03-flows 1 "로그인 속도"). 남은 초를 세어 보여 준다. "먹통" 으로 읽히지 않게. */
  tooMany: (sec: number) => `시도가 잦아 잠시 막혔습니다. ${sec}초 뒤에 다시 시도할 수 있습니다.`,
  waitButton: (sec: number) => `${sec}초 뒤 다시 시도`,
  /** 401 — 로그인하지 않았거나, 세션이 끝났다(유휴 30분 · 로그인 뒤 8시간, 07-permissions "세션 정책"). api 응답 본문에 실린다. */
  signInRequired: '로그인이 만료되었습니다. 새 탭에서 로그인한 뒤 다시 시도하십시오.',
  /** 403 · `CROSS_ORIGIN` — 다른 출처에서 온 변경 요청(07-permissions "변경 api 는 같은 출처만", 03-decisions 13-46). api 응답 본문에 실린다. */
  crossOrigin: '다른 출처에서 온 변경 요청은 받지 않습니다. K-ITAM 화면에서 다시 시도하십시오.',
  /** 멀티 디바이스(screens "로그인" 동시 로그인 · 멀티 디바이스, 13-348 · 리뷰 R-292) — 비밀번호 단계를 지나 기기 확인으로 간다(화면에 보이지 않는다) */
  deviceCheckRequired: '기기 확인이 필요합니다.',
  /** 403 `DEVICE_NOT_REGISTERED` — 무채색 band */
  deviceNotRegistered: '등록된 기기가 아닙니다 · 관리자에게 등록 코드 요청',
  /** 400 `DEVICE_CODE_INVALID` — 기기 등록 화면의 붉은 한 줄 */
  deviceCodeInvalid: '코드가 맞지 않거나 만료됨',
  /** 패스키 창 취소 */
  passkeyCancelled: '확인을 취소했습니다.',
  endedElsewhere: '다른 곳에서 로그인해 이 세션이 종료되었습니다.',
  endedRevoked: '이 기기의 등록이 해제되었습니다.',
  // ── 비밀번호 변경 화면(screens "비밀번호 변경", 리뷰 R-248 — 화면 파일에서 옮김)
  passwordTitle: '비밀번호 변경',
  currentPassword: '현재 비밀번호',
  newPassword: (n: number) => `새 비밀번호 (${n}자 이상)`,
  newPasswordAgain: '새 비밀번호 확인',
  passwordMismatch: '새 비밀번호가 서로 다릅니다.',
  finishPending: '아직 마무리되지 않았습니다. 잠시 뒤 다시 누르십시오.',
  finishFailed: '비밀번호는 변경되었으나 마무리 처리가 되지 않았습니다. 아래 버튼을 다시 누르십시오.',
  finishBusy: '처리 중',
  finishButton: '마무리하고 들어가기',
  changeBusy: '변경 중',
  changeButton: '변경',
} as const

/** 기기 등록 화면의 글(screens "기기 등록", 13-348 ④ · 리뷰 R-292). 오류 문구는 위 `authText` 그대로다 */
export const deviceRegisterText = {
  /** 탭 제목(rulebook 04-ui "브라우저 탭 제목", 13-404 · 리뷰 R-357) */
  tabTitle: '기기 등록',
  hint: '관리자에게 등록 코드 요청',
  code: '기기 등록 코드',
  submit: '등록',
  signOut: '로그아웃',
} as const

/** 로그인 화면의 글(screens "로그인" 입력 편의 · 다듬기, 03-decisions 13-191, 리뷰 R-108). 실패 · 대기 문구는 위 `authText` 그대로다. */
export const loginText = {
  /** 탭 제목 "로그인 · K-ITAM"(rulebook 04-ui "브라우저 탭 제목", 13-404 · 리뷰 R-357). 카드 제목은 제품 이름 그대로다 */
  tabTitle: '로그인',
  /** 칸이 이메일을 받는다 — 이름표 "아이디" 를 "이메일" 로(13-191) */
  email: '이메일',
  password: '비밀번호',
  emailBlank: '이메일을 입력하십시오.',
  passwordBlank: '비밀번호를 입력하십시오.',
  show: '보기',
  hide: '숨기기',
  /** 보기 단추의 이름 — 누름 상태(`aria-pressed`)가 보기 · 숨기기를 말한다 */
  showLabel: '비밀번호 보기',
  capsLock: 'Caps Lock 이 켜져 있습니다',
  submit: '로그인',
  checking: '확인 중',
  /** 회사 계정이 켜진 설치처의 주 버튼(13-282 ①) */
  company: '회사 계정으로 로그인',
  /** 아이디 · 비밀번호 칸을 펼치는 줄 — 비상용 최고 관리자만 쓴다 */
  adminSignIn: '관리자 로그인',
  /** 스스로 찾기는 두지 않는다 — 안내 한 줄만(13-191 ②) */
  forgot: '비밀번호를 잊으셨으면 관리자에게 임시 비밀번호를 요청하십시오.',
  foot: 'K-ITAM · ISMS-P IT 자산 관리',
} as const

/** 역할의 화면 말(06-glossary "사람과 조직"). 수신 계정 변경 · 프로필 메뉴가 같은 말을 쓴다. */
export const ROLE_LABEL: Record<Role, string> = { SUPERADMIN: '최고 관리자', USER: '일반 사용자' }

/** 권한 항목의 화면 이름(07-permissions "권한 항목과 단계", 시안 SuperAdminUsers · SuperAdminGroups). */
export const AREA_LABEL: Record<Area, string> = {
  asset: '자산',
  loss: '보안 사고 판정',
  software: '소프트웨어 · 계정',
  cost: '비용 · 계약',
  export: '내보내기',
  directory: '임직원 · 조직',
  job_grade: '직무 및 보안 등급',
  classification: '분류 · 속성 정의',
  change_log: '변경 이력',
  login_log: '로그인 이력',
  company: '회사 정보',
  notify: '알림 · 메신저',
  access_security: '접속 보안',
}

/** 권한 단계의 화면 이름. 위 단계가 아래를 포함한다(03-decisions 7-1). */
export const LEVEL_LABEL: Record<Level, string> = { 0: '없음', 1: '조회', 2: '수정', 3: '삭제' }

/**
 * 우상단 — 알림 종 버튼과 프로필 메뉴(screens.md "공통 뼈대", rulebook 04-ui). 모듈이 아닌 코어 조각이라 여기 둔다.
 */
export const topBarText = {
  /** 머리 줄 위치 표시의 이름(리뷰 R-248) */
  crumbNav: '지금 위치',
  /** 읽히는 이름은 보이는 숫자(badge — "3" · "99+")로 시작한다(WCAG 2.5.3, 03-decisions 13-298 ⑥ · 리뷰 R-252) */
  bell: (n: number, badge: string | null) => (n > 0 && badge ? `${badge} · 알림, 안 읽음 ${n}건` : '알림'),
  bellTitle: '알림',
  unread: (n: number) => `안 읽음 ${n}`,
  unreadMark: '안 읽음',
  bellEmpty: '받은 알림이 없습니다.',
  bellAll: '알림함에서 전체 보기 →',
  profileTitle: '내 메뉴',
  password: '비밀번호 변경',
  logout: '로그아웃',
  // 프로필 메뉴의 업무 안내(screens "우상단 프로필", 13-396) — 메뉴를 닫고 검색 칸의 업무 안내 목록을 연다
  taskGuide: '업무 안내',
} as const

/**
 * 업무 안내(flows/core-common 49 "업무 안내", screens "업무 안내", 03-decisions 13-396 ② · 리뷰 R-343) — 묶음 제목과 업무 이름.
 * 단계 이름은 그 화면을 가진 모듈의 locales 가 정한다(`Slot.guideSteps`)
 */
export const taskGuideText = {
  title: '업무 안내',
  tasks: {
    join: '입사',
    leave: '퇴사',
    'buy-device': '기기 구매',
    'buy-software': '소프트웨어 구매',
    renew: '계약 갱신',
    loss: '분실',
    'monthly-report': '월간 보고',
    bulk: '일괄 등록',
    'my-assets': '내 자산 확인',
    'my-loss': '분실',
  },
} as const

/** 상단 전체 검색(screens "전체 검색", step-U U-10). */
export const searchText = {
  // 2026-12-30, 13-396 — 업무 이름도 찾는다(이전 "자산번호 · 이름 · 사람 검색")
  placeholder: '자산번호 · 이름 · 사람 · 업무',
  open: '검색 열기',
  results: '검색 결과',
  empty: '검색 결과가 없습니다.',
} as const

/**
 * 알림함 화면(03-flows 17 · screens.md "알림함"). 모듈이 아닌 코어 화면이라 여기 둔다.
 * 화면의 말은 06-glossary "알림" 표대로 — 알림함 · 수신 계정 · 읽음.
 */
export const inboxText = {
  title: '알림함',
  help: '처리가 필요한 알림을 모아 표시합니다. 긴급 알림은 메신저로도 발송됩니다.',
  unread: (n: number) => `안 읽음 ${n}`,
  filterKind: '종류',
  /** 결과 문장의 줄 이름(R-36) */
  sentenceKind: '종류가',
  filterAll: '전체',
  /** 탭(03-decisions ⑩ S-10, step-U U-12h). 처리 완료는 05-questions U12-28 의 답 뒤 */
  tabsLabel: '알림 묶음',
  tab: { unread: '안 읽음', all: '전체', done: '처리 완료' },
  readAll: '모두 읽음',
  /** 머리 ⋯ — 일반 설정의 받을 알림으로 */
  toSettings: '알림 설정',
  read: '읽음',
  empty: '받은 알림이 없습니다.',
  emptyUnread: '안 읽은 알림이 없습니다.',
  emptyDone: '처리 완료된 알림이 없습니다.',
  /** 할 일이 끝난 알림의 꼬리표(03-decisions 13-28) */
  resolvedTag: '처리 완료',
  /** 누르면 해당 화면으로 가는 줄의 › (화면 읽기 프로그램용 — 링크 이름 뒤에 붙는다) */
  goTo: '해당 화면으로 이동',
  /** 메신저로도 가는 종류의 태그(정본 Ex12, 13-281). 어느 메신저인지는 title 로. 메신저에는 종류 · 건수 · 이 화면 주소만 간다(5-2) */
  slack: '메신저 발송',
  /** 관리 책임자 처리 내역 — 최고 관리자 전원에게 가는 알림(03-flows 17) */
  superTag: '최고 관리자 알림',
  foot: '빨간 점은 메신저로도 알리는 알림입니다. 메신저에는 종류 · 건수 · 이 화면 주소만 갑니다. 받을 알림은 일반 설정에서 선택합니다.',
  failed: '처리하지 못했습니다.',
  // 관리자 설정 › 알림 · 메신저 의 받는 계정 줄(core/ui/receiver-table.tsx)
  fallback: '아무도 선택하지 않으면 최고 관리자가 받습니다.',
  fallbackNow: '지금은 최고 관리자가 받습니다.',
  noCandidate: '받을 수 있는 계정이 없습니다.',
  saved: '저장했습니다. 다음 알림부터 적용됩니다.',
  // 대신 받은 알림(03-flows 17, 05-questions U6-1)
  fallbackTag: { ALL_MUTED: '받는 사람이 모두 꺼서 대신 받음', NO_RECEIVER: '받을 사람이 없어 대신 받음' },
} as const

/**
 * 일반 · 관리자 설정(screens.md "설정", 시안 Settings · AdminSettings, 단계 U-6). 코어 화면이라 여기 둔다.
 * 설명문은 시안의 격식 문서체 그대로다(rulebook 04-ui "문구").
 */
/** 대시보드의 IP 제한 안내 띠(03-flows 2 "설정 권유", 03-decisions ⑩ S-14, 시안 Ex01) */
export const ipNoticeText = {
  title: '최고 관리자 계정에 IP 제한이 해제되어 있습니다.',
  go: 'IP 제한 설정',
  hide: '표시하지 않기',
  failed: '저장하지 못했습니다. 다시 시도하십시오.',
}

/**
 * PC 보안 상태(03-decisions 13-278 ④ · 리뷰 R-231, 06-glossary 화면 표기 단어집). 자산 상세 "보안 상태" 줄 · 목록 태그 · 오늘 할 일 ·
 * 일반 설정 › 외부 연동 줄이 같은 말을 쓴다.
 */
/** OS 선택 칸(docs/screens/lifecycle.md "OS 선택" · screens/eol "설치 가능한 최신 OS 의 선택", 13-450 · 리뷰 R-420) — 자산 등록 · 수정과 모델별 설치 가능한 최신 OS */
export const osPickText = {
  none: '—',
  free: '직접 입력',
  freeName: 'OS 이름',
  auto: '자동',
  mismatch: (version: string) => `상세 버전은 ${version}의 번호입니다.`,
  /** 상세 버전 칸 안의 글 — OS 에 따라 변경한다. 선택하기 전은 Windows 의 예 */
  detailHint: { windows: '예: 26100.10253', macos: '예: 26.2', ubuntu: '예: 24.04.1' } as Record<string, string>,
}

/** OS 에디션의 화면 이름(screens/eol "OS 표기", 13-417 ③) — 보안 지원 종료 목록 · 자산 상세가 함께 쓴다. 이름 아래 보조 글자 */
export const osEditionText: Record<OsEdition, string> = {
  w: 'Home · Pro',
  e: 'Enterprise · Education',
  'e-lts': 'Enterprise LTSC',
  'iot-lts': 'IoT Enterprise LTSC',
  iot: 'IoT Enterprise',
}

export const endpointText = {
  label: '보안 상태',
  ok: '준수',
  checked: (day: string) => `${day} 확인`,
  breach: { encryption: '암호화 안 됨', compliance: '정책 미준수' } as Record<'encryption' | 'compliance', string>,
  stale: '확인 90일 지남',
  neverSeen: '확인 기록 없음',
  collectedTitle: (at: string) => `마지막 수집 ${at}`,
  tagFail: '보안 미준수',
  todayLabel: '보안 미준수',
  todaySub: 'PC 관리 프로그램 기준',
  /** 오늘 할 일 맨 아래 외부 연동 오류 줄의 짧은 이름(13-376 ⑤) */
  failTodayName: 'PC 보안',
  integrationTitle: '외부 연동',
  integrationScope: '최고 관리자',
  /** 서버 `.env` 로 켜는 연결의 회색 태그(13-383 ②) — 화면에서 바꾸는 칸이 없다 */
  serverTag: '서버 설정',
  serverTagTitle: '서버 .env 에서 변경 · 재시작 필요',
  /** AWS 읽기 연결 줄 — 공급자 · 리전만 서버 설정이고 접근 키는 화면에서 넣는다(13-383 ② 보충) */
  serverTagTitleCloud: '공급자 · 리전은 서버 .env 에서 변경 · 재시작 필요',
  /** 외부 연동 줄 공통 "권한 없음" 태그(R-314 한 틀의 DENIED) */
  denied: '권한 없음',
  /** 이름 줄만 두는 연결(13-383 ②) — 상태는 각 화면 안에서 본다. 끝에 회색 링크 */
  nameOnly: [
    { label: '환율', link: '비용 화면', href: '/costs' },
    { label: '접속 위치 IP 목록', link: '접속 위치 화면', href: '/settings/access-location' },
    { label: '의견함 저장소', link: '의견함 화면', href: '/feedback' },
  ] as const,
  rowLabel: 'PC 관리 프로그램',
  // 원격 접속 기록 줄(리뷰 R-235) — 조회 API 어댑터가 생기면 "마지막 수집" 으로 바뀐다
  remoteLabel: '원격 접속 기록',
  remoteImported: (at: string) => `가져오기로 넣음 · 마지막 ${at}`,
  remoteNone: '가져온 기록 없음',
  provider: { INTUNE: 'Microsoft Intune', JAMF: 'Jamf Pro' } as Record<string, string>,
  lastCollected: (at: string) => `마지막 수집 ${at}`,
  failing: (days: number) => `수집 실패 · ${days}일`,
  none: '연동 안 됨',
  noRun: '수집 기록 없음',
  /** 자산 이력 "보안 상태 수집" 줄 — OS 이전 → 새 · 암호화 이전 → 새 */
  historyOs: (from: string, to: string) => `OS ${from} → ${to}`,
  historyEnc: (from: string, to: string) => `암호화 ${from} → ${to}`,
  enc: { true: '됨', false: '안 됨', null: '모름' } as Record<string, string>,
}

/** 도메인 · 인증서 만료일 자동 확인(03-flows 33 · 03-decisions 13-283 · 리뷰 R-237). 상세 머리 줄 · 실패 태그 · 양식 체크 칸 · 곧 만료 · 오늘 할 일 */
export const domainCheckText = {
  auto: '자동 확인',
  checked: (day: string) => `자동 확인 · ${day}`,
  notYet: '자동 확인 · 확인 전',
  notYetValue: '확인 전',
  autoTitle: '인증서 · 도메인 만료일을 매일 확인합니다',
  noRdap: '도메인 만료일은 직접 입력(등록 정보 조회 미지원)',
  sourceTitle: (at: string | null) => (at ? `자동 확인 · 마지막 확인 ${at}` : '자동 확인 · 확인 전'),
  fail: (days: number) => `확인 실패 · ${days}일`,
  failTitle: (day: string | null) => (day ? `마지막으로 읽은 날 ${day}` : '읽은 기록 없음'),
  actor: '자동 확인',
  tagDomain: '도메인',
  tagCert: '인증서',
  autoRenew: '자동 갱신',
  filterFail: '자동 확인 실패',
  todayLabel: '자동 확인 실패',
  todaySub: '도메인 · 인증서',
}

/** 클라우드 목록 대조(03-decisions 13-280 · 리뷰 R-233, 시안 cloud-assets-1217) */
/** 외부 공개 서버(03-flows 42 · 13-319 · 리뷰 R-271, 기준 그림 public-servers-1222) — 태그 · 근거 줄 · 표시 칸 · 후보 줄. 화면 말은 06-glossary */
export const publicText = {
  tag: '외부 공개',
  /** 태그 title — 짧은 근거 */
  why: { EC2: '공인 IP · 모든 주소 허용 규칙', LB: '인터넷 연결 로드 밸런서', RDS: '공개 접속 허용 DB', CONFIRMED: '사람이 확인함' } as Record<string, string>,
  allPorts: '모든 포트',
  noPorts: '포트 정보 없음',
  /** 상세 근거 줄 이름 */
  line: '외부 공개',
  linePublicIp: '공인 IP',
  /** "443, 22 모든 주소 허용" */
  openWord: '모든 주소 허용',
  noOpen: '모든 주소 허용 규칙 없음',
  checked: (day: string) => `${day} 확인`,
  sourceCloud: (at: string) => `클라우드 매일 대조 · ${at}`,
  sourceConfirmed: '도메인 확인 후보를 사람이 확인',
  /** 목록 필터 줄 끝 선택 칸 */
  filter: '표시',
  filterAll: '전체',
  filterPublic: '외부 공개',
  pending: (n: number) => `공개 후보 ${n}`,
  pendingLabel: '공개 후보',
  /** 결과 문장 · 표시 칸 값(`mark=candidate`) */
  candidateFilter: '공개 후보',
  /** 후보 줄 */
  candidate: (ip: string) => `외부 공개 후보 · ${ip}`,
  confirm: '확인',
  dismiss: '아님',
  candidateGone: '이미 다른 사람이 답한 후보입니다.',
}

export const cloudText = {
  menu: '클라우드 목록 대조',
  title: '클라우드 목록 대조',
  auto: (at: string) => `${at} 자동 대조`,
  noRun: '대조 기록 없음',
  failed: (at: string) => `${at} 대조 실패`,
  added: '새로 생김',
  missing: '목록에 없음',
  same: '그대로',
  errors: '오류',
  register: '일괄 등록',
  registerClass: '등록할 분류',
  registered: (n: number) => `${n}개를 등록했습니다.`,
  noClass: '자원 ID 속성(resource_id)이 있는 분류가 없습니다. 분류 › 속성 정의에서 더하십시오.',
  colPick: '선택',
  colId: '자원 ID',
  colType: '자원 종류',
  colRegion: '리전',
  colTags: '태그',
  noTags: '태그 없음',
  addedNone: '새로 생긴 자원이 없습니다.',
  // 연결 후보(03-flows 31 · 13-313 · 리뷰 R-265)
  linkCount: '연결 후보',
  linkLine: '연결 후보',
  linkSame: (n: number) => `이름 같은 자산 ${n}건`,
  linkPickLocked: '연결 후보 확인 뒤 등록',
  linkButton: '연결',
  linkTitle: (name: string) => `연결 확인 · ${name}`,
  linkRowName: '이름',
  linkRowRegion: '리전',
  linkRowAccount: '계정',
  linkEmpty: '—',
  linkCancel: '취소',
  linkOther: '다른 자원',
  linkSave: '연결',
  linkDone: (assetNo: string) => `${assetNo} 에 연결했습니다.`,
  linkOtherDone: '이 자원의 후보에서 제외했습니다.',
  linkNone: '연결 후보가 없습니다.',
  colAct: '작업',
  tagMissing: '목록에 없음',
  todayLabel: '클라우드 목록 확인',
  todaySub: '새로 생김 · 목록에 없음',
  rowLabel: 'AWS 읽기 연결',
  // 외부 연동 "AWS 읽기 연결" 줄(13-342 · 리뷰 R-288) — 아래 작은 글자 두 갈래 · 자격 태그 · 접근 키 창
  subResources: '자원 대조',
  subBill: '청구액 수집',
  subBackup: '백업 조회',
  subExposure: '공개 판정',
  subNone: '기록 없음',
  subFailed: '실패',
  subDenied: '권한 없음',
  deniedTitle: (actions: string) => `빠진 권한: ${actions}`,
  instanceRole: '인스턴스 역할',
  keyTag: (key: string) => `접근 키 ${key}`,
  keyTitle: (at: string, by: string) => `${at} 저장 · ${by}`,
  keyMenu: '접근 키 메뉴',
  keyAdd: '접근 키 입력',
  keyChange: '키 변경',
  keyDelete: '키 삭제',
  keyNoSeal: '서버에 암호화 키(DATA_ENCRYPTION_KEY)가 없어 접근 키를 저장할 수 없습니다.',
  keyAddTitle: 'AWS 접근 키 입력',
  keyChangeTitle: 'AWS 접근 키 변경',
  keyDeleteTitle: 'AWS 접근 키 삭제',
  keyId: '접근 키 ID',
  keySecret: '비밀 접근 키',
  keyShow: '비밀 접근 키 보기',
  keyShowWarn: '보기를 누르면 화면에 비밀 접근 키가 보입니다.',
  keyReason: '변경 사유',
  keyReasonMissing: '변경 사유를 입력하십시오.',
  keySave: '저장',
  keyCancel: '취소',
  keyClose: '닫기',
  keyDeleteDo: '삭제',
  keyDeleteLine: '자동 수집이 멈춤',
  keyOk: '자원 대조 · 청구액 수집 확인됨',
  keyPartial: (actions: string) => `저장함 · 빠진 권한: ${actions}`,
  keyUnknown: '저장하지 못했습니다. 잠시 뒤 다시 시도하십시오.',
  unlinked: (n: number) => `연결할 계약 없음 · 계정 ${n}개`,
  billAuto: '자동',
  billAutoTitle: (at: string) => `${at} 수집 · 비용 조회`,
  billEstimate: '추정',
  estimateLine: '클라우드 사용료',
  billEstimateTitle: '이번 달 추정 금액 · 합계 · 내보내기에 넣지 않음',
  billFailed: '수집 실패',
  autoLinked: (tail: string) => `자동 반영 · AWS …${tail}`,
  autoLinkedTitle: (at: string) => `마지막 수집 ${at}`,
  provider: { AWS: 'AWS' } as Record<string, string>,
  lastSynced: (at: string) => `마지막 대조 ${at}`,
  failing: (days: number) => `대조 실패 · ${days}일`,
  /** 오늘 할 일 맨 아래 외부 연동 오류 줄의 짧은 이름(13-376 ⑤) */
  failTodayName: '클라우드',
  noSync: '대조 기록 없음',
}

/** 등록 기기 표(screens "설정" 등록 기기 · 사용자별 권한 ⋯ "등록 기기", 13-348 ⑤ · 리뷰 R-292) */
export const deviceListText = {
  title: '등록 기기',
  colName: '기기 이름',
  colPasskey: '패스키',
  colLast: '마지막 사용',
  here: '이 기기',
  synced: '동기화',
  syncedHelp: '이 패스키는 계정(iCloud · Google 등)으로 다른 기기에도 동기화됩니다.',
  revoke: '해제',
  cancel: '취소',
  empty: '등록 기기 없음',
  confirmTitle: (label: string) => `기기 해제 — ${label}`,
  confirmOther: '이 기기의 세션이 끝남',
  confirmHere: '이 기기에서 로그아웃됨',
  failed: '해제하지 못했습니다. 다시 시도하십시오.',
  /** 사용자별 권한 ⋯ 메뉴 · 발급 창 */
  issueMenu: '기기 등록 코드 발급',
  listMenu: '등록 기기',
  issueTitle: '기기 등록 코드',
  copy: '복사',
  copied: '복사됨',
  issueNote: '15분 뒤 만료 · 한 번만 표시',
  close: '닫기',
  issueFailed: '코드를 발급하지 못했습니다.',
} as const

export const settingsText = {
  searchPlaceholder: '설정 검색 (예: 메신저, IP, 세션)',
  searchLabel: '설정 검색',
  searchNone: '찾는 설정이 없습니다. 다른 말로 찾아 보십시오.',
  searchHelp: '내 권한으로 볼 수 있는 설정만 검색합니다. 한글 · 영문 표기(슬랙 · Slack)를 함께 찾습니다.',
  // 일반 설정
  generalTitle: '일반 설정',
  mine: '내 설정',
  mineScope: '나에게만 적용',
  theme: '화면 테마',
  notify: '받을 알림',
  notifyHelp:
    '본인이 수신 계정으로 지정되었거나, 관리 책임자 또는 소유자인 항목만 표시합니다. 수신 계정으로 지정된 알림은 끌 수 있으며, 받는 사람이 모두 끄면 최고 관리자가 대신 받습니다.',
  notifyNone: '받는 알림이 없습니다. 관리자가 수신 계정으로 지정하거나 관리 책임자로 지정하면 여기에 표시됩니다.',
  reason: { RECEIVER: '수신 계정 지정', MANAGER: '관리 책임자', SUPERADMIN: '최고 관리자' },
  /** 끌 수 없는 종류를 접은 한 줄(13-391 · 리뷰 R-333) — n 은 펼쳤을 때의 태그 수 */
  alwaysOf: (n: number) => `항상 받는 알림 ${n}종`,
  /** 받을 알림 아래 회색 링크 — 최고 관리자에게만. 메신저 발송은 관리자 설정 › 알림 · 메신저 한 곳에서 변경한다(13-391) */
  messengerLink: '메신저 발송 설정 →',
  guides: '화면 안내',
  /** 대시보드의 IP 제한 안내 띠를 켜고 끈다(03-decisions ⑩ S-14, 시안 Ex14) */
  ipGuide: 'IP 제한 안내 (대시보드)',
  ipGuideOn: '표시함 · 끄면 대시보드에 표시하지 않습니다',
  ipGuideOff: '표시하지 않음 · 켜면 대시보드에 다시 표시합니다',
  guidesCount: (n: number) => `닫아 둔 안내 ${n}개`,
  guidesReset: '모두 다시 보기',
  guidesDone: '닫아 둔 안내를 모두 다시 보이게 했습니다.',
  // 화면 안내 조각(core/ui/screen-guide.tsx)
  guideOpen: '사용 안내',
  guideDismiss: '다시 보지 않기',
  guideClose: '닫기',
  guideHint: '안내를 닫은 후에는 상단의 "사용 안내" 버튼으로 다시 열 수 있습니다.',
  failed: '저장하지 못했습니다.',
  // 관리자 설정
  adminTitle: '관리자 설정',
  myGroups: '내 권한 그룹',
  canManage: '이 화면에서 관리할 수 있는 항목',
  readOnly: '조회만 가능한 항목',
  none: '없음',
  readTag: '조회',
  readOnlyHelp: '조회 권한만 있어 변경할 수 없습니다. 변경이 필요하면 최고 관리자에게 요청하십시오.',
  // 회사 정보
  companyName: '회사명',
  companyNameHelp: '로그인 화면 제목 아래에 표시됩니다.',
  assetNo: '자산번호 양식',
  assetNoHelp:
    '쓸 수 있는 자리는 {분류} · {YYYY} · {seq:N} 입니다. 일련번호 자리 {seq:N}(N 은 자릿수)은 하나만 넣어야 하며, 양식을 변경해도 일련번호는 이어집니다.',
  assetNoPreview: (n: string) => `다음 번호 예시(분류 코드 NB): ${n}`,
  logoLater: '회사 아이콘은 아직 지원하지 않습니다.',
  save: '저장',
  saved: '저장했습니다.',
  noChange: '변경된 내용이 없습니다.',
  // 알림 · 메신저(13-281)
  receiversTitle: '알림 수신 계정',
  receiversHelp:
    '수신 계정은 해당 알림의 내용을 볼 권한이 있는 사람 중에서만 선택할 수 있습니다. 변경 내용은 다음 알림부터 적용되며 변경 이력에 기록됩니다.',
  /** 수신 계정이 고정된 5종의 수신 계정 칸(13-391 · 리뷰 R-333) */
  fixedReceivers: '최고 관리자 전원',
  colKind: '알림 종류',
  colReceivers: '알림 수신 계정 리스트',
  colSlack: '메신저 발송',
  slackOn: (kind: string) => `${kind} 메신저 발송`,
  /** 조회만 가능한 사람에게 보이는 메신저 발송 칸의 값 — 끈 것도 "끔" 이다. "—" 는 이 묶음에서 "값 없음"(03-decisions 13-159 ③) */
  slackSendOn: '켬',
  slackSendOff: '끔',
  // 여러 줄 고친 뒤 한 번 저장(03-decisions ⑩ S-13, 정본 Ex15)
  change: '변경',
  changeOf: (kind: string) => `${kind} 수신 계정 변경`,
  need: (who: string) => `받을 수 있는 권한: ${who}`,
  managerFirst: '소프트웨어별 관리 책임자가 먼저 받고, 관리 책임자가 없는 소프트웨어의 요청만 이 리스트가 받습니다.',
  unsaved: (n: number) => `저장하지 않은 변경 ${n}건`,
  cancel: '취소',
  leaveTitle: '저장하지 않은 변경이 있습니다',
  leaveBody: (n: number) => `다른 화면으로 이동하면 변경한 ${n}건이 반영되지 않습니다. 저장하지 않고 이동하시겠습니까?`,
  leaveEdit: '다른 화면으로 이동하면 입력한 값이 저장되지 않습니다.',
  leaveStay: '계속 수정',
  leaveGo: '저장하지 않고 이동',
  // 메신저 연결(13-281, 리뷰 R-234) — 메신저 칸 · 웹훅 주소 칸 · 연결 상태 줄(13-278 외부 연동 줄 꼴) · 테스트 발송
  messengerTitle: '메신저 연결',
  messenger: '메신저',
  messengerNone: '사용 안 함',
  messengerSave: '변경',
  messengerSaved: '메신저를 변경했습니다.',
  messengerSavedCleared: '메신저를 변경했습니다. 웹훅 주소를 다시 넣으십시오.',
  /** 연결 상태 태그 — 연결됨은 태그 없이 제품 이름 · 마지막 발송만(13-278 꼴) */
  messengerState: { OFF: '연결 안 됨', NOT_SET: '연결 안 됨', NO_HISTORY: '발송 기록 없음', FAILING: '발송 실패' },
  messengerFailing: (days: number) => `발송 실패 · ${days}일`,
  /** 오늘 할 일 맨 아래 외부 연동 오류 표시의 짧은 이름(13-383 ④) */
  messengerFailTodayName: '메신저',
  messengerLast: (at: string) => `마지막 발송 ${at}`,
  // "웹훅 주소" 칸(03-decisions 13-147, 03-flows 17, 리뷰 R-62) — 저장 뒤에는 끝 네 자리만
  webhookUrl: '웹훅 주소',
  webhookUrlEnv: '서버 설정으로 연결됨',
  webhookUrlNone: '넣은 주소가 없습니다.',
  webhookUrlTail: (tail: string) => `…${tail}`,
  // 받는 계정 표의 "저장" 과 갈리게 — 같은 화면에 저장 버튼이 여럿이다
  webhookUrlSave: '주소 저장',
  webhookUrlChange: '변경',
  webhookUrlClear: '삭제',
  webhookUrlSaved: '저장했습니다.',
  webhookUrlCleared: '웹훅 주소를 삭제했습니다.',
  /** 메신저마다 주소 만드는 순서 한 줄 · 안내 문서 링크 이름 */
  webhookHow: {
    SLACK: 'Slack 에서 앱 만들기 → Incoming Webhooks 켜기 → 채널을 선택해 주소 복사',
    TEAMS: 'Teams 채널의 Workflows 에서 웹훅 요청을 받아 게시하는 흐름 만들기 → 주소 복사',
    GOOGLE_CHAT: 'Google Chat 스페이스의 앱 및 통합에서 웹훅 추가 → 주소 복사',
  },
  webhookDoc: (product: string) => `${product} 안내 문서`,
  newWindow: '(새 창)',
  // 메신저 연결의 "발송 채널"(03-decisions 13-389, 03-flows 17, 리뷰 R-326) — Slack 만
  slackChannel: '발송 채널',
  slackChannelPick: '채널 선택',
  slackChannelNone: '선택한 채널이 없습니다.',
  slackChannelByWebhook: '웹훅을 만들 때 선택한 채널',
  slackChannelLoad: '채널 조회',
  slackChannelReload: '다시 조회',
  slackChannelSave: '저장',
  slackChannelOption: (name: string, isPrivate: boolean) => `#${name}${isPrivate ? ' (비공개)' : ''}`,
  slackChannelHow: 'Slack 앱이 참여한 채널만 표시됩니다. 원하는 채널이 없으면 Slack 채널에서 /invite @앱이름 을 입력하십시오.',
  slackChannelReplaces: '저장하면 웹훅 주소는 삭제됩니다.',
  slackChannelEnv: '운영 경보는 서버 설정의 웹훅 주소로 계속 발송됩니다.',
  slackChannelEmpty: 'Slack 앱이 참여한 채널이 없습니다. Slack 채널에서 /invite @앱이름 을 입력한 뒤 다시 조회하십시오.',
  slackChannelSaved: (name: string) => `저장했습니다. 알림이 #${name} 채널로 발송됩니다.`,
  slackChannelCleared: '발송 채널과 Slack 토큰을 삭제했습니다.',
  slackChannelChangeOf: '발송 채널 변경',
  slackChannelClearOf: '발송 채널 삭제',
  slackToken: 'Slack 토큰',
  slackTokenChangeOf: 'Slack 토큰 변경',
  slackTokenHow: 'Slack 앱의 OAuth & Permissions 에서 Bot User OAuth Token(xoxb- 로 시작)을 복사합니다. 권한은 chat:write, channels:read 가 필요하고 비공개 채널은 groups:read 를 추가합니다.',
  slackNoSeal: '서버에 암호화 키(DATA_ENCRYPTION_KEY)가 없어 Slack 토큰을 저장할 수 없습니다.',
  slackTestDone: (name: string) => `#${name} 채널로 테스트 글을 보냈습니다.`,
  messengerTest: '테스트 발송',
  messengerTestDone: (product: string) => `테스트 글을 보냈습니다. ${product} 에서 확인하십시오.`,
} as const


/** 권한 항목의 설명 한 줄 — 시안 SuperAdminUsers · SuperAdminGroups 의 항목 아래 글. */
export const AREA_HELP: Partial<Record<Area, string>> = {
  asset: '등록 · 수정 · 할당 · 첨부',
  loss: '분실 신고의 판정과 종결',
  software: '플랜 · 계정 할당과 해제',
  cost: '구매가 · 계약 금액 포함',
  export: '심사용 기록 다운로드',
  classification: '자산번호 규칙 포함',
  login_log: '접속 IP · 기기 정보 포함',
  company: '회사명 · 아이콘',
  notify: '알림 수신 계정 · 메신저 발송',
  access_security: '접속 허용 IP · 세션 유지 시간',
}

/** 항목별 권한 표의 묶음(시안의 업무 · 조직 설정 · 기록 · 관리자 설정). 순서는 AREAS 와 같다. */
export const AREA_SECTIONS: { label: string; areas: Area[] }[] = [
  { label: '업무', areas: ['asset', 'loss', 'software', 'cost', 'export'] },
  { label: '조직 설정', areas: ['directory', 'job_grade', 'classification'] },
  { label: '기록', areas: ['change_log', 'login_log'] },
  { label: '관리자 설정', areas: ['company', 'notify', 'access_security'] },
]

/** 최고 관리자 설정(screens.md "최고 관리자 설정", 시안 v1.6 SuperAdminUsers · SuperAdminGroups). */
/**
 * 관리 책임자 머리 · 이관 확인 상자(03-flows 21 "관리 책임자 지정과 이관 확인", screens.md "소프트웨어 상세" — 자산 상세 ·
 * 공용 계정도 같다). 소프트웨어 · 하드웨어 자산이 같은 말을 쓴다(단계 U-5 · U-5b).
 */
export const managerText = {
  label: '관리 책임자',
  none: '없음',
  change: '변경',
  /** 관리 책임자가 없을 때 카드의 지정 버튼(자산 상세 인포그래픽형, 리뷰 R-153) */
  assignFirst: '관리 책임자 지정',
  left: '관리 책임자 재지정 필요',
  /** 관리 책임자로 거른 결과 문장 — 자산 목록 · 소프트웨어 현황(step-U U-12k) */
  sentence: '관리 책임자가',
  /** 거른 사람의 이름을 목록에서 찾지 못했을 때 */
  picked: '선택한 사람',
  pending: (name: string) => `이관 대기 — ${name}`,
  pick: '맡길 사람',
  pickNone: '선택하십시오',
  pickHelp: '로그인 계정이 연결된 재직 · 휴직자만 선택할 수 있습니다. 받는 사람이 "이관 확인" 을 눌러야 맡습니다.',
  reason: '사유 (필수)',
  reasonPlaceholder: '예: 디자인팀 도구 담당 변경',
  assign: '지정',
  cancel: '이관 취소',
  cancelReason: '취소 사유 (필수)',
  transferTitle: '관리 책임 이관 요청',
  transferAccept: '이관 확인',
  transferReject: '거절',
  transferRejectNote: '거절 사유 (선택)',
  /** 관리 책임자 자격으로 한 일 — 변경 이력 · 자산 이력의 꼬리표 */
  byManagerTag: '관리 책임자',
  failed: '처리하지 못했습니다. 잠시 뒤 다시 시도하십시오.',
}

export const adminText = {
  title: '최고 관리자 설정',
  holders: '관리 권한이 있는 사람',
  superadmin: '최고 관리자',
  noGroup: '권한 그룹 없음',
  /** 로그인 차단의 까닭마다 상태 태그 */
  lock: { LEFT: '퇴사 · 로그인 차단', OTHER: '로그인 차단' } as const,
  groupsLabel: '권한 그룹',
  addGroup: '그룹 추가',
  removeGroup: (name: string) => `${name} 제외`,
  managerLabel: '관리 책임자',
  managerHelp: '각 자산의 상세 화면에서 지정합니다.',
  managerNone: '맡은 객체가 없습니다.',
  managerKind: { asset: '하드웨어', software: '소프트웨어', shared: '공용 계정' } as const,
  counts: { delete: '삭제', edit: '수정', read: '조회', none: '없음' },
  countsHelp: '현재 실제로 사용할 수 있는 권한입니다.',
  areaTitle: '항목별 권한',
  colArea: '항목',
  colLevel: '권한',
  colSource: '권한 그룹',
  ownGrant: '개별 추가',
  superOnly: '최고 관리자 전용',
  permAdmin: '권한 관리',
  permAdminHelp: '사용자 계정 · 권한 그룹',
  cannotAssign: '할당할 수 없음',
  superOnlyHelp: '최고 관리자만 사용할 수 있습니다.',
  superRow: '모든 권한 · 권한 관리',
  setSuper: '최고 관리자로 지정',
  unsetSuper: '최고 관리자에서 해제',
  superWillSet: '저장하면 최고 관리자로 지정합니다.',
  superWillUnset: '저장하면 최고 관리자에서 해제합니다.',
  superHelp: '변경 사유를 적고 저장하면 이 사용자의 로그인 세션이 끊깁니다. 마지막 한 명은 해제할 수 없습니다.',
  superConfirm: (name: string, on: boolean) =>
    on
      ? `${name} 님을 최고 관리자로 지정합니다. 이 사람의 로그인 세션이 끊깁니다. 계속하시겠습니까?`
      : `${name} 님을 최고 관리자에서 해제합니다. 이 사람의 로그인 세션이 끊깁니다. 계속하시겠습니까?`,
  ipRow: 'IP 제한 적용',
  ipRowHelp: '허용된 IP 에서만 로그인',
  ipOn: '적용',
  ipOff: '적용 안 함',
  ipAlways: '최고 관리자 계정은 항상 적용됩니다.',
  ipOutsideConfirm: '이 사람의 최근 로그인 IP 가 허용 목록 밖입니다. 대상으로 넣으면 다음 로그인부터 막힙니다. 계속하시겠습니까?',
  /** "항목별 권한" 제목의 `title` — 단계 포함 관계(13-264 ①). 단계 이름은 선택 칸에 보인다 */
  levelsTitle: '위 단계는 아래 단계를 모두 포함합니다. 실제 권한은 소속 그룹 권한과 개별 추가 권한 중 높은 쪽을 따릅니다.',
  superAll: '최고 관리자는 모든 항목의 최고 단계를 갖습니다. 그룹과 개별 권한은 변경하지 않습니다.',
  reason: '변경 사유 (필수)',
  /** 변경 사유 칸 이름 끝 조각(13-264 ① — "권한을 변경하면 … 5년간 보관합니다." 문단 대신, 07-permissions permission_change 보관 기간) */
  reasonKeep: '· 5년 보관',
  reasonUserPlaceholder: '예: 2026년 비용 정산 업무 지원',
  reasonGroupPlaceholder: '예: 자산 담당자의 비용 조회 업무 추가',
  cancel: '취소',
  save: '저장',
  saved: '저장했습니다. 다음 요청부터 적용됩니다.',
  failed: '처리하지 못했습니다.',
  reissue: '임시 비밀번호 다시 발급',
  reissueConfirm: '임시 비밀번호를 새로 만듭니다. 이 사람의 로그인 세션이 끊기고, 다음 로그인 때 비밀번호를 변경해야 합니다. 계속하시겠습니까?',
  tempTitle: '임시 비밀번호',
  tempHelp: '이 화면을 닫으면 다시 볼 수 없습니다. 본인에게만 전달하고, 첫 로그인 때 변경하게 하십시오.',
  tempNone: '이미 로그인 계정이 있어 임직원과 연결만 했습니다. 아래에서 권한을 지정하십시오.',
  mustChange: '임시 비밀번호 — 아직 변경하지 않음',
  beforeFirstLogin: '첫 로그인 전',
  close: '닫기',
  // 권한 그룹
  groupList: '권한 그룹',
  newGroup: '권한 그룹 추가',
  builtIn: '기본 제공',
  readOnly: '조회 전용',
  people: (n: number) => `${n}명`,
  groupsHelp: '권한 그룹은 자주 쓰는 권한 묶음을 일괄 부여하기 위한 것입니다. 기본 제공 그룹도 이름과 권한을 수정할 수 있습니다.',
  groupName: '그룹 이름',
  groupDesc: '설명',
  members: '소속 인원',
  groupPerms: '그룹 권한',
  groupPermsHelp: '노란색 행은 저장하지 않은 변경입니다.',
  preview: '저장 전 확인',
  previewDo: '변경되는 사람 보기',
  previewCount: (n: number) => `저장하면 소속 인원 ${n}명의 권한이 함께 변경됩니다.`,
  previewNone: '실제 권한이 변경되는 사람이 없습니다.',
  colName: '이름',
  colItem: '항목',
  colBefore: '변경 전',
  colAfter: '변경 후',
  noChange: '변경 없음',
  copy: '그룹 복제',
  copyName: (name: string) => `${name} 복사본`,
  remove: '그룹 삭제',
  removeBlocked: '소속 인원이 있는 그룹은 삭제할 수 없습니다.',
  removeConfirm: (name: string) => `"${name}" 그룹을 삭제합니다. 계속하시겠습니까?`,
  // 권한 변경 기록
  logTitle: '권한 변경 기록',
  logHelp: '권한을 변경할 때마다 누가 · 언제 · 무엇을 · 왜 변경했는지 남습니다. 5년 보관합니다.',
  logEmpty: '권한 변경 기록이 없습니다.',
  colAt: '시각',
  colBy: '수행자',
  colKind: '종류',
  colTarget: '대상',
  colReason: '사유',
  showDiff: '전 · 후 보기',
  exportCsv: '실제 권한 내보내기',
  exportHelp: '사람마다 실제 권한과 그 근거(권한 그룹 · 개별 추가 · 관리 책임자)를 "K-ITAM 사용자 · 권한" 으로 내보냅니다. 연 1회 권한 검토의 증적입니다.',
  // 정보 공개 범위(시안 SuperAdminVisibility, 단계 U-4)
  visInfo: '화면에 표시되는 정보마다 누구에게 보일지를 정합니다. 숨김으로 정한 정보는 화면에서 가리는 데 그치지 않고, 서버가 해당 사용자에게 보내는 값에서 제외합니다.',
  visInfoNote: '자산번호 · 모델 · 상태, 서비스 이름, 임직원 이름 · 소속처럼 목록 그 자체인 정보는 항상 보이며 이 표에 없습니다.',
  colInfo: '정보',
  colGeneral: '일반 사용자',
  colManager: '관리 책임자',
  colManagerHelp: '맡은 자산에 한함',
  colHoldersHelp: '해당 항목 조회 이상',
  always: '항상 보임',
  alwaysTitle: (area: string) => `${area} 조회 이상 권한이 있으면 항상 보입니다.`,
  readersOnly: (area: string) => `${area} 조회 이상 권한이 있는 사람에게만 표시하는 정보입니다.`,
  shown: '보임',
  hidden: '숨김',
  pii: '개인정보',
  noManager: '관리 책임자가 없는 정보입니다.',
  visFoot: '관리 권한이 있는 사람은 권한 그룹에서 해당 항목의 조회 이상 권한을 받은 사람이며, 스위치가 있는 정보 외에는 항상 볼 수 있습니다. 개인정보로 표시된 정보를 공개로 변경하면 저장 전에 한 번 더 확인합니다. 비용 정보는 모두 기본 숨김이며, 공개 여부는 최고 관리자가 정보마다 선택합니다.',
  visDirty: (n: number) => `저장하지 않은 변경 ${n}건 — 노란색 행입니다.`,
  reasonVisPlaceholder: '예: 임직원 요청에 따라 시트 현황 공개',
  piiConfirm: (labels: string) => `개인정보(${labels})를 공개로 변경합니다. 저장하면 다음 요청부터 해당 사용자에게 보입니다. 계속하시겠습니까?`,
} as const

/** 로그인 계정 목록 — 계정 생성 · 최고 관리자 이관 · 해제(03-flows 4 · 22). 사람마다의 권한 화면은 `adminText` */
export const loginAccountText = {
  title: '계정',
  colName: '이름',
  colEmail: '이메일',
  colPerms: '권한',
  colLastLogin: '마지막 로그인',
  colStatus: '상태',
  /** 행 끝 버튼 칸의 보조 기술용 머리글 */
  colAction: '작업',
  me: '(본인)',
  filterLabel: '계정 필터',
  filterLocked: '로그인 차단',
  search: '이름 · 이메일 검색',
  /** 상태 태그이자 목록의 기본 필터(로그인이 차단되지 않은 계정) */
  active: '사용 중',
  mustChange: '비밀번호 변경 전',
  empty: '로그인 계정이 없습니다.',
  back: '← 계정 목록',
  // 계정 생성
  create: '계정 생성',
  createDo: '생성',
  createPick: '임직원',
  createHelp: '임직원의 이메일로 로그인 계정을 만들고, 임시 비밀번호를 한 번만 표시합니다.',
  /** 회사 계정이 켜진 설치처(13-282 ③) — 임시 비밀번호 대신 첫 로그인 때 연결된다 */
  createHelpCompany: '임직원의 이메일로 로그인 계정을 만듭니다. 회사 계정으로 첫 로그인할 때 이 계정에 연결됩니다.',
  createMissing: '임직원을 선택하십시오.',
  hasAccount: '계정 있음',
  /** 사람 선택 칸의 검색 입력 — 이메일로도 찾는다(13-367 ①) */
  pickSearch: '이름 · 조직 · 이메일 검색',
  // 최고 관리자 이관
  transfer: '이관',
  transferTitle: '최고 관리자 이관',
  transferTo: '새 최고 관리자',
  transferToHelp: '로그인한 적이 있는 임직원만 선택할 수 있습니다.',
  transferMissing: '새 최고 관리자를 선택하십시오.',
  transferMine: '이관한 뒤 내 권한',
  keepSuper: '최고 관리자 유지',
  noPerms: '권한 없음',
  transferPlaceholder: '예: 담당자 변경',
  reasonMissing: '변경 사유를 입력하십시오.',
  mineLeaves: '이관하면 다시 로그인해야 하며, 최고 관리자 화면을 볼 수 없습니다.',
  // 최고 관리자 해제
  release: '해제',
  releaseOf: (name: string, email: string) => `${name}(${email}) 최고 관리자 해제`,
  releaseTitle: '최고 관리자 해제',
  /** 해제 · 삭제 창의 대상 */
  targetAccount: '계정',
  releaseAfter: '해제한 뒤 권한',
  releasePlaceholder: '예: 중복 계정 정리',
  releaseHelp: '해제하면 이 계정의 로그인이 끊기고, 다시 로그인하면 변경된 권한이 적용됩니다.',
  // 계정 삭제
  delete: '삭제',
  deleteOf: (name: string, email: string) => `${name}(${email}) 계정 삭제`,
  deleteTitle: '계정 삭제',
  deleteNow: '지금 권한',
  deleteHelp: '삭제해도 이 계정의 변경 이력은 남습니다.',
} as const

/** 설치 버전 · 업데이트 확인(03-decisions 13-315 · 리뷰 R-267, 06-glossary 화면 표기 단어집 "버전"). 관리자 설정 머리 · 오늘 할 일 */
export const releaseText = {
  versionLine: (v: string, installed: string | null) => (installed ? `v${v} · ${installed} 설치` : `v${v}`),
  commitTitle: (c: string) => `커밋 ${c}`,
  rowLabel: '업데이트 확인',
  latest: (v: string | null, at: string) => (v ? `최신 v${v} · 마지막 확인 ${at}` : `마지막 확인 ${at}`),
  newer: (v: string) => `새 버전 v${v}`,
  publishedTitle: (d: string) => `공개 ${d}`,
  failing: (days: number) => `확인 실패 · ${days}일`,
  /** 오늘 할 일 맨 아래 외부 연동 오류 표시의 짧은 이름(13-383 ④) — 새 버전 · 보안 업데이트 미적용은 넣지 않는다 */
  failTodayName: '업데이트 확인',
  lastOk: (at: string) => `마지막 성공 ${at}`,
  noRun: '확인 기록 없음',
  off: '연결 안 됨',
  todayLabel: '보안 업데이트 미적용',
  todaySub: (v: string, days: number) => `v${v} · 공개 뒤 ${days}일`,
  /** 0건일 때 — 설치 버전(13-377 ③) */
  todayNone: (v: string) => `현재 v${v}`,
}

/** 앱 틀 · 공용 조각의 글(리뷰 R-248 — 화면 파일에서 옮김). 바깥 틀 · 탭 · 테마 선택 · 작업 색 범례 */
export const frameText = {
  mainNav: '주 메뉴',
  noModules: '아직 등록된 모듈이 없습니다.',
  tabsNav: '화면 묶음',
  workLegend: '작업 색 범례',
  themeGroup: '화면 테마',
  themes: { light: '라이트', dark: '다크', system: '기기 설정 따름' },
}

/**
 * 오류 화면의 글(docs/screens/core-login.md "오류 화면", 03-decisions 13-404 · 리뷰 R-357). 404 의 네 경우(없는 주소 · 삭제된 항목 ·
 * 권한이 없는 화면 · 꺼진 기능)는 같은 문구다 — 구분하면 대상의 존재 여부가 노출된다. 503 은 접속 차단 안내와 같은 텍스트 응답이다.
 * 500 · 503 문장은 2027-01-01 기획 확정(쓰지 않는 말 "오류가 발생했습니다" 를 피함 — 06-glossary-retired)
 */
export const errorText = {
  notFoundTitle: '화면을 찾을 수 없습니다',
  notFoundDesc: '삭제되었거나 볼 수 있는 권한이 없는 화면입니다.',
  failedTitle: '화면을 표시하지 못했습니다',
  failedDesc: '잠시 뒤 다시 시도하십시오.',
  retry: '다시 시도',
  /** 503 — 화면 요청의 텍스트 한 줄(접속 차단 안내와 같은 형식) */
  unavailable: '화면을 표시하지 못했습니다. 잠시 뒤 다시 시도하십시오.',
  /** 503 — api 응답의 message(내보내기 · 첨부가 이미 쓰는 문장) */
  unavailableApi: '처리하지 못했습니다. 잠시 뒤 다시 시도하십시오.',
}

/** 변경 이력 화면의 글(screens "변경 이력", 리뷰 R-248 — 화면 파일에서 옮김). 작업명 · 대상 종류의 말은 06-glossary "변경 이력의 작업명" */
export const changesText = {
  title: '변경 이력',
  desc: '설정의 변경 내역(수행자, 시각, 변경 내용)을 기록합니다. 기록은 수정하거나 삭제할 수 없습니다. 자산의 변경은 자산 상세의 변경 이력에서 봅니다.',
  exportHere: '이 조건으로 내보내기',
  targetOnly: (label: string) => `${label}의 기록만 보고 있습니다.`,
  showAll: '전체 보기',
  entitySubject: '대상 종류가',
  entityFilter: '대상 종류',
  more: (n: number) => ` 외 ${n}`,
  byManager: '관리 책임자',
  deployOk: '성공',
  deployFail: '실패',
  deployRestored: '이전 버전으로 복귀',
  open: '상세',
  close: '접기',
  detailTitle: '상세 변경 내용',
  detailNone: '변경된 항목이 없습니다.',
  colItem: '항목',
  colBefore: '변경 전',
  colAfter: '변경 후',
  count: (n: number) => `${n}건`,
  empty: '아직 변경 이력이 없습니다. 자산 · 사람 · 설정을 변경하면 여기에 기록됩니다.',
  listLabel: '변경 이력 목록',
  colAt: '시각',
  colActor: '수행자',
  colWork: '작업',
  colTarget: '대상',
  colSummary: '변경 내용',
}

/**
 * CSV 가져오기 진행 화면의 공통 글(screens/integrity "가져오기 공통", 13-387 ③ · 리뷰 R-321). 다섯 종류가 같은 단계 이름 · 버튼 · 단위를 쓴다.
 * 파일의 줄은 모두 "행"이다.
 */
/**
 * 모르는 열의 이름 — 이름이 비어 있는 열은 엑셀의 열 문자로 적고, 이어진 열은 한 괄호로 묶는다: `F열 · G열(이름 없음)`
 * (screens/integrity "제외되는 열의 안내", 13-455 · 리뷰 R-423)
 */
function unknownNames(cols: readonly UnknownColumn[]): string {
  return cols
    .map((c, i) => {
      if (typeof c === 'string') return c
      const last = typeof cols[i + 1] !== 'object'
      return `${c.letter}열${last ? '(이름 없음)' : ''}`
    })
    .join(' · ')
}

export const importFlowText = {
  steps: ['예시 파일 다운로드', '파일 업로드', '미리보기', '적용'] as readonly string[],
  stepsLabel: '진행 단계',
  example: '예시 파일 다운로드',
  uploadTitle: '파일 업로드',
  uploadFile: 'CSV 파일',
  run: '미리보기',
  previewTitle: '미리보기',
  none: '오류인 행이 없습니다.',
  noFile: 'CSV 파일을 선택해야 합니다.',
  row: (n: number) => `${n}행`,
  more: (n: number) => `외 ${n}건`,
  /** 이름이 다른 열(screens/integrity "제외되는 열의 안내", 리뷰 R-415) — 이름이 셋을 넘으면 "외 n개" */
  unknown: (cols: readonly UnknownColumn[]) =>
    `모르는 열 ${cols.length}개 · ${unknownNames(cols.slice(0, 3))}${cols.length > 3 ? ` 외 ${cols.length - 3}개` : ''} — 가져오지 않습니다.`,
  /** 적용 버튼 — 빼는 행이 있으면 "충돌 n행 · 오류 n행을 빼고 m건 적용"(0 인 항목은 생략) */
  apply: (skip: readonly { label: string; n: number }[], m: number, unit: string) => {
    const left = skip.filter((s) => s.n > 0).map((s) => `${s.label} ${s.n}행`)
    return left.length > 0 ? `${left.join(' · ')}을 빼고 ${m}${unit} 적용` : `${m}${unit} 적용`
  },
  nothing: '적용할 행이 없습니다.',
  off: '적용',
  cancel: '취소',
}

/**
 * 메신저 설정의 확인 창(confirm-0101 "새로 표시하는 곳", 03-decisions 13-431 · 리뷰 R-389). 영향 줄은 서버가 고른다 — 저장된 것만 적는다.
 */
export const messengerConfirmText = {
  webhookTitle: '웹훅 주소를 삭제합니까?',
  channelTitle: (name: string) => `'${name}' 발송 채널을 삭제합니까?`,
  // 조사는 제품 이름의 끝소리로 — Teams(팀즈)만 '로', Slack · Google Chat · 사용 안 함은 '으로'
  changeTitle: (label: string) => `메신저를 ${label}${/Teams$/.test(label) ? '로' : '으로'} 변경합니까?`,
  noSend: '메신저로 알림을 발송하지 않습니다.',
  envSend: '서버 설정의 웹훅 주소로 발송합니다.',
  tokenToo: 'Slack 토큰도 삭제됩니다.',
  changeDrops: (webhook: boolean, channel: boolean) =>
    webhook && channel ? '저장된 웹훅 주소와 발송 채널이 삭제됩니다.' : webhook ? '저장된 웹훅 주소가 삭제됩니다.' : '저장된 발송 채널이 삭제됩니다.',
  remove: '삭제',
  change: '변경',
} as const
