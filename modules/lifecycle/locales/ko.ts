// 화면 문구를 한곳에 모은다. JSX 에 한국어를 직접 박지 않는다.
import { common } from '@/core/locales/ko'

export const ko = {
  ...common,
  searchDisposed: '폐기',

  listTitle: '자산',
  listHelp: '하드웨어와 정보 자산의 목록을 조회하고 관리합니다.',
  listEmpty: '등록된 자산이 없습니다. [자산 등록] 으로 시작하세요.',
  colNo: '자산번호',
  colOpStatus: '운영 상태',
  colTags: '꼬리표',
  colWarranty: '보증',

  auditTag: '실사 미확인',
  expired: '만료',
  dLeft: '일 남음',

  colIncident: '사고 상태',
  filterHolder: '사용자',
  filterOrg: '조직',
  filterWarranty: '보증 만료',
  filterEol: '지원 종료',
  filterAudit: '점검 필요만',
  windowMonth: '이번 달',
  windowPast: '지남',
  warrantyEnded: '보증 종료',
  eolEnded: '지원 종료',
  searchAsset: '자산번호 · 이름 · 시리얼',
  find: '조회',

  assetNewTitle: '자산 등록',
  editTitle: '자산 수정',
  formHelp: '분류를 먼저 고르면 그 분류의 입력칸이 나타납니다. 자산번호는 저장할 때 양식에서 자동으로 붙습니다.',
  fieldName: '이름',
  fieldSerial: '시리얼',
  fieldAssetNo: '자산번호',
  reissueAssetNo: '새 자산번호 받기',
  reissueHelp: '분류를 바꿨습니다. 켜면 새 분류의 코드로 번호를 새로 받습니다. 실물에 라벨을 붙였다면 번호를 바꾸면 라벨과 어긋납니다.',
  reissueBlocked: '자산번호를 직접 고쳤으면 새 번호를 함께 받을 수 없습니다.',
  assetNoHelp: '실물에 라벨을 붙였다면 번호를 바꾸면 라벨과 어긋납니다. 바뀌기 전 번호는 이력에 남습니다.',
  fieldClass: '분류',
  fieldModel: '모델명',
  fieldOsProduct: 'OS',
  fieldOsRelease: 'OS 버전',
  fieldOsEdition: 'OS 에디션',
  fieldWarranty: '보증 만료일',
  fieldEol: '내용연수 만료일',
  attrsTitle: '분류별 속성',

  detailBasic: '기본 정보',
  detailCia: '보안 등급',
  detailEvents: '변경 이력',
  ciaSource: { INHERITED: '직무에서 물려받음', MANUAL: '직접 지정' } as Record<string, string>,
  /** 등급 출처 — 물려준 직무 이름이 보일 때(리뷰 R-33) */
  ciaFromJob: (job: string) => `직무 ${job}에서 물려받음`,
  /** 등급 출처 — 물려준 직무가 없는 INHERITED(새 자산 · 초기화를 마친 재고 · 직무 없는 사람에게 할당) */
  ciaStock: '재고 — 기본 등급',

  action: {
    ASSIGN: '할당', RETURN: '회수 접수', WIPE_DONE: '초기화 완료',
    REPAIR_IN: '수리 입고', REPAIR_OUT: '수리 완료', DISPOSE: '폐기',
  } as Record<string, string>,
  pickHolder: '사용자',
  repairTo: '어디로 돌려보낼지',
  wipeNote: '초기화를 완료하면 사용자가 비워지고 등급이 1/1/1 로 내려갑니다.',
  disposeNote: '폐기는 되돌릴 수 없습니다.',

  dashTitle: '대시보드',
  dashHelp: '오늘 처리할 업무를 우선 표시합니다. 각 숫자를 선택하면 해당 목록으로 이동합니다.',
  dashWipe: '초기화 필요',
  dashWipeOverdue: (n: number) => `반납 뒤 2일 넘음 ${n}`,
  dashByStatus: '자산 상태',
  dashEmpty: '아직 자산이 없습니다. [자산 등록] 으로 시작하세요.',

  addAsset: '자산 등록',
  back: '목록으로',
  // 관리 책임 이관 확인 상자의 본문 — 하드웨어 자산을 맡으면 하는 일(나머지 말은 core 의 managerText, 단계 U-5b)
  assetTransferBody: '최고 관리자가 회원님을 이 자산의 관리 책임자로 지정했습니다. 확인하면 수정 · 할당 · 회수 · 초기화 완료와 첨부 올리기를 맡습니다.',


  // 첨부 (03-flows 16)
  attachTitle: '첨부자료',
  attachContractTitle: '계약서 첨부자료',
  attachEmpty: '붙인 파일이 없습니다.',
  attachHelp: '한 파일 10MB 까지. 누르면 파일로 저장됩니다 — 브라우저에서 열지 않습니다.',
  attachUpload: '올리기',
  attachFile: '파일',
  attachDelete: '지우기',
  attachDeleteConfirm: (name: string) => `${name} 을 지울까요? 되돌릴 수 없습니다.`,
  attachFailed: '처리하지 못했습니다. 잠시 뒤 다시 시도하십시오.',

  // 초기화 필요 알림 (03-flows 6 · 05-operations) — 알림 본문으로 그대로 남는다
  wipeRemindTitle: (n: number) => `초기화 필요 자산 ${n}대를 확인하세요`,
  wipeRemindHead: (on: string) => `${on} 기준으로 회수한 뒤 초기화를 기다리는 자산입니다. 초기화를 마치면 자산 화면에서 "초기화 완료" 를 누르십시오.`,
  wipeRemindMore: (n: number) => `… 외 ${n}대`,
  // 임직원 상세의 보유 자산 조각(screens.md "임직원 상세", 단계 U-8)
  personAssetsTitle: '보유 자산',
  personAssetsCount: (n: number) => `${n}개`,
  personAssetsEmpty: '쓰고 있는 자산이 없습니다.',
  personAssetsNo: '자산번호',
  personAssetsName: '이름',
  personAssetsOn: '할당일',
  // 일괄 처리(03-decisions ⑩ S-5, step-U U-12c) — 건마다 동작 api 를 부르고 건별 결과를 보인다
  pickAllAssets: '이 쪽의 자산 모두 고르기',
  pickAsset: (no: string) => `${no} 고르기`,
  bulkAssign: '사용자 지정',
  bulkAssignTo: '지정할 사용자',
  bulkAssignPick: '사용자를 고르십시오',
  bulkAssignRun: '지정',
  bulkAssignHelp: '고른 자산마다 따로 할당합니다. 재고가 아니거나 분실 처리 중인 자산은 지정하지 않고 이유를 보입니다.',
  bulkRunning: (done: number, all: number) => `처리 중 ${done} / ${all}`,
  bulkDone: (ok: number) => `${ok}대를 지정했습니다.`,
  bulkFailed: (n: number) => `${n}대는 지정하지 못했습니다 — 고른 채로 남겨 두었습니다.`,
  bulkFailedOne: (no: string, why: string) => `${no} — ${why}`,
  /** 고른 행이 쪽을 넘어 남을 때(03-decisions 13-13) — 막대의 "n개 선택" 뒤 */
  bulkElsewhere: (m: number) => `다른 쪽에서 고른 ${m}대 포함`,
  /** 결과 목록의 한 줄 — 지금 쪽에 없는 자산은 표에서 보이지 않으므로 표시한다 */
  bulkOtherPage: '다른 쪽',
  // 일괄 상태 변경(03-decisions 13-10) — 폐기는 없다
  bulkStatus: '상태 변경',
  bulkStatusTo: '할 처리',
  bulkStatusPick: '처리를 고르십시오',
  bulkStatusRun: '바꾸기',
  bulkStatusHelp: '고른 자산마다 따로 처리합니다. 그 처리를 할 수 없는 상태의 자산은 바꾸지 않고 까닭을 보입니다. 폐기는 자산 상세에서 한 대씩 합니다.',
  bulkStatusDone: (label: string, ok: number) => `${label} — ${ok}대를 처리했습니다.`,
  bulkStatusFailed: (n: number) => `${n}대는 처리하지 못했습니다 — 고른 채로 남겨 두었습니다.`,
} as const
