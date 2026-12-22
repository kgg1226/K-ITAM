// 화면 문구를 한곳에 모은다. JSX 에 한국어를 직접 박지 않는다.
import { common } from '@/core/locales/ko'

export const ko = {
  ...common,
  searchDisposed: '폐기',

  listTitle: '자산',
  // 목록이 빈 때의 말 셋(03-decisions 13-174 ⑥ · 리뷰 R-89 가) — 고르는 것은 `assetListEmptyText`(rules)
  listEmpty: '등록된 자산이 없습니다. [자산 등록] 으로 시작하십시오.',
  listEmptyReadOnly: '등록된 자산이 없습니다.',
  listEmptyFiltered: '조건에 맞는 자산이 없습니다.',
  colNo: '자산번호',
  colOpStatus: '운영 상태',
  colTags: '태그',
  colWarranty: '무상 수리 만료',
  // 자산 목록 위 세 카드(03-decisions 13-234 · 리뷰 R-152, 시안 AssetsInfo) — 글은 시안 그대로
  infoStatus: '운영 상태',
  infoStatusNote: (n: number) => `${n}대`,
  infoClass: '분류',
  infoClassNote: (n: number) => `${n}종`,
  infoClassRest: (kinds: number) => `그 외 ${kinds}개`,
  infoWarrantyNote: (none: number) => `만료일 없음 ${none}대`,
  infoToday: '오늘',
  infoBeyond: (n: number) => `1년 넘음 ${n}대`,
  infoPointMany: (assetNo: string, more: number) => `${assetNo} 외 ${more}대`,
  infoEmpty: '아직 기록이 없습니다',
  infoTable: '자산 목록',
  classNone: '분류 없음',

  auditTag: '실사 미확인',
  expired: '만료',
  dLeft: '일 남음',

  colIncident: '사고 상태',
  filterHolder: '사용자',
  filterOrg: '조직',
  // 결과 문장의 줄 이름(R-36) — 조사까지 붙인다. 예: "사용 중 AND 분실 · AND 분류가 노트북 → 3건"
  sentenceClass: '분류가',
  sentenceHolder: '사용자가',
  sentenceOrg: '조직이',
  // 끝나는 날 세 이름(03-decisions 13-97 · 리뷰 R-52). 둘째 필터는 `eolUntil`(내용연수)을 거른다 — OS 의 보안 지원 종료는 "보안 지원 종료" 탭이 본다
  sentenceWarranty: '무상 수리 만료가',
  sentenceEol: '내용연수 만료가',
  filterWarranty: '무상 수리 만료',
  filterEol: '내용연수 만료',
  filterAudit: '점검 필요만',
  // 속성 값이 빈 자산(속성 정의 › 속성 수정 칸의 "빈 자산 n대 보기 →", 03-decisions 13-69 · 13-95, 리뷰 R-43)
  attrEmptyTag: (label: string) => `${label} 값이 빈 자산`,
  attrEmptyClear: (label: string) => `${label} 값이 빈 자산 필터 해제`,
  attrEmptyClearBlocked: '필터 해제',
  attrEmptyBlocked: {
    gone: '필터를 걸 속성이 없습니다 — 지워졌거나 주소가 잘못되었습니다. 그래서 목록이 비어 있습니다.',
    hidden: '상세 정보(분류별 속성)를 볼 수 없어 이 필터를 쓸 수 없습니다. 그래서 목록이 비어 있습니다.',
  } as Record<'gone' | 'hidden', string>,
  // 날짜 거르기의 값 — 무상 수리 만료는 앞 둘, 내용연수 만료는 넷("올해" · "내년" — 한국 시간 달력 해, 03-decisions 13-199 ①)
  window: { month: '이번 달', past: '지남', thisYear: '올해', nextYear: '내년' },
  // 1년 넘게 지난 끝나는 날 — 날수 대신 쓴다(`daysLeftText`)
  warrantyEnded: '무상 수리 끝남',
  searchAsset: '자산번호 · 이름 · 시리얼',
  find: '조회',

  assetNewTitle: '자산 등록',
  editTitle: '자산 수정',
  formHelp: '분류를 먼저 선택하면 그 분류의 입력칸이 나타납니다. 자산번호는 저장할 때 양식에서 자동으로 붙습니다.',
  fieldName: '이름',
  fieldSerial: '시리얼',
  fieldAssetNo: '자산번호',
  reissueAssetNo: '새 자산번호 받기',
  reissueHelp: '분류를 바꿨습니다. 켜면 새 분류의 코드로 번호를 새로 받습니다. 실물에 라벨을 붙였다면 번호를 바꾸면 라벨과 불일치합니다.',
  reissueBlocked: '자산번호를 직접 수정했으면 새 번호를 함께 받을 수 없습니다.',
  assetNoHelp: '실물에 라벨을 붙였다면 번호를 바꾸면 라벨과 불일치합니다. 바뀌기 전 번호는 이력에 남습니다.',
  // 자산번호 · 시리얼이 겹쳤을 때 안내 줄 아래 두 가지(screens "자산 등록·수정", 리뷰 R-65 다)
  dupGoExisting: '기존 자산으로 이동',
  dupKeepEditing: '그대로 편집',
  fieldClass: '분류',
  fieldModel: '모델명',
  fieldOsProduct: 'OS',
  fieldOsRelease: 'OS 버전',
  fieldOsEdition: 'OS 에디션',
  fieldWarranty: '무상 수리(보증) 만료',
  fieldEol: '내용연수 만료',
  attrsTitle: '분류별 속성',
  detailAttrsTitle: '상세 정보',
  attrsHelp: '분류별로 입력받는 정보입니다.',
  attrsManage: '속성 정의에서 관리 →',
  historyRecent: '최근 순',
  historyEmpty: '아직 남은 이력이 없습니다.',
  historyAll: '전체 보기',
  historyFold: '접기',
  editAssetNo: '번호 수정',
  changeClass: '분류 변경',

  detailBasic: '기본 정보',
  // 끝나는 날의 정의 — 라이프사이클 ◆ 이름의 `title`(03-decisions 13-252 · 13-247)
  endWarrantyHelp: '제조사 무상 A/S 가 끝나는 날',
  endEolHelp: '회계상 쓰는 기간이 끝나는 날',
  // 교체 안 함(screens "다른 화면에 더하는 칸", 03-decisions 13-187 · 리뷰 R-99)
  noReplace: '교체 안 함',
  noReplaceHelp: '내용연수가 끝나도 다시 사지 않습니다 — 교체 예상가에서 뺍니다',
  noReplaceSaved: '저장했습니다.',
  // 등록 · 수정 칸의 관리 책임자 고르기(03-flows 21 "자산 등록 · 수정 칸에서 지정할 때", 03-decisions 13-98 · 리뷰 R-53)
  formManagerLater: '나중에 지정',
  formManagerKeep: '바꾸지 않음',
  formManagerHelp: '선택한 사람이 자산 상세에서 이관을 확인해야 맡습니다.',
  formManagerNow: (manager: string | null, pending: string | null) =>
    `지금 ${manager ?? '없음'}${pending ? ` · 이관 대기 — ${pending}` : ''}`,
  /** 정보 상자 하나의 이름(13-63 원칙 ④, 리뷰 R-47) — 기본 정보 · 상세 정보 · 구매 정보 · 첨부를 묶는다 */
  detailInfoLabel: '자산 정보',
  detailCia: '보안 등급',
  /** 자산 상세 인포그래픽형 요약 카드 줄(리뷰 R-153) */
  kpiLabel: '자산 요약',
  /** 보안 등급 칸 막대의 글자 — 1등급이 가장 높다(03-decisions 7-2) */
  gradeBar: (g: number) => `보안 등급 ${g}등급, 3단계 가운데 1등급이 가장 높음`,
  /** 자산 상세 "라이프사이클" 구획(03-decisions 13-252 · 리뷰 R-190, lifecycle-1217 README) — 예전 "끝나는 날" 자리 */
  lifeTitle: '라이프사이클',
  lifeAcquired: (d: string) => `취득 ${d}`,
  lifeRegistered: (d: string) => `등록 ${d}`,
  lifeYearsOf: (n: number) => `내용연수 ${n}년`,
  lifeElapsed: (n: number) => `경과 ${n}%`,
  /** 비어 있는 값 — "등록 2026/11/20 · 취득일 없음 · 내용연수 없음"(03-decisions 13-263 ② — 13-199 계산 제외 줄과 같은 말) */
  lifeAcquiredWord: '취득일',
  lifeNoYears: '내용연수',
  lifeMissing: '없음',
  lifeToday: '오늘',
  lifeWarranty: '무상 수리 만료',
  lifeEol: '내용연수 만료',
  lifeYearsMonths: (y: number, m: number) => `${y}년 ${m}개월`,
  lifeYearCount: (y: number) => `${y}년`,
  lifeMonths: (m: number) => `${m}개월`,
  lifeDays: (d: number) => `${d}일`,
  /** ◆ 아래 — 일 단위만: 남은 기간 "45일 전", 지난 기간 "30일 지남", 오늘(03-decisions 13-263 ①) */
  lifeBefore: (t: string) => `${t} 전`,
  lifePast: (t: string) => `${t} 지남`,
  lifeOnDay: '오늘',
  /** 띠 구간 `title` — "사용 중 · 2024/03/10 ~ 2026/10/01" */
  lifeSpanTitle: (status: string, from: string, to: string) => `${status} · ${from} ~ ${to}`,
  lifeBandLabel: '상태 구간',
  lifeLegendLabel: '상태별 머문 기간',
  detailEvents: '변경 이력',
  ciaSource: { INHERITED: '직무에서 물려받음', MANUAL: '직접 지정' } as Record<string, string>,
  /** 자산 이력의 출처(asset_event.source) — 06-glossary "문자열 칸의 값"(리뷰 R-44). 모르는 값은 그대로 */
  eventSource: { ui: '화면', csv: 'CSV 가져오기', api: 'API', system: '시스템' } as Record<string, string>,
  /** 등급 출처 — 물려준 직무 이름이 보일 때(리뷰 R-33) */
  ciaFromJob: (job: string) => `직무 ${job}에서 물려받음`,
  /** 등급 출처 — 물려준 직무가 없는 INHERITED(새 자산 · 초기화를 마친 재고 · 직무 없는 사람에게 할당) */
  ciaStock: '재고 — 기본 등급',

  action: {
    ASSIGN: '할당', RETURN: '회수 접수', WIPE_DONE: '초기화 완료',
    REPAIR_IN: '수리 입고', REPAIR_OUT: '수리 완료', DISPOSE: '폐기',
  } as Record<string, string>,
  pickHolder: '사용자',
  // 배정 창(03-flows 34 "배정", 리뷰 R-238) — 받는 사람에게 서약 줄이 없으면 칸 아래 주황 한 줄. 막지 않는다
  holderNoPledge: '보안 서약 기록이 없는 사람입니다',
  repairTo: '어디로 돌려보낼지',
  wipeNote: '초기화를 완료하면 사용자가 비워지고 등급이 1/1/1 로 내려갑니다.',
  disposeNote: '폐기는 복원할 수 없습니다.',
  // 폐기 확인(03-decisions 13-10 · R-35) — 자산번호 · 시리얼을 다시 적고 사유를 받는다
  disposeConfirmHelp: '맞는 자산인지 확인하려고 자산번호와 시리얼을 다시 적습니다. 대소문자와 앞뒤 빈칸은 따지지 않습니다.',
  disposeConfirmNo: '자산번호 다시 적기',
  disposeConfirmSerial: '시리얼 다시 적기',
  disposeReason: '폐기 사유',
  disposeReasonHint: '예: 노후로 수리 불가 · 업체 회수',
  disposeNoMismatch: '자산번호가 맞지 않습니다.',
  disposeSerialMismatch: '시리얼이 맞지 않습니다.',
  disposeReasonMissing: '폐기 사유를 적으십시오.',
  disposeReasonTooLong: (max: number) => `폐기 사유는 ${max}자까지입니다.`,
  // ── 보조저장매체 대여(screens "자산 상세" 2026-12-17, 03-flows 28, 03-decisions 13-255, 리뷰 R-193) ──
  loan: {
    approver: '승인자',
    reason: '사유',
    due: '반납 예정일',
    extend: '대여 연장',
    extendShort: '연장',
    nowDue: '지금 반납 예정 날짜',
    newDue: '새 반납 예정일',
    extendReason: '연장 사유',
    metaDue: (date: string) => `반납 예정 ${date}`,
    metaCount: (n: number) => `연장 ${n}회`,
    metaLeft: (n: number) => (n === 0 ? '오늘' : `${n}일 남음`),
    metaPast: (n: number) => `${n}일 지남`,
    history: (from: string, to: string) => `${from} → ${to}`,
    pick: '선택',
  },
  loanApproverMissing: '승인자를 선택해야 합니다.',
  loanReasonMissing: '사유를 적어야 합니다.',
  loanReasonTooLong: (max: number) => `사유는 ${max}자까지입니다.`,
  loanDueMissing: '반납 예정일을 선택해야 합니다.',
  loanDueAfterToday: '오늘보다 뒤여야 합니다',
  loanDueAfter: '지금 예정일보다 뒤여야 합니다',
  loanApproverLeft: '퇴사한 임직원은 승인자로 선택할 수 없습니다.',
  loanExtendReport: '대여를 연장했습니다',
  // ── 기기 반출입(screens "자산 상세" 2026-12-17, 03-flows 29, 03-decisions 13-256, 리뷰 R-194) ──
  carry: {
    out: '반출 기록',
    in: '반입 기록',
    extend: '반입 연장',
    extendShort: '연장',
    outAt: '반출일',
    reason: '사유',
    memo: '메모',
    due: '반입 예정일',
    inAt: '반입일',
    nowDue: '지금 반입 예정 날짜',
    newDue: '새 반입 예정일',
    save: '기록',
    tagOut: '반출 중',
    tagLate: '반입 지연',
    metaOut: (date: string) => `반출 ${date}`,
    metaDue: (date: string) => `반입 예정 ${date}`,
    historyApprover: (name: string) => `승인 ${name}`,
    historyDue: (date: string) => `반입 예정 ${date}`,
  },
  /** 반출 사유(06-glossary "상태값" `CarryOutReason`) */
  carryReason: { REPAIR: '수리 맡김', INSTALL: '외부 설치', TRIP: '출장/행사', OTHER: '기타' } as Record<string, string>,
  carryOutMissing: '반출일을 선택해야 합니다.',
  carryNotFuture: '미래 날짜 불가',
  carryReasonMissing: '사유를 선택해야 합니다.',
  carryMemoMissing: '메모를 적어야 합니다.',
  carryMemoTooLong: (max: number) => `메모는 ${max}자까지입니다.`,
  carryDueMissing: '반입 예정일을 선택해야 합니다.',
  carryBeforeOut: '반출일보다 앞설 수 없습니다',
  carryInMissing: '반입일을 선택해야 합니다.',
  carryExtendReport: '반입을 연장했습니다',
  carryOutReport: '반출을 기록했습니다',
  carryInReport: '반입을 기록했습니다',
  /** 결과 문장의 반출 거르기(반출 중 · 반입 지연, 13-256) */
  filterCarry: '반출 중',
  /** 결과 문장의 보조저장매체 거르기(관리대장, 13-255) */
  filterMedia: '보조저장매체',
  // 폐기 목록(03-flows "폐기 확인과 폐기 목록" · R-35)
  disposedTitle: '폐기',
  disposedEmpty: '폐기한 자산이 없습니다.',
  disposedFrom: '폐기일 시작',
  disposedTo: '폐기일 끝',
  // 기간이 거꾸로면 거르지 않고 칸 아래에 보인다(03-decisions 13-152 ②, 리뷰 R-63 마)
  disposedReversed: '시작일이 끝일보다 늦습니다.',
  disposedTableLabel: '폐기한 자산',
  colDisposedAt: '폐기 일시',
  colReason: '사유',
  colActor: '수행자',
  colCertificate: '확인서',
  certificateYes: '있음',
  certificateNo: '없음',

  dashTitle: '대시보드',
  dashWipe: '초기화 필요',
  dashWipeOverdue: (n: number) => `반납 뒤 2일 넘음 ${n}`,
  // 카드 줄(03-decisions 13-102) — 카드 이름에 무엇을 센 것인지 적는다(13-68)
  cardHardware: '하드웨어 자산',
  cardHardwareValue: (n: number) => `${n}대`,
  cardHardwareRest: (n: number) => `기타 ${n}`,
  cardHardwareNone: '보유한 자산 없음',
  // 인포그래픽형 하드웨어 자산 카드(13-226)
  cardHardwareByStatus: '상태별',
  cardHardwareUnit: '대',
  cardHardwareGroups: (parts: string) => `대분류 · ${parts}`,
  noClassName: '분류 없음',
  // 대시보드에는 등록 단추가 없다 — 자산 화면을 가리킨다(03-decisions 13-58, 리뷰 R-41)
  dashEmpty: '아직 자산이 없습니다. 자산 화면의 [자산 등록] 으로 시작하십시오.',

  addAsset: '자산 등록',
  back: '목록으로',
  // 관리 책임 이관 확인 상자의 본문 — 하드웨어 자산을 맡으면 하는 일(나머지 말은 core 의 managerText, 단계 U-5b)
  assetTransferBody: '최고 관리자가 회원님을 이 자산의 관리 책임자로 지정했습니다. 확인하면 수정 · 할당 · 회수 · 초기화 완료와 첨부 업로드를 맡습니다.',


  // 첨부 (03-flows 16)
  attachTitle: '첨부자료',
  attachContractTitle: '계약서 첨부자료',
  /** 첨부 0건의 한 줄(13-119, 리뷰 R-47) — "첨부자료 0건" */
  attachNone: (title: string) => `${title} 0건`,
  attachHelp: '10MB 까지',
  attachUpload: '업로드',
  /** 받는 형식 — 업로드 버튼 · 거절 줄의 title 로만 보인다(13-310 ②, 평소 화면 글에 적지 않음) */
  attachTypes: 'pdf · 이미지 · 오피스 · csv · zip',
  attachFile: '파일',
  attachDelete: '지우기',
  attachDeleteConfirm: (name: string) => `첨부 파일(${name})을 지울까요? 복원할 수 없습니다.`,
  attachFailed: '처리하지 못했습니다. 잠시 뒤 다시 시도하십시오.',
  /** 본문이 상한을 넘어 막혔을 때(413) — nginx 가 막으면 본문이 우리 JSON 이 아니다(13-176 ①). api 의 말과 같다 */
  attachTooBig: '10MB 까지 받습니다.',

  // 초기화 필요 알림 (03-flows 6 · 05-operations) — 알림 본문으로 그대로 남는다
  wipeRemindTitle: (n: number) => `초기화 필요 자산 ${n}대를 확인하십시오`,
  wipeRemindHead: (on: string) => `${on} 기준으로 회수한 뒤 초기화를 기다리는 자산입니다. 초기화를 마치면 자산 화면에서 "초기화 완료" 를 누르십시오.`,
  wipeRemindMore: (n: number) => `… 외 ${n}대`,
  // 임직원 상세의 보유 자산 조각(screens.md "임직원 상세", 단계 U-8)
  personAssetsTitle: '보유 자산',
  personAssetsCount: (n: number) => `${n}개`,
  // 퇴사 정리 상자의 회수할 자산(screens "임직원 상세", 03-decisions 13-161 · 리뷰 R-68) — 줄의 단추는 `action.RETURN`("회수 접수")
  leaveAssetsTitle: '회수할 자산',
  personAssetsEmpty: '쓰고 있는 자산이 없습니다.',
  personAssetsNo: '자산번호',
  personAssetsName: '이름',
  personAssetsOn: '할당일',
  // 분류 상세의 "이 분류의 자산"(조각 class.detail, 03-decisions 13-45)
  classAssetsTitle: '이 분류의 자산',
  classAssetsCount: (shown: number, total: number) => (total > shown ? `최근 ${shown}건 · 전체 ${total}대` : `${total}대`),
  classAssetsEmpty: '이 분류에 속한 자산이 없습니다.',
  classAssetsNote: '하위 분류를 포함하고 폐기한 자산은 넣지 않습니다. 최근 등록한 순서입니다.',
  classAssetsAll: '자산 목록에서 보기 →',
  classAssetsNo: '자산번호',
  classAssetsName: '이름',
  classAssetsHolder: '사용자',
  classAssetsStatus: '상태',
  // 일괄 처리(03-decisions ⑩ S-5, step-U U-12c) — 건마다 동작 api 를 부르고 건별 결과를 보인다
  pickAllAssets: '이 쪽의 자산 모두 선택',
  pickAsset: (no: string) => `${no} 선택`,
  bulkAssign: '사용자 지정',
  bulkAssignTo: '지정할 사용자',
  bulkAssignPick: '사용자를 선택하십시오',
  bulkAssignRun: '지정',
  bulkAssignHelp: '선택한 자산마다 따로 할당합니다. 재고가 아니거나 사고 처리 중인 자산은 지정하지 않고 이유를 보입니다.',
  bulkRunning: (done: number, all: number) => `처리 중 ${done} / ${all}`,
  bulkDone: (ok: number) => `${ok}대를 지정했습니다.`,
  bulkFailed: (n: number) => `${n}대는 지정하지 못했습니다 — 선택한 채로 남겨 두었습니다.`,
  bulkFailedOne: (no: string, why: string) => `${no} — ${why}`,
  /** 고른 행이 쪽을 넘어 남을 때(03-decisions 13-13) — 막대의 "n개 선택" 뒤 */
  bulkElsewhere: (m: number) => `다른 쪽에서 선택한 ${m}대 포함`,
  /** 결과 목록의 한 줄 — 지금 쪽에 없는 자산은 표에서 보이지 않으므로 표시한다 */
  bulkOtherPage: '다른 쪽',
  // 일괄 상태 변경(03-decisions 13-10) — 폐기는 없다
  bulkStatus: '상태 변경',
  bulkExport: '선택 항목 내보내기 →',
  // 자산 목록의 거르기를 그대로 내보내기 화면으로(03-decisions 13-183) — 거르기가 걸렸고 `export` 수정이 있을 때만
  exportFiltered: '이 조건으로 내보내기 →',
  bulkStatusTo: '할 처리',
  bulkStatusPick: '처리를 선택하십시오',
  bulkStatusRun: '변경',
  bulkStatusHelp: '선택한 자산마다 따로 처리합니다. 그 처리를 할 수 없는 상태의 자산은 바꾸지 않고 사유를 보입니다. 폐기는 자산 상세에서 한 대씩 합니다.',
  bulkStatusDone: (label: string, ok: number) => `${label} — ${ok}대를 처리했습니다.`,
  bulkStatusFailed: (n: number) => `${n}대는 처리하지 못했습니다 — 선택한 채로 남겨 두었습니다.`,
} as const
